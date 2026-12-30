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
import { duplicateChapter } from './duplicate-chapter.js';
import { unresolvedEntities } from './unresolved-entities.js';
import { missingDate, nonSequentialDates } from './dates.js';
import { coPresenceConflict } from './co-presence.js';
import { onPageSummaryFor } from './on-page-summary.js';
import { postRegister } from './post-register.js';
import { dayOfWeekMismatch, weekendWeekdayPhrase } from './calendar.js';

export const STORY_RULES: readonly StoryRule[] = [
  duplicateChapter,
  unresolvedEntities,
  missingDate,
  nonSequentialDates,
  coPresenceConflict,
  onPageSummaryFor,
  postRegister,
  dayOfWeekMismatch,
  weekendWeekdayPhrase,
];

/** Runs every rule not set to `off` over one story. */
export function runStoryRules(ctx: StoryRuleContext): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const rule of STORY_RULES) {
    const configured = ctx.config.rules[rule.id];
    if (!rule.fixedSeverity && configured === undefined) {
      // DEFAULT_RULES gives every configurable rule a severity; one without
      // would otherwise never run and never say so.
      throw new Error(`Rule '${rule.id}' has no severity: add it to DEFAULT_RULES in config.ts.`);
    }
    const severity = rule.fixedSeverity ?? configured;
    if (severity === 'off') continue;
    out.push(...rule.check(ctx, severity as 'error' | 'warning'));
  }
  return out;
}
