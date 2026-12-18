import type { StoryRule } from './types.js';
/**
 * Chapter numbers are record ids (`scene.book1.ch12`), so a repeat compiles
 * two records under one id. Not configurable for that reason.
 */
export declare const duplicateChapter: StoryRule;
