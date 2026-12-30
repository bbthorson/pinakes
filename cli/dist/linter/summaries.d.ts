/**
 * `on_page_summary_for:`, a chapter's per-character summaries.
 *
 * `on_page_summary` reaches everyone in `characters_present`, so it can only
 * hold what all of them saw. A character who stepped outside, or came in
 * late, is still present, and one summary for the room told them what was said
 * without them. An entry here replaces the shared summary for that character.
 */
import type { Registry } from '../registry/entities.js';
import type { ChapterData } from './engine.js';
export interface CharacterSummary {
    subject: string;
    text: string;
}
export interface ChapterSummaries {
    /** One per character, by registry id. Empty when `problems` isn't. */
    entries: CharacterSummary[];
    problems: string[];
}
export declare function chapterSummariesFor(ch: ChapterData, registry: Registry): ChapterSummaries;
