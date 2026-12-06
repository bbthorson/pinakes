# 🏛 Pinakes Universe Template

This is the canonical folder structure and configuration boilerplate for a **Pinakes** fictional universe. It comes pre-scaffolded with directories and templates for managing world lore, encyclopedia metadata (codex), stories, and validation rules.

---

## 📂 Folder Layout

*   `lore/` — Tone rules, audience guides, and character voice registers.
*   `codex/` — Canonical data sheets for characters, locations, and items, resolved against `entities.yaml`.
*   `stories/` — Creative drafts and tracking matrices (timeline ledger, subplot threads).
*   `records/` — Compiled, AT Protocol-compliant JSON records (generated automatically on compile).
*   `site/` — Astro reader site with `standard.site` publishing.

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

### 5. Publish on a Schedule
`.github/workflows/rebuild-site.yml` builds the site and deploys it to a
Cloudflare Worker that serves static assets (`site/wrangler.toml`). It
rebuilds on every push to `main`, and once an hour it checks the live site for
any chapter whose `publishDate` has passed but has no page yet, and rebuilds if
it finds one. A chapter therefore goes live within about an hour of its date
with nobody pushing anything. For a drop that must land on the minute, add a
cron line for it; the workflow's comments show how.

One-time setup:

1. Rename the Worker in `site/wrangler.toml`.
2. In the repository's **Settings → Secrets and variables → Actions**, add the
   secrets `CLOUDFLARE_API_TOKEN` (a token with *Edit Cloudflare Workers*) and
   `CLOUDFLARE_ACCOUNT_ID`, and the variable `SITE_URL`: the site's address,
   such as `https://<name>.<you>.workers.dev` or your own domain.

Deploy only through this workflow. If you also connect the Worker to the
repository in Cloudflare (Workers Builds), a push can overwrite a drop's
rebuild with a build made before the drop.
