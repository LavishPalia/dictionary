// Hinglish search: Hindi typed in English letters (src/lib/hinglish.ts and searchWords).
// Usage: npx tsx scripts/test-hinglish.ts   (after npm run build:data)
import fs from 'fs';
import { hinglishKey, hinglishKeys, romanize, spellingDistance } from '../src/lib/hinglish';
import { searchWords } from '../src/lib/book-data';
import { normalizeHindi } from '../src/lib/hindi';

let failures = 0;
function check(label: string, ok: boolean, detail?: unknown) {
  if (ok) console.log(`✓ ${label}`);
  else { failures++; console.error(`✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}

// Common ways of writing the same Hindi word all reach it.
const spellings: Array<[string, string[]]> = [
  ['छोड़ना', ['chhod', 'chod', 'chhor', 'chhodna', 'chorna']],
  ['पानी', ['pani', 'paani']],
  ['समझना', ['samajh', 'samajhna', 'samjhna']],
  ['हँसना', ['hasna', 'hansna']],
  ['अंदर', ['andar', 'adar']],
  ['खाना', ['khana', 'khaana']],
  ['पढ़ना', ['padhna', 'parhna', 'padna']],
  ['ज़मीन', ['zameen', 'jameen', 'zamin']],
  ['फूल', ['phool', 'fool', 'ful']],
  ['दूध', ['doodh', 'dudh']],
  ['शुरू', ['shuru', 'suru']],
  ['बैठना', ['baithna', 'bethna']],
  ['प्यार', ['pyar', 'pyaar']],
  ['ऊँट', ['oont', 'unt']],
  ['क़िस्मत', ['kismat', 'qismat']],
  ['जानवर', ['janwar', 'jaanvar', 'janavar']],
  ['ईमानदार', ['imandar', 'imaandaar', 'eemandar']],
  ['जनता', ['janta', 'janata']],
  ['कहना', ['kehna', 'kahna', 'kahana']],
  ['शहर', ['sheher', 'shehar', 'shahar']],
  ['दोपहर', ['dopeher', 'dopahar']],
  ['मशहूर', ['mashhoor', 'mashahur']],
  ['मेहनत', ['mehnat', 'mahnat']],
  ['चाहिए', ['chahiye', 'chahie']],
  ['मिठाई', ['mithai', 'mithayi']],
  ['ज्ञान', ['gyan', 'gyaan']],
  ['लंबा', ['lamba', 'lanba']],
  ['मनपसंद', ['manpasand', 'manapasand']],
  ['चाय', ['chai', 'chaay']],
  ['गाँव', ['gaon', 'gao', 'gaanv']],
  ['गांव', ['gaon', 'gao', 'gaanv']],
  ['मुँह', ['muh', 'munh']],
  ['साँप', ['saanp', 'saamp', 'saap']],
  ['लाल', ['laal', 'lal']],
  ['माँ', ['maa', 'maan']],
  ['बच्चा', ['bachcha', 'baccha', 'bacha']],
  ['क्यों', ['kyon', 'kyun', 'kyu']],
  ['बहुत', ['bahut', 'bohot']],
  ['नौकरी', ['naukri', 'nokri']],
  ['तैयार', ['taiyar', 'taiyaar', 'tayyar']],
  ['कुआँ', ['kuan', 'kuwan']],
  ['सूअर', ['suar', 'suwar']],
];
for (const [hindi, typed] of spellings) {
  const keys = hinglishKeys(hindi);
  const missed = typed.filter((t) => !keys.some((k) => k.startsWith(hinglishKey(t))) || spellingDistance(t, hindi) === null);
  check(`${hindi}: ${typed.join(', ')}`, missed.length === 0, { keys, missed });
}
check('a silent अ is left out: समझना, जानवर, मतलब; one that is said is not: अचानक, नमक',
  ['समझना', 'जानवर', 'मतलब', 'अचानक', 'नमक'].map((w) => romanize(w).join('/')).join() === 'samajhnA,jAnvara,matlaba,achAnaka,namaka', ['समझना', 'जानवर', 'मतलब', 'अचानक', 'नमक'].map((w) => romanize(w)));
check('ड़ has a key for d and one for r', hinglishKeys('छोड़ना').join() === 'codn,corn', hinglishKeys('छोड़ना'));
// What the reader spelled out decides between words with the same loose key.
const exact = (typed: string, hindi: string) => spellingDistance(typed, hindi, true) ?? 99;
for (const [typed, right, wrong] of [['maarna', 'मारना', 'मरना'], ['jeena', 'जीना', 'जीन'], ['patta', 'पत्ता', 'पता'], ['khatta', 'खट्टा', 'खाता'], ['aasman', 'आसमान', 'असमान'],
  ['milana', 'मिलाना', 'मिलना'], ['gai', 'गाय', 'गे'], ['kaun', 'कौन', 'कोना'], ['mor', 'मोर', 'मोड़'], ['raaz', 'राज़', 'राज'], ['chor', 'चोर', 'छोर'], ['saas', 'सास', 'साँस']] as const) {
  check(`${typed} is ${right}, not ${wrong}`, exact(typed, right) < exact(typed, wrong), [exact(typed, right), exact(typed, wrong)]);
}
check('a final a is a real vowel: khana does not start कानून', spellingDistance('khana', 'कानून') === null);
check('typed aspirates break ties: baat is बात before भात, samajh is समझ before समाज',
  (spellingDistance('baat', 'बात', true) ?? 9) < (spellingDistance('baat', 'भात', true) ?? 9)
  && (spellingDistance('samajh', 'समझ', true) ?? 9) < (spellingDistance('samajh', 'समाज', true) ?? 9));
check('the closer spelling scores better: bada is बड़ा before बंद',
  (spellingDistance('bada', 'बड़ा') ?? 9) < (spellingDistance('bada', 'बंद') ?? 9));

// Search on the built book.
const top = (q: string) => searchWords(q);
const hing = (q: string) => top(q).filter((r) => r.match === 'hinglish');
// A verb typed as its stem (chhod) finds the verb, commonest first.
for (const q of ['chhod', 'chod', 'chhodna']) {
  const r = hing(q);
  check(`"${q}" finds छोड़ना (Leave, Quit)`, r.length >= 2 && r.slice(0, 2).every((x) => x.matched_hi === 'छोड़ना')
    && r.some((x) => x.headword.toLowerCase() === 'leave') && r.some((x) => x.headword === 'Quit'), r.map((x) => [x.headword, x.matched_hi]));
}
check('"chhor" finds छोर, which it spells exactly', hing('chhor')[0]?.matched_hi === 'छोर', hing('chhor').map((x) => x.matched_hi));
check('a typed chh means छ: "chhor" does not offer चोर', !hing('chhor').some((x) => x.matched_hi === 'चोर'));
check('ch may be छ: "chota" finds छोटा first', hing('chota')[0]?.matched_hi === 'छोटा', hing('chota').map((x) => x.matched_hi));
check('an exact word before a verb stem: "chor" offers चोर before छोड़ना', (() => { const r = hing('chor').map((x) => x.matched_hi); return r.includes('चोर') && (!r.includes('छोड़ना') || r.indexOf('चोर') < r.indexOf('छोड़ना')); })(), hing('chor').map((x) => x.matched_hi));
check('a short key finds a verb by its stem: "padh" finds Read', hing('padh')[0]?.headword === 'Read', hing('padh').map((x) => x.headword));
check('"kanoon" and "kanun" find Law', hing('kanoon')[0]?.headword === 'Law' && hing('kanun')[0]?.headword === 'Law');
check('"kitab" finds Book through किताब', hing('kitab')[0]?.headword === 'Book' && hing('kitab')[0]?.matched_hi === 'किताब');
check('"bada" puts बड़ा first', hing('bada')[0]?.matched_hi === 'बड़ा', hing('bada').map((x) => x.matched_hi));
check('न before a consonant: janwar, jankari, janta, imandar, mansik', (['janwar animal', 'jankari information', 'janta public', 'imandar honest', 'mansik mental'] as const)
  .every((x) => { const [q, w] = x.split(' '); return hing(q)[0]?.normalized === w; }), ['janwar', 'jankari', 'janta', 'imandar', 'mansik'].map((q) => hing(q).map((r) => r.normalized)));
check('"dil" finds Heart', hing('dil')[0]?.headword === 'Heart');
check('short keys need a whole match: "oont" finds only Camel', hing('oont').map((x) => x.headword).join() === 'Camel', hing('oont').map((x) => x.headword));
check('"khana" does not offer कानून', !hing('khana').some((x) => x.matched_hi === 'कानून'));
check('English words stay English: no Hinglish for "and", "band", "the"', ['and', 'band', 'the'].every((q) => hing(q).length === 0));
check('two letters are not enough', hing('ch').length === 0 && hing('pa').length === 0);
check('English results that start with the query keep their place first', top('unt')[0]?.match === 'headword' && hing('unt').length > 0);
check('Hinglish results come before typo suggestions', top('chhod').every((r) => r.match !== 'suggestion'));
check('at most four Hinglish results', ['ka', 'kar', 'pan', 'sam', 'man'].every((q) => hing(q).length <= 4));


// D8: a word the query spells whole beats one it only starts; "X करना" counts as the meaning X.
const firstHing = (q: string) => hing(q)[0]?.normalized;
check('pyaar → love first (प्यार करना), pyar too', firstHing('pyaar') === 'love' && firstHing('pyar') === 'love', hing('pyaar').map((r) => r.normalized));
check('pyaara → dear first (प्यारा)', firstHing('pyaara') === 'dear', hing('pyaara').map((r) => r.normalized));
check('a form finds its word: kutte dog, ladkiyan girl, acchi good, kitaben book, paise money', ([['kutte', 'dog'], ['ladkiyan', 'girl'], ['acchi', 'good'], ['kitaben', 'book'], ['paise', 'money']] as const)
  .every(([q, w]) => firstHing(q) === w), ['kutte', 'ladkiyan', 'acchi', 'kitaben', 'paise'].map((q) => hing(q).map((r) => r.normalized)));
check('a stem in aa finds its verb: kha eat, jaa go', firstHing('kha') === 'eat' && firstHing('jaa') === 'go', ['kha', 'jaa'].map((q) => hing(q).map((r) => r.normalized)));
check('maa → mother first, bhara → full (भरा हुआ), bina → without (के बिना)', firstHing('maa') === 'mother' && firstHing('bhara') === 'full' && firstHing('bina') === 'without',
  ['maa', 'bhara', 'bina'].map((q) => hing(q).map((r) => r.normalized)));
check('chhod still → leave first (छोड़ना, not छोड़ देना)', firstHing('chhod') === 'leave', hing('chhod').map((r) => r.normalized));
check('maaph finds forgive (माफ़ करना)', hing('maaph').some((r) => r.normalized === 'forgive'), hing('maaph').map((r) => r.normalized));
check('nouns lead their verbs: dard → pain', firstHing('dard') === 'pain', hing('dard').map((r) => r.normalized));
check('a light verb needs the word spelled whole: neend → slumber, not condemn',
  !hing('neend').slice(0, 3).some((r) => r.normalized === 'condemn') && hing('neend').slice(0, 3).some((r) => r.normalized === 'slumber'), hing('neend').map((r) => r.normalized));

// Everyday Hindi the way people type it ("कहना kehna": the Hindi word, then its spellings). Each finds an entry with that
// word in its meaning, nearly always first. A spelling that is an English word (din, sham) opens that word instead.
const missed: string[] = [];
let typed = 0, first = 0;
for (const line of fs.readFileSync('scripts/fixtures/hinglish-spellings.txt', 'utf8').trim().split(/\r?\n/)) {
  const [hindi, ...ways] = line.split(' ');
  const has = (r: { meaning_hi: string }) => normalizeHindi(r.meaning_hi).split(/[^\u0900-\u097F]+/).includes(normalizeHindi(hindi));
  for (const way of ways) {
    if (top(way).some((r) => r.normalized === way || r.match === 'form')) continue;
    typed++;
    if (!hing(way).some(has)) missed.push(`${way} (${hindi})`);
    else if (has(hing(way)[0])) first++;
  }
}
check(`${typed} everyday spellings find their word`, missed.length === 0, missed);
check(`${first} of them first (at least 95%)`, first >= typed * 0.95);

// What a reader means by them ("darwaza door"; where there are more English words, any will do). That English word is
// always among the results, and mostly the first.
const answers = fs.readFileSync('scripts/fixtures/hinglish-answers.txt', 'utf8').trim().split(/\r?\n/).map((line) => line.split(' '))
  .map(([way, words]) => ({ way, words: words.split(','), found: hing(way).map((r) => r.normalized) }));
const unanswered = answers.filter((a) => !a.words.some((w) => a.found.includes(w))).map((a) => [a.way, a.words, a.found]);
check(`${answers.length} everyday words find the English word meant`, unanswered.length === 0, unanswered);
const answered = answers.filter((a) => a.words.includes(a.found[0])).length;
check(`${answered} of them first (at least 85%)`, answered >= answers.length * 0.85);
// Words that once found something else: a typed z against a printed ज, an h that was not typed, a doubled letter.
const pinned = 'darwaza door · kamzor weak · mazboot strong · vazan weight · raaz secret · saat seven · gadha donkey · muh mouth · mehngi expensive · elaichi cardamom · dekho see · jao go · kuwan well'
  .split(' · ').map((pair) => pair.split(' ')).filter(([way, word]) => firstHing(way) !== word).map(([way]) => [way, firstHing(way)]);
check('the commonest meaning is first: darwaza door, saat seven, mehngi expensive…', pinned.length === 0, pinned);
// One spelling, two Hindi words, or a word and a form of another: both are there.
const both = 'dal team lentil · aam general mango · nayi new barber · moti pearl fat · kali bud black · beti daughter son · suno hear listen'
  .split(' · ').map((group) => group.split(' ')).filter(([way, ...words]) => !words.every((w) => hing(way).some((r) => r.normalized === w))).map(([way]) => [way, hing(way).map((r) => r.normalized)]);
check('a spelling of two words finds both: nayi new and barber, moti pearl and fat', both.length === 0, both);
if (failures) { console.error(`\n${failures} Hinglish check(s) failed.`); process.exit(1); }
console.log('Hinglish checks passed.');
