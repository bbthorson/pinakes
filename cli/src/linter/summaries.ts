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

export function chapterSummariesFor(ch: ChapterData, registry: Registry): ChapterSummaries {
  const raw = ch.onPageSummaryFor;
  if (raw === undefined || raw === null) return { entries: [], problems: [] };
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return { entries: [], problems: ['`on_page_summary_for` must be a map of character name to summary.'] };
  }
  const present = new Set(ch.charactersPresent.map((c) => registry.resolve(c, 'character')?.id).filter(Boolean));
  const entries: CharacterSummary[] = [];
  const problems: string[] = [];
  for (const [name, text] of Object.entries(raw)) {
    const id = registry.resolve(name, 'character')?.id;
    if (!id) {
      problems.push(`\`on_page_summary_for\` names '${name}', who is not one registered character.`);
    } else if (!present.has(id)) {
      problems.push(`\`on_page_summary_for\` names '${name}', who is not in \`characters_present\`.`);
    } else if (typeof text !== 'string' || !text.trim()) {
      problems.push(`\`on_page_summary_for\` has no text for '${name}'.`);
    } else if (entries.some((e) => e.subject === id)) {
      problems.push(`\`on_page_summary_for\` names '${name}' twice, under two spellings.`);
    } else {
      entries.push({ subject: id, text: text.trim() });
    }
  }
  return { entries: problems.length ? [] : entries, problems };
}
