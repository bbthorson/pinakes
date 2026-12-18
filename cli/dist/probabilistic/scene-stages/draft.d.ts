import type { NarratorHandoffBundle } from '../schemas.js';
import { type SceneRun } from './run.js';
/** The draft's text, or undefined when the stage failed. */
export declare function draftStage(run: SceneRun, composed?: NarratorHandoffBundle): Promise<string | undefined>;
