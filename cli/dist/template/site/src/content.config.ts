import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';
import { publishedBooks } from './lib/books';

// Chapters are read in place from the stories, outside the site project.
//
// Only published books are loaded (lib/books.ts), so a book being drafted can't
// break the live build. Within a book, the files are the ones Pinakes reads as
// chapters: `.md` files in `chapters/` that don't start with `_` or `00_`, so
// notes such as `00_chapter_guide.md` stay out. Whether a loaded chapter is
// served is decided by its `publishDate` (lib/serving.ts).
//
// An entry's id is `<book id>/<file>` (`book1/07`), which is how lib/serving.ts
// tells the books apart.
const STORIES = '../stories';
const books = publishedBooks();
const bookOfFolder = new Map(books.map((b) => [b.folder, b.id]));
const globSafe = (s: string) => s.replace(/[\\[\](){}!*?+@]/g, '\\$&');

function storyFiles(dir: string) {
  return glob({
    base: STORIES,
    pattern: books.flatMap((b) => {
      const at = `${globSafe(b.folder)}/${dir}`;
      return [`${at}/*.md`, `!${at}/_*`, `!${at}/00_*`];
    }),
    generateId: ({ entry }) => {
      const [folder, , file] = entry.split('/');
      const book = bookOfFolder.get(folder);
      if (!book) throw new Error(`${dir} file outside a published book: ${entry}`);
      return `${book}/${file.replace(/\.md$/, '')}`;
    },
  });
}

const chapters = defineCollection({
  loader: storyFiles('chapters'),
  schema: z.object({
    title: z.string(),
    chapter: z.number().int(),
    meal: z.number().int().optional(),
    day: z.string().optional(),
    // Pinakes reads an unquoted `date: 2026-10-01` as the string it looks like;
    // Astro's YAML makes it a Date, which a string-only schema rejected, failing
    // the build on a chapter that lints clean. Accept both, keep the string.
    date: z
      .union([z.string(), z.date()])
      .transform((d) => (typeof d === 'string' ? d : d.toISOString().slice(0, 10)))
      .optional(),
    time: z.string().optional(),
    pov: z.string().optional(),
    // The release gate (lib/serving.ts): a chapter is served once this has
    // passed, and a chapter without one is never served.
    publishDate: z.coerce.date().optional(),
  }),
});

const posts = defineCollection({
  loader: storyFiles('posts'),
  schema: z.object({
    author: z.string(),
    date: z.string(),
    time: z.string().optional(),
    chapter: z.union([z.number(), z.string()]).optional(),
    location: z.string().optional(),
    lane: z.string().optional(),
    tags: z.array(z.string()).default([]),
  }),
});

export const collections = {
  chapters,
  posts,
};
