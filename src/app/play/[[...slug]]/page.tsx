import PlayClient from '../PlayClient';
import { pageMetadata } from '@/lib/seo';

// Every /play address shares one canonical: the Duel's screens are not separate pages.
export const metadata = pageMetadata({
  title: 'Panna Duel',
  description: 'A daily English–Hindi crossword duel from Panna, the pocket dictionary.',
  path: '/play',
});

// Every /play address is one page; the Duel's own router picks the screen.
export default function PlayPage() {
  return <PlayClient />;
}
