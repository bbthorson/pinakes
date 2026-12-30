---
title: "pinakes lint"
---

Scans the creative layers of your project, parses chapter frontmatter, resolves names against the codex registry, and checks for timeline or co-presence violations.

```sh
pinakes lint --root .
```

## Diagnostic output example
```
======================================================================
PINAKES CONTINUITY CHECK
======================================================================

📁 stories/book1/chapters/ch11_the_empty_stall.md:
  :18   [unresolved-entities] 🔴 ERROR: Unresolved reference to character 'Paolo Ferrante' in field 'characters_referenced'

📁 stories/book1/chapters/ch17_sharpening_the_knives.md:
        [co-presence-conflict] 🟡 WARNING: Co-presence conflict: Character 'Emma' is present in Chapter 17 (Distributed) and Chapter 14 (Emma's Apartment) at the same time.

FAIL — pinakes found errors.
```

## Built-in checks
* **Entity Resolution:** Verifies that every character, location, and item mentioned in chapter frontmatter exists in `entities.yaml` or is explicitly ignored in `non_entities.yaml`.
* **Sequential Timelines:** Ensures every chapter has a date, and that start dates do not retrogress across sequential chapters. The two are separate rules (`missing-date` and `non-sequential-dates`), so relaxing the ordering check leaves undated chapters reported.
* **Calendar & Day-of-Week:** Verifies that chapter frontmatter `day:` (e.g. `Saturday`, `Monday → Wednesday`) matches the actual weekday of ISO `date:` (`day-of-week-mismatch`, error), and warns when weekend chapters (`Saturday`/`Sunday`) contain weekday-only phrases (`after-school`, `school pickup`, `morning commute`, `rush hour`) outside dialogue referencing another day (`weekend-weekday-phrase`, warning).
* **Codex Clock:** Codex text that `pinakes context` shows reaches the bundle of every date unchanged, so a clock-relative phrase in it (`three weeks ago`, `eight years now`, `lately`, `right now`, `this week`) is true on one date and stale on the rest (`codex-relative-time`, warning). Only included text is read: a held section or paragraph is neither flagged nor quoted.
* **Co-Presence Conflicts:** Flags physical impossibilities, such as a character being marked as present in two distinct locations at the same time. Two chapters on one day whose `time:` values share no hour (`morning`, `evening`) don't conflict; a time it can't read counts as any time.
* **Per-Character Summaries:** Every name in a chapter's `on_page_summary_for:` must be a registered character in its `characters_present`, with text (`on-page-summary-for`, an error that can't be turned off). `compile` reports it too.
* **Custody Resolution:** Verifies that every item and holder named in a chapter's `custody:` block resolves, so a hand-off is never silently dropped.
* **Stretch Horizon:** Verifies that a character stretch cites only records that have ended by its `asOf` date, so a character never draws on what hasn't happened yet.
* **Affect Declarations:** Every `affect:` label in a chapter or stretch must be in the affect vocabulary (the core labels — including `focused`, `proud`, `guilty`, and `stricken` — plus `affect.labels` in `pinakes.yaml`), and every numeric value an integer in [−100, 100]. An unknown label is never scored as neutral: the chapter emits no affect event for it (`affect-label-unresolved`, a warning) and the stretch compiles with no coordinates (`stretch-affect-unresolved`, an error). A chapter's affect is a transition or a numeric delta, a stretch's one label or triple (`affect-malformed`), and a chapter declaring affect for a character with no `registers:` entry there is a warning (`affect-declared-no-register`). Codex `affectBaseline` and `affectHalfLifeScale` are checked too. With `affect.dynamics.discontinuity` set, a declaration that disagrees with the replayed state is a warning (`affect-discontinuity`), with crisis/shock tolerance via `affect_shock: true` frontmatter or a widened (2×) threshold on `Bad Guys Close In` / `All Is Lost` / `Catalyst` beats. See [Affect](/pinakes/affect-simulation/).
* **Frontmatter Integrity:** A chapter whose frontmatter is not valid YAML is an error, and a file in `chapters/` with no `chapter` key is a warning. Either would otherwise drop out of every check.
* **Unique Chapters:** Two chapter files in one story with the same `chapter` number are an error, since chapter numbers become record ids.
* **Registry Conflicts:** One alias claimed by two entities of the same type is an error, and the alias resolves to neither until one entry drops it. A character and a place may share a name. An id registered twice is also an error.
* **Character Accounts:** A character's `did` and `handle` live on its `entities.yaml` entry. A DID atproto would reject (any method but `did:plc` and `did:web`, or a malformed one) is an error, and so is a handle that is not one DNS label (`emmacooks`, not `emmacooks.example.com`). So is one DID or handle on two characters, either one on a place or item, or either one left in codex frontmatter. Only syntax is checked; `lint` never resolves anything, so it stays offline. `compile` reports all of these too.
* **Registry Validity:** An `entities.yaml` entry that is missing `id`, `type` or `displayName`, or has a field of the wrong type, is an error. It is left out of the registry, and `lint` would otherwise pass with the entity silently missing.

Severities are set per rule under `rules:` in `pinakes.yaml`, and a `rules:` block only needs the rules you change: the rest keep their defaults. The full table is in [Continuity and drift](/pinakes/continuity-and-drift/#the-built-in-rules).

## Custom YAML rules
Authors can write custom rules in the `rules/` directory to enforce style guidelines or state transitions:

`paths.rules` is a **glob, not a directory** — use `rules/*.yaml`. A bare
`rules` matches the directory itself and fails `lint`. So does a glob that
matches no files, and any rule file that cannot be loaded: invalid YAML, the
wrong shape, a `pattern` that is not a valid regex, or a rule that could never
check anything. A rule that silently stopped running would be worse than none.

```yaml
# rules/voice-register.yaml
name: "voice-register-transitions"
description: "Verify that character registers only transition to valid states"
severity: error
selector: "stateEvent"
validate:
  field: "register"
  pattern: "^(public|private|under-pressure)$"
```
