---
title: "Getting started"
---

Pinakes is built in TypeScript on Node 22 or later. It uses the
`unified`/`remark` Markdown parser and the official AT Protocol SDKs.

## Installation

```sh
npm install -g @bbthorson/pinakes
```

Or run directly without installing:

```sh
npx @bbthorson/pinakes <command>
```

## Initializing a universe

Bootstrap the standard `lore/`, `codex/`, and `stories/` folders with a default configuration:

```sh
pinakes init my-universe

# Or using npx directly:
npx @bbthorson/pinakes init my-universe
```

Then, from inside the universe:

```sh
pinakes lint      # check continuity
pinakes compile   # write AT Protocol records to records/
```

## Directory layout

A universe uses single-word directory names, so paths stay shell-friendly:

```
my-universe/
├── pinakes.yaml          # Universe configuration
├── CANON_CHANGELOG.md    # Where prose overrode the codex, newest first
├── rules/                # Custom YAML linter rules (optional; init doesn't create it)
├── lore/                 # Rules & patterns
│   └── 01_series_overview.md
├── codex/                # Facts & current state
│   ├── entities.yaml     # Stable ID and alias registry
│   ├── non_entities.yaml # Names that are deliberately not entities
│   ├── characters/       # One file per active character
│   ├── locations/        # One file per location (hours, schedules)
│   ├── antagonists/
│   ├── books/
│   └── series_plan.md, continuity.md, glossary.md, group_dynamics.md
├── stories/              # The narrative corpus
│   └── _story_template/  # Copy it to start a book: stories/01_<title>/
│       ├── chapters/     # Chapter Markdown with YAML frontmatter
│       ├── characters/   # Book-scoped cards for guest characters
│       ├── plot/
│       └── tracking/     # Matrix, timeline ledger, subplot threads, interiority
├── site/                 # A starter reader site (Astro, Cloudflare Workers)
├── .github/workflows/
│   └── rebuild-site.yml  # Rebuilds the site when a chapter falls due
└── records/              # Derived published output (written by compile)
```

`lore/` takes whatever guides you write (a voice guide, a writing guide); only
the series overview ships. Items tracked for custody are registered under
`items:` in `entities.yaml`.

### Why these names

* **`lore/`** holds rules and patterns: how the world works and how its
  characters sound.
* **`codex/`** holds facts and current state. A *codex* is a bound manuscript,
  which suits a structured, authoritative catalog of characters, places, and
  objects.
* **`records/`** is build output, kept at the root and apart from the source.
  It can be deleted at any time; `pinakes compile` rebuilds it.

## The starter site

`site/` is a small Astro site that reads the chapters in place and serves each
one once its frontmatter `publishDate` has passed; a chapter with no
`publishDate` is never served. List a book in `site/src/lib/books.ts` to
publish it. The site is built ahead, so `rebuild-site.yml` checks every hour
for a chapter that is due but not yet live and rebuilds and deploys to a
Cloudflare Worker if one is. Its header comment lists the one-time setup: two
Cloudflare secrets and a `SITE_URL` variable.

## Next steps

* [`pinakes lint`](/pinakes/commands/lint/) for the checks and how to configure them.
* [`pinakes compile`](/pinakes/commands/compile/) for the records it writes.
* [Prose to records](/pinakes/prose-to-records/) for the frontmatter a chapter needs.
