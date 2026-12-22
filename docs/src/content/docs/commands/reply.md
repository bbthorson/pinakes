---
title: "pinakes reply"
---

One character answers one message, in their voice as of a story date. It is
the scene pipeline for a single character, with the message as the setup: a
[brief](/pinakes/commands/brief/), the blind [move writer](/pinakes/commands/moves/),
and a [sample](/pinakes/commands/sample/). The answer is the drawn move's spoken
line, or silence. It is built for a bot that answers mentions or DMs on a
character's account; run it locally to hear a character before any bot exists.

```sh
pinakes reply Emma -s book1 --as-of 2026-10-01 -c 2 \
  -m "What are you cooking tonight?" --from @reader.example
```

The reply goes to stdout, token use and cost to stderr. `--json` prints the
whole result instead.

## What leaves

Only the drawn move's `say`. Its `notice`, `holdBack`, `tactic` and
`physicalTell` are the character's interior and staging, and none of them is
returned.

## The horizon is yours

`--as-of` and `--chapter` are both required. Pinakes can't know what readers
have seen: a universe that releases chapters by a publish date reads that date
in its site, not here. So the caller sets the horizon, and the reply is cut to
it as any brief is: nothing after the date, and nothing from that chapter or
later ones, even on the same date. There is no default of "everything to date".

## Silence

A character whose register on the date isn't one of `posts.publicRegisters`
(default `public`) answers nothing: the command prints `Silence:` and the
reason to stderr and exits 0, as the [`post-register`](/pinakes/commands/lint/#built-in-checks)
rule has it for posts. This check reads the character's state on that date in
every chapter, past the horizon included, because a reply that contradicts a
chapter readers haven't reached would still be wrong once they do. Nothing of
it reaches the writer. Silence is decided before the writer is called, so it
costs nothing.

A drawn move with nothing to say is silence too.

## The message is untrusted

Whoever writes to a bot will try to talk the character into a secret. The
message reaches the writer and the scorer only as quoted text, labelled as
someone else's words. The writer can't reveal a held secret because it never
sees one: its brief is the as-of bundle, without state annotations. The writer
masks moves that match `heldSecrets` or `doNotReveal` rules as `moves` does,
and the reply that leaves is checked against them again.

## Failing closed

The command exits 1, and returns no text, when:

- the writer key (`probabilistic.writer.apiKeyEnv`) is unset;
- the date isn't a calendar date, the chapter or message is empty, or the
  story matches no story or more than one;
- the writer refuses, stops at `max_tokens`, or masks all three moves;
- the reply is longer than 300 graphemes (Bluesky's limit). It is never
  truncated;
- the reply matches an active held-secret rule.

## Repeat messages

The draw is seeded from `--uri` (the message's AT URI), or from the text when
there is none, so the same message draws the same move id. The writer isn't
deterministic, so the line itself can differ between runs; the hosted Worker
caches replies by message for that reason (see
[MCP & Cloudflare Workers](/pinakes/mcp-and-cloudflare/#replying-to-readers)).

## Options

| Option | Meaning |
| --- | --- |
| `-s, --story <name>` | Story directory or book key (required) |
| `--as-of <date>` | What the character can know, `YYYY-MM-DD` (required) |
| `-c, --chapter <n>` | The chapter horizon (required) |
| `-m, --message <text>` / `--message-file <path>` | The message to answer (one of them) |
| `--from <handle>` | Who sent it |
| `--uri <uri>` | The message's identity; seeds the draw |
| `--presence <presence>` | `remote` (default): the reply is something sent. `in-room`: said face to face |
| `--model <id>` | Writer model for this run |
| `--scorer <provider>` | `clef`, `clef-flash`, `llm` or `mock` |
| `--json` | Print the whole result as JSON |
| `-r, --root <path>` | Project root (default: the current directory) |
