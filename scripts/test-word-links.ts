// Checks which words lead to which headword in the built book (scripts/lib/word-links.ts): inflected forms, British and
// other spellings, and pairs that only look alike.
// Usage: npm run test:word-links   (after npm run build:data)
import Database from 'better-sqlite3';
import { searchWords } from '../src/lib/book-data';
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
const indian = missing('saree sari · sarees sari · litchi lychee · verandah veranda · burqa burka · e-mail email · wi-fi wifi · x-rays x-ray · groundnut peanut · aubergine eggplant · gaol jail · cannot can');
check('other names of the same thing lead to it', indian.length === 0, indian);
const indianSpellings = missing('demonetisation demonetization · demonetised demonetization · radicalised radicalize · globalisation globalization · privatise privatize · non-metal nonmetal · wicket-keeper wicketkeeper · chapatti chapati · bogie bogey · selfies selfie · hashtags hashtag');
check('the exam and everyday words answer to their British and Indian spellings and plurals', indianSpellings.length === 0, indianSpellings);
const hyphened = missing('mothers-in-law mother-in-law · brothers-in-law brother-in-law · e-mails email · e-mailed email · x-rayed x-ray · emboli embolus · snarkier snarky');
check('forms that the word lists leave out lead to their word', hyphened.length === 0, hyphened);

const lookalikes = present('honest hone · modest mode · earnest earn · shoulder should · finer fin · inner in · outer out · porter port · moped mop · forest fore · interest inter · eagre eager · prise prize · ' +
  'butter but · offer off · evening even · liver live · customer custom · goa goon · caves cafe · united unit · cared car · dining din · rating rat · hoping hop · pulled pul');
check('a word that only looks like a form of another does not lead to it', lookalikes.length === 0, lookalikes);

const first = (query: string) => searchWords(query, 5)[0]?.normalized;
const typed = [['café', 'cafe'], ['blasé', 'blase'], ['vis-à-vis', 'vis-a-vis'], ['naïveté', 'naivete'], ['etc.', 'etc'], ['happy,', 'happy'], ['“happy”', 'happy'], ['(happy)', 'happy'], ['X-Ray', 'x-ray']]
  .filter(([query, word]) => first(query) !== word).map(([query]) => `${query} → ${first(query)}`);
check('accents, and marks around a word, do not hide it from search', typed.length === 0, typed);

// "own" headwords keep their link (search shows "meet" under "meeting"), but a sentence explains them as themselves.
const isOwn = db.prepare('SELECT count(*) n, sum(own) own FROM forms WHERE normalized_form = ?');
const ownOf = (words: string) => words.split(' ').map((w) => ({ w, ...(isOwn.get(w) as { n: number; own: number }) }));
const own = ownOf('meeting building player worker stranger tired better best most').filter((r) => !r.n || r.own !== r.n);
check('a headword that is mainly a word of its own is marked so', own.length === 0, own);
const borrowed = ownOf('left said found lost broken tried thought').filter((r) => !r.n || r.own);
check('a headword that is mainly a form of another is not', borrowed.length === 0, borrowed);

db.close();
if (failures) { console.error(`\n${failures} word link check(s) failed`); process.exit(1); }
console.log('\nWord link checks passed.');
