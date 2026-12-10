// The sitemap index. Next 15 serves the sitemaps from src/app/sitemap.ts's generateSitemaps at /sitemap/<id>.xml but
// writes no index for them, so this lists them at /sitemap.xml (the address robots.txt gives). Built at build time.
import { listHeadwords } from '@/lib/book-data';
import { sitemapIds } from '@/lib/sitemap-groups';
import { SITE_URL } from '@/lib/site-url';

export const dynamic = 'force-static';

export function GET() {
  const body = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...sitemapIds(listHeadwords()).map((id) => `<sitemap><loc>${SITE_URL}/sitemap/${id}.xml</loc></sitemap>`),
    '</sitemapindex>',
    '',
  ].join('\n');
  return new Response(body, { headers: { 'Content-Type': 'application/xml' } });
}
