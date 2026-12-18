/**
 * The per-story continuity rules, in the order they report. Adding a rule
 * means a module here, an entry below, its default severity in DEFAULT_RULES
 * (config.ts), and its rows in the docs: the rules table in
 * continuity-and-drift.md and "Built-in checks" in commands/lint.md.
 *
 * Cross-story checks (the registry, identity, stretches, affect, codex time)
 * aren't here: they need more than one story's chapters.
 */
import type { Diagnostic } from '../engine.js';
import type { StoryRule, StoryRuleContext } from './types.js';
export type { StoryRule, StoryRuleContext } from './types.js';
export declare const STORY_RULES: readonly StoryRule[];
/** Runs every rule not set to `off` over one story. */
export declare function runStoryRules(ctx: StoryRuleContext): Diagnostic[];
