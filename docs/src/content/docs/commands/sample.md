---
title: "pinakes sample"
---

Scores a filled-in brief's three moves and draws one, deterministically.

```sh
pinakes sample -b emma_brief.json --scorer clef --beat-type plot-pivot --log emma_roll.json
```

Moves that would reveal a held secret before its time are masked first. The
draw is seeded from the book, chapter, date and character (plus `--reroll`), so
the same brief always gives the same move. `--probs` skips the scorer and uses
the probabilities given. The detail is in
[Probabilistic writing](/pinakes/probabilistic-layer/#3-clef-scoring-pre-sampling-mask--seeded-sampler-pinakes-sample).

## Options

| Option | Required | Default | What it does |
| --- | --- | --- | --- |
| `-b, --brief <path>` | yes |  | Path to a brief JSON file, multi-character JSON array, or directory of brief JSONs |
| `--probs <pA,pB,pC>` |  |  | Manual raw probabilities for A,B,C (skips scorer call) |
| `--scorer <provider>` |  |  | Scorer override: clef \| clef-flash \| llm \| mock |
| `--setup <file>` |  |  | Optional scene setup file (passed to scorer) |
| `--floor <num>` |  |  | Plausibility floor (default from pinakes.yaml or 0.08) |
| `--temp <num>` |  |  | Sampling temperature (default from pinakes.yaml or 0.85) |
| `--beat-type <type>` |  |  | Beat type key for per-beat temperature lookup |
| `--scene <id>` |  |  | Scene id added to the SHA-256 seed, so two scenes on one date draw apart |
| `--reroll <token>` |  |  | Optional reroll token appended to the SHA-256 seed |
| `--log <path>` |  |  | Write SampleRollLog JSON to this file (single brief) or directory (one roll log per character) |
| `-r, --root <path>` |  | current directory | Project root directory |
