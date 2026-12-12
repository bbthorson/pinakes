---
title: "pinakes compose"
---

Assembles the **Single Narrator Pen Handoff** from the winning moves: the POV
character's whole move, and only the observable surface (`say` and
`physicalTell`) of everyone else. What a non-POV character notices, holds back
or intends is stripped in code, so the narrator can't write what the POV
character couldn't know.

```sh
pinakes compose --pov Emma --moves emma_roll.json marta_roll.json --setup scene_setup.md
```

The detail is in
[Probabilistic writing](/pinakes/probabilistic-layer/#4-single-narrator-pen-handoff-pinakes-compose).

## Options

| Option | Required | Default | What it does |
| --- | --- | --- | --- |
| `--pov <character>` | yes |  | POV character (receives full interiority; all others stripped to observable surface) |
| `--moves <files...>` | yes |  | One or more SampleRollLog or WinningCharacterMove JSON files |
| `--setup <file>` |  |  | Scene setup file |
| `--setup-text <text>` |  |  | Inline scene setup text |
| `--writing-guide <file>` |  |  | Path to writing guide (overrides pinakes.yaml) |
| `--intent <file>` |  |  | Narrator-only direction for the scene (never sent to a character) |
| `--intent-text <text>` |  |  | Inline narrator-only direction |
| `--book <key>` |  |  | Book key metadata |
| `--chapter <num>` |  |  | Chapter number metadata |
| `--as-of <date>` |  |  | Story date metadata |
| `--json` |  |  | Emit bundle as JSON instead of Markdown |
| `-o, --out <file>` |  |  | Write output to this file instead of stdout |
| `-r, --root <path>` |  | current directory | Project root directory |
