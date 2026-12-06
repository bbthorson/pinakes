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
 */
import {
  PinakesMcpServer,
  openMemoryUniverse,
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
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept, Mcp-Session-Id',
};

function jsonResponse(data: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS, ...extraHeaders },
  });
}

async function handleMcpRequest(
  request: Request,
  env: Env,
  mode: McpMode,
  _session: AuthSession
): Promise<Response> {
  const url = new URL(request.url);
  const repo = url.searchParams.get('repo') ?? env.GITHUB_REPO ?? '';
  const ref = url.searchParams.get('ref') ?? env.GITHUB_REF ?? 'main';
  if (!repo) {
    return jsonResponse({ error: 'Missing GITHUB_REPO var or ?repo=owner/repo query parameter.' }, 400);
  }

  const githubToken = env.GITHUB_TOKEN;
  const maxDailyCalls = parseInt(env.MAX_DAILY_CLEF_CALLS ?? '500', 10) || 500;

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
      }),
    extraTools,
  });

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
    const results = (await Promise.all(body.map((m) => server.handleJsonRpc(m)))).filter(Boolean);
    return jsonResponse(results);
  }

  const resp = await server.handleJsonRpc(body);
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
