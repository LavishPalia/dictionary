// How the sitemaps split the word pages: one file per first letter, plus one for the static pages. Each file must
// stay under 50,000 URLs (the sitemap protocol's limit); the largest letter has about 3,000.
import { SITE_URL, wordPath } from './site-url';

export const STATIC_SITEMAP_ID = 'pages';
export const STATIC_PATHS = ['/', '/play', '/learn'];

/** A headword's sitemap id: its first letter, or '0' for anything that doesn't start with a–z. */
export function letterOf(headword: string): string {
  const c = headword.charAt(0).toLowerCase();
  return c >= 'a' && c <= 'z' ? c : '0';
}

/** The sitemap ids, static pages first, then the letters that have words, in order. */
export function sitemapIds(headwords: string[]): string[] {
  return [STATIC_SITEMAP_ID, ...[...new Set(headwords.map(letterOf))].sort()];
}

/** The absolute URLs in one sitemap. */
export function sitemapUrls(id: string, headwords: string[]): string[] {
  if (id === STATIC_SITEMAP_ID) return STATIC_PATHS.map((p) => `${SITE_URL}${p}`);
  return headwords.filter((h) => letterOf(h) === id).map((h) => `${SITE_URL}${wordPath(h)}`);
}
