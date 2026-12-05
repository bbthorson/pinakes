/**
 * What the site is serving: the one release filter every page reads.
 *
 * A chapter is served once its frontmatter `publishDate` has passed, and a
 * chapter with no `publishDate` is never served. Absent means unreleased, so a
 * new chapter can't go out at the next build just because nobody dated it. The
 * site is static, so "passed" means at build time: a chapter appears when the
 * site is rebuilt on or after its date. Schedule a rebuild for each drop.
 *
 * REVIEW BUILDS. Two build-time switches, never set on the production build:
 *
 *   PINAKES_PREVIEW=1           serves every chapter whatever its date, for the
 *                               author reading ahead of release.
 *   PINAKES_AS_OF=2026-10-11    builds the site as it will stand at the end of
 *                               that day in TIME_ZONE (lib/books.ts).
 *
 * Every page either one renders carries a noindex and a visible banner
 * (layouts/Base.astro), so it can't pass for the real site.
 *
 * Build-only: this imports astro:content, so it never reaches the browser.
 */
import { getCollection, type CollectionEntry } from 'astro:content';
import { TIME_ZONE, type Book } from './books';

type Chapter = CollectionEntry<'chapters'>;

// Through globalThis: the template ships no Node types, and this only runs in
// the build, where `process` exists.
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
export const REVIEW = env.PINAKES_PREVIEW === '1';
const AS_OF = /^\d{4}-\d{2}-\d{2}$/.test(env.PINAKES_AS_OF ?? '') ? env.PINAKES_AS_OF! : null;
// A misspelled date would otherwise build the live site with today's clock
// while the author believes they are rehearsing.
if (env.PINAKES_AS_OF && !AS_OF) {
  throw new Error(`PINAKES_AS_OF must be a date like 2026-10-11, got '${env.PINAKES_AS_OF}'`);
}

/** What the banner says when this isn't the real site; null when it is. */
export const REHEARSAL: string | null = REVIEW
  ? 'Review build · every chapter served, whatever its date'
  : AS_OF
    ? `Rehearsal build · the site as of ${AS_OF}`
    : null;

/** The UTC offset of TIME_ZONE (`+00:00`, `-04:00`, …) at a local date and
 *  time. Probed twice so a date on a daylight-saving change resolves right. */
function offsetIn(date: string, hhmm: string): string {
  const fmt = (ms: number) => {
    const name = new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, timeZoneName: 'longOffset' })
      .formatToParts(new Date(ms))
      .find((p) => p.type === 'timeZoneName')!.value;
    return name === 'GMT' ? '+00:00' : name.replace('GMT', '');
  };
  const probe = fmt(Date.parse(`${date}T${hhmm}:00Z`));
  return fmt(Date.parse(`${date}T${hhmm}:00${probe}`));
}

/** Now, or the last minute of the rehearsal day, so a rehearsal of a drop
 *  day includes that evening's chapters. */
export const clock = (): Date =>
  AS_OF ? new Date(`${AS_OF}T23:59:00${offsetIn(AS_OF, '23:59')}`) : new Date();

/** Which book a chapter belongs to: its id is `<book id>/<file>` (content.config.ts). */
const bookOf = (c: Chapter) => c.id.slice(0, c.id.indexOf('/'));

export const isServed = (c: Chapter, now: Date = clock()): boolean =>
  REVIEW || (c.data.publishDate !== undefined && c.data.publishDate <= now);

/** One book's served chapters, in chapter order. */
export async function served(book: Book, now: Date = clock()): Promise<Chapter[]> {
  return (await getCollection('chapters'))
    .filter((c) => bookOf(c) === book.id && isServed(c, now))
    .sort((a, b) => a.data.chapter - b.data.chapter);
}
