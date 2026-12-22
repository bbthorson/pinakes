/**
 * Hosted Cloudflare Worker MCP server for Pinakes.
 *
 * Endpoints:
 * - `POST /mcp/scene`   — Firewalled Scene-Mode MCP (context/brief/sample/compose only)
 * - `POST /mcp/author`  — Full Author-Mode MCP (+ lint, prose-check, 6-lens review, sync)
 * - `POST /webhook/github`  — HMAC-SHA256 verified push webhook -> refreshes R2 snapshot
 * - `GET  /health`
 *
 * Both MCP endpoints take an AT Protocol service-auth JWT from an allowed DID
 * (auth.ts). There is no OAuth: the callers are agents and services, not a
 * browser.
 *
 * `pinakes_reply` (both endpoints) writes with the caller's own Anthropic key,
 * sent per request in `X-Anthropic-Key`. It is used for that request only:
 * never stored, logged or echoed. Without it the tool's call fails; nothing
 * falls back to a key of the operator's.
 */
import {
  PinakesMcpServer,
  openMemoryUniverse,
  writerClientForKey,
  type JsonRpcRequest,
  type McpExtraTool,
  type McpMode,
} from '@bbthorson/pinakes';
import { authErrorResponse, authenticateRequest, verifyGithubWebhook } from './auth.ts';
import { loadOrSyncSnapshot, syncRepoSnapshotToR2 } from './github-sync.ts';
import { WorkersAiClefScorer } from './workers-ai-scorer.ts';
import type { AuthSession, Env } from './types.ts';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept, Mcp-Session-Id, X-Anthropic-Key',
};

function jsonResponse(data: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS, ...extraHeaders },
  });
}

const REPLY_KEY_HEADER = 'X-Anthropic-Key';
const REPLY_CACHE_TTL = 60 * 60 * 24;

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * The KV key a `pinakes_reply` call's result is cached under, or null when
 * it shouldn't be cached. A bot's webhook or firehose consumer retries; the
 * draw is seeded from the message URI, but the writer is not deterministic, so
 * only a cache keeps a retry from posting a second, different reply. Keyed by
 * caller, universe and every argument, so a changed horizon is a new reply.
 * A call without `inbound.uri` names no message and is never cached.
 */
async function replyCacheKey(msg: JsonRpcRequest, did: string, repo: string, ref: string): Promise<string | null> {
  if (msg.method !== 'tools/call') return null;
  const params = msg.params as { name?: unknown; arguments?: any } | undefined;
  if (params?.name !== 'pinakes_reply') return null;
  const uri = params.arguments?.inbound?.uri;
  if (typeof uri !== 'string' || !uri.trim()) return null;
  return `reply:${did}:${await sha256Hex(JSON.stringify([repo, ref, params.arguments]))}`;
}

async function handleMcpRequest(
  request: Request,
  env: Env,
  mode: McpMode,
  session: AuthSession
): Promise<Response> {
  const url = new URL(request.url);
  const repo = url.searchParams.get('repo') ?? env.GITHUB_REPO ?? '';
  const ref = url.searchParams.get('ref') ?? env.GITHUB_REF ?? 'main';
  if (!repo) {
    return jsonResponse({ error: 'Missing GITHUB_REPO var or ?repo=owner/repo query parameter.' }, 400);
  }

  const githubToken = env.GITHUB_TOKEN;
  const maxDailyCalls = parseInt(env.MAX_DAILY_CLEF_CALLS ?? '500', 10) || 500;
  const maxDailyCallsPerDid = parseInt(env.MAX_DAILY_CLEF_CALLS_PER_DID ?? '0', 10) || 0;
  // Read once; it goes nowhere but the Anthropic client below.
  const replyKey = request.headers.get(REPLY_KEY_HEADER) ?? '';

  const extraTools: McpExtraTool[] =
    mode === 'author'
      ? [
          {
            definition: {
              name: 'pinakes_sync',
              description: 'Force-refresh the R2 universe snapshot from GitHub for the configured repo and ref.',
              inputSchema: {
                type: 'object',
                properties: {
                  repo: { type: 'string', description: 'Optional owner/repo override' },
                  ref: { type: 'string', description: 'Optional branch/tag/SHA override' },
                },
              },
            },
            handler: async (args) => {
              const snap = await syncRepoSnapshotToR2({
                r2: env.SNAPSHOTS,
                repo: args.repo ? String(args.repo) : repo,
                ref: args.ref ? String(args.ref) : ref,
                githubToken,
              });
              return {
                content: [
                  {
                    type: 'text',
                    text: JSON.stringify(
                      {
                        repo: snap.repo,
                        ref: snap.ref,
                        sha: snap.sha,
                        syncedAt: snap.syncedAt,
                        fileCount: Object.keys(snap.files).length,
                      },
                      null,
                      2
                    ),
                  },
                ],
              };
            },
          },
        ]
      : [];

  const server = new PinakesMcpServer({
    mode,
    getUniverse: async () => {
      const snap = await loadOrSyncSnapshot({ r2: env.SNAPSHOTS, repo, ref, githubToken });
      return openMemoryUniverse(snap.files);
    },
    getScorer: (tier) =>
      new WorkersAiClefScorer({
        ai: env.AI,
        model: tier === 'flash' ? '@cf/cloudflare/clef-flash' : '@cf/cloudflare/clef',
        kv: env.AUTH_KV,
        maxDailyCalls,
        subject: session.subject,
        maxDailyCallsPerDid,
      }),
    getReplyWriterClient: () => {
      if (!replyKey.trim()) {
        throw new Error(`pinakes_reply writes with your own Anthropic key: send it in the ${REPLY_KEY_HEADER} header.`);
      }
      return writerClientForKey(replyKey);
    },
    extraTools,
  });

  const handle = async (msg: JsonRpcRequest) => {
    const cacheKey = await replyCacheKey(msg, session.subject, repo, ref);
    if (cacheKey) {
      const hit = await env.AUTH_KV.get(cacheKey);
      if (hit) return { jsonrpc: '2.0' as const, id: msg.id ?? null, result: JSON.parse(hit) };
    }
    const resp = await server.handleJsonRpc(msg);
    // Cache answers (a reply or silence), never errors: a missing key or a
    // spent quota must not stick for a day.
    const result = (resp as { result?: { isError?: boolean } } | null)?.result;
    if (cacheKey && result && !result.isError) {
      await env.AUTH_KV.put(cacheKey, JSON.stringify(result), { expirationTtl: REPLY_CACHE_TTL });
    }
    return resp;
  };

  let body: JsonRpcRequest | JsonRpcRequest[];
  try {
    body = (await request.json()) as JsonRpcRequest | JsonRpcRequest[];
  } catch {
    return jsonResponse(
      { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error: invalid JSON' } },
      400
    );
  }

  if (Array.isArray(body)) {
    const results = (await Promise.all(body.map(handle))).filter(Boolean);
    return jsonResponse(results);
  }

  const resp = await handle(body);
  if (resp === null) return new Response(null, { status: 202, headers: CORS_HEADERS });
  return jsonResponse(resp);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const { pathname } = url;

    if (pathname === '/health' && request.method === 'GET') {
      return jsonResponse({ ok: true, service: 'pinakes-mcp' });
    }

    // GitHub push webhook -> refreshes R2 cache automatically
    if (pathname === '/webhook/github' && request.method === 'POST') {
      const raw = await request.text();
      const valid = await verifyGithubWebhook(
        raw,
        request.headers.get('X-Hub-Signature-256'),
        env.GITHUB_WEBHOOK_SECRET
      );
      if (!valid) return jsonResponse({ error: 'invalid_signature' }, 401);

      const payload = JSON.parse(raw) as { repository?: { full_name?: string }; ref?: string };
      const repo = payload.repository?.full_name ?? env.GITHUB_REPO;
      const ref = payload.ref?.replace(/^refs\/heads\//, '') ?? env.GITHUB_REF ?? 'main';
      if (!repo) return jsonResponse({ error: 'missing_repo' }, 400);

      const snap = await syncRepoSnapshotToR2({
        r2: env.SNAPSHOTS,
        repo,
        ref,
        githubToken: env.GITHUB_TOKEN,
      });
      return jsonResponse({ ok: true, repo: snap.repo, ref: snap.ref, sha: snap.sha });
    }

    // Protected MCP endpoints
    if ((pathname === '/mcp/scene' || pathname === '/mcp/author') && request.method === 'POST') {
      const mode: McpMode = pathname === '/mcp/scene' ? 'scene' : 'author';
      const auth = await authenticateRequest(request, env, mode);
      if (!auth.ok) return authErrorResponse(auth);
      return handleMcpRequest(request, env, mode, auth.session);
    }

    return jsonResponse({ error: 'not_found' }, 404);
  },
};
