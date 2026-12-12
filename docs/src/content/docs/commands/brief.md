---
title: "pinakes brief"
---

Assembles a Scene-Mode **3-Move Character Brief** prompt for each character in a
scene: what that character can see on the scene's date (their own
[`context`](/pinakes/commands/context/), never `--full-state`), plus the scene
setup, and the contract for three candidate moves (`A`, `B`, `C`). The agent
drafting the scene fills the moves in; [`sample`](/pinakes/commands/sample/) then
picks one.

```sh
pinakes brief -s book2 -c 6 --as-of 2026-10-12 --characters "Emma,Marta" \
  --setup scene_setup.md -o scratch/briefs/
```

The firewall is enforced in code: one character's brief holds nothing from
another character's private state, from `interiority/`, from a chapter that
has not ended by `--as-of`, or from this chapter or a later one set on the same
day. The detail is in
[Probabilistic writing](/pinakes/probabilistic-layer/#2-scene-mode-3-move-character-brief-pinakes-brief).

## Options

| Option | Required | Default | What it does |
| --- | --- | --- | --- |
| `-s, --story <name>` | yes |  | Story directory name or book key |
| `-c, --chapter <num>` | yes |  | Target chapter number |
| `--as-of <date>` | yes |  | Story date, YYYY-MM-DD |
| `--characters <list>` | yes |  | Comma-separated list of characters in the scene |
| `--setup <file>` |  |  | Markdown/text file describing the immediate scene setup |
| `--setup-text <text>` |  |  | Inline scene setup text |
| `--beat-type <type>` |  |  | Optional beat type for briefRouting (e.g. banter, plot-pivot, snap-reaction) |
| `-r, --root <path>` |  | current directory | Project root directory |
| `--json` |  |  | Emit bundles as JSON instead of Markdown |
| `-o, --out <dir>` |  |  | Write one file per character into this directory |
