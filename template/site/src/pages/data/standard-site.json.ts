import type { APIRoute } from 'astro';
import { publishedBooks } from '../../lib/books';
import { served } from '../../lib/serving';
import { SITE_CONFIG, publicationUri, documentUri } from '../../lib/standard-site';

/**
 * `/data/standard-site.json` — standard.site diagnostics. Lists only served
 * chapters (lib/serving.ts): an unreleased chapter's title is a spoiler too.
 */
export const GET: APIRoute = async () => {
  const perBook = await Promise.all(
    publishedBooks().map(async (book) => (await served(book)).map((c) => ({ book, c }))),
  );

  const documents = perBook.flat().map(({ book, c }) => ({
    uri: documentUri(book.id, c.data.chapter, c.data.publishDate),
    record: {
      $type: 'site.standard.document',
      site: publicationUri(),
      path: `/books/${book.id}/read/${c.data.chapter}`,
      title: c.data.title,
      description: SITE_CONFIG.description,
      publishedAt: c.data.publishDate ? c.data.publishDate.toISOString() : undefined,
    },
  }));

  return new Response(
    JSON.stringify(
      {
        identity: { handle: SITE_CONFIG.handle, did: SITE_CONFIG.did },
        publication: {
          uri: publicationUri(),
          record: {
            $type: 'site.standard.publication',
            name: SITE_CONFIG.name,
            description: SITE_CONFIG.description,
          },
        },
        documents,
      },
      null,
      2,
    ),
    { headers: { 'Content-Type': 'application/json' } },
  );
};
