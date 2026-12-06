#!/usr/bin/env node
/**
 * Prints the path of every chapter page that should be live right now, one per
 * line: `/books/<book>/read/<chapter>/`. The rebuild workflow fetches each from
 * the deployed site, and rebuilds if any is missing. That is what makes a
 * chapter appear after its publishDate without anyone pushing, and it is
 * self-correcting: a scheduled run that GitHub starts hours late still finds
 * the missing page.
 *
 * It must agree with the site about what is served (src/lib/serving.ts), so it
 * reads the same things: the published books in src/lib/books.ts, the files
 * Pinakes reads as chapters, and `publishDate` taken as JavaScript reads a
 * date. If they disagreed, a page could be built but never checked, or checked
 * but never built, and the workflow would rebuild every hour for nothing.
 *
 * Needs Node 22.18 or later, which loads books.ts by stripping its types.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { publishedBooks } from '../src/lib/books.ts';

const stories = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../stories');
const now = new Date();

/** The frontmatter's top-level scalar `key: value`, unquoted; null if absent. */
function field(frontmatter, key) {
  const m = frontmatter.match(new RegExp(`^${key}:[ \\t]*(.*?)[ \\t]*(?:#.*)?$`, 'm'));
  if (!m || m[1] === '') return null;
  return m[1].replace(/^(['"])(.*)\1$/, '$2');
}

for (const book of publishedBooks()) {
  const dir = path.join(stories, book.folder, 'chapters');
  // Fail closed: a published book whose chapters can't be read is an error,
  // not "nothing due", or its chapters would silently never be checked.
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.md') && !f.startsWith('_') && !f.startsWith('00_'));
  for (const file of files) {
    const text = fs.readFileSync(path.join(dir, file), 'utf8');
    const fm = text.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1];
    if (!fm) continue;
    const chapter = field(fm, 'chapter');
    const publishDate = field(fm, 'publishDate');
    if (!chapter || !/^\d+$/.test(chapter) || !publishDate) continue;
    const when = new Date(publishDate);
    if (Number.isNaN(when.getTime())) {
      throw new Error(`${book.folder}/chapters/${file}: publishDate '${publishDate}' is not a date`);
    }
    if (when <= now) console.log(`/books/${book.id}/read/${Number(chapter)}/`);
  }
}
