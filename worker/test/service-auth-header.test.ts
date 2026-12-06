/**
 * scripts/service-auth-header.mjs against a stand-in PDS: the token it prints
 * must be one the Worker accepts, and a second run must reuse it rather than
 * log in again (a PDS rate-limits logins far more tightly than tokens).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { P256Keypair } from '@atproto/crypto';
import { LXM, verifyServiceAuth } from '../src/service-auth.ts';

const SCRIPT = fileURLToPath(new URL('../scripts/service-auth-header.mjs', import.meta.url));
const DID = 'did:plc:helperaaaaaaaaaaaaaaaaaa';

function run(args: string[], env: Record<string, string>): Promise<{ code: number | null; out: string; err: string }> {
  return new Promise((resolve) => {
    // Async, not spawnSync: the stand-in PDS lives on this process's event loop.
    const child = spawn(process.execPath, [SCRIPT, ...args], { env: { PATH: process.env.PATH ?? '', ...env } });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('close', (code) => resolve({ code, out, err }));
  });
}

test('the helper prints a token the Worker accepts, and reuses it', async () => {
  const kp = await P256Keypair.create();
  const calls: string[] = [];
  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url ?? '/', 'http://x');
    calls.push(u.pathname);
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (u.pathname === '/xrpc/com.atproto.server.createSession') {
      return send(200, {
        did: DID,
        accessJwt: 'access',
        refreshJwt: 'refresh',
        didDoc: { id: DID, service: [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: origin }] },
      });
    }
    if (u.pathname === '/xrpc/com.atproto.server.getServiceAuth') {
      if (req.headers.authorization !== 'Bearer access') return send(401, { error: 'ExpiredToken' });
      const iat = Math.floor(Date.now() / 1000);
      const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
      const head = `${enc({ alg: 'ES256', typ: 'JWT' })}.${enc({
        iss: DID,
        aud: u.searchParams.get('aud'),
        lxm: u.searchParams.get('lxm'),
        iat,
        exp: Number(u.searchParams.get('exp')),
      })}`;
      const sig = Buffer.from(await kp.sign(new TextEncoder().encode(head))).toString('base64url');
      return send(200, { token: `${head}.${sig}` });
    }
    send(404, { error: 'NotFound' });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pinakes-helper-'));
  const env = { HOME: home, PINAKES_IDENTIFIER: 'me.test', PINAKES_APP_PASSWORD: 'xxxx-xxxx', PINAKES_ENTRYWAY: origin };

  try {
    const first = await run(['https://pinakes.example/mcp/author'], env);
    assert.equal(first.code, 0, first.err);
    const header = JSON.parse(first.out) as { Authorization: string };
    const token = header.Authorization.replace(/^Bearer /, '');

    const verdict = await verifyServiceAuth(token, {
      expectedAudience: 'did:web:pinakes.example',
      expectedLxm: LXM.author,
      resolveDidKey: async () => kp.did(),
    });
    assert.deepEqual(verdict.ok && verdict.iss, DID, JSON.stringify(verdict));

    const cacheFile = path.join(home, '.cache/pinakes/service-auth.json');
    assert.equal(fs.statSync(cacheFile).mode & 0o777, 0o600);

    calls.length = 0;
    const second = await run(['https://pinakes.example/mcp/author'], env);
    assert.equal(second.code, 0, second.err);
    assert.equal(second.out, first.out);
    assert.deepEqual(calls, [], 'a cached token went back to the PDS');

    // Another endpoint is another lxm: a fresh token, but no fresh login.
    const scene = await run(['https://pinakes.example/mcp/scene'], env);
    assert.equal(scene.code, 0, scene.err);
    assert.deepEqual(calls, ['/xrpc/com.atproto.server.getServiceAuth']);
  } finally {
    server.close();
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('the helper refuses a URL that is neither endpoint, and missing credentials', async () => {
  const bad = await run(['https://pinakes.example/health'], { PINAKES_IDENTIFIER: 'a', PINAKES_APP_PASSWORD: 'b' });
  assert.equal(bad.code, 1);
  assert.equal(bad.out, '');
  const none = await run(['https://pinakes.example/mcp/scene'], {});
  assert.equal(none.code, 1);
  assert.match(none.err, /PINAKES_IDENTIFIER/);
});
