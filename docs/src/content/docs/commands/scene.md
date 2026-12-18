---
title: "pinakes scene"
---

Runs a scene file: [brief](/pinakes/commands/brief/),
[moves](/pinakes/commands/moves/), [sample](/pinakes/commands/sample/),
[compose](/pinakes/commands/compose/) and [draft](/pinakes/commands/draft/) from one place, each stage writing its
files next to the scene file.

```sh
pinakes scene scenes/ch01-kitchen/scene.yaml               # every stage
pinakes scene scenes/ch01-kitchen/scene.yaml --stage brief # one stage
pinakes scene scenes/ch01-kitchen/scene.yaml --estimate    # price the moves stage
```

## The scene file

```yaml
id: kitchen              # lowercase, digits, hyphens; goes into every seed
story: book3             # matched as `brief --story` matches it
chapter: 1
asOf: "2026-11-30"
pov: Emma                # must be one of the characters
beatType: banter         # optional
setupFile: setup.md      # or `setup:` with the text inline
intent: >-               # narrator only; or `intentFile:`
  Emma's Sunday offer goes unanswered.
characters:
  - name: Emma
  - name: Olivia
    presence: remote     # in-room (default) or remote
    knows: >-            # optional: what only she knows going in
      The caterer cancelled on her an hour ago.
    after: [Emma]        # optional: react to earlier characters' observable moves
    writer:              # optional: this character's own model and effort
      model: claude-sonnet-5-5
# optional: reroll, scorer (clef | clef-flash | llm | mock), floor,
# temperature, writingGuide, writingGuideMode (embed | path),
# writer: { model, effort }, drafter: { model, effort, priorChapters }
```

**Setup and intent go to different readers.** Every character's brief carries
the setup, so whatever it says, the characters know. `intent` is where the
scene should land, and it goes only into the handoff, for the narrator: never
into a brief, the writer's requests or the scorer. Put the arc there, not in
the setup. Refining `intent` after sampling updates `intentHash` without
invalidating `specHash` or earlier `stagesRun`.

**`knows` is for one character.** A reveal a character brings into the scene,
a fact the others don't have yet, goes in `knows` on their cast entry. It goes
into their brief, under the setup, and into their scorer's setup, so a move
that says it isn't masked as knowledge they lack. No other brief and no
handoff gets it; their moves carry whatever they say of it. Put it in the
setup and everyone reaches the turn first; put it in `intent` and the one
character who should make it can't.

**Reactive waves (`after:`).** Listing other cast members in `after:` runs the
scene in topological waves: wave 0 runs `brief` → `moves` → `sample` first,
and later waves receive strictly the **observable surface** (`say`, plus
`physicalTell` if in-room) of the characters they depend on—never their
interiority, `knows`, or scene `intent`.

**Each character is a separate request.** The moves stage sends one request
per character, carrying only that character's brief, and runs up to
`probabilistic.writer.concurrency` (default 4) at once. A character's own
`writer` settings win over the scene's; `--model` wins over both.

A **remote** character's brief tells them they're not in the room, so their
moves aim at what they'd send. In the handoff they keep what they say and lose
their physical tell.

## Stages and files

| Stage | Reads | Writes |
| --- | --- | --- |
| `brief` | the scene file, the universe | `briefs/<character>.md`: the prompt the writer sees |
| `moves` | the briefs | `moves/<character>.json`, from the blind writer |
| `sample` | `moves/` | `rolls/<character>.json`, seeded `book:chapter:date:character:scene[:reroll]` |
| `compose` | `rolls/`, `intent` | `handoff.md`, `handoff.json` (warns on overlapping physical tells; `writingGuideMode: path` references the guide by path) |
| `draft` | `handoff.*`, writing guide, prior chapter prose | `draft.md`, from the blind narrator drafter (also runnable via [`pinakes draft`](/pinakes/commands/draft/)) |

Every run writes `manifest.json`: the character-facing scene hash (`specHash`),
the separate `intentHash`, the stages run, per-character brief/moves/roll
provenance, and `draft` provenance (handoff hash, model, tokens, cost).

**Resuming.** Moves files and `draft.md` already on disk are kept, so you can
write or edit them by hand and the API isn't called again. If a brief has
changed since its moves were written, or `handoff.md` has changed since
`draft.md` was written, the stage fails closed rather than proceed with stale
output: delete the file to write it again. `compose` refuses rolls drawn for a
different scene id.

## Options

| Option | Required | Default | What it does |
| --- | --- | --- | --- |
| `--stage <stage>` |  | `all` | One stage, or all: all \| brief \| moves \| sample \| compose \| draft |
| `--model <id>` |  |  | Writer/drafter model for this run (overrides the scene file and pinakes.yaml) |
| `--estimate` |  |  | Count tokens and price the moves stage (or draft with `--stage draft`); generate nothing |
| `-r, --root <path>` |  | current directory | Project root directory |
