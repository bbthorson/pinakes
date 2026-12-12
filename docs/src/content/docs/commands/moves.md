---
title: "pinakes moves"
---

Writes each character's three candidate moves with the blind move writer. The
model gets the character's [brief](/pinakes/commands/brief/) prompt as its only
message, so it knows what the character knows as of the date and nothing from
the plan. Pass `--estimate` to count tokens and price the run first.

```sh
pinakes moves -s book3 -c 1 --as-of 2026-11-30 --characters "Emma,Olivia" \
  --setup scene_setup.md --estimate
pinakes moves -s book3 -c 1 --as-of 2026-11-30 --characters "Emma,Olivia" \
  --setup scene_setup.md -o scratch/moves/
```

Each character is a separate request carrying only their own brief, so no
character's moves can see another's. Up to `probabilistic.writer.concurrency`
requests run at once.

Each file it writes is a brief JSON ready for [`sample`](/pinakes/commands/sample/),
with `briefModel` and `reasoningEffort` filled in. Token use and cost go to
stderr.

## Failing closed

Nothing is retried and no other writer is tried. The command exits 1 when:

- the key variable (`probabilistic.writer.apiKeyEnv`, default `ANTHROPIC_API_KEY`) is unset;
- the model refuses, or stops at `max_tokens`;
- the reply isn't a valid brief (three moves, `A`, `B` and `C`, every field filled);
- all three moves are masked by `heldSecrets` or `doNotReveal` rules.

A brief with one or two masked moves is written, with a warning; the sampler
drops the masked moves.

## Configuration

```yaml
probabilistic:
  writer:
    provider: anthropic        # the only provider
    model: claude-opus-5-5
    effort: medium             # low | medium | high | xhigh | max
    apiKeyEnv: ANTHROPIC_API_KEY
    maxTokens: 16000
    fallbacks: true            # server-side refusal fallback
    concurrency: 4             # characters written at once
```

A matching [`briefRouting`](/pinakes/probabilistic-layer/#cognitive-state-brief-routing-probabilisticbriefrouting)
rule's `model` and `reasoningEffort` win over `writer` (routing's `none` maps
to `low`), and `--model` wins over both.

## Estimates

`--estimate` counts each brief's input tokens with the token-counting
endpoint, assumes 1,200 output tokens a brief (about 350 for the moves, the
rest thinking), and prices both from a table in the source dated when the
prices were checked. It makes no generation call, but it does need the key.
The Batch API price is half. A model not in the table is reported in tokens
only.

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
| `--model <id>` |  |  | Writer model for this run (overrides pinakes.yaml) |
| `--estimate` |  |  | Count tokens and price the run; generate nothing |
| `-o, --out <dir>` |  |  | Write one brief JSON per character into this directory (default: stdout) |
