/**
 * Authentication for the hosted Pinakes Worker.
 *
 * One way in: an AT Protocol service-auth JWT (service-auth.ts) from a DID on
 * `PINAKES_ALLOWED_DIDS`, for this deployment (`aud`) and this endpoint
 * (`lxm`). The callers are agents and services (a coding agent through
 * scripts/service-auth-header.mjs, later a bot), never a browser, so there is
 * no OAuth flow and no static token. Fails closed: no allowlist, no audience,
 * or an unresolvable key is a refusal.
 *
 * Also verifies GitHub webhook HMAC-SHA256 signatures.
 */
import { LXM, verifyServiceAuth } from './service-auth.ts';
import type { AuthSession, Env } from './types.ts';
import type { McpMode } from '@bbthorson/pinakes';

function toHex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Constant-time string equality using SHA-256 digests. */
export async function timingSafeEqual(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ]);
  const ua = new Uint8Array(ha);
  const ub = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < ua.length; i++) diff |= ua[i] ^ ub[i];
  return diff === 0 && a.length === b.length;
}

/** `PINAKES_ALLOWED_DIDS`: comma-separated DIDs that may call. Empty refuses all. */
export function allowedDids(env: Env): Set<string> {
  return new Set(
    (env.PINAKES_ALLOWED_DIDS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
}

/**
 * This deployment's DID, the only `aud` a token may carry: `PINAKES_SERVICE_DID`,
 * or `did:web:` of the host the request came to. A caller derives it the same
 * way (service-auth-header.mjs), so the two agree without either being told.
 */
export function serviceDid(request: Request, env: Env): string {
  return env.PINAKES_SERVICE_DID?.trim() || `did:web:${new URL(request.url).hostname}`;
}

export type AuthOutcome =
  | { ok: true; session: AuthSession }
  | { ok: false; status: 401 | 403; error: string };

/** Authenticates a request to an MCP endpoint. */
export async function authenticateRequest(request: Request, env: Env, mode: McpMode): Promise<AuthOutcome> {
  const m = (request.headers.get('Authorization') ?? '').match(/^Bearer\s+(\S+)\s*$/i);
  if (!m) return { ok: false, status: 401, error: 'authentication_required' };

  const result = await verifyServiceAuth(m[1], {
    expectedAudience: serviceDid(request, env),
    expectedLxm: LXM[mode],
    kv: env.AUTH_KV,
  });
  if (!result.ok) {
    // The caller gets one answer; the reason is for whoever reads the logs.
    console.warn('[auth] rejected service-auth JWT:', result.reason);
    return { ok: false, status: 401, error: 'invalid_token' };
  }
  // Checked after the signature, so the DID is the caller's, not a claim.
  if (!allowedDids(env).has(result.iss)) {
    return { ok: false, status: 403, error: 'did_not_allowed' };
  }
  return { ok: true, session: { subject: result.iss } };
}

export function authErrorResponse(outcome: { status: 401 | 403; error: string }): Response {
  return new Response(JSON.stringify({ error: outcome.error }), {
    status: outcome.status,
    headers: {
      'Content-Type': 'application/json',
      ...(outcome.status === 401 ? { 'WWW-Authenticate': 'Bearer' } : {}),
    },
  });
}

/** Verifies GitHub `X-Hub-Signature-256` webhook header. */
export async function verifyGithubWebhook(
  bodyText: string,
  signatureHeader: string | null,
  secret: string | undefined
): Promise<boolean> {
  if (!secret || !signatureHeader?.startsWith('sha256=')) return false;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(bodyText));
  const expected = `sha256=${toHex(sig)}`;
  return timingSafeEqual(expected, signatureHeader);
}
