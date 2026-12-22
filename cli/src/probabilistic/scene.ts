/**
 * `runScene`: a scene file's stages, in order. Each stage is its own module in
 * scene-stages/, sharing one `SceneRun`; this file only decides which run.
 */
import type { RunSceneOptions, RunSceneResult } from './scene-spec.js';
import { finish, startRun } from './scene-stages/run.js';
import { estimateDraftStage, estimateMovesStage } from './scene-stages/estimate.js';
import { runWaves } from './scene-stages/waves.js';
import { composeStage } from './scene-stages/compose.js';
import { draftStage } from './scene-stages/draft.js';

/**
 * Runs a scene file's stages. Each stage reads what the stage before it
 * wrote, so the author can stop after any stage, edit a file and resume:
 *
 * - `brief` writes `briefs/<character>.md`, the prompt each writer sees.
 * - `moves` writes `moves/<character>.json` with the blind writer. A moves
 *   file already there is kept (hand-written or edited moves are the
 *   author's call), unless its brief has changed since: that fails.
 * - `sample` writes `rolls/<character>.json`, seeded with the scene id.
 * - `compose` writes `handoff.md` and `handoff.json`, with remote
 *   characters reduced to what they send.
 * - `draft` writes `draft.md` with the blind narrator drafter, keeping one
 *   already there unless the handoff has changed since.
 *
 * `manifest.json` records the input hashes, the writer model, token use and
 * cost.
 */
export async function runScene(options: RunSceneOptions): Promise<RunSceneResult> {
  const started = startRun(options);
  if ('result' in started) return started.result;
  const { run } = started;
  const { stages } = run;

  if (options.estimate) {
    return stages.length === 1 && stages[0] === 'draft' ? estimateDraftStage(run) : estimateMovesStage(run);
  }

  if (stages.some((s) => s === 'brief' || s === 'moves' || s === 'sample')) {
    if (!(await runWaves(run))) return finish(run, false);
  }

  let handoff: RunSceneResult['handoff'];
  if (stages.includes('compose')) {
    handoff = composeStage(run);
    if (!handoff) return finish(run, false);
  }

  let draftResult: Awaited<ReturnType<typeof draftStage>>;
  if (stages.includes('draft')) {
    draftResult = await draftStage(run, handoff);
    if (!draftResult) return finish(run, false);
  }

  return finish(run, true, {
    ...(handoff ? { handoff } : {}),
    ...(draftResult ? { draft: draftResult.draft, ...(draftResult.script ? { script: draftResult.script } : {}) } : {}),
  });
}
