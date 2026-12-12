---
title: "pinakes scene-run"
---

[`sample`](/pinakes/commands/sample/) then [`compose`](/pinakes/commands/compose/)
in one step: draws each character's move from their brief, then assembles the
POV-locked narrator handoff from the winners.

```sh
pinakes scene-run -b scratch/briefs/ --pov Emma --setup scene_setup.md -o handoff.md
```

It fails, writing nothing, if any brief can't be sampled.

## Options

| Option | Required | Default | What it does |
| --- | --- | --- | --- |
| `-b, --brief <path>` | yes |  | Path to a brief JSON file, multi-character JSON array, or directory of brief JSONs |
| `--pov <character>` | yes |  | POV character (receives full interiority; all others stripped to observable surface) |
| `--probs <pA,pB,pC>` |  |  | Manual raw probabilities for A,B,C (skips scorer call) |
| `--scorer <provider>` |  |  | Scorer override: clef \| clef-flash \| llm \| mock |
| `--setup <file>` |  |  | Scene setup file |
| `--setup-text <text>` |  |  | Inline scene setup text |
| `--writing-guide <file>` |  |  | Path to writing guide (overrides pinakes.yaml) |
| `--intent <file>` |  |  | Narrator-only direction for the scene (never sent to a character or the scorer) |
| `--intent-text <text>` |  |  | Inline narrator-only direction |
| `--remote <list>` |  |  | Comma-separated characters not in the POV character's room (no physical tell) |
| `--floor <num>` |  |  | Plausibility floor (default from pinakes.yaml or 0.08) |
| `--temp <num>` |  |  | Sampling temperature (default from pinakes.yaml or 0.85) |
| `--beat-type <type>` |  |  | Beat type key for per-beat temperature lookup |
| `--scene <id>` |  |  | Scene id added to the SHA-256 seed, so two scenes on one date draw apart |
| `--reroll <token>` |  |  | Optional reroll token appended to the SHA-256 seed |
| `--log-dir <dir>` |  |  | Optional directory to write one SampleRollLog JSON per character |
| `--book <key>` |  |  | Book key metadata override |
| `--chapter <num>` |  |  | Chapter number metadata override |
| `--as-of <date>` |  |  | Story date metadata override |
| `--json` |  |  | Emit narrator handoff bundle as JSON instead of Markdown |
| `-o, --out <file>` |  |  | Write narrator handoff bundle to this file instead of stdout |
| `-r, --root <path>` |  | current directory | Project root directory |
