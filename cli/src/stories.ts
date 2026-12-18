/**
 * Finding the story directory a `--story` / `story:` value names.
 *
 * This used to be written out at each caller, and the copies disagreed: some
 * took the first directory whose name contained the value, so `renumber -s
 * book` renamed 01_book's files when 02_book matched as well; the drafter fell back to no story at all and drafted without the
 * prior chapters it was asked to imitate. One rule now, for everyone: an
 * exact directory name or book key wins; otherwise the value is a substring of
 * directory names, and selecting one story needs exactly one match.
 */
import path from 'path';

/**
 * The book key of a story directory: `book<N>` from a leading number
 * (`01_book` is `book1`), otherwise the slugged name. It goes into record ids,
 * which never change once published, and into the chapter horizon `context`
 * cuts by, so there is exactly one copy: `compile` and `context` once each had
 * their own, and an edit to one would have silently split them.
 */
export function getBookKeyFromDir(storyDir: string): string {
  const base = path.basename(storyDir);
  const m = base.match(/^0*(\d+)/);
  if (m) return `book${parseInt(m[1], 10)}`;
  return base.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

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
