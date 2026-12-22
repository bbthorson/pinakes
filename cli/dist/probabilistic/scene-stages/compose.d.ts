/**
 * The `compose` stage: the POV-locked narrator handoff from the rolls, with
 * remote characters reduced to what they send. The only stage that reads the
 * scene's narrator-only `intent`.
 */
import type { NarratorHandoffBundle } from '../schemas.js';
import { type SceneRun } from './run.js';
/** Writes `handoff.md` and `handoff.json`. Undefined when it couldn't compose. */
export declare function composeStage(run: SceneRun): NarratorHandoffBundle | undefined;
