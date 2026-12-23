// A word's link preview (1200×630): the headword, its pronunciation and its Hindi meaning on a page of the book.
import { getWordEntry } from '@/lib/book-data';
import { OG_ALT, OG_CONTENT_TYPE, OG_SIZE, wordImage } from '@/og/card';

export const runtime = 'nodejs'; // the dictionary is SQLite
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
export const alt = OG_ALT;

// Drawn on first request and then kept (no word is built ahead: there are 25,000).
export const dynamicParams = true;
export const revalidate = false;
export function generateStaticParams() {
  return [];
}

function safeDecode(value: string): string {
  try { return decodeURIComponent(value); } catch { return value; }
}

export default async function Image({ params }: { params: Promise<{ headword: string }> }) {
  const { entry } = getWordEntry(safeDecode((await params).headword));
  // No such word: its page is a 404, so its picture is too (a crawler must not keep a card for a word that isn't there).
  return entry ? wordImage(entry) : new Response('Not found', { status: 404 });
}
