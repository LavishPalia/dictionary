// What a search result shows for a page: titles, descriptions and structured data. The server writes them into the HTML
// and DictionaryApp keeps the tab title the same (Google reads the title after running the page's scripts, so the two
// must agree). Titles use the words people type: "ephemeral meaning in Hindi".
import type { DictionaryEntry } from './types';
import { describePos } from './pos';
import { APP_NAME, APP_NAME_HI } from './app-name';
import { SITE_URL, wordPath } from './site-url';

export const HOME_TITLE = `${APP_NAME} (${APP_NAME_HI}): English to Hindi Dictionary`;
export const HOME_DESCRIPTION = 'A free English to Hindi dictionary you read like a book. Over 25,000 words, with the Hindi meaning, '
  + 'the pronunciation in Hindi letters, example sentences, and similar and opposite words.';

// Google cuts a title at about 60 letters: "… meaning in Hindi: " and the name leave about this much for the Hindi.
const TITLE_HINDI = 28;

/** As many of a comma-separated list's items as fit in `max` letters, and always the first. */
function firstOf(list: string, max: number): string {
  const [first, ...rest] = list.split(',').map((item) => item.trim());
  let out = first;
  for (const item of rest) {
    if (`${out}, ${item}`.length > max) break;
    out = `${out}, ${item}`;
  }
  return out;
}

/** Ends a phrase as a sentence, keeping the stop it already has. */
const sentence = (text: string) => (/[.!?।]["'”’)]*$/.test(text.trim()) ? text.trim() : `${text.trim()}.`);
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** "ephemeral meaning in Hindi: अल्पकालिक, क्षणिक | Panna" */
export function wordTitle(entry: Pick<DictionaryEntry, 'headword' | 'meaning_hi'>): string {
  return `${entry.headword} meaning in Hindi: ${firstOf(entry.meaning_hi, TITLE_HINDI)} | ${APP_NAME}`;
}

/** The Hindi first (a result shows about 150 letters), then the definition, the example and the related words. */
export function wordDescription(entry: DictionaryEntry): string {
  const sound = entry.pronunciation_deva ? ` (${entry.pronunciation_deva})` : '';
  const words = (label: string, list: DictionaryEntry['similar']) => (list?.length ? `${label}: ${list.map((w) => w.headword).join(', ')}.` : '');
  return [
    sentence(`${entry.headword}${sound} in Hindi: ${entry.meaning_hi}`),
    sentence(`${capital(describePos(entry.pos).label || 'Meaning')}: ${entry.definition_en}`),
    entry.example ? sentence(`Example: ${entry.example.en}`) : '',
    words('Similar', entry.similar),
    words('Opposite', entry.opposite),
  ].filter(Boolean).join(' ');
}

/** Google shows nothing special for a DefinedTerm; it says plainly, to any engine, that the page defines this word. */
export function wordJsonLd(entry: DictionaryEntry) {
  return {
    '@context': 'https://schema.org',
    '@type': 'DefinedTerm',
    name: entry.headword,
    description: `${sentence(entry.definition_en)} Hindi: ${entry.meaning_hi}`,
    url: `${SITE_URL}${wordPath(entry.headword)}`,
    inLanguage: ['en', 'hi'],
    inDefinedTermSet: { '@type': 'DefinedTermSet', name: `${APP_NAME} English to Hindi Dictionary`, url: `${SITE_URL}/` },
  };
}

/** Google takes the site's name in its results from this, on the front page only. */
export function webSiteJsonLd() {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: APP_NAME,
    alternateName: [`${APP_NAME} Dictionary`, APP_NAME_HI, new URL(SITE_URL).hostname],
    url: `${SITE_URL}/`,
    inLanguage: ['en', 'hi'],
  };
}

/** JSON for a <script>: with "<" escaped, no text in it can close the tag. */
export function jsonLdHtml(data: object): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}
