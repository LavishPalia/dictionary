import { notFound, permanentRedirect } from 'next/navigation';
import { Metadata } from 'next';
import { getMeta, getSpreadPages, getWordEntry } from '@/lib/book-data';
import DictionaryApp from '@/components/DictionaryApp';
import { JsonLd, pageMetadata } from '@/lib/seo';
import { wordDescription, wordJsonLd, wordTitle } from '@/lib/search-text';
import { wordPath } from '@/lib/site-url';

interface WordPageProps {
  params: Promise<{ headword: string }>;
}

// A stray % in the address (/word/100%) must show "not found", not crash.
function safeDecode(value: string): string {
  try { return decodeURIComponent(value); } catch { return value; }
}

export async function generateMetadata({ params }: WordPageProps): Promise<Metadata> {
  const headword = safeDecode((await params).headword);
  const data = getWordEntry(headword);

  if (!data.entry) {
    return {
      title: 'Word Not Found — पन्ना (Panna)',
    };
  }

  // Canonical: the entry's own spelling, so /word/ran and /word/run (where /word/ran redirects) are one page.
  return pageMetadata({
    title: wordTitle(data.entry),
    description: wordDescription(data.entry),
    path: wordPath(data.entry.headword),
    ownImage: true,
  });
}

export default async function WordPage({ params }: WordPageProps) {
  const headword = safeDecode((await params).headword);
  const data = getWordEntry(headword);

  if (!data.entry || !data.pageNumber) {
    notFound();
  }
  if (data.redirectedFrom) {
    permanentRedirect(wordPath(data.entry.headword));
  }

  return (
    <>
      <JsonLd data={wordJsonLd(data.entry)} />
      <DictionaryApp
        initialMeta={getMeta()}
        initialPages={getSpreadPages(data.pageNumber)}
        initialPage={data.pageNumber}
        initialEntry={data.entry}
      />
    </>
  );
}
