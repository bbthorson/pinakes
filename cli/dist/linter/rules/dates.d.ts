import type { StoryRule } from './types.js';
/**
 * Every chapter has a date. This used to run inside the sequence check,
 * hardcoded to error, so `non-sequential-dates: off` silently stopped
 * reporting undated chapters as well.
 */
export declare const missingDate: StoryRule;
/** In chapter order, no chapter starts before the one before it. */
export declare const nonSequentialDates: StoryRule;
