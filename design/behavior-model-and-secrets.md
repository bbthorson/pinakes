---
title: Behavior model and dated secrets — a character model that survives generation
status: proposed
implemented_in: []
date: 2026-12-05
driver: Bardcast chapter generation (M5) on Pinakes; Supper Club Secrets as the precedent
depends_on: affect-dynamics.md (declared affect, baselines, basins)
---

# Behavior model and dated secrets

## Decisions

Proposed 2026-12-05. Nothing here is built. Settled in discussion before the
draft, and recorded so the open questions below don't reopen them:

- **2026-12-05. Craft is Pinakes'; genre is the universe's** (§2). Pinakes
  ships rules about how prose is made. A universe declares what its genre owes
  the reader. Fair-play clueing is genre, not craft.
- **2026-12-05. A character is a behavior model, not a trait list** (§3). Closed
  trait axes are a measuring instrument (§4), never the model itself. It is
  called a *behavior* model, not a voice model, because in Bardcast "voice"
  means audio (`voice.profile`, the cloned voice), and Bardcast already has a
  `BehaviorModel` meant for exactly this. That type grows; nothing competes
  with it.
- **2026-12-05. A contradiction has a source** (§3.3): `declared` by an
  author, or `inferred` from evidence. Bardcast's contradictions are inferred
  and stay emergent; the player does not author them, but may absorb one into
  their own sheet (§3.3).
- **2026-12-05. Secrets are revealed over time, to particular people** (§5).
  Held material gets a holder, a list of who knows it, and a reveal point, and
  `context` withholds by all three.

## 1. Why

Pinakes already enforces much of a house standard: the as-of bundle and its
chapter horizon, Scene Mode's per-character firewall (`brief`, `sceneRun`),
held-secret leak checks, prose triage. What it can't carry yet is the part of
a standard that lives in a **voice guide**: how a character speaks in each
register, the contradiction that keeps them from being one-note, what they
won't talk about, and how they change. Today that is prose in a universe's
`lore/`, which `context` never reads, so a generator either gets none of it or
gets all of it unfiltered.

Bardcast is the forcing case. Its chapter writer (M5) should be built on
`sceneRun` rather than a second pipeline, but its characters are described by
eight closed trait axes with one value each. Measured against a voice-guide
entry, that loses the registers, the either/or under pressure, the
contradiction, the silences, the arc and the exemplars. This doc gives both
products one schema to fill from opposite ends: an author writes it; play
infers it.

## 2. Craft and genre

| Layer | Owner | Examples |
|---|---|---|
| **Craft** | Pinakes core | AI-tells taxonomy, closers, cut seams, the as-of firewall, held secrets, "show the voice, don't explain it" |
| **Genre** | The universe (`pinakes.yaml` `genre:`) | Fair-play clueing, a tone ceiling, sensory anchors (food in a cozy, weather in a quest), structural units |

Precedence follows the affect precedent ("advisory: the voice guide and
register win on any conflict"): a universe may tighten a craft rule, may not
loosen the firewall or held secrets, and must say which of its genre rules are
advisory. Shared **genre packs** (a universe `extends:` one and overrides
entries) are deferred until a second universe of the same genre exists; until
then a pack would be a guess.

The trait axes of §4 are genre too. A quest's `loyalty: liege` has no meaning
at a dinner table.

## 3. The behavior model

One per character, in codex frontmatter or a `voice:` block in the character's
codex file, following the rule of using frontmatter where possible. It is the
structured form of what a voice guide says in prose; it has nothing to do with
how a character sounds in audio. Every entry
is **dated** and every entry is **subject to the held rules** of §5.

```yaml
behavior:
  core: "Dry; performs expertise, then translates when he loses the room."
  registers:
    public:
      description: "Jargon first, one-line translation after."
      exemplars:
        - { line: "The variance is non-trivial. … It's broken.", source: ch04 }
    private:
      description: "Understatement and needling."
      exemplars: [...]
    under_pressure:
      modes:                      # either/or, not one value
        - { name: presses, description: "One question, short declaratives, until it resolves." }
        - { name: breaks,  description: "Anger that turns moral, not logical." }
  silences:
    - "Goes quiet when the topic is taste or feelings."
  contradiction:
    source: declared              # declared | inferred
    surface: "Evangelizes owning less."
    hidden:  { secret: char-a-collection }   # a §5 secret id, never inline text
    howItShows: "The aesthete slips mid-word and corrects to the engineer."
  arc:
    - { from: book1, note: "Has to be convinced; then essential." }
    - { from: book3, note: "Admits some things can't be optimized." }
  directives:
    - { until: book2, text: "No further glimpses of the hidden half this run." }
```

The example is invented. Notes on the shape:

- **Registers are keys a universe declares** (`registers:` in `pinakes.yaml`),
  not a fixed three. Supper Club Secrets uses public / private / under
  pressure; another universe may want a fourth.
- **Exemplars cite a source.** An exemplar with no chapter or reply behind it
  is a guess wearing quotation marks, and `lint` reports it. Exemplars are also
  checked against the ban on reusing catalogued lines in new prose, so a
  generator gets them as calibration, never as text to repeat.
- **`hidden` always points to a §5 secret.** That puts the hidden half of every
  contradiction under the same horizon and knowledge rules as any other secret.
  A hidden half written inline is a lint error.
- **`arc` and `directives` are dated.** `context --as-of` includes only entries
  whose `from` has passed and whose `until` hasn't, the same horizon logic the
  chapter horizon uses today.

### 3.1 In `context` and `brief`

The bundle gains a `## Behavior` section: the core voice, the register the scene
puts the character in (from the chapter's `registers:` or the brief's setup),
that register's description, modes and exemplars, the active directives, and
the arc so far. Per Scene Mode, each character's brief carries only their own
behavior model; a hidden half the character holds is shown to *that character* as
something to protect (`holdBack`), never to anyone else.

### 3.2 As a check

`reviewPrepass` can score a drafted line against the register it claims to be
in: classify the line on the universe's trait axes (§4) and compare the result
with the register's evidence or declared description. This is the Supper Club
use: the author declares the model, and traits only check it.

### 3.3 Declared vs inferred

`source: declared` is authored and trusted. `source: inferred` (Bardcast) is
proposed by a classifier from evidence and carries the evidence count and the
divergence that produced it. `context` labels inferred entries as such, and a
generator treats them as advisory, the way it treats affect. An inferred entry
the player chose to keep (Bardcast's bring-home) stays `inferred` and gains
`confirmedBy` and a date: the player accepted it, but no one authored it.

## 4. Trait axes as evidence

A universe declares closed **trait axes** (`traits:` in `pinakes.yaml`): a
question and a set of options, the shape Bardcast's `traits.ts` uses, because a
decision model such as Clef can only pick among listed options.

Two changes from Bardcast's current use:

1. **Keep the distribution.** Clef returns calibrated probabilities across
   every option. Storing one value and one confidence throws away the
   information a contradiction is made of ("70% wry, 25% terse").
2. **Tag every observation with its register.** A line is evidence about the
   register it was spoken in. An inferred contradiction (§3.3) is a sustained
   divergence between registers' distributions, never a single reading.

Proposed record: `character.traitObservation { character, register, axis,
distribution, source (chapter or reply ref), createdAt }`, append-only, with the
behavior model's inferred entries derived from it. Whether this is a Pinakes
record type or Bardcast app state is open (§7 q2).

## 5. Dated secrets

Held material exists in two unconnected places today:

- `probabilistic.heldSecrets`: an id, terms, `holdUntil` (book, chapter or
  date), and `isConstraintActive` failing closed when `holdUntil` is missing.
  `brief` and the review runner use it to mask moves and score leaks.
- `context.codex.exclude` and `excludeParagraphs`: static. A heading excluded
  for a character is excluded forever, whatever `holdUntil` says.

So a secret can be released for leak checks while `context` still withholds
it, or the reverse, and nothing reports the difference. This proposal makes
the secret the single source and makes both mechanisms read it:

```yaml
secrets:
  - id: char-a-collection
    holder: CharA
    description: "..."
    terms: [...]
    codex: { character: CharA, headings: ["The Collection"] }   # what context withholds
    knownBy:
      - { character: CharB, from: { book: book1, chapter: 12 }, how: suspects }
    revealAt: { book: book4 }      # to the reader; omitted = held indefinitely
    checkFields: [say, tactic, physicalTell]
```

- **`revealAt` replaces `holdUntil`** and keeps its fail-closed reading: an
  omitted reveal point means always held.
- **`knownBy` is per character and dated.** Scene Mode already gives each
  character only their own state; with this, a character's bundle can include
  a secret they have learned while every other bundle still withholds it, and
  the reader-facing horizon is unaffected. `how` distinguishes `knows` from
  `suspects`, which a generator treats differently.
- **`codex:` ties the secret to the headings `context` withholds**, replacing
  the per-character `exclude` list. A heading that is excluded but not owned by
  a secret stays possible (not every exclusion is a secret), but `lint` warns.
- **Lint fails** on: a contradiction whose `hidden` names no secret; a secret
  whose `codex` heading doesn't exist; a `knownBy` entry dated after
  `revealAt`, which is redundant and probably a typo.

### 5.1 Migration

This changes `pinakes.yaml`'s shape and is a major version. The acceptance test
is mechanical: for every character and every `--as-of` date with a compiled
record, Supper Club Secrets' Book 1 and Book 2 context bundles must be
byte-identical before and after migration. Any difference is either a bug or
material that was already wrongly withheld or released, and each one is
resolved by the author, not by the migration.

## 6. What Bardcast gets

Bardcast's side is in its own doc (`docs/behavior-model-and-secrets.md`): DM
prompts carry a register, whispered replies go to a narrower space, the story
engine proposes reveals to the DM, and a generated chapter is leak-checked
before it is rendered. From Pinakes it needs:

- the library calls (`openMemoryUniverse`, `context`, `sceneRun`,
  `reviewPrepass`) to accept a universe projected from its store, which they
  already do;
- the behavior model, trait axes and secrets of §3–5 in that projection;
- a leak check usable on a whole generated chapter, not only on brief moves,
  that returns which secret leaked and at what probability.

## 7. Open questions

1. **Where the behavior model lives in Supper Club Secrets.** Its voice guide
   is lore prose, partly held. The recommendation is to generate the structured
   model from the guide, have the author review it, and keep the guide as the
   version the author writes in, with a lint that reports where the two have
   drifted apart. Not yet decided.
2. **`traitObservation`: record type or app state?** A record makes inferred
   contradictions auditable and portable; it also makes every reading of a
   player permanent once published.
3. **Reveal granularity.** `revealAt` is to the reader. Does a universe need
   partial reveals (a secret revealed to the reader as a glimpse before it's
   named), or is that a `directives` matter?
4. **Exemplar reuse.** A generator calibrating on exemplars will drift toward
   them. Is the existing reuse check (six-gram scan in `prose-check`) enough,
   or does generation need its own gate?
