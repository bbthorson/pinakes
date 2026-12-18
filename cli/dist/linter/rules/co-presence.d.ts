import type { StoryRule } from './types.js';
/**
 * The same character in two different places over overlapping dates.
 *
 * Chapters are compared by their RESOLVED place ids: a chapter whose location
 * entries resolve to no registry place (a distributed montage, transit, or
 * unlocated chapter) pins its characters to no particular place, so it cannot
 * co-presence-conflict (#12). Resolving also makes alias spellings of the same
 * place compare equal.
 */
export declare const coPresenceConflict: StoryRule;
