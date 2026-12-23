import { notFound } from 'next/navigation';
import { Metadata } from 'next';
import { getMeta, getPage, getSpreadPages, spreadLeft } from '@/lib/book-data';
import DictionaryApp from '@/components/DictionaryApp';
import { pageMetadata } from '@/lib/seo';

interface PageRouteProps {
  params: Promise<{ pageNumber: string }>;
}

export async function generateMetadata({ params }: PageRouteProps): Promise<Metadata> {
  const pageNum = Number((await params).pageNumber);

  if (!Number.isInteger(pageNum) || !getPage(pageNum)) {
    return {
      title: 'Page Not Found — पन्ना (Panna)',
    };
  }

  const leftPageNum = spreadLeft(pageNum);
  const pages = getSpreadPages(pageNum);
  const guide = `${pages[0].guide_left} to ${pages[pages.length - 1].guide_right}`;
  const label = pages.length === 2 ? `Pages ${leftPageNum}–${leftPageNum + 1}` : `Page ${pages[0].page_number}`;

  // The word pages are the ones to rank; crawlers may still follow a book page's links to them.
  return {
    ...pageMetadata({
      title: `${label} (${guide}) — पन्ना (Panna)`,
      description: `Read vintage dictionary ${label.toLowerCase()} with English and Hindi meanings.`,
      path: `/page/${pageNum}`,
    }),
    robots: { index: false, follow: true },
  };
}

export default async function DirectPageRoute({ params }: PageRouteProps) {
  const pageNum = Number((await params).pageNumber);
  if (!Number.isInteger(pageNum) || !getPage(pageNum)) {
    notFound();
  }

  return <DictionaryApp initialMeta={getMeta()} initialPages={getSpreadPages(pageNum)} initialPage={pageNum} />;
}
