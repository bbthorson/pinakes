import { duplicateChapter } from './duplicate-chapter.js';
import { unresolvedEntities } from './unresolved-entities.js';
import { missingDate, nonSequentialDates } from './dates.js';
import { coPresenceConflict } from './co-presence.js';
import { onPageSummaryFor } from './on-page-summary.js';
import { postRegister } from './post-register.js';
import { dayOfWeekMismatch, weekendWeekdayPhrase } from './calendar.js';
export const STORY_RULES = [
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
export function runStoryRules(ctx) {
    const out = [];
    for (const rule of STORY_RULES) {
        const configured = ctx.config.rules[rule.id];
        if (!rule.fixedSeverity && configured === undefined) {
            // DEFAULT_RULES gives every configurable rule a severity; one without
            // would otherwise never run and never say so.
            throw new Error(`Rule '${rule.id}' has no severity: add it to DEFAULT_RULES in config.ts.`);
        }
        const severity = rule.fixedSeverity ?? configured;
        if (severity === 'off')
            continue;
        out.push(...rule.check(ctx, severity));
    }
    return out;
}
