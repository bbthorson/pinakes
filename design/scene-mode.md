---
title: Scene Mode 2.2 — scene files, a blind move writer, and cost estimates
status: implemented
implemented_in: Pinakes 2.2.0, 2.3.0 (knows), 2.4.0 (intentHash, moves-only prompt, writingGuideMode, tell overlap, reactive after waves, recentScenes), 2.5.0 (draft stage), 2.8.0 (outside writers, one character at a time)
date: 2026-12-12
driver: Supper Club Secrets, drafting Book 3 Ch 1 through the whole Scene-Mode chain by hand
depends_on: probabilistic layer (brief, sample, compose), held-secret rules
---

# Scene Mode 2.2: scene files, a blind move writer, and cost estimates

## Decisions

Accepted 2026-12-12. Everything is additive, so the release is 2.2.0: no
existing command, record or seed changes unless a new field is used.

- **2026-12-12. The move writer runs in Pinakes, not in the drafting session**
  (§2). Its only input is the brief prompt. The session that drafts the prose
  has read the plan, so moves it writes can lean on what the character doesn't
  know yet.
- **2026-12-12. Anthropic is the only writer provider**, through the official
  SDK, with structured output held to the moves schema (§2). The default model
  is `claude-opus-5-5` at `medium` effort; the author can change both.
- **2026-12-12. The writer fails closed** (§2): no key, a refusal, a
  `max_tokens` stop, an invalid reply, or three masked moves is an error. There
  is no retry and no other writer to fall back to. The server-side refusal
  fallback (`fallbacks: "default"`) is on by default, and the model that
  actually answered is recorded as `briefModel`.
- **2026-12-12. The seed takes an optional scene id** (§3). Without one, the
  seed is byte-identical to 2.1, so every recorded roll reproduces.
- **2026-12-12. Presence is `in-room` or `remote`** (§4). A remote character
  loses `physicalTell` in compose, and their brief says they're not in the
  room.
- **2026-12-12. A scene file is the unit of work** (§5), with resumable stages
  writing next to it. A moves file on disk wins over the writer, so moves can
  still be written or edited by hand.
- **2026-12-12. Setup is for the characters, intent is for the narrator**
  (§5). Every brief carries the setup, so it can't carry the arc. `intent`
  goes into the handoff only, never into a brief, the writer or the scorer;
  a test checks all three.
- **2026-12-12. One request per character, run side by side** (§2). Each
  request carries only that character's brief. Up to
  `writer.concurrency` (default 4) run at once, and results are applied in
  cast order so the files don't depend on timing. A scene can give a
  character their own writer model and effort.
- **2026-12-12. No `pinakes_scene` MCP tool** (§5). The hosted Worker has no
  disk to write stages to. MCP gets the pieces instead: `scene` on
  `pinakes_sample`, and `presence` on `pinakes_compose`'s moves.
- **2026-12-12. The Batch API is not wired in yet** (§6). It halves the price,
  but a scene waits on its moves before sampling, and the cost per book is
  small at standard prices. `--estimate` reports the batch price, so the case
  can be made later from real numbers.
- **2026-12-12. A character can know something the others don't** (§5).
  `knows:` on a cast entry goes into that character's brief and scorer only,
  never another brief or the handoff. It is the third place a fact can go,
  after the setup (everyone) and `intent` (the narrator): a reveal a character
  brings into a scene. Added in 2.3.0.
- **2026-12-30. A writer outside Pinakes goes through export and import**
  (§5). Where the built-in writer can't be called, isolated subagents write
  from the same brief. They are recorded as `movesSource: subagent`, not
  `hand`: one was given only a brief, the other may have read the plan. Pinakes
  checks what came back, and can't check what the writer read. Added in 2.8.0.
- **2026-12-30. One character can be rewritten or rerolled** (§5). Correcting
  one `knows` shouldn't change anyone else's draw. A draw records the hash of
  the moves it was made from, so `compose` can't use one that has been
  overtaken; draws from before 2.8 have no hash and compose as they did.
- **2026-12-12. `codex-relative-time` is a warning** (§7). The fix is
  rewording canon, which is the author's call, and a stale clock is not a
  firewall breach.

## 1. What drafting Book 3 Ch 1 showed

Ch 1 ran brief, moves, sample and compose by hand for two scenes. The random
draws gave the chapter its best beats, and the chain held. It also showed five
gaps:

1. The moves weren't blind. Olivia's "taking submissions" echoed a plan for
   Ch 3, and a detail of Oliver's work came from the writer's own reading
   rather than his bundle. The firewall protects the bundle, not whoever
   reads it.
2. The seed had no scene. Two scenes on one chapter and date drew the same
   `u` per character; the counter scene had to fake one with a reroll token.
3. Compose assumed everyone shared a room, and handed the narrator gestures
   the POV character couldn't see in a group chat.
4. Stale clock text in the codex went unnoticed. "Three weeks out" reached
   Emma's Nov 30 bundle because the long tier is the same on every date.
5. Too many flags repeated across too many commands, and the orchestration
   lived in `index.ts`, the public-API file.

## 2. The blind move writer (`pinakes moves`)

`writer.ts` sends `renderCharacterBriefPrompt(bundle)` as the only user
message: no system prompt, nothing about the plan, no other character. The
response format is a JSON schema of the three moves only; the character, date,
book and chapter come from the bundle and can't be invented. The reply is
validated against `CharacterBriefSchema` and then masked with the held-secret
rules before anything is written.

The settings resolve as `--model` > a matching `briefRouting` rule >
`probabilistic.writer`. Routing's `none` effort has no Anthropic equivalent
and maps to `low`.

## 3. The scene id in the seed

`sha256("<book>:<chapter>:<date>:<character>[:scene][:reroll]")`. The roll log
records `scene`, and compose in a scene file refuses rolls drawn for another
scene id.

## 4. Presence

`stripToObservableSurface` empties `physicalTell` for a remote character and
marks the entry `presence: 'remote'`. The type keeps `physicalTell: string`,
so 2.1 consumers still compile. The handoff adds one guidance line: remote
characters are rendered only through what the medium shows.

## 5. Scene files (`pinakes scene`)

A YAML file holds the scene's id, story, chapter, date, POV, setup and cast.
Stages write `briefs/`, `moves/`, `rolls/`, `handoff.md` and `manifest.json`
next to it. The manifest records the brief hash each moves file was written
from; if a brief changes after its moves were written, the moves stage fails
rather than sample stale moves.

A fact can go to everyone (`setup`), to the narrator alone (`intent`), or to
one character (`knows:` on their cast entry). The blind-writer test on Supper
Club B2 Ch 5 needed the third: the scene turns on Olivia telling the table
that the 311 complaint named the walk-in, the case and the oven. In the setup,
three other characters reached her turn first; in `intent`, Olivia's own
writer couldn't make it. `knows` goes into that character's brief and into
their scorer's setup, so the scorer doesn't read the reveal as knowledge they
lack. Without `knows`, the scorer's setup is unchanged and draws reproduce.

`cli.ts` shares option builders (`addBriefOptions`, `addSamplingOptions`)
across the commands that repeated them. The scene orchestration moved to
`probabilistic/scene.ts` and opening a universe to `universe.ts`; `index.ts`
re-exports both under the same names.

## 6. Cost

Measured on Ch 1: five brief calls, about 19k input tokens, about 1.2k output
tokens a call with thinking. Per book of 22 chapters (about 110 calls, 420k in,
130k out), at prices checked 2026-11-03:

| | Opus 5.5 ($4/$20) | Sonnet 5.5 ($2/$10) | Haiku 5.5 ($0.10/$0.50) |
|---|---|---|---|
| One pass | ~$4.30 | ~$2.15 | ~$0.11 |
| One reroll per scene on average (×1.5) | ~$6.50 | ~$3.20 | ~$0.17 |
| Book 6, bundles about 2× | ~$9–13 | ~$5–6 | ~$0.30 |

The Batch API halves these. Each brief differs, so prompt caching saves
little. `--estimate` replaces the table with counted tokens.

## 7. `codex-relative-time`

The rule reads only what the bundle would show (`include`, after `exclude` and
`excludeParagraphs`) and flags phrases whose meaning depends on the date they
are read: "N weeks ago", "N months out", "lately", "these days", "right now",
"this week". "The next week" is narrative time and is not flagged. On Supper
Club's codex at release it found ten "N years ago" lines.
