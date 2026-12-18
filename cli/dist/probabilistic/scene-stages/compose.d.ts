import type { NarratorHandoffBundle } from '../schemas.js';
import { type SceneRun } from './run.js';
/** Writes `handoff.md` and `handoff.json`. Undefined when it couldn't compose. */
export declare function composeStage(run: SceneRun): NarratorHandoffBundle | undefined;
