/**
 * Finding the story directory a `--story` / `story:` value names.
 *
 * This used to be written out at each caller, and the copies disagreed: some
 * took the first directory whose name contained the value, so `book1` could
 * select `10_book` (book10) and `renumber` would rename the wrong book's
 * files; the drafter fell back to no story at all and drafted without the
 * prior chapters it was asked to imitate. One rule now, for everyone: an
 * exact directory name or book key wins; otherwise the value is a substring of
 * directory names, and selecting one story needs exactly one match.
 */
import path from 'path';
import { getBookKeyFromDir } from './compiler/first-appearances.js';

interface HasStories {
  getStories(): string[];
}

/**
 * Every story the value names: the exact matches if there are any, otherwise
 * every directory whose name contains it. For callers that filter, such as
 * looking for a guest stub in whichever stories a value covers.
 */
export function matchStories(engine: HasStories, story: string): string[] {
  const needle = story.trim().toLowerCase();
  if (!needle) return [];
  const stories = engine.getStories();
  const exact = stories.filter((s) => path.basename(s).toLowerCase() === needle || getBookKeyFromDir(s) === needle);
  if (exact.length) return exact;
  return stories.filter((s) => path.basename(s).toLowerCase().includes(needle));
}

/** The one story the value names, or why there isn't one. */
export function resolveStory(engine: HasStories, story: string): { dir: string } | { error: string } {
  const matches = matchStories(engine, story);
  if (matches.length === 1) return { dir: matches[0] };
  if (!matches.length) return { error: `story '${story}' did not match any story directory.` };
  return {
    error: `story '${story}' matches more than one story directory (${matches.map((s) => path.basename(s)).join(', ')}); name the directory or book key exactly.`,
  };
}
