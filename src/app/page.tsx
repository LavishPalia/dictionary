import DictionaryApp from '@/components/DictionaryApp';
import { getMeta, getSpreadPages } from '@/lib/book-data';
import { JsonLd, pageMetadata } from '@/lib/seo';
import { HOME_DESCRIPTION, HOME_TITLE, webSiteJsonLd } from '@/lib/search-text';

export const metadata = pageMetadata({
  title: HOME_TITLE,
  description: HOME_DESCRIPTION,
  path: '/',
});

export default function HomePage() {
  return (
    <>
      <JsonLd data={webSiteJsonLd()} />
      <DictionaryApp initialMeta={getMeta()} initialPages={getSpreadPages(1)} initialPage={1} initialSection="today" />
    </>
  );
}
