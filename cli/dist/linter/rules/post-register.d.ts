import type { StoryRule } from './types.js';
/**
 * The public-register rule for authored posts.
 *
 * Every other record is projected out of prose and cannot contradict it. A
 * post is written *as* the character and goes out on a permanent public feed,
 * so it is the one place where the author can leak the plot.
 *
 * The rule: a post may be anchored only to a chapter where its author is in a
 * public register, or to a chapter where the author has no register annotation
 * at all (they are off-page, so nothing on the page can contradict them). A
 * private or under-pressure state produces silence.
 *
 * This is checked at the chapter, not the day. A character can be public at
 * the dinner table and private in a phone call three hours later, and the post
 * belongs to the scene it is anchored to.
 */
export declare const postRegister: StoryRule;
