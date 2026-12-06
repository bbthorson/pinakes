---
title: "pinakes init"
---

Creates a universe from the Pinakes template.

```sh
pinakes init my-universe
```

It copies `pinakes.yaml`, the `lore/`, `codex/` and `stories/_story_template/`
scaffolding, and a starter reader site in `site/` with a scheduled rebuild
workflow in `.github/workflows/rebuild-site.yml`. See
[Getting started](/pinakes/getting-started/#directory-layout) for the tree.

**It never replaces a file you have.** If any file the template would write
already exists (a `pinakes.yaml`, a `README.md`, a second `init` in the same
universe), `init` lists them, writes nothing at all, and exits 1. Move them
aside or start in an empty directory. The one exception is `.gitignore`: yours
is kept, and the template's is only added where there is none.

## Options

| Option | Required | Default | What it does |
| --- | --- | --- | --- |
| `[directory]` | argument | `.` | Directory to initialize (defaults to current directory) |
