// The site's link preview (1200×630), for every page without its own (the word pages have theirs).
import { OG_ALT, OG_CONTENT_TYPE, OG_SIZE, siteImage } from '@/og/card';

export const runtime = 'nodejs';
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
export const alt = OG_ALT;

export default function Image() {
  return siteImage();
}
