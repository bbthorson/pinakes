/**
 * The books this site serves, in reading order.
 *
 * A book is loaded only once it is listed here with `published: true`. A book
 * still being drafted is not read at all, so a half-written chapter can neither
 * be served nor fail the content schema and break the build of the live site.
 * Listing a book publishes nothing by itself: each chapter still waits for its
 * own `publishDate` (lib/serving.ts).
 *
 * Example, for a book drafted in `stories/01_the_first_case/`:
 *
 *   { folder: '01_the_first_case', title: 'The First Case', published: true },
 */
export interface BookEntry {
  /** The book's folder under `stories/`. */
  folder: string;
  title: string;
  published: boolean;
}

export const BOOKS: BookEntry[] = [];

/**
 * The time zone a publish date and a rehearsal date (`PINAKES_AS_OF`) are read
 * in: where your readers expect the drops. Use an IANA name, such as
 * `America/New_York`. A `publishDate` that carries its own offset
 * (`2026-10-04T22:30:00-04:00`) is exact whatever this says; a bare date
 * (`2026-10-04`) is read as midnight UTC.
 */
export const TIME_ZONE = 'UTC';

export interface Book extends BookEntry {
  /** The book key Pinakes compiles the folder to (`records/<id>/`), and the
   *  book's URL segment: `/books/<id>/read/<chapter>`. */
  id: string;
}

/**
 * Pinakes' own rule for a story folder's book key: leading digits make `bookN`
 * (`01_the_first_case` -> `book1`), anything else becomes a slug. Copied here
 * because the package exposes no import for it; the site's URLs and
 * standard.site record keys must name the same book the records do.
 */
export function bookKey(folder: string): string {
  const m = folder.match(/^0*(\d+)/);
  if (m) return `book${parseInt(m[1], 10)}`;
  return folder.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function resolveBooks(): Book[] {
  const seen = new Map<string, string>();
  return BOOKS.map((entry) => {
    // Pinakes skips folders that start with `_` or `.` (`_story_template` is
    // the scaffold), so such a book would have pages but no records.
    if (/^[_.]/.test(entry.folder) || entry.folder.includes('/')) {
      throw new Error(`lib/books.ts: '${entry.folder}' is not a story folder Pinakes compiles. Copy stories/_story_template to a folder of your own, such as stories/01_my_book.`);
    }
    const id = bookKey(entry.folder);
    const other = seen.get(id);
    if (other) throw new Error(`lib/books.ts: '${entry.folder}' and '${other}' are both book key '${id}'.`);
    seen.set(id, entry.folder);
    return { ...entry, id };
  });
}

/** Every listed book, published or not. */
export const allBooks = (): Book[] => resolveBooks();

/** The books whose chapters are loaded. */
export const publishedBooks = (): Book[] => resolveBooks().filter((b) => b.published);
