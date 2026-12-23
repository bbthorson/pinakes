import type { Config } from '../config.js';
import type { Registry } from '../registry/entities.js';
import type { Diagnostic, LinterEngine } from './engine.js';
export declare function codexRelativeTimeDiagnostics(root: string, config: Config, registry: Registry, engine: LinterEngine): Diagnostic[];
