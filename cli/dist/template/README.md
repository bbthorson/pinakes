# 🏛 Pinakes Universe Template

This is the canonical folder structure and configuration boilerplate for a **Pinakes** fictional universe. It comes pre-scaffolded with directories and templates for managing world lore, encyclopedia metadata (codex), stories, and validation rules.

---

## 📂 Folder Layout

*   `lore/` — Tone rules, audience guides, and character voice registers.
*   `codex/` — Canonical data sheets for characters, locations, and items, resolved against `entities.yaml`.
*   `stories/` — Creative drafts and tracking matrices (timeline ledger, subplot threads).
*   `records/` — Compiled, AT Protocol-compliant JSON records (generated automatically on compile).
*   `site/` — Astro reader site with `standard.site` publishing and Keystatic CMS pre-configured.

---

## ⚡ Quick Start

### 1. Initialize Your Universe
To create your own universe from this boilerplate, click the **"Use this template"** button at the top right of this GitHub page, or bootstrap it locally using the CLI:

```sh
npx @bbthorson/pinakes init my-universe
```

### 2. Lint and Validate
Verify continuity, chronology, and physical co-presence constraints:

```sh
npx @bbthorson/pinakes lint
```

### 3. Compile to Database Records
Extract and export narrative events and profiles into portable Lexicon JSON formats:

```sh
npx @bbthorson/pinakes compile
```

### 4. Serve the Reader Site
The site in `site/` serves a book only once you list it in
`site/src/lib/books.ts` with `published: true`, and a chapter only once its
`publishDate` has passed. A chapter with no `publishDate` is never served. The
site is static, so rebuild it at each drop. Before release, check what readers
will see:

```sh
cd site
npm run review                      # every chapter, whatever its date
PINAKES_AS_OF=2026-10-11 npm run build   # the site as it will stand that day
```

Both put a banner and a `noindex` on every page, so neither can pass for the
real site.
