import DictionaryApp from '@/components/DictionaryApp';
import { getMeta, getSpreadPages } from '@/lib/book-data';
import { pageMetadata } from '@/lib/seo';

export const metadata = pageMetadata({
  title: 'पन्ना (Panna) — A Pocket Dictionary',
  description: 'An authentic vintage English into Hindi dictionary with the words around them.',
  path: '/',
});

export default function HomePage() {
  return <DictionaryApp initialMeta={getMeta()} initialPages={getSpreadPages(1)} initialPage={1} initialSection="today" />;
}
