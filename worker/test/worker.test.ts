import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { P256Keypair, Secp256k1Keypair } from '@atproto/crypto';
import worker from '../src/index.ts';
import { LXM, resetDidKeyCache, verifyServiceAuth } from '../src/service-auth.ts';
import type { Env, RepoSnapshot } from '../src/types.ts';

function makeMockKV(): KVNamespace {
  const map = new Map<string, string>();
  return {
    get: async (k: string) => map.get(k) ?? null,
    put: async (k: string, v: string) => {
      map.set(k, v);
    },
    delete: async (k: string) => {
      map.delete(k);
    },
  } as unknown as KVNamespace;
}

function makeMockR2(initial: Record<string, string> = {}): R2Bucket {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    get: async (k: string) => {
      const val = map.get(k);
      if (val === undefined) return null;
      return { json: async () => JSON.parse(val), text: async () => val } as unknown as R2ObjectBody;
    },
    put: async (k: string, v: string) => {
      map.set(k, String(v));
      return null;
    },
  } as unknown as R2Bucket;
}

const SNAPSHOT: RepoSnapshot = {
  repo: 'bbthorson/demo',
  ref: 'main',
  sha: 'abc123',
  syncedAt: '2026-11-27T00:00:00Z',
  files: {
    'pinakes.yaml': `spec: 0.1
project:
  name: Worker Universe
  nsid: test.worker
paths:
  registry: codex/entities.yaml
  stories: stories
  output: records
probabilistic:
  heldSecrets:
    - id: secret-x
      description: "Do not reveal X"
`,
    'codex/entities.yaml': `characters:
  - id: char.emma
    type: character
    displayName: Emma
places:
  - id: place.bar
    type: place
    displayName: The Bar
`,
    'stories/01_book/chapters/01_one.md': `---
chapter: 1
title: "One"
date: "2026-10-01"
location: ["The Bar"]
pov: Emma
characters_present: [Emma]
---
Emma stepped into The Bar.
`,
  },
};

function makeEnv(overrides: Partial<Env> = {}): Env {
  return {
    AI: {
      // Answers in Clef's real shape, keyed by question id. The fake used to
      // accept any request; this one checks the model's input schema first,
      // which is what Workers AI does.
      run: async (_model, input) => {
        assert.match(String(input.model), /^(clef|clef-flash|clef-2|clef-omni)$/);
        assert.equal(typeof input.state, 'string');
        const qs = input.questions as Record<string, any>;
        assert.ok(qs && typeof qs === 'object' && !Array.isArray(qs), 'questions must be an id-keyed object');
        const answers: Record<string, unknown> = {};
        for (const [id, q] of Object.entries(qs)) {
          assert.match(id, /^[A-Za-z0-9_.-]{1,100}$/);
          if (q.type === 'noul') answers[id] = { type: 'noul', noul: 0.1 };
          else if (q.type === 'score') {
            const probabilities = Object.fromEntries(q.criteria.map((_: unknown, i: number) => [String(i), i === 4 ? 1 : 0]));
            answers[id] = { type: 'score', score: 4, probabilities, confidence: 1 };
          } else {
            const [first] = Object.keys(q.criteria);
            const probabilities = Object.fromEntries(Object.keys(q.criteria).map((k) => [k, k === first ? 1 : 0]));
            answers[id] = { type: 'choice', choice: first, probabilities, confidence: 1 };
          }
        }
        return { model: input.model, answers };
      },
    },
    SNAPSHOTS: makeMockR2({ 'snapshots/bbthorson/demo/main.json': JSON.stringify(SNAPSHOT) }),
    AUTH_KV: makeMockKV(),
    GITHUB_REPO: 'bbthorson/demo',
    GITHUB_REF: 'main',
    PINAKES_AUTHOR_DIDS: ALICE,
    MAX_DAILY_CLEF_CALLS: '2',
    ...overrides,
  };
}


/* ---- service auth: real keys, real signatures, DID documents served by a stubbed fetch ---- */

const ALICE = 'did:plc:aliceaaaaaaaaaaaaaaaaaaa';
const MALLORY = 'did:plc:malloryaaaaaaaaaaaaaaaaa';
const AUD = 'did:web:pinakes.example';
const NOW = () => Math.floor(Date.now() / 1000);

type Keypair = { did(): string; sign(msg: Uint8Array): Promise<Uint8Array>; jwtAlg: string };
const keys = new Map<string, Keypair>();
let fetchCalls: string[] = [];
let fetchOverride: ((url: string) => Response | Promise<Response>) | null = null;
const realFetch = globalThis.fetch;

function b64url(bytes: Uint8Array | string): string {
  const raw = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes;
  return Buffer.from(raw).toString('base64url');
}

function didDoc(did: string, kp: Keypair) {
  return {
    id: did,
    verificationMethod: [
      { id: `${did}#atproto`, type: 'Multikey', controller: did, publicKeyMultibase: kp.did().slice('did:key:'.length) },
    ],
  };
}

/** Signs the way a PDS's getServiceAuth does. `signer` defaults to the DID's own key. */
async function mint(
  claims: Record<string, unknown>,
  opts: { signer?: Keypair; alg?: string } = {}
): Promise<string> {
  const iss = String(claims.iss ?? ALICE);
  const kp = opts.signer ?? keys.get(iss)!;
  const header = b64url(JSON.stringify({ alg: opts.alg ?? kp.jwtAlg, typ: 'JWT' }));
  const payload = b64url(
    JSON.stringify({ iss, aud: AUD, lxm: LXM.scene, iat: NOW(), exp: NOW() + 60, ...claims })
  );
  const sig = await kp.sign(new TextEncoder().encode(`${header}.${payload}`));
  return `${header}.${payload}.${b64url(sig)}`;
}

beforeEach(async () => {
  resetDidKeyCache();
  fetchCalls = [];
  fetchOverride = null;
  keys.set(ALICE, await P256Keypair.create());
  keys.set(MALLORY, await Secp256k1Keypair.create());
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    fetchCalls.push(url);
    if (fetchOverride) return fetchOverride(url);
    const did = decodeURIComponent(url.replace('https://plc.directory/', ''));
    const kp = keys.get(did);
    return kp ? Response.json(didDoc(did, kp)) : new Response('not found', { status: 404 });
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

function call(path: '/mcp/scene' | '/mcp/author', token: string | null, body: unknown = { jsonrpc: '2.0', id: 1, method: 'tools/list' }) {
  return new Request(`https://pinakes.example${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
}

describe('service auth on the MCP endpoints', () => {
  test('no credential is a 401 that asks for a bearer token', async () => {
    const res = await worker.fetch(call('/mcp/scene', null), makeEnv());
    assert.equal(res.status, 401);
    assert.equal(res.headers.get('WWW-Authenticate'), 'Bearer');
  });

  test('a token from an allowed DID opens the endpoint it was minted for', async () => {
    const res = await worker.fetch(call('/mcp/scene', await mint({})), makeEnv());
    assert.equal(res.status, 200);
    assert.deepEqual(fetchCalls, [`https://plc.directory/${ALICE}`]);
  });

  test('a Scene token does not open Author Mode', async () => {
    const res = await worker.fetch(call('/mcp/author', await mint({ lxm: LXM.scene })), makeEnv());
    assert.equal(res.status, 401);
  });

  test('a token with no lxm is refused', async () => {
    const res = await worker.fetch(call('/mcp/scene', await mint({ lxm: undefined })), makeEnv());
    assert.equal(res.status, 401);
  });

  test('a token for another service is refused', async () => {
    const res = await worker.fetch(call('/mcp/scene', await mint({ aud: 'did:web:elsewhere.example' })), makeEnv());
    assert.equal(res.status, 401);
  });

  test('PINAKES_SERVICE_DID sets the audience', async () => {
    const env = makeEnv({ PINAKES_SERVICE_DID: 'did:web:pinakes.supperclubsecrets.com' });
    assert.equal((await worker.fetch(call('/mcp/scene', await mint({})), env)).status, 401);
    const ok = await mint({ aud: 'did:web:pinakes.supperclubsecrets.com' });
    assert.equal((await worker.fetch(call('/mcp/scene', ok), env)).status, 200);
  });

  test('a token signed by any key but the DID’s own is refused', async () => {
    const res = await worker.fetch(call('/mcp/scene', await mint({}, { signer: keys.get(MALLORY)! })), makeEnv());
    assert.equal(res.status, 401);
  });

  test('a verified DID not on the allowlist is a 403', async () => {
    const res = await worker.fetch(call('/mcp/scene', await mint({ iss: MALLORY })), makeEnv());
    assert.equal(res.status, 403);
  });

  test('empty allowlists refuse everyone', async () => {
    const res = await worker.fetch(call('/mcp/scene', await mint({})), makeEnv({ PINAKES_AUTHOR_DIDS: '' }));
    assert.equal(res.status, 403);
  });

  test('a Scene DID can call Scene Mode but never Author Mode, even with an Author token', async () => {
    const env = makeEnv({ PINAKES_AUTHOR_DIDS: '', PINAKES_SCENE_DIDS: ALICE });
    assert.equal((await worker.fetch(call('/mcp/scene', await mint({})), env)).status, 200);
    const res = await worker.fetch(call('/mcp/author', await mint({ lxm: LXM.author })), env);
    assert.equal(res.status, 403);
  });

  test('an Author DID can call both endpoints', async () => {
    const env = makeEnv();
    assert.equal((await worker.fetch(call('/mcp/scene', await mint({})), env)).status, 200);
    assert.equal((await worker.fetch(call('/mcp/author', await mint({ lxm: LXM.author })), env)).status, 200);
  });

  test('the old single allowlist refuses every call rather than guess which endpoint it meant', async () => {
    const env = makeEnv({ PINAKES_ALLOWED_DIDS: ALICE });
    for (const [path, lxm] of [['/mcp/scene', LXM.scene], ['/mcp/author', LXM.author]] as const) {
      const res = await worker.fetch(call(path, await mint({ lxm })), env);
      assert.equal(res.status, 500);
      assert.equal(((await res.json()) as { error: string }).error, 'server_misconfigured');
    }
  });

  test('expired, over-long and future-dated tokens are refused', async () => {
    const env = makeEnv();
    for (const claims of [
      { iat: NOW() - 200, exp: NOW() - 100 },
      { iat: NOW(), exp: NOW() + 3600 },
      { iat: undefined, exp: NOW() + 3600 },
      { iat: NOW() + 600, exp: NOW() + 660 },
    ]) {
      assert.equal((await worker.fetch(call('/mcp/scene', await mint(claims)), env)).status, 401, JSON.stringify(claims));
    }
  });

  test('alg none and HS256 are refused before any key is looked up', async () => {
    for (const alg of ['none', 'HS256']) {
      const res = await worker.fetch(call('/mcp/scene', await mint({}, { alg })), makeEnv());
      assert.equal(res.status, 401);
    }
    assert.deepEqual(fetchCalls, []);
  });
});

describe('verifyServiceAuth: resolving the caller’s key', () => {
  const opts = { expectedAudience: AUD, expectedLxm: LXM.scene };

  test('a DID document for another DID is not this one’s', async () => {
    fetchOverride = () => Response.json(didDoc(MALLORY, keys.get(ALICE)!));
    assert.deepEqual(await verifyServiceAuth(await mint({}), opts), { ok: false, reason: 'did-resolution-failed' });
  });

  test('a redirecting DID host is refused', async () => {
    fetchOverride = () => new Response(null, { status: 302, headers: { Location: 'https://evil.example/' } });
    assert.deepEqual(await verifyServiceAuth(await mint({}), opts), { ok: false, reason: 'did-resolution-failed' });
  });

  test('a did:web on a private or local host is never fetched', async () => {
    for (const host of ['localhost', '127.0.0.1', '10.1.2.3', '169.254.169.254', 'printer.local']) {
      const did = `did:web:${host}`;
      keys.set(did, keys.get(ALICE)!);
      const res = await verifyServiceAuth(await mint({ iss: did }), opts);
      assert.deepEqual(res, { ok: false, reason: 'did-resolution-failed' }, host);
    }
    assert.deepEqual(fetchCalls, []);
  });

  test('a did:web with a path is refused', async () => {
    const did = 'did:web:example.com:users:alice';
    keys.set(did, keys.get(ALICE)!);
    assert.deepEqual(await verifyServiceAuth(await mint({ iss: did }), opts), { ok: false, reason: 'did-resolution-failed' });
  });

  test('a document with no #atproto key is refused', async () => {
    fetchOverride = () => Response.json({ id: ALICE, verificationMethod: [] });
    assert.deepEqual(await verifyServiceAuth(await mint({}), opts), { ok: false, reason: 'no-atproto-key' });
  });

  test('a key resolved earlier is served while the DID host is down, for a day', async () => {
    const token = await mint({ exp: NOW() + 60 });
    assert.equal((await verifyServiceAuth(token, opts)).ok, true);
    fetchOverride = () => {
      throw new Error('down');
    };
    const later = NOW() + 2 * 3600;
    const fresh = await mint({ iat: later, exp: later + 60 });
    assert.equal((await verifyServiceAuth(fresh, { ...opts, nowSec: later })).ok, true);
    const muchLater = NOW() + 25 * 3600;
    resetDidKeyCache();
    const stale = await mint({ iat: muchLater, exp: muchLater + 60 });
    assert.deepEqual(await verifyServiceAuth(stale, { ...opts, nowSec: muchLater }), {
      ok: false,
      reason: 'did-resolution-failed',
    });
  });
});

describe('Pinakes Cloudflare Worker MCP', () => {
  test('/mcp/scene enforces firewall and /mcp/author exposes full suite + Workers AI Clef + daily quota', async () => {
    const env = makeEnv({ MAX_DAILY_CLEF_CALLS: '1' });
    const sceneToken = await mint({ lxm: LXM.scene });
    const authorToken = await mint({ lxm: LXM.author });

    const sceneList = await worker.fetch(
      new Request('https://pinakes.example/mcp/scene', {
        method: 'POST',
        headers: { Authorization: `Bearer ${sceneToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      }),
      env
    );
    assert.equal(sceneList.status, 200);
    const sceneJson: any = await sceneList.json();
    assert.deepEqual(
      sceneJson.result.tools.map((t: any) => t.name),
      ['pinakes_context', 'pinakes_brief', 'pinakes_sample', 'pinakes_compose', 'pinakes_reply']
    );

    // First prepass succeeds (consumes 1 of 1 daily Clef call)
    const pre1 = await worker.fetch(
      new Request('https://pinakes.example/mcp/author', {
        method: 'POST',
        headers: { Authorization: `Bearer ${authorToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: { name: 'pinakes_review_prepass', arguments: { story: '01_book', chapter: 1 } },
        }),
      }),
      env
    );
    assert.equal(pre1.status, 200);
    const pre1Json: any = await pre1.json();
    assert.notEqual(pre1Json.result.isError, true);

    // Second prepass hits daily Clef quota guard
    const pre2 = await worker.fetch(
      new Request('https://pinakes.example/mcp/author', {
        method: 'POST',
        headers: { Authorization: `Bearer ${authorToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 3,
          method: 'tools/call',
          params: { name: 'pinakes_review_prepass', arguments: { story: '01_book', chapter: 1 } },
        }),
      }),
      env
    );
    const pre2Json: any = await pre2.json();
    assert.equal(pre2Json.result.isError, true);
    assert.match(pre2Json.result.content[0].text, /Daily Workers AI Clef quota reached/);
  });
});

/* ---- pinakes_reply: the caller's key, per request ---- */

const READER_KEY = 'sk-ant-reader-key-SENTINEL';
const SAY = 'Braised short ribs, if the oven behaves.';

/** Serves DID documents as beforeEach does, and answers the Anthropic API as the move writer. */
function withAnthropic(seen: { keys: (string | null)[] }) {
  fetchOverride = async (url) => {
    if (url.startsWith('https://api.anthropic.com/')) {
      return Response.json({
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        model: 'claude-opus-5-5',
        stop_reason: 'end_turn',
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              moves: (['A', 'B', 'C'] as const).map((id) => ({
                id,
                tactic: 'Deflect warmly.',
                notice: 'NOTICE_SENTINEL',
                say: SAY,
                holdBack: 'HOLDBACK_SENTINEL',
                physicalTell: 'TELL_SENTINEL',
              })),
            }),
          },
        ],
        usage: { input_tokens: 900, output_tokens: 200 },
      });
    }
    const did = decodeURIComponent(url.replace('https://plc.directory/', ''));
    const kp = keys.get(did);
    return kp ? Response.json(didDoc(did, kp)) : new Response('not found', { status: 404 });
  };
  // The SDK reads the key off the request it builds; record it per call.
  const inner = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith('https://api.anthropic.com/')) {
      // SDK versions differ on where the key goes: x-api-key, or a bearer token.
      const h = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
      seen.keys.push(h.get('x-api-key') ?? h.get('authorization')?.replace(/^Bearer /, '') ?? null);
    }
    return inner(input, init);
  }) as typeof fetch;
}

function replyCall(token: string, opts: { key?: string; uri?: string; id?: number } = {}) {
  return new Request('https://pinakes.example/mcp/scene', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(opts.key ? { 'X-Anthropic-Key': opts.key } : {}),
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: opts.id ?? 1,
      method: 'tools/call',
      params: {
        name: 'pinakes_reply',
        arguments: {
          character: 'Emma',
          story: '01_book',
          asOf: '2026-10-01',
          chapter: 2,
          inbound: { text: 'What are you cooking tonight?', author: '@reader.example', uri: opts.uri ?? 'at://did:plc:reader/app.bsky.feed.post/1' },
        },
      },
    }),
  });
}

describe('pinakes_reply on the worker', () => {
  test('writes with the key from X-Anthropic-Key, returns only the line, and stores the key nowhere', async () => {
    const kv = makeMockKV();
    const puts: string[] = [];
    const put = kv.put.bind(kv);
    kv.put = (async (k: string, v: string, o?: unknown) => {
      puts.push(k, v);
      return put(k, v, o as any);
    }) as KVNamespace['put'];
    const env = makeEnv({ AUTH_KV: kv, MAX_DAILY_CLEF_CALLS: '10' });
    const seen = { keys: [] as (string | null)[] };
    withAnthropic(seen);

    const res: any = await (await worker.fetch(replyCall(await mint({ lxm: LXM.scene }), { key: READER_KEY }), env)).json();
    assert.notEqual(res.result.isError, true, res.result.content[0].text);
    const out = JSON.parse(res.result.content[0].text);
    assert.equal(out.status, 'reply');
    assert.equal(out.text, SAY);
    assert.doesNotMatch(res.result.content[0].text, /SENTINEL/);
    assert.deepEqual(seen.keys, [READER_KEY]);
    assert.ok(!puts.some((x) => x.includes(READER_KEY)), 'the key reached KV');
  });

  test('without the header the call fails and nothing is sent to Anthropic', async () => {
    const env = makeEnv({ MAX_DAILY_CLEF_CALLS: '10' });
    const seen = { keys: [] as (string | null)[] };
    withAnthropic(seen);
    const res: any = await (await worker.fetch(replyCall(await mint({ lxm: LXM.scene })), env)).json();
    assert.equal(res.result.isError, true);
    assert.match(res.result.content[0].text, /X-Anthropic-Key/);
    assert.equal(seen.keys.length, 0);
  });

  test('a retried delivery returns the cached reply without a second writer call; an error is not cached', async () => {
    const env = makeEnv({ MAX_DAILY_CLEF_CALLS: '10' });
    const seen = { keys: [] as (string | null)[] };
    withAnthropic(seen);
    const token = await mint({ lxm: LXM.scene });

    const keyless: any = await (await worker.fetch(replyCall(token), env)).json();
    assert.equal(keyless.result.isError, true);

    const first: any = await (await worker.fetch(replyCall(token, { key: READER_KEY, id: 7 }), env)).json();
    const again: any = await (await worker.fetch(replyCall(token, { key: READER_KEY, id: 8 }), env)).json();
    assert.equal(JSON.parse(first.result.content[0].text).status, 'reply');
    assert.deepEqual(again.result, first.result);
    assert.equal(again.id, 8);
    assert.equal(seen.keys.length, 1);

    await worker.fetch(replyCall(token, { key: READER_KEY, uri: 'at://did:plc:reader/app.bsky.feed.post/2' }), env);
    assert.equal(seen.keys.length, 2);
  });

  test('MAX_DAILY_CLEF_CALLS_PER_DID caps one caller under the global budget', async () => {
    const env = makeEnv({ MAX_DAILY_CLEF_CALLS: '10', MAX_DAILY_CLEF_CALLS_PER_DID: '1' });
    withAnthropic({ keys: [] });
    const token = await mint({ lxm: LXM.scene });
    const ok: any = await (await worker.fetch(replyCall(token, { key: READER_KEY }), env)).json();
    assert.notEqual(ok.result.isError, true, ok.result.content[0].text);
    const capped: any = await (
      await worker.fetch(replyCall(token, { key: READER_KEY, uri: 'at://did:plc:reader/app.bsky.feed.post/9' }), env)
    ).json();
    assert.equal(capped.result.isError, true);
    assert.match(capped.result.content[0].text, new RegExp(`Clef quota for ${ALICE} reached \\(1/1`));
  });
});
