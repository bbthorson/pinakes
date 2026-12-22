/**
 * The `draft` stage: `draft.md` from the handoff, by the blind narrator
 * drafter. A `draft.md` already on disk is kept and adopted, unless the
 * handoff has changed since it was drafted or adopted: that fails, rather than
 * keep a draft of a scene that no longer exists.
 */
import { type NarratorHandoffBundle, type ScriptLine } from '../schemas.js';
import { type SceneRun } from './run.js';
export interface DraftStageResult {
    draft: string;
    script?: ScriptLine[];
}
/** The draft output (and script lines when `format === 'script'`), or undefined when the stage failed. */
export declare function draftStage(run: SceneRun, composed?: NarratorHandoffBundle): Promise<DraftStageResult | undefined>;
