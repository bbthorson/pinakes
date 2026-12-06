#!/usr/bin/env node
/**
 * Prints the header that lets an agent call a hosted Pinakes Worker:
 *
 *   {"Authorization":"Bearer <service-auth JWT>"}
 *
 * The JWT is signed by your atproto account's PDS (com.atproto.server.getServiceAuth),
 * with the key in your DID document, so there is no key to manage: just an app
 * password. The Worker lets it in if your DID is on its PINAKES_AUTHOR_DIDS (or,
 * for /mcp/scene only, PINAKES_SCENE_DIDS).
 *
 * Made for Claude Code's `headersHelper`, which runs it on connect and again
 * whenever the Worker answers 401, so a token running out mid-session is
 * replaced on the next call:
 *
 *   // .mcp.json
 *   { "mcpServers": { "pinakes-author": {
 *       "type": "http",
 *       "url": "https://pinakes-mcp.<you>.workers.dev/mcp/author",
 *       "headersHelper": "node worker/scripts/service-auth-header.mjs https://pinakes-mcp.<you>.workers.dev/mcp/author"
 *   } } }
 *
 * Usage: service-auth-header.mjs <endpoint URL>   (…/mcp/scene or …/mcp/author)
 *
 * Environment:
 *   PINAKES_IDENTIFIER    your handle or DID
 *   PINAKES_APP_PASSWORD  an app password (Bluesky: Settings → Privacy and security → App passwords)
 *   PINAKES_SERVICE_DID   the Worker's DID, if it sets one; else did:web of the URL's host
 *   PINAKES_ENTRYWAY      where to log in; default https://bsky.social
 *
 * Tokens and the login session are cached in ~/.cache/pinakes/ (mode 0600) so
 * a reconnect doesn't log in again: a PDS limits logins far more tightly than
 * token requests. Needs Node 18 or later. Writes nothing to stdout but the header.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Must match worker/src/service-auth.ts. */
const LXM = {
  scene: 'io.github.bbthorson.pinakes.mcp.scene',
  author: 'io.github.bbthorson.pinakes.mcp.author',
};
/** The Worker refuses a token whose exp is more than 600s past its iat. */
const LIFETIME_SEC = 540;
/** Reuse a cached token only while it has this long left. */
const MARGIN_SEC = 60;

function fail(msg) {
  process.stderr.write(`service-auth-header: ${msg}\n`);
  process.exit(1);
}

const endpoint = process.argv[2];
if (!endpoint) fail('usage: service-auth-header.mjs <endpoint URL ending /mcp/scene or /mcp/author>');
const url = new URL(endpoint);
const mode = url.pathname.replace(/\/+$/, '').split('/').pop();
if (!(mode in LXM)) fail(`${url.pathname} is not /mcp/scene or /mcp/author`);
const lxm = LXM[mode];
const aud = process.env.PINAKES_SERVICE_DID?.trim() || `did:web:${url.hostname}`;
const identifier = process.env.PINAKES_IDENTIFIER?.trim();
const password = process.env.PINAKES_APP_PASSWORD;
const entryway = (process.env.PINAKES_ENTRYWAY ?? 'https://bsky.social').replace(/\/+$/, '');
if (!identifier || !password) fail('set PINAKES_IDENTIFIER and PINAKES_APP_PASSWORD');

const cacheDir = path.join(os.homedir(), '.cache', 'pinakes');
const cacheFile = path.join(cacheDir, 'service-auth.json');
const now = () => Math.floor(Date.now() / 1000);

function readCache() {
  try {
    return JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
  } catch {
    return {};
  }
}
function writeCache(cache) {
  fs.mkdirSync(cacheDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(cacheFile, JSON.stringify(cache), { mode: 0o600 });
}

async function xrpc(base, nsid, { token, params, body, post = Boolean(body) } = {}) {
  const u = new URL(`${base}/xrpc/${nsid}`);
  for (const [k, v] of Object.entries(params ?? {})) u.searchParams.set(k, String(v));
  const res = await fetch(u, {
    method: post ? 'POST' : 'GET',
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const json = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, json };
}

/** The account's own PDS, from the DID document a session hands back. */
function pdsOf(session) {
  const svc = session.didDoc?.service?.find((s) => s.id === '#atproto_pds' || s.id?.endsWith('#atproto_pds'));
  return svc?.serviceEndpoint?.replace(/\/+$/, '') ?? entryway;
}

async function login() {
  const r = await xrpc(entryway, 'com.atproto.server.createSession', { body: { identifier, password } });
  if (!r.ok) fail(`login failed (${r.status}): ${r.json.message ?? r.json.error ?? 'no detail'}`);
  return { did: r.json.did, pds: pdsOf(r.json), accessJwt: r.json.accessJwt, refreshJwt: r.json.refreshJwt };
}

async function refresh(session) {
  // A POST with no body, the refresh token as the bearer.
  const r = await xrpc(session.pds, 'com.atproto.server.refreshSession', { post: true, token: session.refreshJwt });
  if (!r.ok) return null;
  return { ...session, accessJwt: r.json.accessJwt, refreshJwt: r.json.refreshJwt };
}

async function serviceToken(session) {
  return xrpc(session.pds, 'com.atproto.server.getServiceAuth', {
    token: session.accessJwt,
    params: { aud, lxm, exp: now() + LIFETIME_SEC },
  });
}

const cache = readCache();
const key = `${identifier} ${aud} ${lxm}`;
const cached = cache.tokens?.[key];
if (cached && cached.exp - MARGIN_SEC > now()) {
  process.stdout.write(JSON.stringify({ Authorization: `Bearer ${cached.token}` }));
  process.exit(0);
}

let session = cache.sessions?.[identifier] ?? null;
let r = session ? await serviceToken(session) : null;
if (!r?.ok && session) {
  session = await refresh(session);
  r = session ? await serviceToken(session) : null;
}
if (!r?.ok) {
  session = await login();
  r = await serviceToken(session);
}
if (!r.ok) fail(`getServiceAuth failed (${r.status}): ${r.json.message ?? r.json.error ?? 'no detail'}`);

cache.sessions = { ...cache.sessions, [identifier]: session };
cache.tokens = { ...cache.tokens, [key]: { token: r.json.token, exp: now() + LIFETIME_SEC } };
writeCache(cache);
process.stdout.write(JSON.stringify({ Authorization: `Bearer ${r.json.token}` }));
