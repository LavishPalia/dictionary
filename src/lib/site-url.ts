// The site's public address, from one setting. NEXT_PUBLIC_SITE_URL is set on Vercel's Production environment once
// the own domain is added; until then (and on previews and locally) links point at the current production address.
// Used for canonical URLs, Open Graph URLs, robots.txt and the sitemaps.

export const FALLBACK_SITE_URL = 'https://panna-v0.vercel.app';

/** The site URL for a given setting: trimmed, without a trailing slash, or the fallback when unset or blank. */
export function siteUrlFrom(value: string | undefined): string {
  const trimmed = (value ?? '').trim().replace(/\/+$/, '');
  return trimmed || FALLBACK_SITE_URL;
}

export const SITE_URL = siteUrlFrom(process.env.NEXT_PUBLIC_SITE_URL);

/** A word page's path, encoded the way the app and the word page's redirect write it. */
export function wordPath(headword: string): string {
  return `/word/${encodeURIComponent(headword)}`;
}
