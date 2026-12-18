---
title: "pinakes draft"
---

Drafts a scene's prose with the blind narrator drafter. It reads the
`handoff.md` and `handoff.json` that [`scene`](/pinakes/commands/scene/)'s
compose stage wrote next to a scene file, and writes `draft.md` beside them.
It is the scene file's `draft` stage on its own:
`pinakes scene <file> --stage draft` does the same thing.

```sh
pinakes draft scenes/ch01-kitchen/scene.yaml --estimate   # price it first
pinakes draft scenes/ch01-kitchen/scene.yaml
```

## What the drafter sees

The drafter gets one message, carrying:

- the composed **narrator handoff**: the POV character's moves with their
  interiority, every other character's observable surface (what they say, and
  their physical tell if they are in the room), and the scene's `intent`;
- the **writing guide**, sent in full even when the handoff only names it by
  path (`writingGuideMode: path`);
- the prose of the **prior chapters** in the same book, for cadence and
  continuity: one by default (`priorChapters`, below; `0` sends none).

It never reads the outline, `interiority/`, the briefs, or another character's
`knows:`. The third-person-limited firewall holds because those never reach
it, not because it was asked to respect them.

## Failing closed

Nothing is retried and no other model is tried. The command exits 1, and
writes no `draft.md`, when:

- `handoff.json` or `handoff.md` is missing (run the compose stage first);
- the handoff names a writing guide that can't be read;
- prior chapters are asked for but can't be found: the scene's `story` matches
  no story, or more than one (an exact directory name or book key wins over a
  substring, so `book1` is never mistaken for `book10`), or `chapter` isn't a
  number. Set `priorChapters: 0` to draft without them;
- the key variable (`probabilistic.drafter.apiKeyEnv`, default
  `ANTHROPIC_API_KEY`) is unset;
- the model refuses, stops at `max_tokens`, or returns no prose;
- the prose matches an active `heldSecrets` or `doNotReveal` rule. An invalid
  rule pattern counts as a match.

If earlier chapters exist but fewer have prose than `priorChapters` asks
for, because you are drafting out of order, it drafts with what there is and
warns.

## Resuming and hand-written drafts

A `draft.md` already on disk is kept, and the API isn't called. `manifest.json`
records the hash of the `handoff.md` each draft was written from. If
`handoff.md` has changed since, the stage fails rather than keep a draft of
a scene that no longer exists: delete `draft.md` to draft again, or check it
against the new handoff and clear `draft.fromHandoffHash` in the manifest.

A `draft.md` you wrote yourself is adopted: the manifest marks it
`source: hand` and pins it to the current handoff. Pinakes doesn't run the
held-secret check on prose it didn't generate; `lint` and
[`prose-check`](/pinakes/commands/prose-check/) judge it once it is a chapter.

## Options

| Option | Required | Default | What it does |
| --- | --- | --- | --- |
| `--model <id>` |  |  | Drafter model for this run (overrides the scene file and pinakes.yaml) |
| `--estimate` |  |  | Count tokens and price the draft stage; generate nothing |
| `-r, --root <path>` |  | current directory | Project root directory |

## Configuration

```yaml
probabilistic:
  drafter:
    provider: anthropic        # the only provider
    model: claude-opus-5-5
    effort: medium             # low | medium | high | xhigh | max
    apiKeyEnv: ANTHROPIC_API_KEY
    maxTokens: 16000
    fallbacks: true            # server-side refusal fallback
    priorChapters: 1           # prior chapters of prose to send; 0 sends none
```

A scene file can override `model`, `effort` and `priorChapters` for its own
scene:

```yaml
drafter:
  model: claude-sonnet-5-5
  priorChapters: 2
```

`--model` wins over both.

## From the library or MCP

`draftScene(universe, { handoff })` drafts from a handoff object, such as
`composeNarrator` returns, without a scene directory, and writes nothing.
`pinakes mcp --mode author` offers it as `pinakes_draft`. Scene mode never
does, and the hosted Worker doesn't either: the tool spends the host's key on
whatever handoff the caller sends.

## Estimates

`--estimate` counts the prompt's input tokens with the token-counting
endpoint, assumes 3,500 output tokens (about 2,000 to 2,500 words of prose,
thinking included), and prices both from the same dated table
[`moves`](/pinakes/commands/moves/#estimates) uses. It makes no generation call,
but it does need the key and an existing `handoff.json`.
