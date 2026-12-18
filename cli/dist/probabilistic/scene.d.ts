/**
 * `runScene`: a scene file's stages, in order. Each stage is its own module in
 * scene-stages/, sharing one `SceneRun`; this file only decides which run.
 */
import type { RunSceneOptions, RunSceneResult } from './scene-spec.js';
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
export declare function runScene(options: RunSceneOptions): Promise<RunSceneResult>;
