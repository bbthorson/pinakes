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

An existing `.gitignore` of yours is kept; the template's is only added where
there is none.

## Options

| Option | Required | Default | What it does |
| --- | --- | --- | --- |
| `[directory]` | argument | `.` | Directory to initialize (defaults to current directory) |
