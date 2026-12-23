import DictionaryApp from '@/components/DictionaryApp';
import { getMeta, getSpreadPages } from '@/lib/book-data';
import { pageMetadata } from '@/lib/seo';

export const metadata = pageMetadata({
  title: 'How to learn with Panna — पन्ना (Panna)',
  description: 'A short study guide: how to look words up, save them and learn them for good with Panna, the English into Hindi pocket dictionary.',
  path: '/learn',
});

// The study guide at its own address, so it can be shared; the book waits underneath at page 1, as on the front page.
export default function LearnPage() {
  return <DictionaryApp initialMeta={getMeta()} initialPages={getSpreadPages(1)} initialPage={1} initialSection="learn" />;
}
