/**
 * AT Protocol inter-service auth for the hosted Pinakes Worker: the caller is a
 * DID, and proves it with a short-lived JWT signed by the `#atproto` key in its
 * DID document (https://atproto.com/specs/xrpc#inter-service-authentication).
 *
 * Ported from antiphony (apps/core-api/src/lib/atproto-service-auth.ts), whose
 * callers are services too. The order of operations is the same and matters:
 *
 *   structure -> claims shape (`iss` a DID) -> key resolution -> SIGNATURE ->
 *   audience, `lxm`, expiry, lifetime
 *
 * Nothing in the token is trusted before the signature verifies against the
 * issuer's own key, so a forged `aud` or `exp` can't steer anything.
 *
 * A caller doesn't need keys of its own. An atproto account's PDS holds its
 * `#atproto` key and signs these on request (`com.atproto.server.getServiceAuth`
 * with `aud` and `lxm`), which is how worker/scripts/service-auth-header.mjs gets
 * one for a coding agent, and how a bot would.
 */
import { verifySignature } from '@atproto/crypto';
import { isValidDid } from '@atproto/syntax';

/**
 * What each token is good for: the `lxm` a caller asks its PDS for. One per
 * endpoint, so a token minted for Scene Mode can't open the Author tools. These
 * name endpoints, not XRPC methods (the Worker speaks MCP, not XRPC), but a PDS
 * only signs an `lxm`, and it must be NSID-shaped.
 */
export const LXM = {
  scene: 'io.github.bbthorson.pinakes.mcp.scene',
  author: 'io.github.bbthorson.pinakes.mcp.author',
} as const;

const DOC_TIMEOUT_MS = 5_000;
const CLOCK_SKEW_SEC = 30;
/** A PDS will sign for up to an hour; a token here is good for ten minutes at
 *  most, so one captured from a log is soon worthless. */
export const MAX_LIFETIME_SEC = 600;
const ALLOWED_ALGS = new Set(['ES256', 'ES256K']);

const KEY_FRESH_MS = 60 * 60 * 1000;
/** A key last resolved within a day is still served while the DID host is
 *  down. That is the window in which a rotated-out key keeps working. */
const KEY_STALE_TOLERANCE_MS = 24 * 60 * 60 * 1000;
const KEY_RETRY_BACKOFF_MS = 60 * 1000;

export type ServiceAuthFailure =
  | 'malformed-token'
  | 'unsupported-alg'
  | 'malformed-claims'
  | 'audience-unconfigured'
  | 'did-resolution-failed'
  | 'no-atproto-key'
  | 'bad-signature'
  | 'audience-mismatch'
  | 'lxm-mismatch'
  | 'expired'
  | 'not-yet-valid'
  | 'lifetime-too-long';

export interface ServiceAuthClaims {
  iss: string;
  aud: string;
  exp: number;
  iat?: number;
  lxm?: string;
}

export type ServiceAuthResult =
  | { ok: true; iss: string; claims: ServiceAuthClaims }
  | { ok: false; reason: ServiceAuthFailure };

export interface VerifyServiceAuthOptions {
  /** This deployment's own DID, the only `aud` accepted. */
  expectedAudience: string | undefined;
  /** The method the request is for. Required: a token with no `lxm`, or
   *  another endpoint's, is refused. */
  expectedLxm: string;
  /** Shared cache of resolved keys across isolates. */
  kv?: KVNamespace;
  nowSec?: number;
  /** Override DID -> `did:key:` resolution (tests). */
  resolveDidKey?: (iss: string) => Promise<string | null>;
  fetchImpl?: typeof fetch;
}

interface CachedDidKey {
  didKey: string;
  resolvedAt: number;
  retryNotBefore?: number;
}

const didKeyCache = new Map<string, CachedDidKey>();

/** Test hook. */
export function resetDidKeyCache(): void {
  didKeyCache.clear();
}

function decodeBase64Url(segment: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(segment)) return null;
  try {
    const std = segment.replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(std + '='.repeat((4 - (std.length % 4)) % 4));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

function parseJsonObject(bytes: Uint8Array): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** The `iss` is the caller's to choose, and a did:web names a host to fetch:
 *  never one inside the network. */
function isDisallowedDidHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) {
    return true;
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) {
    const [a, b] = h.split('.').map(Number);
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return true;
    }
  }
  if (h.includes(':')) {
    if (h === '::1' || h === '::' || h.startsWith('fe80:') || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('::ffff:')) {
      return true;
    }
  }
  return false;
}

/** Where a DID's document lives. did:web paths and ports are refused. */
export function didDocumentUrl(did: string): string | null {
  if (did.startsWith('did:plc:')) return `https://plc.directory/${did}`;
  if (did.startsWith('did:web:')) {
    const host = did.slice('did:web:'.length);
    // A path-bearing did:web (`did:web:host:path`) or an encoded port is
    // legal, but nothing here needs one, and each widens what `iss` can point at.
    if (!host || host.includes(':') || host.includes('%')) return null;
    return `https://${host}/.well-known/did.json`;
  }
  return null;
}

/**
 * HTTPS only, no redirects, bounded in time. Redirects are refused by hand
 * (`redirect: 'manual'` and a status check) because workerd does not implement
 * `redirect: 'error'`: it throws before any request is sent. Node accepts it,
 * which in antiphony let the tests pass while every production lookup failed.
 */
async function guardedFetch(fetchImpl: typeof fetch, url: string): Promise<Response> {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:') throw new Error(`refused non-HTTPS DID document fetch: ${parsed.protocol}`);
  if (isDisallowedDidHost(parsed.hostname)) throw new Error(`refused DID document fetch to ${parsed.hostname}`);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DOC_TIMEOUT_MS);
  try {
    const res = await fetchImpl(url, {
      headers: { accept: 'application/did+ld+json,application/json' },
      redirect: 'manual',
      signal: controller.signal,
    });
    if ((res.status >= 300 && res.status < 400) || (res.type as string) === 'opaqueredirect') {
      throw new Error(`refused DID document redirect (${res.status}) from ${parsed.hostname}`);
    }
    return res;
  } finally {
    clearTimeout(timer);
  }
}

/** The issuer's `#atproto` key as a `did:key:`, or null if its document has none. */
async function fetchDidKey(iss: string, fetchImpl: typeof fetch): Promise<string | null> {
  const url = didDocumentUrl(iss);
  if (!url) throw new Error(`unsupported DID: ${iss}`);
  const res = await guardedFetch(fetchImpl, url);
  if (!res.ok) throw new Error(`DID document fetch returned HTTP ${res.status} for ${iss}`);
  const doc = (await res.json()) as {
    id?: unknown;
    verificationMethod?: Array<{ id?: unknown; publicKeyMultibase?: unknown }>;
  };
  // A document for some other DID is not this one's, whatever it says.
  if (!doc || typeof doc !== 'object' || doc.id !== iss) throw new Error(`DID document id mismatch for ${iss}`);
  for (const vm of Array.isArray(doc.verificationMethod) ? doc.verificationMethod : []) {
    if (!vm || typeof vm.id !== 'string') continue;
    if (vm.id !== '#atproto' && vm.id !== `${iss}#atproto`) continue;
    if (typeof vm.publicKeyMultibase === 'string' && vm.publicKeyMultibase.startsWith('z')) {
      return `did:key:${vm.publicKeyMultibase}`;
    }
  }
  return null;
}

async function readKv(kv: KVNamespace, did: string): Promise<CachedDidKey | null> {
  try {
    const raw = (await kv.get(`didkey:${did}`, 'json')) as CachedDidKey | null;
    return raw && typeof raw.didKey === 'string' && typeof raw.resolvedAt === 'number' ? raw : null;
  } catch (err) {
    console.warn('[service-auth] DID key cache read failed', did, err);
    return null;
  }
}

async function writeKv(kv: KVNamespace, did: string, entry: CachedDidKey): Promise<void> {
  try {
    await kv.put(`didkey:${did}`, JSON.stringify(entry), {
      expirationTtl: Math.floor(KEY_STALE_TOLERANCE_MS / 1000),
    });
  } catch (err) {
    console.warn('[service-auth] DID key cache write failed', did, err);
  }
}

async function resolveDidKeyCached(
  iss: string,
  opts: { kv?: KVNamespace; fetchImpl: typeof fetch; nowMs: number }
): Promise<{ ok: true; didKey: string | null } | { ok: false }> {
  const local = didKeyCache.get(iss);
  if (local && opts.nowMs - local.resolvedAt < KEY_FRESH_MS) return { ok: true, didKey: local.didKey };
  if (local?.retryNotBefore !== undefined && opts.nowMs < local.retryNotBefore) {
    return { ok: true, didKey: local.didKey };
  }
  if (!local && opts.kv) {
    const kvEntry = await readKv(opts.kv, iss);
    if (kvEntry && opts.nowMs - kvEntry.resolvedAt < KEY_FRESH_MS) {
      didKeyCache.set(iss, kvEntry);
      return { ok: true, didKey: kvEntry.didKey };
    }
  }
  try {
    const didKey = await fetchDidKey(iss, opts.fetchImpl);
    if (didKey) {
      const entry: CachedDidKey = { didKey, resolvedAt: opts.nowMs };
      didKeyCache.set(iss, entry);
      if (opts.kv) await writeKv(opts.kv, iss, entry);
    }
    return { ok: true, didKey };
  } catch (err) {
    // The verdict says only `did-resolution-failed`; this is the one place the
    // cause is visible, so a runtime refusing the fetch can't pass for the
    // caller's DID host being down.
    console.warn('[service-auth] DID document resolution failed', iss, err);
    const lastGood = local ?? (opts.kv ? await readKv(opts.kv, iss) : null);
    if (lastGood && opts.nowMs - lastGood.resolvedAt < KEY_STALE_TOLERANCE_MS) {
      didKeyCache.set(iss, { ...lastGood, retryNotBefore: opts.nowMs + KEY_RETRY_BACKOFF_MS });
      return { ok: true, didKey: lastGood.didKey };
    }
    return { ok: false };
  }
}

export async function verifyServiceAuth(token: string, opts: VerifyServiceAuthOptions): Promise<ServiceAuthResult> {
  if (!opts.expectedAudience) return { ok: false, reason: 'audience-unconfigured' };

  const parts = token.split('.');
  if (parts.length !== 3) return { ok: false, reason: 'malformed-token' };
  const [headerB64, payloadB64, sigB64] = parts;
  const headerBytes = decodeBase64Url(headerB64);
  const payloadBytes = decodeBase64Url(payloadB64);
  const sigBytes = decodeBase64Url(sigB64);
  if (!headerBytes || !payloadBytes || !sigBytes || sigBytes.byteLength === 0) {
    return { ok: false, reason: 'malformed-token' };
  }

  const header = parseJsonObject(headerBytes);
  if (!header || typeof header.alg !== 'string') return { ok: false, reason: 'malformed-token' };
  if (!ALLOWED_ALGS.has(header.alg)) return { ok: false, reason: 'unsupported-alg' };

  const payload = parseJsonObject(payloadBytes);
  if (
    !payload ||
    typeof payload.iss !== 'string' ||
    !isValidDid(payload.iss) ||
    typeof payload.aud !== 'string' ||
    typeof payload.exp !== 'number' ||
    !Number.isFinite(payload.exp) ||
    (payload.iat !== undefined && (typeof payload.iat !== 'number' || !Number.isFinite(payload.iat))) ||
    (payload.lxm !== undefined && typeof payload.lxm !== 'string')
  ) {
    return { ok: false, reason: 'malformed-claims' };
  }
  const claims: ServiceAuthClaims = {
    iss: payload.iss,
    aud: payload.aud,
    exp: payload.exp,
    ...(typeof payload.iat === 'number' ? { iat: payload.iat } : {}),
    ...(typeof payload.lxm === 'string' ? { lxm: payload.lxm } : {}),
  };

  const nowSec = opts.nowSec ?? Math.floor(Date.now() / 1000);

  let didKey: string | null;
  if (opts.resolveDidKey) {
    try {
      didKey = await opts.resolveDidKey(claims.iss);
    } catch {
      return { ok: false, reason: 'did-resolution-failed' };
    }
  } else {
    const resolved = await resolveDidKeyCached(claims.iss, {
      kv: opts.kv,
      fetchImpl: opts.fetchImpl ?? fetch,
      nowMs: nowSec * 1000,
    });
    if (!resolved.ok) return { ok: false, reason: 'did-resolution-failed' };
    didKey = resolved.didKey;
  }
  if (!didKey) return { ok: false, reason: 'no-atproto-key' };

  let validSig = false;
  try {
    validSig = await verifySignature(didKey, new TextEncoder().encode(`${headerB64}.${payloadB64}`), sigBytes);
  } catch {
    validSig = false;
  }
  if (!validSig) return { ok: false, reason: 'bad-signature' };

  if (claims.aud !== opts.expectedAudience) return { ok: false, reason: 'audience-mismatch' };
  if (claims.lxm !== opts.expectedLxm) return { ok: false, reason: 'lxm-mismatch' };
  if (claims.exp + CLOCK_SKEW_SEC < nowSec) return { ok: false, reason: 'expired' };
  if (claims.iat !== undefined) {
    if (claims.iat - CLOCK_SKEW_SEC > nowSec) return { ok: false, reason: 'not-yet-valid' };
    if (claims.exp - claims.iat > MAX_LIFETIME_SEC) return { ok: false, reason: 'lifetime-too-long' };
  } else if (claims.exp - nowSec > MAX_LIFETIME_SEC + CLOCK_SKEW_SEC) {
    return { ok: false, reason: 'lifetime-too-long' };
  }

  return { ok: true, iss: claims.iss, claims };
}
