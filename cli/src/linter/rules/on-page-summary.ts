import { chapterSummariesFor } from '../summaries.js';
import type { StoryRule } from './types.js';

/**
 * A malformed `on_page_summary_for`. Not configurable: the entry exists to
 * keep something from a character, so one that silently didn't apply would
 * hand them the shared summary it was meant to replace.
 */
export const onPageSummaryFor: StoryRule = {
  id: 'on-page-summary-for',
  fixedSeverity: 'error',
  check({ chapters, registry }, severity) {
    return chapters.flatMap((ch) =>
      chapterSummariesFor(ch, registry).problems.map((message) => ({
        file: ch.relativeFilePath,
        rule: 'on-page-summary-for',
        severity,
        message,
      }))
    );
  },
};
