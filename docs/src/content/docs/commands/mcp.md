---
title: "pinakes mcp"
---

Runs Pinakes as an MCP server over stdio, for an agent on the same machine.

```sh
pinakes mcp --mode scene   # drafting agents: context, brief, sample, compose
pinakes mcp --mode author  # the full suite, lint, review and draft included
```

Scene Mode exposes only backward-looking tools, and `pinakes_context` there can
never include state annotations. Both modes offer `pinakes_reply`, the [reply](/pinakes/commands/reply/) tool, on the
`probabilistic.writer` key from this machine's environment. Author mode adds `pinakes_draft`, the
[blind narrator drafter](/pinakes/commands/draft/), which uses the
`probabilistic.drafter` key from this machine's environment. The tools in each mode, and the hosted
Cloudflare Worker that serves the same two modes, are in
[MCP & Cloudflare Workers](/pinakes/mcp-and-cloudflare/).

## Options

| Option | Required | Default | What it does |
| --- | --- | --- | --- |
| `--mode <mode>` |  | `author` | Firewall mode: scene \| author |
| `--scorer <provider>` |  |  | Optional scorer override: clef \| clef-flash \| llm \| mock |
| `-r, --root <path>` |  | current directory | Project root directory |
