---
title: Probabilistic writing & six-lens review
description: Scene-Mode 3-move character briefs, Clef decision scoring, seeded sampling, POV-locked narrator handoff, and the six-lens temporal review board.
---

Pinakes includes an optional **probabilistic writing and editorial layer** built on top of the deterministic core (`lint`, `compile`, `context`, affect replay, and `prose-check`). Every existing command and record schema remains 100% backward-compatible.

## 1. Guest / book-scoped character stubs in `context`

Minor or guest characters registered in `codex/entities.yaml` without a full series codex file can carry a lightweight book-scoped card at `stories/<story>/characters/<slug>.md`.

`pinakes context` falls back to book-scoped stubs automatically and applies the exact same `context.codex` include/exclude/paragraph and chapter-horizon withholding rules as series codex files. Use `--story <name>` to disambiguate when two books define stubs for the same character:

```sh
pinakes context "Marta Diaz" --as-of 2026-10-12 --story book2
```

## 2. Scene-Mode 3-Move Character Brief (`pinakes brief`)

`pinakes brief` enforces the **Scene-Mode information firewall in code**: each character receives strictly their own `pinakes context <Name> --as-of <date>` with `fullState: false` (never `--full-state`, never `interiority/`, never other characters' private state, never future chapters) plus the immediate scene setup.

```sh
pinakes brief -s book2 -c 6 --as-of 2026-10-12 \
  --characters "Emma,Marta" \
  --setup scene_setup.md \
  -o scratch/briefs/
```

Each character produces a **3-Move Character Brief** (`A`, `B`, `C`) matching `{ id, tactic, notice, say, holdBack, physicalTell }`.

### Writing the moves (`pinakes moves`)

Whoever writes the three moves sees what they're given. Written by hand, in a session that has read the book's plan, a move can lean on things the character doesn't know yet. `pinakes moves` calls a model with the character's brief prompt as its only message: no system prompt, no plan, no other character. The reply is held to the moves schema with structured output and checked again on arrival.

```sh
pinakes moves -s book3 -c 1 --as-of 2026-11-30 --characters "Emma,Olivia" \
  --setup scene_setup.md --estimate          # count tokens and price it, generate nothing
pinakes moves -s book3 -c 1 --as-of 2026-11-30 --characters "Emma,Olivia" \
  --setup scene_setup.md -o scratch/moves/
```

It fails closed: no key in `probabilistic.writer.apiKeyEnv`, a refusal, a `max_tokens` stop, a reply that isn't a valid brief, or three moves all masked by held-secret rules is an error, never a retry. See [`pinakes moves`](/pinakes/commands/moves/) for the configuration and the cost estimate.

### Cognitive-State Brief Routing (`probabilistic.briefRouting`)

You can optionally configure `probabilistic.briefRouting` in `pinakes.yaml` to map a character's current affect attractor basin (`depressive-exhaustion`, `hyper-vigilant`, `grounded-stoic`, etc.), scene `beatType` (`--beat-type`), scope (`main` vs. `guest`), or character name to a recommended `model` and `reasoningEffort` (`none` | `low` | `medium` | `high`). Each prompt bundle carries its resolved `route`, and `briefModel` / `reasoningEffort` are preserved in `SampleRollLog` for auditing A/B runs.

## 3. Clef Scoring, Pre-Sampling Mask & Seeded Sampler (`pinakes sample`)

Because generative LLMs are poorly calibrated when scoring their own options, `pinakes sample` supports a pluggable `DecisionScorer` with a first-class **Cloudflare Clef** adapter (`@cf/cloudflare/clef`, `@cf/cloudflare/clef-flash`, or any Jev-API endpoint) plus local `mock` and generic LLM fallbacks.

Before sampling, Pinakes evaluates active `doNotReveal` and `heldSecrets` rules (`holdUntil` aware) both deterministically and (when using a scorer) via binary semantic gates in the same batched pass, zeroing out moves that prematurely reveal held beats.

Each rule is checked against the move fields in its `checkFields` (default `say`, `tactic`, `physicalTell`):

- **`terms`** match as whole words or phrases, ignoring case: `"trust fund"` masks "Trust fund kid" but not "trust funding".
- **`patterns`** are regular expressions, also matched ignoring case. Use them when the secret is a relation rather than a word. An invalid pattern masks every move (fail closed).
- **`description`** is what the semantic gate asks the scorer about, and what `review --prepass` checks a chapter for. It is never put in a brief.
- **`holdUntil`** (`book`, `chapter`, `date`) is when the rule stops applying. Omitted, it applies forever.

A term that also names something the story shows openly masks every move that mentions it. If a family name is on the page but the character's tie to it is secret, hold the tie, not the name:

```yaml
probabilistic:
  heldSecrets:
    - id: char-b-family
      description: "That CharB is an Ashby by birth. Naming the Ashbys as hosts is not a leak; linking CharB to them is"
      terms: ["CharB Ashby", "born an Ashby"]
      patterns:
        - '\b(?:his|CharB[''’]s)\s+(?:own\s+)?(?:family|parents|cousins?)\b[^.!?\n]{0,60}\bAshbys?\b'
      holdUntil: { book: book6 }
```

The sampler draws deterministically using `sha256("<book>:<chapter>:<date>:<character>[:scene][:reroll]")`. Without `--scene` the seed is the one earlier releases used, so a recorded roll reproduces; give two scenes on the same chapter and date their own ids so they don't draw the same `u`. It applies a plausibility `floor` (default `0.08`) and `temperature` (default `0.85`, configurable per `beatType`), and emits a structured roll log:

```sh
pinakes sample -b emma_brief.json --scorer clef --beat-type plot-pivot --log emma_roll.json
```

## 4. Single Narrator Pen Handoff (`pinakes compose`)

`pinakes compose` assembles a POV-locked Narrator input bundle from winning moves:
- The **POV character** receives their full winning move (`tactic`, `notice`, `say`, `holdBack`, `physicalTell`).
- Every **non-POV character** has `notice`, `holdBack`, and `tactic` **stripped in code**, exposing only their observable surface (`say` + `physicalTell`).
- **Intent** (`--intent`, or `intent:` in a scene file) is the author's direction for where the scene should land. It goes into the handoff for the narrator only, never into a brief, the writer or the scorer, so the arc can steer the prose without the characters knowing it.
- A **remote** non-POV character (`presence: remote` on the move, `--remote` on `scene-run`, or in a scene file) loses `physicalTell` too: in a group chat or on a call, the POV character sees only what they send. The handoff adds a guidance line saying so.

```sh
pinakes compose --pov Emma --moves emma_roll.json marta_roll.json --setup scene_setup.md
```

The handoff can go to a narrator you choose, or to the blind narrator drafter: [`pinakes draft`](/pinakes/commands/draft/) (a scene file's `draft` stage) sends it, with the writing guide and the prior chapter's prose and nothing else, and writes `draft.md`. Prose that matches an active held-secret rule is refused, not written.

## 5. Six-Lens Temporal Review Board (`pinakes review`)

`pinakes review` assembles exact, non-overlapping Author-Mode temporal slices for six distinct lenses:

1. `backward-short`: target chapter + `N` prior chapters + writing guide.
2. `backward-mid`: target chapter + book bible + voice guide + latest stretches + compiled **First-Appearance Entity Ledger** (`records/series/entity_first_appearances.json`, filtered strictly to `<= ch - 1`).
3. `backward-long`: target chapter + compiled records summary + series codex + held-secret policy.
4. `forward-short`: target chapter + upcoming outline beats (next 1–4 chapters).
5. `forward-mid`: target chapter + full book outline + subplot threads + scene-relevant `interiority/` maps.
6. `forward-long`: target chapter + `series_arcs` + `series_plan`.

```sh
pinakes review -s book2 -c 6 --lens all -o scratch/review/
pinakes review -s book2 -c 6 --prepass
```

`--prepass` runs a single batched Clef call (up to 64 typed binary/enum/scale questions: held-secret leaks, POV slips, tone ceiling, clue telegraphing, and ambiguous `prose-check` + `craftVocabulary` triage) with `clef-flash` → `clef` 27B → full-LLM escalation and precedence merging (`firewall > continuity > arc-fair-play > craft`) highlighting multi-lens convergence.

## 6. Calibration (`pinakes calibrate`) & `pinakes.yaml`

Configure the layer under the optional `probabilistic:` block in `pinakes.yaml` (see `template/pinakes.yaml` for all defaults), and verify threshold calibration against a JSONL dataset of labeled beats:

```sh
pinakes calibrate -d calibration_beats.jsonl --scorers clef-flash,clef
```

## 7. Scene files (`pinakes scene`)

A scene file holds what every stage above needs, once: the story, chapter, date, POV, setup, cast with each character's presence, and the scene id that goes into the seed.

```yaml
# scenes/ch01-kitchen/scene.yaml
id: kitchen
story: book3
chapter: 1
asOf: "2026-11-30"
pov: Emma
setupFile: setup.md
characters:
  - name: Emma
  - name: Olivia
    presence: remote
```

```sh
pinakes scene scenes/ch01-kitchen/scene.yaml              # brief, moves, sample, compose
pinakes scene scenes/ch01-kitchen/scene.yaml --stage brief
pinakes scene scenes/ch01-kitchen/scene.yaml --estimate
```

The setup goes to every character; `intent` goes only to the narrator; `knows` on a cast entry goes only to that character's brief and scorer. Each character's moves are a separate request with only their own brief, and a character can have their own writer model. Each stage writes its files next to the scene file and reads the previous stage's, so you can stop, edit a file and resume. See [`pinakes scene`](/pinakes/commands/scene/).
