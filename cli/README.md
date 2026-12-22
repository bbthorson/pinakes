<!-- Generated from the root README.md by cli/scripts/sync-readme.mjs during `npm run build`. Edit the root README, not this file. -->

# 🏛 Pinakes

**Pinakes** is an open-source command-line utility and framework for building, linting, and maintaining fictional universes. It brings the software engineering principles of CI/CD and syntactic linting to creative writing—ensuring semantic continuity (timeline, casting, locations, and item custody) while compiling raw prose markdown into AT Protocol-compliant databases.

Pinakes runs downstream of the writing. **Prose is the source of truth:** when a
finished chapter contradicts the codex, the chapter is right and the codex gets
updated. Pinakes checks that the codex and the chapters still agree, and
projects the story into records a reader-facing surface can use.

**Documentation: [bbthorson.github.io/pinakes](https://bbthorson.github.io/pinakes/)**

## Quick start

```sh
npm install -g @bbthorson/pinakes

pinakes init my-universe
cd my-universe
pinakes lint      # check continuity: timelines, casting, co-presence, item custody
pinakes compile   # write AT Protocol records, Lexicons, and entity_first_appearances.json to records/
```

```
📁 stories/book1/chapters/ch11_the_empty_stall.md:
  :18   [unresolved-entities] 🔴 ERROR: Unresolved reference to character 'Paolo Ferrante' in field 'characters_referenced'

FAIL — pinakes found errors.
```

### Probabilistic writing, six-lens review & MCP

On top of the deterministic core, Pinakes includes an optional probabilistic Scene-Mode writing pipeline, an Author-Mode six-lens review board, and a firewall-enforced MCP server (local stdio and hosted Cloudflare Worker):

```sh
pinakes scene scenes/ch06-hall/scene.yaml                                  # one scene file: brief -> moves -> sample -> compose -> draft, resumable
pinakes draft scenes/ch06-hall/scene.yaml --estimate                       # blind narrator drafter: composed handoff -> draft.md; price it first
pinakes reply Emma -s book1 --as-of 2026-10-01 -c 2 -m "Cooking tonight?"  # one character answers one message, or stays silent
pinakes brief -s book2 -c 6 --as-of 2026-10-12 --characters "Emma,Marta"   # firewalled 3-move brief prompts (with registry fallback)
pinakes moves -s book2 -c 6 --as-of 2026-10-12 --characters "Emma,Marta" --estimate   # blind move writer (sees only the brief); price it first
pinakes sample -b briefs/ --scorer clef --log rolls/                       # Clef scoring + doNotReveal mask + SHA-256 draw (file, array, or dir)
pinakes scene-run -b briefs/ --pov Emma --scorer clef --log-dir rolls/     # chain sample -> compose in one POV-locked invocation
pinakes compose --pov Emma --moves emma_roll.json marta_roll.json          # POV-locked narrator handoff (strips non-POV interiority)
pinakes review -s book2 -c 6 --lens all                                    # 6-lens temporal review slices
pinakes review -s book2 -c 6 --prepass                                     # Clef-flash -> Clef 27B pre-pass + off-page witness check
pinakes renumber -s book2 --from 12 --delta +1                             # shift chapter files, frontmatter, headings & report stale Ch N refs
pinakes calibrate -d beats.jsonl --scorers clef-flash,clef                 # JSONL calibration harness (accuracy, Brier, ECE)
pinakes mcp --mode scene                                                   # local MCP server over stdio (scene or author mode)
```

For agents and services off the author's machine, [`worker/`](https://github.com/bbthorson/pinakes/tree/main/worker) provides a hosted Cloudflare Worker with Streamable HTTP MCP (`/mcp/scene` and `/mcp/author`), GitHub-to-R2 snapshot caching, AT Protocol DID auth (a service-auth JWT from an allowed DID), and native Workers AI Clef bindings.

## Documentation

* **[Concepts](https://github.com/bbthorson/pinakes/blob/main/docs/src/content/docs/concepts.md)**: where the name comes from, the Golden Rule, and the inward and outward layers
* **[Getting started](https://github.com/bbthorson/pinakes/blob/main/docs/src/content/docs/getting-started.md)**: installing, `pinakes init`, and the directory layout
* **Commands**: [`init`](https://github.com/bbthorson/pinakes/blob/main/docs/src/content/docs/commands/init.md), [`lint`](https://github.com/bbthorson/pinakes/blob/main/docs/src/content/docs/commands/lint.md), [`compile`](https://github.com/bbthorson/pinakes/blob/main/docs/src/content/docs/commands/compile.md), [`prose-check`](https://github.com/bbthorson/pinakes/blob/main/docs/src/content/docs/commands/prose-check.md), [`context`](https://github.com/bbthorson/pinakes/blob/main/docs/src/content/docs/commands/context.md), [`renumber`](https://github.com/bbthorson/pinakes/blob/main/docs/src/content/docs/commands/renumber.md), [`scene`](https://github.com/bbthorson/pinakes/blob/main/docs/src/content/docs/commands/scene.md), [`brief`](https://github.com/bbthorson/pinakes/blob/main/docs/src/content/docs/commands/brief.md), [`moves`](https://github.com/bbthorson/pinakes/blob/main/docs/src/content/docs/commands/moves.md), [`sample`](https://github.com/bbthorson/pinakes/blob/main/docs/src/content/docs/commands/sample.md), [`compose`](https://github.com/bbthorson/pinakes/blob/main/docs/src/content/docs/commands/compose.md), [`draft`](https://github.com/bbthorson/pinakes/blob/main/docs/src/content/docs/commands/draft.md), [`reply`](https://github.com/bbthorson/pinakes/blob/main/docs/src/content/docs/commands/reply.md), [`scene-run`](https://github.com/bbthorson/pinakes/blob/main/docs/src/content/docs/commands/scene-run.md), [`review`](https://github.com/bbthorson/pinakes/blob/main/docs/src/content/docs/commands/review.md), [`calibrate`](https://github.com/bbthorson/pinakes/blob/main/docs/src/content/docs/commands/calibrate.md), [`mcp`](https://github.com/bbthorson/pinakes/blob/main/docs/src/content/docs/commands/mcp.md)
* **[Using Pinakes as a library](https://github.com/bbthorson/pinakes/blob/main/docs/src/content/docs/library.md)**: `import { lint, openMemoryUniverse, PinakesMcpServer } from '@bbthorson/pinakes'`
* **[Guides](https://github.com/bbthorson/pinakes/blob/main/docs/src/content/docs/guides.md)**: [record types](https://github.com/bbthorson/pinakes/blob/main/docs/src/content/docs/record-types.md), [prose to records](https://github.com/bbthorson/pinakes/blob/main/docs/src/content/docs/prose-to-records.md), [continuity and drift](https://github.com/bbthorson/pinakes/blob/main/docs/src/content/docs/continuity-and-drift.md), [prose triage](https://github.com/bbthorson/pinakes/blob/main/docs/src/content/docs/prose-triage.md), [affect](https://github.com/bbthorson/pinakes/blob/main/docs/src/content/docs/affect-simulation.md), [probabilistic writing & review](https://github.com/bbthorson/pinakes/blob/main/docs/src/content/docs/probabilistic-layer.md), and [MCP & Cloudflare Workers](https://github.com/bbthorson/pinakes/blob/main/docs/src/content/docs/mcp-and-cloudflare.md)
* **[Record browser demo](https://github.com/bbthorson/pinakes/blob/main/docs/src/content/docs/demo.mdx)**: the records `compile` emits for a sample universe, browsable in the docs site

## Developing

```sh
cd cli && npm ci && npm test
cd worker && npm install && npm run typecheck && npm test
```

`npm test` in `cli/` builds from `src/` and runs `cli/test/` with Node's built-in test runner. Commit the rebuilt `cli/dist` along with your change; CI checks that it matches a fresh build.

Edit this README, not `cli/README.md`: the build regenerates that copy (the one npm shows) from this file, with links made absolute. Conventions for working in the code, for people and coding agents alike, are in [`CLAUDE.md`](https://github.com/bbthorson/pinakes/blob/main/CLAUDE.md).

The documentation site is built from `docs/` with Astro Starlight:

```sh
cd docs && npm ci && npm run dev
```
