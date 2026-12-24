import { analyseSentence, nearSpellings, searchWords } from '../src/lib/book-data';
import { cleanShared, tokenize, pickWord, capitalisedShare } from '../src/lib/sentence';

let failures = 0;
function check(label: string, ok: boolean, detail = '') {
  console.log(`${ok ? '✓' : '✗'} ${label}${!ok && detail ? ` — ${detail}` : ''}`);
  if (!ok) failures++;
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// cleanShared
const c1 = cleanShared({ text: '"obfuscate the facts" https://ex.com/x', title: 'The Hindu' });
check('link stripped, title ignored', same(c1, { kind: 'text', text: '"obfuscate the facts"', truncated: false }), JSON.stringify(c1));
check('only a link in text is a link', cleanShared({ text: 'https://ex.com/a', url: 'https://ex.com/a' }).kind === 'link');
check('only a url is a link', cleanShared({ url: 'https://ex.com' }).kind === 'link');
check('nothing is empty', cleanShared({}).kind === 'empty');
check('blank text is empty', cleanShared({ text: '   ' }).kind === 'empty');
const long = Array.from({ length: 45 }, (_, i) => `w${i}`).join(' ');
const c2 = cleanShared({ text: long });
check('45 words cut to 40', c2.kind === 'text' && c2.truncated && c2.text.split(' ').length === 40, JSON.stringify(c2));
const c3 = cleanShared({ text: '  a \t b \n\n\n  c\td  ' });
check('whitespace collapsed, newlines kept', c3.kind === 'text' && c3.text === 'a b\nc d', JSON.stringify(c3));
const c4 = cleanShared({ text: 'Word of the day\nUbiquitous' });
check('newline kept', c4.kind === 'text' && c4.text === 'Word of the day\nUbiquitous');
check('line-initial word is not midCap', c4.kind === 'text' && tokenize(c4.text).every((t) => !t.midCap));
const words30 = (p: string) => Array.from({ length: 30 }, (_, i) => p + i).join(' ');
const c5 = cleanShared({ text: words30('a') + '\n' + words30('b') });
check('cut counts words across lines', c5.kind === 'text' && c5.truncated && c5.text.split(/\s+/).length === 40 && c5.text.includes('\n'));

// tokenize
const t1 = tokenize("The government's plan deepened.");
check('tokens join back', t1.map((t) => t.text).join('') === "The government's plan deepened.");
check('word keys', same(t1.filter((t) => t.key).map((t) => t.key), ['the', 'government', 'plan', 'deepened']));
check('no midCap at sentence start', t1.every((t) => !t.midCap));
const t2 = tokenize('We met Rose. Then Mark left');
const mc = (w: string) => t2.find((t) => t.text === w)!.midCap;
check('midCap names', mc('Rose') && mc('Mark') && !mc('We') && !mc('Then'));
check('WhatsApp markup', tokenize('Word of the day: *ubiquitous*').some((t) => t.key === 'ubiquitous'));
check('over-long word is not a word', tokenize('x'.repeat(101))[0].key === null);
check('curly apostrophe folded', tokenize('it’s Bob’s').filter((t) => t.key).map((t) => t.key).join() === 'it,bob');
check('an accented word is one word, without its accents', tokenize('His blasé Résumé, vis-à-vis hers').filter((t) => t.key).map((t) => t.key).join() === 'his,blase,resume,vis-a-vis,hers',
  tokenize('His blasé Résumé, vis-à-vis hers').map((t) => t.key).join());
check('a hyphenated word of the book is one word', tokenize("My mother-in-law's X-ray, well-known").filter((t) => t.key).map((t) => t.key).join() === 'my,mother-in-law,x-ray,well,known');

// pickWord
const plan = { index: 0, key: 'plan', rank: 900, midCap: false };
const obf = { index: 2, key: 'obfuscate', rank: 23675, midCap: false };
check('rarest by rank', pickWord([plan, obf], 'rank', 0) === 2);
check('null rank beats 23675', pickWord([obf, { index: 5, key: 'zz', rank: null, midCap: false }], 'rank', 0) === 5);
const name = { index: 7, key: 'rose', rank: 30000, midCap: true };
check('midCap skipped at low share', pickWord([plan, name], 'rank', 0.2) === 0);
check('midCap allowed at high share', pickWord([plan, name], 'rank', 0.8) === 7);
check('only midCap: rarest midCap', pickWord([name, { index: 9, key: 'mark', rank: 100, midCap: true }], 'rank', 0) === 7);
check('length picks longest', pickWord([plan, obf], 'length', 0) === 2);
check('empty list is null', pickWord([], 'rank', 0) === null);
check('ties go to first', pickWord([{ ...plan, index: 1 }, { ...plan, index: 3 }], 'rank', 0) === 1);
check('shouting share is 1', capitalisedShare(tokenize('RBI HIKES REPO RATE')) === 1);

check('short text share is 0', capitalisedShare(tokenize('Hello Rose')) === 0);
check('a name in a normal sentence stays under half', capitalisedShare(tokenize('We met Rose today')) < 0.5);
check('_ and ~ markup', same(tokenize('_word_ and ~gist~').filter((t) => t.key).map((t) => t.key), ['word', 'and', 'gist']));

function pickFrom(text: string, ranks: Record<string, number>) {
  const toks = tokenize(text);
  const cands = toks.map((t, index) => ({ t, index })).filter(({ t }) => t.key && t.key in ranks)
    .map(({ t, index }) => ({ index, key: t.key!, rank: ranks[t.key!], midCap: t.midCap }));
  const picked = pickWord(cands, 'rank', capitalisedShare(toks));
  return { toks, picked };
}
{
  const { toks, picked } = pickFrom('Word of the day: *ubiquitous*', { word: 300, day: 400, ubiquitous: 16572 });
  check('ubiquitous not midCap and picked', toks.find((t) => t.key === 'ubiquitous')!.midCap === false && picked !== null && toks[picked].key === 'ubiquitous');
}
{
  const { toks, picked } = pickFrom('RBI HIKES REPO RATE AMID INFLATION', { hikes: 9000, repo: 15000, rate: 800, amid: 6000, inflation: 7000 });
  check('headline picks REPO', picked !== null && toks[picked].text === 'REPO', String(picked));
}

// DB-level: analyseSentence, nearSpellings
{
  const a = analyseSentence("The government's plan deepened and obfuscated the facts.", false);
  const by = (text: string) => a.tokens.find((t) => t.text === text);
  check('picked token is obfuscated -> obfuscate', a.picked !== null && a.tokens[a.picked].headword === 'obfuscate', String(a.picked));
  check("government's -> government", by("government's")?.headword === 'government');
  check('deepened -> deepen', by('deepened')?.headword === 'deepen');
  check('obfuscate uncommon', by('obfuscated')?.uncommon === true);
  check('government not uncommon', !by("government's")?.uncommon);
  check('obfuscate meaning_hi non-empty', !!a.entries.obfuscate?.meaning_hi);
  const tr = analyseSentence('The government tried to obfuscate the facts.', false);
  const trTok = tr.tokens.find((t) => t.text === 'tried');
  check('tried -> try, not uncommon', trTok?.headword === 'try' && !trTok.uncommon, JSON.stringify(trTok));
  const leads = (text: string) => analyseSentence(text, false).tokens.flatMap((t) => t.headword ?? []).join(' ');
  const own = leads('Please offer the stranger better butter this evening');
  check('words that only look like forms of commoner ones stay themselves', own === 'please offer the stranger better butter this evening', own);
  const forms = leads('She left and said the players found caves');
  check('forms still lead to their word', forms === 'she leave and say the player find cave', forms);
  const hyphened = leads('Both mothers-in-law e-mailed the X-rays');
  check('so do forms with a hyphen', hyphened === 'both mother-in-law email the x-ray', hyphened);
  check('exact non-form headword maps to itself', tr.tokens.find((t) => t.text === 'government')?.headword === 'government');
  const z = analyseSentence('Ram met Zxqv today', false);
  check('Zxqv has no headword', z.tokens.find((t) => t.text === 'Zxqv')?.headword === undefined);
  const near = nearSpellings('principal', 3).map((r) => r.normalized);
  check('nearSpellings excludes itself, includes principle', !near.includes('principal') && near.includes('principle'), near.join(','));
  const ex = searchWords('exacrbate');
  check('searchWords still suggests for exacrbate', ex.length > 0 && ex.every((r) => r.match === 'suggestion'), JSON.stringify(ex.map((r) => r.normalized)));
}

if (failures) { console.error(`\n${failures} sentence check(s) failed.`); process.exit(1); }
console.log('Sentence checks passed.');
