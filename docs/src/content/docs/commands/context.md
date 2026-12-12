---
title: "pinakes context"
---

Assembles what one character can see on one story date: the input for drafting
anything in their voice, whether the drafter is an author or a model.

```sh
pinakes context Jasper --as-of 2026-10-11
pinakes context Jasper --as-of 2026-10-11 --json -o jasper.json
```

**Every tier looks backward.** A character knows what has happened to them, not
what the author has planned, so everything in the bundle has ended on or before
`--as-of`. The command hands the drafter that horizon instead of trusting them
to keep it.

| Tier | What it shows |
| --- | --- |
| Long | The character's codex file, cut to the headings `context.codex` allows |
| Mid | The latest **approved** `character.stretch` on or before the date |
| Short | State events whose span covers the date: the register expression only, unless `--full-state` |
| Affect | Only from a stretch that declares `affect:`, and only when the state falls in a basin: its coordinates and advisory tendencies. With `affect.dynamics` set, the state is replayed forward through chapter events, and the block shows the anchor, events and decay |
| History | Their posts, posts they replied to, posts that mention them, and scenes they were in that have ended (titles only) |

**A date can hold more than one chapter.** Cut by date alone, a bundle for one
chapter shows every scene set on that day, including later chapters, so their
titles and state reach the drafter. Give `--chapter` (with `--story`) when you
draft a chapter: nothing from that chapter on reaches history or the affect
replay, and no state event from a later chapter reaches the short tier. That
chapter's own state stays, as the short tier the scene is drafted from. A
chapter with no story to place it is an error, never a date-only bundle.
`pinakes brief`, `moves`, `sample` and `scene` always cut by their chapter.

Two defaults are deliberately conservative:

- **The codex cut fails closed.** A codex file is written by an author who knows
  the whole series, so nothing in it is shown unless its heading is listed.
  Withheld material is counted, never named, because a heading like "The Online
  Life" is itself a disclosure. A per-character exclusion that no longer matches
  a heading is an error, so renaming a held section cannot quietly un-hold it.
- **Text that names an unended chapter or book is withheld.** Codex prose is
  written with the whole book in view and carries direction like "after Chapter
  15 he must not…". Any shown paragraph, heading, or `frontmatter` value naming
  a chapter that has not ended by `--as-of` is withheld and counted. A heading
  withholds its whole section, subsections included. References are read
  however they are written: `Chapter 15`, `Ch. 15`, `Ch15`, `Chapter Fifteen`,
  `Chapter XV`, `the fifteenth chapter`, lists and ranges like `Chapters 14, 15
  and 16` or `Chs. 14–16`, and explicit `Book 1, Chapter 15`, `Chapter 15 of
  Book Two`, or `book1#ch15`. Chapter numbers repeat across books, so a bare
  reference counts as past only once every book's chapter of that number has
  ended. A whole book (`By Book 3…`) counts as past only once all its chapters
  have ended and a later book has begun. A chapter the records don't know, or
  one named only by position (`the final chapter`), is treated as future.
- **State annotations are off by default.** They are written *about* the
  character and routinely carry things the character does not know ("misses
  her warning text"). `--full-state` includes them with a warning.

```yaml
context:
  codex:
    include: [Overview, Personality, Background, Everyday Life]   # prefix match
    excludeParagraphs: ["**Held"]                                  # held paragraphs inside shown sections
    frontmatter: [personaPublic]
    exclude:
      Oliver: [The Online Life]                                    # per character, by registry name
```

**The affect block is advisory and opt-in by declaration.** It appears only for
a stretch that declared its own `affect:`; a register is never turned into one.
It prints under a header saying the voice guide and register win on any
conflict, and lists `SUGGESTED_TENDENCIES`, not constraints. `context: { affect:
off }` turns it off for the whole universe. See [Affect](/pinakes/affect-simulation/).

The bundle is horizon-safe, not knowledge-safe. It guarantees nothing from the
future; it cannot guarantee the included past contains only what the character
knows. That judgment stays with the author.

## Options

| Option | Required | Default | What it does |
| --- | --- | --- | --- |
| `<character>` | argument |  | Character, by registry name or id |
| `--as-of <date>` | yes |  | Story date to assemble from, YYYY-MM-DD |
| `-r, --root <path>` |  | current directory | Project root directory |
| `-s, --story <name>` |  |  | Story directory or book key (for book-scoped guest character stubs) |
| `-c, --chapter <n>` |  |  | Chapter being drafted (needs `--story`): leave out that chapter and later ones, even on the same date |
| `--json` |  |  | Emit the bundle as JSON instead of Markdown |
| `--full-state` |  |  | Include state-event annotations (authored omnisciently; may exceed what the character knows) |
| `-o, --out <file>` |  |  | Write to this file instead of stdout |

`--story` matters only for a guest character with a book-scoped card (`stories/<story>/characters/<slug>.md`) in more than one book. See [Probabilistic writing](/pinakes/probabilistic-layer/#1-guest--book-scoped-character-stubs-in-context).
