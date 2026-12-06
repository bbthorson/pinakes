---
title: "pinakes renumber"
---

Shifts a run of chapters up or down: renames the files, rewrites each one's
frontmatter `chapter`, and updates `Chapter <Word>` headings. It then lists the
`Ch N` references in the story's outline, audit notes and `tracking/` files that
may now point at the wrong chapter, for you to review. It never rewrites those.

```sh
pinakes renumber -s book1 --from 12 --delta +1 --dry-run
pinakes renumber -s book1 --from 12 --delta -1
```

Run it with `--dry-run` first. Record ids come from chapter numbers, so
renumbering a published book changes ids that are already out: recompile and
check what your publishing step does with the old ones.

## Options

| Option | Required | Default | What it does |
| --- | --- | --- | --- |
| `-s, --story <name>` | yes |  | Story directory name or book key |
| `--from <num>` | yes |  | First chapter number to shift (inclusive) |
| `--delta <offset>` | yes |  | Chapter offset (e.g. +1 or -1) |
| `--dry-run` |  |  | Preview changes and stale references without modifying files |
| `--json` |  |  | Emit structured JSON report |
| `-r, --root <path>` |  | current directory | Project root directory |
