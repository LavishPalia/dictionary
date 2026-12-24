// Proofreads the text of the whole built book: slips a machine makes and a rule can see. Whether a meaning is right still
// takes a reader. A word that fails here is fixed in data/sources/corrections.jsonl (or, for a name, scripts/lib/names.ts).
// Usage: npx tsx scripts/test-book-text.ts
import Database from 'better-sqlite3';
import { headwordWithCapitals, withCapitals } from './lib/names';

interface Row { word: string; headword: string; definition: string; meaning: string; said: string; en: string; hi: string }
const db = new Database('data/dictionary.db', { readonly: true });
const rows = db.prepare(`SELECT e.normalized word, e.headword, e.definition_en definition, e.meaning_hi meaning, e.pronunciation_deva said,
  ifnull(x.en, '') en, ifnull(x.hi, '') hi FROM entries e LEFT JOIN examples x ON x.entry_id = e.id ORDER BY e.normalized`).all() as Row[];
db.close();

let failures = 0;
/** Each entry's faulty text, or null when it is fine. */
function check(label: string, fault: (r: Row) => string | null | undefined) {
  const found = rows.flatMap((r) => { const f = fault(r); return f ? [`${r.word}: ${f}`] : []; });
  if (!found.length) { console.log(`✓ ${label}`); return; }
  failures++;
  console.error(`✗ ${label} (${found.length})\n    ${found.slice(0, 20).join('\n    ')}${found.length > 20 ? '\n    …' : ''}`);
}

/** Whether a word is said with a vowel first: an hour, an MP, an X-ray; but a unit, a one-way road, a UFO. */
function vowelFirst(word: string): boolean {
  if (/^[A-Z]{2,}/.test(word) || /^[A-Za-z](?![A-Za-z'])/.test(word)) return /^[aefhilmnorsx]/i.test(word);
  if (/^(?:hour|honou?r|honest|heir)/i.test(word)) return true;
  return /^[aeiou]/i.test(word) && !/^(?:one\b|once\b|eu|ewe|ouija|uni(?![dnm])|unanim|us[aeu]|usur|uten|uter|util|utop|ubiq|uran|uret|urin|uro)/i.test(word);
}
/** The first "a" that should be "an", or the other way round. A capital A inside a sentence is the letter. */
const article = (text: string) => [...text.matchAll(/(?<![\w'-])(?:(an?)|(?<=^)(An?)) ([A-Za-z][\w'-]*)/g)]
  .find(([, low, high, word]) => (low ?? high).toLowerCase() !== (vowelFirst(word) ? 'an' : 'a'))?.[0];
const doubled = (s: string) => /\b(?!had had|that that)(\w+) \1\b/i.exec(s)?.[0];
check('"a" and "an" in definitions', (r) => article(r.definition) && r.definition);
check('"a" and "an" in example sentences', (r) => article(r.en) && r.en);
check('no word written twice in a definition or an example', (r) => (doubled(r.definition) ? r.definition : doubled(r.en) ? r.en : null));
check('names have their capitals', (r) => [[headwordWithCapitals(r.headword), r.headword], [withCapitals(r.definition, r.word), r.definition],
  [withCapitals(r.en, r.word), r.en]].find(([right, printed]) => right !== printed)?.[1]);
check('a definition is one line that ends with a period', (r) => (/^\S(?:.*\S)?\.$/.test(r.definition) && !/ {2}/.test(r.definition) ? null : r.definition));

// A vowel sign with nothing to sit on, or two in a row.
const BROKEN = /(?:^|[ ,;(])[\u093c\u093e-\u094d]|[\u093e-\u094c]{2}|\u093c\u093c|\u094d[\u093e-\u094d]/;
check('no broken letters in the Hindi', (r) => [r.meaning, r.said, r.hi].find((s) => BROKEN.test(s)));
const LONE = /(?:^|[ ,;(])(?![न एओआव])[अ-ह](?=[ ,;)]|$)/;
check('no stray single letters in a meaning', (r) => (LONE.test(r.meaning) ? r.meaning : null));
// The few meanings that carry a sign of their own: "(according to) …", "हैं?", "(*)", "एल.ई.डी.".
const OWN_SIGN = new Set(['according', 'asterisk', 'huh', 'led', 'ms']);
check('meanings are Hindi, with one space after each comma', (r) =>
  (!OWN_SIGN.has(r.word) && (/[^\u0900-\u097f\u200c\u200d ,;()/-]| {2}| [,;)]|[,;](?! )|^[ ,;]|[ ,;]$/.test(r.meaning)) ? r.meaning : null));
check('no meaning given twice', (r) => { const glosses = r.meaning.split(/[,;] */); return new Set(glosses).size < glosses.length ? r.meaning : null; });
check('Hindi examples are sentences', (r) => (!r.hi || (/[।?!]["'”’]?$/.test(r.hi) && !/[A-Za-z]/.test(r.hi)) ? null : r.hi));

if (failures) { console.error(`\n${failures} check(s) of the book's text failed.`); process.exit(1); }
console.log(`The text of ${rows.length} entries passed.`);
