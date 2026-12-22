# Pinakes Hosted MCP Server (Cloudflare Workers)

A Cloudflare Worker that exposes Pinakes over **Streamable HTTP MCP** with:
- **Two firewalled endpoints:**
  - `POST /mcp/scene` — Scene-Mode tools only (`pinakes_context` locked to `fullState: false`, `pinakes_brief`, `pinakes_sample`, `pinakes_compose`, and `pinakes_reply`, which writes with the caller's own key from `X-Anthropic-Key`).
  - `POST /mcp/author` — Full Author-Mode suite (`pinakes_lint`, `pinakes_prose_check`, `pinakes_first_appearances`, `pinakes_review_slice`, `pinakes_review_prepass`, `pinakes_sync`).
- **GitHub as source of truth + R2 read cache** (`pinakes_sync` or `POST /webhook/github`).
- **Native Workers AI Clef binding** (`@cf/cloudflare/clef` & `@cf/cloudflare/clef-flash`) with a daily KV quota cap (`MAX_DAILY_CLEF_CALLS`) and a per-caller cap under it (`MAX_DAILY_CLEF_CALLS_PER_DID`).
- **DID auth, fail-closed:** every call carries an AT Protocol service-auth JWT, signed by the caller's own atproto key, from a DID allowed on that endpoint: `PINAKES_AUTHOR_DIDS` for both, `PINAKES_SCENE_DIDS` for Scene only. See [Auth](#auth).

## Auth

The callers are agents and services (a coding agent, a bot), not a browser, so
there is no OAuth flow and no shared secret. A caller proves it is a DID:

| Claim | Must be |
| :--- | :--- |
| `iss` | For `/mcp/author`, a DID on `PINAKES_AUTHOR_DIDS`; for `/mcp/scene`, on that or `PINAKES_SCENE_DIDS` (did:plc, or did:web on a public host) |
| `aud` | This Worker's DID: `PINAKES_SERVICE_DID`, or `did:web:<the host called>` |
| `lxm` | `io.github.bbthorson.pinakes.mcp.scene` for `/mcp/scene`, `io.github.bbthorson.pinakes.mcp.author` for `/mcp/author` |
| `exp` | In the future, at most 10 minutes after `iat` |
| signature | ES256 or ES256K, by the `#atproto` key in the `iss` DID's document |

sent as `Authorization: Bearer <jwt>`. The signature is checked before any claim
is believed. A bad or missing token is a 401; a valid token from a DID not on
the endpoint's list is a 403. The Worker caches each caller's key (in memory and `AUTH_KV`)
for an hour, and serves it for up to a day while the caller's DID host is down.

This is the scheme antiphony uses for its callers. A caller needs no key of its
own: its PDS holds the `#atproto` key and signs a token on request
(`com.atproto.server.getServiceAuth`), with an app password. A Scene token can't
open Author Mode, because `lxm` names the endpoint.

The `lxm` check stops a Scene token being replayed on Author Mode, but it can't
stop a caller asking its PDS for an Author token, so the allowlists are per
endpoint. Author Mode serves the whole canon, held secrets included; put only
the author's own DIDs on `PINAKES_AUTHOR_DIDS`, and anything that answers
readers on `PINAKES_SCENE_DIDS`. `PINAKES_ALLOWED_DIDS`, the single list this
replaced, is no longer read: while it is set, every call gets a 500 and the log
says to move its DIDs.

### From Claude Code (or any agent with a header hook)

`scripts/service-auth-header.mjs` logs in with an app password, asks your PDS
for a token and prints the header. Claude Code runs it as a `headersHelper`, on
connect and again after any 401, so tokens that run out mid-session are
replaced:

```json
{
  "mcpServers": {
    "pinakes-author": {
      "type": "http",
      "url": "https://<your-worker>.workers.dev/mcp/author",
      "headersHelper": "node worker/scripts/service-auth-header.mjs https://<your-worker>.workers.dev/mcp/author"
    }
  }
}
```

with `PINAKES_IDENTIFIER` (your handle or DID) and `PINAKES_APP_PASSWORD` in the
environment. It caches tokens and the login session in `~/.cache/pinakes/`
(mode 0600), so a reconnect doesn't log in again.

### From a service (a bot)

The same call: log in as the bot's account, ask its PDS for
`getServiceAuth?aud=<worker DID>&lxm=<endpoint lxm>&exp=<now + up to 600>`, and
send the token to `/mcp/scene`. Put the bot's DID on `PINAKES_SCENE_DIDS`, never `PINAKES_AUTHOR_DIDS`.

## Setup & Deploy

1. Create the R2 bucket and KV namespace:
   ```sh
   npx wrangler r2 bucket create pinakes-snapshots
   npx wrangler kv namespace create AUTH_KV
   ```
   Put the returned KV namespace `id`, your `GITHUB_REPO`, `PINAKES_AUTHOR_DIDS` and `PINAKES_SCENE_DIDS` into `wrangler.toml`.

2. Set secrets:
   ```sh
   npx wrangler secret put GITHUB_TOKEN            # read access to the universe repo (needed if private)
   npx wrangler secret put GITHUB_WEBHOOK_SECRET   # optional: for push webhook
   ```

3. Deploy:
   ```sh
   npm install
   npm run deploy
   ```

4. Connect an agent (see [Auth](#auth)):
   - Scene-Mode drafting session: `https://<your-worker>.workers.dev/mcp/scene`
   - Author-Mode editorial session: `https://<your-worker>.workers.dev/mcp/author`
