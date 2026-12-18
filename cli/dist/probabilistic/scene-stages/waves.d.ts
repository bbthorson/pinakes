import { type SceneRun } from './run.js';
/** Runs whichever of brief, moves and sample were asked for. False when one failed. */
export declare function runWaves(run: SceneRun): Promise<boolean>;
