---
title: "pinakes review"
---

Builds the **Six-Lens Temporal Review Board** for one chapter: a slice of the
universe per lens, three looking backward and three forward, for an Author-Mode
reviewer to read. `--prepass` instead runs the probabilistic lint pre-pass
(held-secret leaks, POV slips, tone, clue telegraphing) and reports what to
escalate.

```sh
pinakes review -s book2 -c 6 --lens all -o scratch/review/
pinakes review -s book2 -c 6 --prepass
```

What each lens holds is in
[Probabilistic writing](/pinakes/probabilistic-layer/#5-six-lens-temporal-review-board-pinakes-review).
Its forward lenses read the outline and `interiority/`, so their slices are for
the author and never for a drafting agent.

## Options

| Option | Required | Default | What it does |
| --- | --- | --- | --- |
| `-s, --story <name>` | yes |  | Story directory name or book key |
| `-c, --chapter <num>` | yes |  | Target chapter number |
| `--lens <name>` |  | `all` | Lens to assemble: backward-short \| backward-mid \| backward-long \| forward-short \| forward-mid \| forward-long \| all |
| `--prepass` |  |  | Run the Clef-flash -> Clef 27B probabilistic lint pre-pass |
| `--scorer <provider>` |  |  | Scorer override for pre-pass: clef \| clef-flash \| llm \| mock |
| `--json` |  |  | Emit JSON instead of Markdown |
| `-o, --out <dir>` |  |  | Write slice/report files into this directory |
| `-r, --root <path>` |  | current directory | Project root directory |
