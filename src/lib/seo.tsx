// Shared metadata for shareable pages: canonical URL, Open Graph and Twitter tags. A page's openGraph and twitter
// objects replace the layout's whole (Next merges metadata shallowly), so every page builds them from here. That
// includes the site's preview image (src/app/opengraph-image.tsx), which Next would otherwise drop from any page
// below the root that sets openGraph. A word page has its own opengraph-image.tsx, which an image given here would
// replace, so it passes ownImage.
import type { Metadata } from 'next';
import { jsonLdHtml } from './search-text';

export const SITE_NAME = 'Panna';

const SITE_IMAGE = { url: '/opengraph-image', width: 1200, height: 630, alt: 'पन्ना · Panna, an English into Hindi pocket dictionary' };

export function pageMetadata({ title, description, path, ownImage = false }: {
  title: string;
  description: string;
  /** The page's canonical path. The root layout leaves it out, so a page without its own (a 404, /styleguide) never
   * names the front page as its canonical. */
  path?: string;
  /** The page's segment has its own opengraph-image file. */
  ownImage?: boolean;
}): Metadata {
  const images = ownImage ? {} : { images: [SITE_IMAGE] };
  return {
    title,
    description,
    ...(path ? { alternates: { canonical: path } } : {}),
    openGraph: { title, description, ...(path ? { url: path } : {}), siteName: SITE_NAME, locale: 'en_IN', type: 'website', ...images },
    twitter: { card: 'summary_large_image', title, description, ...images },
  };
}

/** Structured data for search engines, in the page's HTML. */
export function JsonLd({ data }: { data: object }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdHtml(data) }} />;
}
