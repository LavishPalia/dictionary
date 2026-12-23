// One sitemap per first letter of the headwords, plus one for the static pages, served at /sitemap/<id>.xml and
// listed by the index at /sitemap.xml (src/app/sitemap.xml/route.ts). Built at build time from the dictionary.
import type { MetadataRoute } from 'next';
import { listHeadwords } from '@/lib/book-data';
import { sitemapIds, sitemapUrls } from '@/lib/sitemap-groups';

export async function generateSitemaps() {
  return sitemapIds(listHeadwords()).map((id) => ({ id }));
}

export default async function sitemap({ id }: { id: string | Promise<string> }): Promise<MetadataRoute.Sitemap> {
  return sitemapUrls(await id, listHeadwords()).map((url) => ({ url }));
}
