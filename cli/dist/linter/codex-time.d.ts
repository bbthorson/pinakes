import type { Config } from '../config.js';
import type { Registry } from '../registry/entities.js';
import type { Diagnostic, LinterEngine } from './engine.js';
/**
 * Phrases whose meaning depends on the date the text is read: a count of time
 * from now ("three weeks ago", "two months out", "eight years now"), or a word for the present
 * ("lately", "right now", "these days"). "The next week" is narrative time,
 * anchored to the event before it, so it isn't flagged.
 */
export declare const RELATIVE_TIME_RE: RegExp;
export declare function codexRelativeTimeDiagnostics(root: string, config: Config, registry: Registry, engine: LinterEngine): Diagnostic[];
