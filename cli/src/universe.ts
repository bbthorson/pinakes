/**
 * Opening a universe: the config, the registry and the linter engine, read
 * once and shared by every call. Kept apart from `index.ts` so the modules
 * that orchestrate several steps (`probabilistic/pipeline.ts`,
 * `probabilistic/scene.ts`) can open a
 * universe without importing the public API file.
 */
import path from 'path';
import { loadConfig, type Config } from './config.js';
import { MemoryFS, nodeFS, type UniverseFS } from './fs.js';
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
export function openUniverse(root: string, ufs: UniverseFS = nodeFS): Universe {
  const abs = path.resolve(root);
  const { config } = loadConfig(abs, ufs);
  const registry = new Registry(abs, config.paths.registry, config.paths.nonEntities, ufs);
  return { root: abs, config, registry, engine: new LinterEngine(abs, config, registry, ufs) };
}

/**
 * Opens a universe entirely in memory from a `{ relativePath: fileContent }`
 * snapshot (for example, a GitHub repo snapshot cached in Cloudflare R2).
 */
export function openMemoryUniverse(files: Record<string, string>, root = '/universe'): Universe {
  const mem = new MemoryFS(files, root);
  return openUniverse(mem.root, mem);
}

/** Opens a root path, or passes an already-open universe through. */
export function openInput(input: UniverseInput): Universe {
  return typeof input === 'string' ? openUniverse(input) : input;
}
