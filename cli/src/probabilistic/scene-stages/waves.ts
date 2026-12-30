/**
 * The `brief`, `moves` and `sample` stages. They run together, wave by wave,
 * so a reactive character (`after:`) is briefed only once the characters it
 * reacts to have been sampled, and sees their winning observable moves.
 */
import { CharacterBriefSchema, type CharacterBrief, type CharacterMove, type SampleRollLog } from '../schemas.js';
import { evaluateMoveMask } from '../brief.js';
import { resolveStory } from '../../stories.js';
import { createDecisionScorer, type DecisionScorer } from '../scorer.js';
import { createWriterClient, writeCharacterMoves, type WriterClient } from '../writer.js';
import type { SampleOutcome } from '../sampler.js';
import { sampleBriefs } from '../pipeline.js';
import { characterSlug, computeWaves, scorerSetupFor } from '../scene-spec.js';
import {
  buildBundle,
  exists,
  mapLimit,
  ran,
  readJson,
  readText,
  resolveAfterText,
  resolveBookKey,
  saveMoves,
  sha,
  writeFile,
  writerPrompt,
  writerSettingsFor,
  type CastMember,
  type SceneRun,
} from './run.js';

function lockedMoveOf(c: CastMember): CharacterMove {
  return { id: 'A', ...c.lockedMove! };
}

function validateLockedMove(run: SceneRun, c: CastMember, move: CharacterMove): boolean {
  const book = resolveBookKey(run);
  if (!book) {
    const matched = resolveStory(run.u.engine, run.spec.story);
    const reason = 'error' in matched ? matched.error : `Could not resolve book key for story '${run.spec.story}'.`;
    run.errors.push(`${c.name}: lockedMove cannot check held-secret rules: ${reason}`);
    return false;
  }
  const mask = evaluateMoveMask(
    move,
    { book, chapter: run.spec.chapter, asOf: run.spec.asOf },
    run.rules
  );
  if (mask.masked) {
    run.errors.push(`${c.name}: lockedMove matched active held-secret rule(s): ${mask.reasons.join('; ')}`);
    return false;
  }
  return true;
}

/** Runs whichever of brief, moves and sample were asked for. False when one failed. */
export async function runWaves(run: SceneRun): Promise<boolean> {
  const { stages, spec, u, options, errors } = run;
  const scorer: DecisionScorer | undefined = stages.includes('sample')
    ? (options.scorer ?? (spec.scorer ? createDecisionScorer(u.config, { provider: spec.scorer }) : undefined))
    : undefined;

  let writerClient: WriterClient | undefined;
  const getWriterClient = (): WriterClient | undefined => {
    if (writerClient) return writerClient;
    try {
      writerClient = options.writerClient ?? createWriterClient(u.config.probabilistic.writer.apiKeyEnv);
      return writerClient;
    } catch (e: any) {
      errors.push(e.message);
      return undefined;
    }
  };

  for (const all of computeWaves(spec.characters)) {
    const wave = all.filter((c) => run.selected.has(c.name));
    for (const c of wave) {
      if (c.lockedMove) continue;
      const afterText = resolveAfterText(run, c, false);
      if (afterText !== undefined) run.afterTexts.set(c.name, afterText);
    }
    if (errors.length) return false;

    // Bundles feed both the brief files and the writer; sampling alone reads moves from disk.
    if (stages.includes('brief') || stages.includes('moves')) {
      for (const c of wave) {
        if (c.lockedMove) continue;
        buildBundle(run, c, run.afterTexts.get(c.name));
      }
      if (errors.length) return false;
    }
    if (stages.includes('brief')) briefWave(run, wave);
    if (stages.includes('moves') && !(await movesWave(run, wave, getWriterClient))) return false;
    if (stages.includes('sample') && !(await sampleWave(run, wave, scorer))) return false;
  }

  // A stage run for one character isn't done until everyone has its file.
  for (const [stage, dir, ext] of [['brief', 'briefs', 'md'], ['moves', 'moves', 'json'], ['sample', 'rolls', 'json']] as const) {
    if (!stages.includes(stage)) continue;
    const done = (c: CastMember) =>
      run.selected.has(c.name) || Boolean(c.lockedMove) || exists(run, `${dir}/${characterSlug(c.name)}.${ext}`);
    if (spec.characters.every(done)) ran(run, stage);
  }
  return true;
}

function briefWave(run: SceneRun, wave: CastMember[]): void {
  for (const c of wave) {
    if (c.lockedMove) continue;
    const prompt = writerPrompt(run, c.name);
    writeFile(run, `briefs/${characterSlug(c.name)}.md`, prompt);
    run.entries.get(c.name)!.briefHash = sha(prompt);
  }
}

/**
 * Writes each character's moves with the blind writer. A moves file already on
 * disk is kept (hand-written or edited moves are the author's call), unless
 * its brief has changed since it was written or adopted: that fails.
 * Characters with `lockedMove` skip the writer after passing held-secret checks.
 */
async function movesWave(
  run: SceneRun,
  wave: CastMember[],
  getWriterClient: () => WriterClient | undefined
): Promise<boolean> {
  const { entries, errors } = run;
  // Decide, in cast order, who needs writing.
  const toWrite: { c: CastMember; rel: string; current: string }[] = [];
  for (const c of wave) {
    const entry = entries.get(c.name)!;
    if (c.lockedMove) {
      validateLockedMove(run, c, lockedMoveOf(c));
      entry.movesSource = 'locked';
      delete entry.briefHash;
      delete entry.movesFromBriefHash;
      continue;
    }
    const rel = `moves/${characterSlug(c.name)}.json`;
    const current = sha(writerPrompt(run, c.name));
    entry.briefHash = current;
    if (exists(run, rel) && !run.rewriting.has(c.name)) {
      if (entry.movesFromBriefHash && entry.movesFromBriefHash !== current) {
        errors.push(
          `${c.name}: ${rel} was written from an older brief. Write the moves again with --rewrite, or check it against briefs/${characterSlug(c.name)}.md and delete its movesFromBriefHash in manifest.json.`
        );
        continue;
      }
      if (!entry.movesFromBriefHash) {
        entry.movesFromBriefHash = current;
        entry.movesSource = 'hand';
      }
      continue;
    }
    toWrite.push({ c, rel, current });
  }

  if (toWrite.length) {
    const client = getWriterClient();
    if (!client) return false;
    // One request per character, each carrying only that character's brief,
    // run side by side. Results are applied in cast order, so the files and
    // messages don't depend on which request finished first.
    const results = await mapLimit(toWrite, run.u.config.probabilistic.writer.concurrency, ({ c }) =>
      writeCharacterMoves(client, run.bundles.get(c.name)!, writerSettingsFor(run, c), run.rules)
    );
    toWrite.forEach(({ c, rel, current }, i) => {
      const res = results[i];
      const entry = entries.get(c.name)!;
      if (!res.ok || !res.brief) {
        // Tokens were spent whether or not the moves were usable, but a
        // failed rewrite leaves the old moves in place, with their provenance.
        if (!exists(run, rel)) {
          if (res.usage) entry.usage = res.usage;
          if (res.model) entry.model = res.model;
        }
        errors.push(res.error ?? `${c.name}: the writer failed.`);
        return;
      }
      const masked = (['A', 'B', 'C'] as const).filter((id) => res.mask?.[id].masked);
      if (masked.length) run.warnings.push(`${c.name}: move${masked.length > 1 ? 's' : ''} ${masked.join(', ')} masked by held-secret rules.`);
      saveMoves(run, c, res.brief, {
        briefHash: current,
        source: 'writer',
        ...(res.model ? { model: res.model } : {}),
        ...(res.usage ? { usage: res.usage } : {}),
      });
    });
  }
  return errors.length === 0;
}

/** Draws each character's move, seeded with the scene id, into `rolls/`. Locked moves skip scoring and are re-checked against held secrets. */
async function sampleWave(run: SceneRun, wave: CastMember[], scorer: DecisionScorer | undefined): Promise<boolean> {
  const { spec, errors } = run;
  const locked: CastMember[] = [];
  const unlocked: { c: CastMember; brief: CharacterBrief }[] = [];
  for (const c of wave) {
    if (c.lockedMove) {
      if (validateLockedMove(run, c, lockedMoveOf(c))) locked.push(c);
      continue;
    }
    const rel = `moves/${characterSlug(c.name)}.json`;
    const raw = readJson<unknown>(run, rel);
    if (raw === undefined) {
      errors.push(`${c.name}: ${rel} is missing. Run the moves stage first.`);
      continue;
    }
    const parsed = CharacterBriefSchema.safeParse(raw);
    if (!parsed.success) {
      errors.push(`${c.name}: ${rel} is not a valid brief.`);
      continue;
    }
    unlocked.push({ c, brief: parsed.data });
  }
  if (errors.length) return false;

  for (const c of locked) {
    const move = lockedMoveOf(c);
    const log: SampleRollLog = {
      seedInput: 'locked',
      seedHash: sha(`locked:${spec.id}:${c.name}`),
      u: 0,
      floor: 0,
      temperature: 1,
      ...(spec.beatType ? { beatType: spec.beatType } : {}),
      scene: spec.id,
      ...((c.reroll ?? spec.reroll) !== undefined ? { reroll: c.reroll ?? spec.reroll } : {}),
      scorer: 'locked',
      rawProbs: { A: 1, B: 0, C: 0 },
      maskedMoves: [],
      maskReasons: {},
      floorDroppedMoves: [],
      adjustedProbs: { A: 1, B: 0, C: 0 },
      chosenMoveId: 'A',
      chosenMove: move,
    };
    writeFile(run, `rolls/${characterSlug(c.name)}.json`, JSON.stringify(log, null, 2) + '\n');
    const entry = run.entries.get(c.name)!;
    entry.chosenMoveId = 'A';
    entry.movesSource = 'locked';
    delete entry.rollFromMovesHash;
  }

  // One character at a time, so each scorer sees only that character's
  // `knows` and observed `after` moves on top of the shared setup.
  const outcomes: SampleOutcome[] = [];
  for (const { c, brief } of unlocked) {
    const sampled = await sampleBriefs(run.u, [brief], {
      scorer,
      sceneSetup: scorerSetupFor(run.setup, c.knows, run.afterTexts.get(c.name)),
      story: spec.story,
      floor: spec.floor,
      temperature: spec.temperature,
      beatType: spec.beatType,
      scene: spec.id,
      reroll: c.reroll ?? spec.reroll,
    });
    if (sampled.errors.length) errors.push(...sampled.errors);
    else outcomes.push(sampled.outcomes[0].outcome);
  }
  if (errors.length) return false;
  outcomes.forEach((outcome, i) => {
    const c = unlocked[i].c;
    writeFile(run, `rolls/${characterSlug(c.name)}.json`, JSON.stringify(outcome.log, null, 2) + '\n');
    const entry = run.entries.get(c.name)!;
    entry.chosenMoveId = outcome.log!.chosenMoveId;
    entry.rollFromMovesHash = sha(readText(run, `moves/${characterSlug(c.name)}.json`)!);
  });
  return true;
}
