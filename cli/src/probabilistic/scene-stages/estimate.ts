/**
 * `--estimate`: price the moves stage, or the draft stage alone with
 * `--stage draft`, by counting tokens. Nothing is generated and no stage file
 * is written; the estimate goes into the manifest.
 */
import path from 'path';
import type { NarratorHandoffBundle } from '../schemas.js';
import { createWriterClient, estimateMoves, type WriterClient } from '../writer.js';
import { createDrafterClient, estimateDraft } from '../drafter.js';
import type { RunSceneResult } from '../scene-spec.js';
import { buildBundle, finish, prepareDraft, readJson, resolveAfterText, writerSettingsFor, type SceneRun } from './run.js';

export async function estimateDraftStage(run: SceneRun): Promise<RunSceneResult> {
  const savedHandoff = readJson<NarratorHandoffBundle>(path.join(run.dir, 'handoff.json'));
  if (!savedHandoff) {
    run.errors.push('handoff.json is missing. Run the compose stage first.');
    return finish(run, false);
  }
  // Before the key: a story that can't be found is worth knowing without one.
  const draftInput = prepareDraft(run, savedHandoff);
  if (!draftInput) return finish(run, false);
  let client: WriterClient;
  try {
    client = run.options.drafterClient ?? run.options.writerClient ?? createDrafterClient(run.drafterSettings.apiKeyEnv);
  } catch (e: any) {
    run.errors.push(e.message);
    return finish(run, false);
  }
  const draftEstimate = await estimateDraft(client, draftInput, run.drafterSettings);
  run.manifest.draftEstimate = draftEstimate;
  return finish(run, true, { draftEstimate });
}

export async function estimateMovesStage(run: SceneRun): Promise<RunSceneResult> {
  // Earlier waves aren't sampled yet, so `after` blocks are whatever exists:
  // the estimate prices the briefs as they would be built now.
  for (const c of run.spec.characters) buildBundle(run, c, resolveAfterText(run, c, true) ?? '');
  if (run.errors.length) return finish(run, false);
  let client: WriterClient;
  try {
    client = run.options.writerClient ?? createWriterClient(run.u.config.probabilistic.writer.apiKeyEnv);
  } catch (e: any) {
    run.errors.push(e.message);
    return finish(run, false);
  }
  const estimate = await estimateMoves(
    client,
    run.spec.characters.map((c) => ({ bundle: run.bundles.get(c.name)!, settings: writerSettingsFor(run, c) }))
  );
  run.manifest.estimate = estimate;
  return finish(run, true, { estimate });
}
