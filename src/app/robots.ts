import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/site-url';

// Everything is open to crawlers except the JSON API and the analytics proxy.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: '/', disallow: ['/api/', '/relay/'] },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
