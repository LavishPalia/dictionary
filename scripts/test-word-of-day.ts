// The hand-picked words of the day (src/lib/word-of-day.ts) against the built book, and the first word a newcomer's
// page asks for (getFirstWord, served by /api/first-word/[n]).
// Usage: npx tsx scripts/test-word-of-day.ts   (needs data/dictionary.db)
import { getFirstWord, getWordOfDay } from '../src/lib/book-data';
import { FIRST_WORD_DAY, WORDS_OF_THE_DAY, wordOfDayIndex } from '../src/lib/word-of-day';

let checks = 0, failures = 0;
function check(label: string, ok: boolean, detail?: unknown) {
  checks++;
  if (ok) console.log(`✓ ${label}`);
  else { failures++; console.error(`✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}

// ── The list ──
const n = WORDS_OF_THE_DAY.length;
check('six months of words at least', n >= 180, n);
check('no word twice', new Set(WORDS_OF_THE_DAY).size === n, WORDS_OF_THE_DAY.filter((w, i) => WORDS_OF_THE_DAY.indexOf(w) !== i));
const firsts = WORDS_OF_THE_DAY.map((_, i) => getFirstWord(i));
const bad = (test: (i: number) => boolean) => WORDS_OF_THE_DAY.filter((_, i) => !test(i));
check('every word is in the book under that spelling', firsts.every((f, i) => f?.word === WORDS_OF_THE_DAY[i]), bad((i) => firsts[i]?.word === WORDS_OF_THE_DAY[i]));
const entryOf = (i: number) => firsts[i]?.pages.flatMap((p) => [...p.column1, ...p.column2]).find((e) => e.normalized === WORDS_OF_THE_DAY[i]);
check('…on its own page of the spread it comes with', firsts.every((f, i) => f?.pages.some((p) => p.page_number === f.pageNumber
  && [...p.column1, ...p.column2].some((e) => e.normalized === WORDS_OF_THE_DAY[i]))));
check('every card is full: pronunciation, Hindi, meaning and an example in both languages', WORDS_OF_THE_DAY.every((_, i) => {
  const e = entryOf(i);
  return Boolean(e?.pronunciation_deva && e.meaning_hi && e.definition_en && e.example?.en && e.example.hi);
}), bad((i) => Boolean(entryOf(i)?.example?.hi)));
check('a spread is one or two pages, left first', firsts.every((f) => f && f.pages.length >= 1 && f.pages.length <= 2 && (f.pages.length === 1 || f.pages[0].page_number % 2 === 0)));
check('no word outside the list', getFirstWord(-1) === null && getFirstWord(n) === null && getFirstWord(1.5) === null && getFirstWord(NaN) === null);

// ── Which day ──
const on = (date: string) => WORDS_OF_THE_DAY[wordOfDayIndex(date)];
check('the first day is the first word', wordOfDayIndex(FIRST_WORD_DAY) === 0);
const dated: Array<[string, string]> = [
  ['2026-12-25', 'merry'], ['2027-01-01', 'resolution'], ['2027-01-14', 'kite'], ['2027-01-26', 'republic'],
  ['2027-02-14', 'affection'], ['2027-03-08', 'empower'], ['2027-03-22', 'vibrant'], ['2027-04-01', 'prank'],
  ['2027-04-23', 'tome'], ['2027-06-01', 'monsoon'], ['2027-06-30', 'epiphany'],
];
for (const [date, word] of dated) check(`${date} is ${word}`, on(date) === word, on(date));
check('one step a day, across a month end and a year end', wordOfDayIndex('2027-01-01') === wordOfDayIndex('2026-12-31') + 1 && wordOfDayIndex('2027-03-01') === wordOfDayIndex('2027-02-28') + 1);
const day = (offset: number) => new Date(Date.parse(`${FIRST_WORD_DAY}T00:00:00Z`) + offset * 864e5).toISOString().slice(0, 10);
check('after the last word the list starts again', wordOfDayIndex(day(n)) === 0 && wordOfDayIndex(day(n + 3)) === 3);
check('a device clock set before the first day still gets a word', wordOfDayIndex(day(-1)) === n - 1 && wordOfDayIndex('1970-01-01') >= 0 && wordOfDayIndex('1970-01-01') < n, wordOfDayIndex('1970-01-01'));
check('Today shows the same word', dated.every(([date, word]) => getWordOfDay(date)?.normalized === word), dated.map(([d]) => getWordOfDay(d)?.normalized));

console.log(`\n${checks - failures}/${checks} checks passed`);
if (failures) process.exit(1);
