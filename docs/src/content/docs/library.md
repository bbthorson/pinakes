---
title: "Using Pinakes as a library"
---

The commands are also exported as functions, for editor plugins, sites, and
build scripts. They return what the CLI would print instead of printing it,
and they never exit the process.

```js
import { openUniverse, lint, compile, context, proseCheck, renderContextMarkdown } from '@bbthorson/pinakes';

const universe = openUniverse('./my-universe');   // reads pinakes.yaml and the registry once

const { ok, diagnostics } = lint(universe);        // ok === false exactly when `pinakes lint` exits 1
const { records } = compile(universe);             // in memory; nothing written
compile(universe, { write: true });                // what `pinakes compile` does, pruning included

const { bundle, errors } = context(universe, 'Jasper', '2026-10-11');
if (bundle) console.log(renderContextMarkdown(bundle));

const { tells } = proseCheck(universe, { report: 'tells' });
```

Every function also takes a root path in place of an opened universe.

* **`compile` does not write by default.** This is the one place the library
  differs from the CLI. Writing also prunes stale files from `paths.output`,
  and a caller that only wanted records shouldn't find its directory changed.
* **Bad input throws, findings are returned.** A missing or invalid
  `pinakes.yaml` throws, and so does a `proseCheck` whose `story` filter
  matches nothing. Continuity problems come back as `diagnostics`, and a
  character or date that `context` cannot use comes back in `errors`.

* **The affect helpers are exported for tools that read affect records.**
  `buildAffectVocabulary(config.affect.labels)` gives the resolved label
  vocabulary, `resolveAffectLabel` looks a label up in it (exactly, or
  `undefined`), `parseAffectDeclaration` reads an `affect:` value, and
  `classifyAttractorBasin`, `getBehavioralDirectives` and
  `formatAffectPromptInjection` are what the compiler and `context` use.
  `affectStateAt(universe, character, asOf)` returns the state `context`
  prints, with its anchor, events and mode (`declared`, `replayed` or
  `held`). See
  [Affect](/pinakes/affect-simulation/).

## Everything else the CLI does

Each command has its function, taking the same universe (or root path) first:

| Function | Command | Returns |
| --- | --- | --- |
| `init(dest, { templateDir? })` | [`init`](/pinakes/commands/init/) | The files created, or the conflicts that stopped it writing anything; throws if `dest` is a file |
| `firstAppearances(universe)` | — | The first-appearance ledger `compile` writes to `records/series/entity_first_appearances.json` |
| `briefBundles(universe, request)` | [`brief`](/pinakes/commands/brief/) | One prompt bundle per character, firewall enforced |
| `sampleBrief(universe, brief, options)` / `sampleBriefs(...)` | [`sample`](/pinakes/commands/sample/) | The winning move and its roll log; async, since a scorer may be called |
| `composeNarrator(universe, options)` | [`compose`](/pinakes/commands/compose/) | The POV-locked narrator handoff |
| `sceneRun(universe, briefs, options)` | [`scene-run`](/pinakes/commands/scene-run/) | Both of the above in one call |
| `runScene({ universe, scenePath, ... })` | [`scene`](/pinakes/commands/scene/) | Runs a scene file's stages, writing their files next to it (async) |
| `exportSceneBriefs(options, dir)`, `importSceneMoves(options, dir)` | [`scene`](/pinakes/commands/scene/#a-writer-outside-pinakes) | Briefs out to, and checked moves back from, a writer outside Pinakes |
| `draftScene(universe, { handoff, ... })` | [`draft`](/pinakes/commands/draft/) | The drafted prose from a handoff, or its estimate; writes nothing (async) |
| `replyAsCharacter(universe, { character, story, asOf, chapter, inbound, client })` | [`reply`](/pinakes/commands/reply/) | One character's reply to a message, or silence; writes nothing (async) |
| `reviewSlices(universe, options)` / `reviewPrepass(universe, options)` | [`review`](/pinakes/commands/review/) | The six lenses' slices, or the pre-pass report (async) |
| `renumber(universe, options)` | [`renumber`](/pinakes/commands/renumber/) | The renames and the stale references; writes unless `dryRun` |

## A universe in memory

`openMemoryUniverse(files)` opens a universe from a `{ relativePath: contents }`
map, with no file system: the hosted [MCP Worker](/pinakes/mcp-and-cloudflare/)
opens a GitHub snapshot this way. `MemoryFS` and `nodeFS` are the two
implementations of `UniverseFS` underneath, and `PinakesMcpServer` is the MCP
server both `pinakes mcp` and the Worker run.

The package is ESM-only and ships TypeScript types.
