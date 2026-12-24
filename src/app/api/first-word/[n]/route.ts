// A newcomer's first word: /api/first-word/0 is the first of the hand-picked words of the day (src/lib/word-of-day.ts).
// The page's head script asks for the reader's own day's (src/lib/first-visit-pre-paint.ts) before the app has loaded, so
// every answer is made at build time and comes from the CDN: no function to start, no book to open.
import { NextResponse } from 'next/server';
import { getFirstWord } from '@/lib/book-data';
import { WORDS_OF_THE_DAY } from '@/lib/word-of-day';

export const dynamic = 'force-static';
export const dynamicParams = false; // any other number is a 404

export function generateStaticParams() {
  return WORDS_OF_THE_DAY.map((_, n) => ({ n: String(n) }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ n: string }> }) {
  const first = getFirstWord(Number((await params).n));
  return first ? NextResponse.json(first) : NextResponse.json({ error: 'No such word' }, { status: 404 });
}
