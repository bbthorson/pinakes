import { type Config } from './config.js';
import { type UniverseFS } from './fs.js';
import { Registry } from './registry/entities.js';
import { LinterEngine } from './linter/engine.js';
/**
 * A loaded universe. Open one when making several calls against the same
 * root, so the config and registry are read once; every function also
 * accepts a root path and opens it itself.
 */
export interface Universe {
    /** Absolute path to the universe root. */
    root: string;
    config: Config;
    registry: Registry;
    engine: LinterEngine;
}
export type UniverseInput = string | Universe;
/** Reads `pinakes.yaml` and the registry. Throws if the config is missing or invalid. */
export declare function openUniverse(root: string, ufs?: UniverseFS): Universe;
/**
 * Opens a universe entirely in memory from a `{ relativePath: fileContent }`
 * snapshot (for example, a GitHub repo snapshot cached in Cloudflare R2).
 */
export declare function openMemoryUniverse(files: Record<string, string>, root?: string): Universe;
/** Opens a root path, or passes an already-open universe through. */
export declare function openInput(input: UniverseInput): Universe;
