import type { StoryRule } from './types.js';
/** Frontmatter `day:` names the weekday its ISO `date:` falls on (and, for a span, ends on). */
export declare const dayOfWeekMismatch: StoryRule;
/** A weekend chapter's prose uses a weekday-only phrase, outside dialogue that refers to another day. */
export declare const weekendWeekdayPhrase: StoryRule;
