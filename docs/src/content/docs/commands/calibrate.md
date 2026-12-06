---
title: "pinakes calibrate"
---

Measures how well each decision scorer agrees with labelled beats, so the
thresholds in `probabilistic:` can be set from evidence.

```sh
pinakes calibrate -d calibration_beats.jsonl --scorers clef-flash,clef
```

The dataset is JSONL, one labelled question per line. See
[Probabilistic writing](/pinakes/probabilistic-layer/#6-calibration-pinakes-calibrate--pinakesyaml).

## Options

| Option | Required | Default | What it does |
| --- | --- | --- | --- |
| `-d, --dataset <file>` | yes |  | Path to JSONL calibration dataset |
| `--scorers <list>` |  | `clef-flash,clef` | Comma-separated scorers: clef-flash,clef,mock,llm |
| `--json` |  |  | Emit JSON report instead of Markdown |
| `-o, --out <file>` |  |  | Write report to this file instead of stdout |
| `-r, --root <path>` |  | current directory | Project root directory |
