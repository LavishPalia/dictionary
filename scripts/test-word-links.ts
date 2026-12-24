// Checks which words lead to which headword in the built book (scripts/lib/word-links.ts): inflected forms, British and
// other spellings, and pairs that only look alike.
// Usage: npm run test:word-links   (after npm run build:data)
import Database from 'better-sqlite3';
import { DB_PATH } from './init-db';

let failures = 0;
function check(label: string, ok: boolean, detail?: unknown) {
  if (ok) console.log(`✓ ${label}`);
  else { failures++; console.error(`✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}

const db = new Database(DB_PATH, { readonly: true, fileMustExist: true });
const lookup = db.prepare(`SELECT e.normalized FROM forms f JOIN entries e ON e.id = f.lemma_id WHERE f.normalized_form = ?`);
const leadsTo = (form: string) => (lookup.all(form) as { normalized: string }[]).map((r) => r.normalized);
/** Every "form headword" pair of the list that the book does not have. */
const missing = (pairs: string) => pairs.split(' · ').map((p) => p.split(' ')).filter(([form, word]) => !leadsTo(form).includes(word));
const present = (pairs: string) => pairs.split(' · ').map((p) => p.split(' ')).filter(([form, word]) => leadsTo(form).includes(word));

const inflected = missing('running run · went go · mice mouse · analyses analysis · better good · leapt leap · persons person · thieves thief');
check('an inflected form leads to its word', inflected.length === 0, inflected);

const british = missing('colour color · honour honor · analyse analyze · organisation organization · fulfil fulfill · catalogue catalog · licence license · defence defense · lustre luster · moult molt · instalment installment');
check('a British spelling leads to the American headword', british.length === 0, british);
const inflectedBritish = missing('colours color · honoured honor · analysed analyze · neighbours neighbor · recognising recognize');
check('so do the inflected forms of a British spelling', inflectedBritish.length === 0, inflectedBritish);
const indian = missing('saree sari · sarees sari · groundnut peanut · aubergine eggplant · gaol jail · cannot can');
check('other names of the same thing lead to it', indian.length === 0, indian);

const lookalikes = present('honest hone · modest mode · earnest earn · shoulder should · finer fin · inner in · outer out · porter port · moped mop · forest fore · interest inter · eagre eager · prise prize');
check('a word that only looks like a form of another does not lead to it', lookalikes.length === 0, lookalikes);

db.close();
if (failures) { console.error(`\n${failures} word link check(s) failed`); process.exit(1); }
console.log('\nWord link checks passed.');
