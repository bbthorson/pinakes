/**
 * The `draft` stage: `draft.md` from the handoff, by the blind narrator
 * drafter. A `draft.md` already on disk is kept and adopted, unless the
 * handoff has changed since it was drafted or adopted: that fails, rather than
 * keep a draft of a scene that no longer exists.
 */
import fs from 'node:fs';
import path from 'path';
import type { NarratorHandoffBundle } from '../schemas.js';
import type { WriterClient } from '../writer.js';
import { createDrafterClient, draftSceneProse } from '../drafter.js';
import { prepareDraft, ran, readJson, sha, writeFile, type SceneRun } from './run.js';

const DRAFT = 'draft.md';

/** The draft's text, or undefined when the stage failed. */
export async function draftStage(run: SceneRun, composed?: NarratorHandoffBundle): Promise<string | undefined> {
  const { dir, errors, manifest } = run;
  const handoff = composed ?? readJson<NarratorHandoffBundle>(path.join(dir, 'handoff.json'));
  const handoffMdPath = path.join(dir, 'handoff.md');
  if (!handoff || !fs.existsSync(handoffMdPath)) {
    errors.push('handoff.json or handoff.md is missing. Run the compose stage first.');
    return undefined;
  }
  const currentHandoffHash = sha(fs.readFileSync(handoffMdPath, 'utf-8'));
  const draftAbs = path.join(dir, DRAFT);

  if (fs.existsSync(draftAbs)) {
    if (manifest.draft?.fromHandoffHash && manifest.draft.fromHandoffHash !== currentHandoffHash) {
      errors.push(
        `${DRAFT} was written from an older handoff. Delete it to draft again, or check it against handoff.md and clear draft.fromHandoffHash in manifest.json.`
      );
      return undefined;
    }
    if (!manifest.draft?.fromHandoffHash) {
      manifest.draft = { ...(manifest.draft ?? {}), fromHandoffHash: currentHandoffHash, source: 'hand' };
    }
    ran(run, 'draft');
    return fs.readFileSync(draftAbs, 'utf-8');
  }

  // Before the key: a story that can't be found is worth knowing without one.
  const draftInput = prepareDraft(run, handoff);
  if (!draftInput) return undefined;
  let client: WriterClient;
  try {
    client = run.options.drafterClient ?? run.options.writerClient ?? createDrafterClient(run.drafterSettings.apiKeyEnv);
  } catch (e: any) {
    errors.push(e.message);
    return undefined;
  }
  const res = await draftSceneProse(client, draftInput, run.drafterSettings, run.rules);
  manifest.draft = {
    ...(manifest.draft ?? {}),
    ...(res.model ? { model: res.model } : {}),
    ...(res.usage ? { usage: res.usage } : {}),
  };
  if (!res.ok || !res.draft) {
    errors.push(res.error ?? 'draft: the drafter failed.');
    return undefined;
  }
  writeFile(run, DRAFT, res.draft);
  manifest.draft.fromHandoffHash = currentHandoffHash;
  manifest.draft.source = 'drafter';
  ran(run, 'draft');
  return res.draft;
}
