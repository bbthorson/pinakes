import { type RunSceneOptions, type RunSceneResult } from '../scene-spec.js';
/**
 * Writes `<outDir>/<character>/brief.md` for every character who needs moves:
 * no moves on disk, or named in `rewrite`. A character whose `after` waits on
 * a draw that hasn't been made is left for a later export, with a warning.
 */
export declare function exportSceneBriefs(options: RunSceneOptions, outDir: string): RunSceneResult;
/**
 * Reads `<fromDir>/<character>/moves.json` back into the scene. All or
 * nothing: one bad file and none are taken, so a scene is never left with
 * half its moves from one writing and half from another. Refuses moves whose
 * `brief.md` isn't the brief the scene file gives now, and moves for a
 * character who has some already unless `rewrite` names them.
 */
export declare function importSceneMoves(options: RunSceneOptions, fromDir: string): RunSceneResult;
