import type { RunSceneResult } from '../scene-spec.js';
import { type SceneRun } from './run.js';
export declare function estimateDraftStage(run: SceneRun): Promise<RunSceneResult>;
export declare function estimateMovesStage(run: SceneRun): Promise<RunSceneResult>;
