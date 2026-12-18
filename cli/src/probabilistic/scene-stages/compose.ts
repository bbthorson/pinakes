/**
 * The `compose` stage: the POV-locked narrator handoff from the rolls, with
 * remote characters reduced to what they send. The only stage that reads the
 * scene's narrator-only `intent`.
 */
import path from 'path';
import type { NarratorHandoffBundle, SampleRollLog } from '../schemas.js';
import { renderNarratorBundleMarkdown, type WinningCharacterMove } from '../compose.js';
import { composeNarrator } from '../pipeline.js';
import { characterSlug } from '../scene-spec.js';
import { ran, readJson, writeFile, type SceneRun } from './run.js';

/** Writes `handoff.md` and `handoff.json`. Undefined when it couldn't compose. */
export function composeStage(run: SceneRun): NarratorHandoffBundle | undefined {
  const { spec, dir, errors } = run;
  const winningMoves: WinningCharacterMove[] = [];
  for (const c of spec.characters) {
    const rel = `rolls/${characterSlug(c.name)}.json`;
    const log = readJson<SampleRollLog>(path.join(dir, rel));
    if (!log) {
      errors.push(`${c.name}: ${rel} is missing. Run the sample stage first.`);
      continue;
    }
    if (log.scene !== spec.id) {
      errors.push(`${c.name}: ${rel} was not drawn for scene '${spec.id}'. Run the sample stage again.`);
      continue;
    }
    winningMoves.push({
      character: c.name,
      move: log.chosenMove,
      ...(c.presence === 'remote' ? { presence: 'remote' as const } : {}),
    });
  }
  if (errors.length) return undefined;

  const composed = composeNarrator(run.u, {
    book: spec.book ?? bookOf(run),
    chapter: spec.chapter,
    asOf: spec.asOf,
    povCharacter: spec.pov,
    sceneSetup: run.setup,
    ...(run.intent.trim() ? { intent: run.intent } : {}),
    winningMoves,
    writingGuidePath: spec.writingGuide,
    writingGuideMode: spec.writingGuideMode,
  });
  if (!composed.bundle) {
    errors.push(...composed.errors);
    return undefined;
  }
  run.warnings.push(...composed.warnings);
  const handoff = composed.bundle;
  writeFile(run, 'handoff.md', renderNarratorBundleMarkdown(handoff));
  writeFile(run, 'handoff.json', JSON.stringify(handoff, null, 2) + '\n');
  ran(run, 'compose');
  return handoff;
}

/** The book key the briefs used, read back from a moves file. */
function bookOf(run: SceneRun): string | undefined {
  const first = readJson<{ book?: string }>(
    path.join(run.dir, `moves/${characterSlug(run.spec.characters[0].name)}.json`)
  );
  return first?.book;
}
