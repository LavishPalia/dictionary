// Checks how an answer of the proofreading pass (scripts/lib/proofread.ts) becomes a suggested correction; no network.
// Usage: npm run test:proofread
import fs from 'fs';
import { addCorrections, changes, corrected, nextBatch, proofLine, readAnswers, readDecisions, suggestionLine, toCorrection, type ProofEntry, type Reading } from './lib/proofread';
import { validateCorrection, type Correction } from './lib/corrections';

let failures = 0;
function check(label: string, ok: boolean, detail?: unknown) {
  if (ok) console.log(`✓ ${label}`);
  else { failures++; console.error(`✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}

const pint: ProofEntry = { normalized: 'pint', headword: 'pint', pos: 'n.', definition_en: 'a unit of liquid equal to half a quart.', meaning_hi: 'पाइनट, माप',
  en: 'He ordered a pint of milk at the shop.', hi: 'उसने दुकान पर एक पाइनट दूध का ऑर्डर दिया।', freq_rank: 5000 };
const jink: ProofEntry = { normalized: 'jink', headword: 'jink', pos: 'v. i.', definition_en: 'to move quickly to avoid someone.', meaning_hi: 'चकमा देना', en: null, hi: null, freq_rank: 20000 };
const swiss: ProofEntry = { normalized: 'fondue', headword: 'fondue', pos: 'n.', definition_en: 'a Swiss dish of melted cheese.', meaning_hi: 'फ़ॉन्ड्यू', en: null, hi: null, freq_rank: 19000 };

check('an entry is one numbered line', proofLine(pint, 3) === '3. pint | n. | a unit of liquid equal to half a quart. | पाइनट, माप | He ordered a pint of milk at the shop. | उसने दुकान पर एक पाइनट दूध का ऑर्डर दिया।', proofLine(pint, 3));
check('an entry without an example ends at its meaning', proofLine(jink, 1) === '1. jink | v. i. | to move quickly to avoid someone. | चकमा देना');

// Answers are matched by number and word, so that a skipped entry can't shift the rest.
let got = readAnswers([pint, jink, swiss], [{ n: 1, word: 'pint', ok: false, kind: 'hindi', why: 'misspelt', meaning: 'पाइंट, माप' }, { n: 2, word: 'Jink', ok: true }]);
check('answered entries are read, the others are asked again', got.read.join() === 'pint,jink' && got.unread.join() === 'fondue', got);
check('a fault becomes a finding', got.findings.length === 1 && got.findings[0].word === 'pint' && got.findings[0].meaning === 'पाइंट, माप', got.findings);
got = readAnswers([pint, jink], [{ n: 1, word: 'jink', ok: true }, { n: 2, word: 'pint', ok: false, meaning: 'x' }]);
check('an answer under the wrong number is not believed', got.read.length === 0 && got.findings.length === 0, got);
got = readAnswers([pint], [{ n: 1, word: 'pint', ok: false, example_hi: `एक पाइंट दूध लिया गया।ी${'ा'.repeat(40)}` }]);
check('an answer stuck on one letter is asked again', got.unread.join() === 'pint' && got.findings.length === 0, got);

// A finding becomes a correction with only the fields that change.
let c = toCorrection(pint, { word: 'pint', kind: 'hindi', why: 'misspelt', meaning: 'पाइंट,  माप ', pos: 'n.', definition: pint.definition_en, example_hi: 'उसने दुकान पर एक पाइंट दूध का ऑर्डर दिया।' });
check('only what changes is corrected, tidied', JSON.stringify(c?.entry) === JSON.stringify({ meaning_hi: 'पाइंट, माप' }), c);
check('half an example keeps the other half', c?.example?.en === pint.en && c.example.hi.includes('पाइंट'), c?.example);
check('the note keeps what it was', !!c && c.note.includes('"पाइनट, माप"') && c.note.startsWith('proofreading; was: '), c?.note);
check('a finding that changes nothing is no correction', toCorrection(pint, { word: 'pint', meaning: 'पाइनट, माप' }) === null);
c = toCorrection(swiss, { word: 'fondue', definition: 'A hot swiss dish of melted cheese' });
check('a definition gets its small first letter, period and capitals', c?.entry?.definition_en === 'a hot Swiss dish of melted cheese.', c);
c = toCorrection(jink, { word: 'jink', meaning: 'चकमा देना, dodge करना' });
check('a correction that breaks a rule of the book is caught by its own check', !!c && validateCorrection(c) !== null, c);
c = toCorrection(jink, { word: 'jink', example_hi: 'खरगोश चकमा देकर भाग गया।' });
check('half an example for a word without one is dropped', c === null, c);

// The list a person reads shows only what would change.
check('changes are shown word by word', changes('उसने एक पाइनट दूध लिया।', 'उसने एक पाइंट दूध लिया।') === 'उसने एक [पाइनट → पाइंट] दूध लिया।' && changes('a b', 'a b c') === 'a b [∅ → c]' && changes('a b c', 'b') === '[a → ∅] b [c → ∅]', changes('a b c', 'b'));
check('a suggestion is one line', suggestionLine(pint, { word: 'pint', why: 'misspelt', meaning: 'पाइंट, माप' }) === 'pint n. | a unit of liquid equal to half a quart. | पाइनट, माप → पाइंट, माप | (misspelt)', suggestionLine(pint, { word: 'pint', why: 'misspelt', meaning: 'पाइंट, माप' }));

// Merging into corrections.jsonl: one row per word, in order.
const rows: Correction[] = [{ normalized: 'apple', note: 'missing: x', add: true, rank: 9, entry: { headword: 'apple', pos: 'n.', pronunciation_deva: 'ऐपल', definition_en: 'a round fruit.', meaning_hi: 'सेव' } },
  { normalized: 'pint', note: 'proofreading; was: label "v."', entry: { pos: 'n.' } }];
const merged = addCorrections(rows, [{ normalized: 'pint', note: 'proofreading; was: meaning "पाइनट, माप"', entry: { meaning_hi: 'पाइंट, माप' } },
  { normalized: 'jink', note: 'proofreading; was: meaning "x"', entry: { meaning_hi: 'चकमा देना' } }, { normalized: 'apple', note: 'proofreading; was: meaning "सेव"', entry: { meaning_hi: 'सेब' } }]);
check('rows stay one per word, sorted', merged.map((r) => r.normalized).join() === 'apple,jink,pint', merged);
const row = (w: string) => merged.find((r) => r.normalized === w)!;
check('a second fix joins the first', row('pint').entry?.pos === 'n.' && row('pint').entry?.meaning_hi === 'पाइंट, माप' && row('pint').note.includes('label') && row('pint').note.includes('meaning'), row('pint'));
check('a fix to a word added by hand rewrites its row', row('apple').add === true && row('apple').entry?.meaning_hi === 'सेब' && row('apple').note === 'missing: x' && row('apple').rank === 9, row('apple'));

// Who reads what: the commonest unread first, never the same reader twice.
const readings = new Map<string, Reading[]>([['pint', [{ model: 'a', findings: 0 }]]]);
const all = [pint, swiss, jink];
const next = (readers: string, model: string, size: number, reads: number, held: string[] = []) =>
  nextBatch(all, readings, readers.split(','), model, size, reads, new Set(held)).map((e) => e.normalized).join();
check('unread entries come first, commonest first', next('a,b', 'b', 2, 1) === 'fondue,jink');
check('a second reading goes to another reader', next('a,b', 'b', 3, 2) === 'fondue,jink,pint' && next('a,b', 'a', 3, 2) === 'fondue,jink');
check('what only a reader of another day read is read again, last', next('b,c', 'b', 3, 1) === 'fondue,jink,pint');
check('entries another reader holds are left alone', next('a,b', 'b', 3, 1, ['fondue']) === 'jink');

// The decisions of a person, some of them already written to corrections.jsonl.
const { open, done, written } = readDecisions(['# first day', 'pint | y', 'jink | n', 'fondue | meaning | फ़ॉन्ड्यू | चीज़', '# applied 2026-12-24T17:00:00.000Z', 'pint | n', 'pint | y', 'pint | pos | v. t.']);
check('decisions below the last "applied" line are open', [...open.keys()].join() === 'pint' && open.get('pint')!.yes && open.get('pint')!.own.pos === 'v. t.', [...open]);
check('the ones above it are done, and only an accepted one changed the book', [...done.keys()].join() === 'pint,jink,fondue' && [...written.keys()].join() === 'pint,fondue' && written.get('pint') === '2026-12-24T17:00:00.000Z', [...written]);
check('a line nobody can read stops', (() => { try { readDecisions(['pint | maybe']); return false; } catch { return true; } })());
const fixed = corrected(pint, toCorrection(pint, { word: 'pint', meaning: 'पाइंट, माप' })!);
check('a second reader sees the entry as it would read', fixed.meaning_hi === 'पाइंट, माप' && fixed.en === pint.en && fixed.hi === pint.hi && fixed.definition_en === pint.definition_en, fixed);

// The mistakes planted among the entries to measure a reader.
const planted = fs.readFileSync('scripts/fixtures/known-mistakes.jsonl', 'utf8').trim().split(/\r?\n/).map((l) => JSON.parse(l) as ProofEntry);
check('the planted mistakes are whole entries, one per word', planted.length >= 50 && new Set(planted.map((p) => p.normalized)).size === planted.length
  && planted.every((p) => p.headword && p.pos && p.definition_en && p.meaning_hi), planted.length);

if (failures) { console.error(`\n${failures} proofreading check(s) failed`); process.exit(1); }
console.log('\nProofreading checks passed.');
