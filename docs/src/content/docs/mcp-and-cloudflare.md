---
title: MCP & Cloudflare Workers
description: Run Pinakes as a local stdio MCP server or a hosted Cloudflare Worker with GitHub + R2 caching, AT Protocol DID auth, and native Workers AI Clef.
---

Pinakes ships a shared **Model Context Protocol (MCP)** tool registry that enforces the Scene-Mode information firewall at the protocol boundary and runs identically over local stdio or hosted Cloudflare Workers.

## Two Firewall Modes

- **Scene Mode (`--mode scene` / `/mcp/scene`)** — safe for character and drafting agents. Exposes *only* backward-looking, POV-safe tools: `pinakes_context` (hard-locked to `fullState: false`), `pinakes_brief`, `pinakes_sample`, and `pinakes_compose`. Author-Mode tools are rejected by the server.
- **Author Mode (`--mode author` / `/mcp/author`)** — full editorial and canon suite: all Scene-Mode tools plus `pinakes_lint`, `pinakes_prose_check`, `pinakes_first_appearances`, `pinakes_review_slice`, `pinakes_review_prepass`, `pinakes_draft` (local `pinakes mcp` only: it spends the host's Anthropic key, so the Worker doesn't offer it), and (on Cloudflare Workers) `pinakes_sync`.

## Local MCP Server (`pinakes mcp`)

Run Pinakes over stdio against a local Git checkout (for Claude Code, Claude Desktop, or Cursor):

```sh
pinakes mcp --mode scene --root /path/to/universe
pinakes mcp --mode author --root /path/to/universe
```

## Hosted Cloudflare Worker (`worker/`)

For agents and services that aren't on the author's machine, the `worker/` package deploys the same MCP registry on Cloudflare Workers:

- **GitHub as source of truth + R2 read cache:** Universe `.md`/`.yaml` files are synced from GitHub into R2 via `pinakes_sync` or `POST /webhook/github` (HMAC-SHA256 verified) and hydrated into `MemoryFS` (`openMemoryUniverse`) on every request.
- **Native Workers AI Clef binding:** Calls `env.AI.run('@cf/cloudflare/clef', ...)` and `@cf/cloudflare/clef-flash` directly with a daily KV call cap (`MAX_DAILY_CLEF_CALLS`).
- **DID auth, fail-closed:** Every call carries an AT Protocol service-auth JWT signed by the caller's `#atproto` key, from a DID allowed on that endpoint, for this Worker (`aud`) and this endpoint (`lxm`). `PINAKES_AUTHOR_DIDS` may call both endpoints and `PINAKES_SCENE_DIDS` only Scene Mode, so a bot that answers readers can never reach the held canon Author Mode serves. A caller's PDS signs one on request; `worker/scripts/service-auth-header.mjs` does that for Claude Code's `headersHelper`. There is no OAuth flow, so Claude.ai's web connector can't connect.

See `worker/README.md` for `wrangler` setup and deployment steps.
