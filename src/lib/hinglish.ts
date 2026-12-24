// Hinglish search: Hindi typed in English letters ("chhod" → छोड़ना, "paani" → पानी).
//
// Hindi words are romanized, and both they and the typed query are folded to a loose key that ignores how people
// commonly vary Hinglish spelling: long vowels (aa/a, ee/i, oo/u, ai/e, au/o), an अ beside ह (kehna/kahna), a y between
// vowels (chahiye/chahie), the h of aspirates and sh (chh/ch/c, kh/k, dh/d), doubled letters, a nasal before a
// consonant (hansna/hasna, lamba), and the short "a" inside words (samajhna, samajhana). Hindi words that people write
// in more than one way get a key for each: ड़ and ढ़ (chhodna, chhorna), a silent अ (janwar, janavar), ँ (munh, muh), and
// the ends of चाय (chai, chaay) and गाँव (gaon, gaanv), and the w heard in कुआँ (kuan, kuwan).
// Shared by the database build (scripts/init-db.ts), the server search (src/lib/book-data.ts) and My words
// (src/lib/saved-search.ts). Queries come in lower case.

const CONSONANTS: Record<string, string> = {
  'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'n', 'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'n',
  'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n', 'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
  'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm', 'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'श': 'sh',
  'ष': 'sh', 'स': 's', 'ह': 'h', 'ळ': 'l',
};
// With a nukta. ड़ is R: people type d or r.
const NUKTA_CONSONANTS: Record<string, string> = {
  'क': 'q', 'ख': 'kh', 'ग': 'g', 'ज': 'z', 'फ': 'f', 'ड': 'R', 'ढ': 'Rh', 'य': 'y',
};
// Long vowels are capitals: A, I, U.
const VOWELS: Record<string, string> = {
  'अ': 'a', 'आ': 'A', 'इ': 'i', 'ई': 'I', 'उ': 'u', 'ऊ': 'U', 'ऋ': 'ri', 'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au',
  'ऑ': 'o', 'ऍ': 'e',
};
const MATRAS: Record<string, string> = {
  'ा': 'A', 'ि': 'i', 'ी': 'I', 'ु': 'u', 'ू': 'U', 'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॉ': 'o', 'ॅ': 'e',
};
const VIRAMA = '्';
const NUKTA = '़';
/** Common spellings of a word (without its nukta) that no rule gives. */
const ALSO: Record<string, string[]> = {
  'क्यों': ['kyU~'], 'क्योंकि': ['kyU~ki'], 'बहुत': ['bahot', 'bohot', 'bohut'], 'वह': ['voh'], 'इंतजार': ['intezAr'],
  'जन्म': ['janam'], 'आखिरी': ['AkhrI'], 'सिंह': ['singh'], 'पढना': ['padnA'], 'नया': ['naI'], 'छह': ['chhe'], 'कैसे': ['kaisA', 'kaisI'], 'इलायची': ['elAichI', 'ilAichI'], 'फायदा': ['fAidA'], 'जायका': ['zAikA'],
};

/** A Devanagari word as pairs: a consonant (or none) and the vowel after it (or none). Other characters are dropped. */
function letters(word: string): Array<{ c: string; v: string }> {
  // NFD writes क़ … य़ as a letter and the nukta sign. ज्ञान is said, and typed, gyaan.
  const chars = [...word.normalize('NFD').replace(/ज्ञ/g, 'ग्य')];
  const out: Array<{ c: string; v: string }> = [];
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    if (CONSONANTS[c]) {
      const nukta = chars[i + 1] === NUKTA;
      if (nukta) i++;
      const next = chars[i + 1];
      if (next === VIRAMA || MATRAS[next]) i++;
      out.push({ c: (nukta && NUKTA_CONSONANTS[c]) || CONSONANTS[c], v: next === VIRAMA ? '' : MATRAS[next] ?? 'a' });
    } else if (VOWELS[c]) out.push({ c: '', v: VOWELS[c] });
    else if (out.length && c === 'ः') out[out.length - 1].v += 'h';
    else if (out.length && (c === 'ँ' || c === 'ं')) {
      // ँ is often left out (~); so is a ं written for it: after a long vowel (गांव) or before ह (मुंह).
      const v = out[out.length - 1].v;
      out[out.length - 1].v += c === 'ँ' || !/^(?:a|i|u|ri)$/.test(v) || chars[i + 1] === 'ह' ? '~' : 'n';
    }
  }
  return out;
}

/**
 * How a Hindi word or phrase is said, in Latin letters: छोड़ना is chhoRnA, मुँह mu~ha. Some words have more than one form
 * (चाय: chAya, chAi). The अ inside words that is not said is left out; `inner` writes every one of them, or none.
 */
export function romanize(text: string, inner: 'said' | 'every' | 'none' = 'said'): string[] {
  return text.split(/\s+/).map((word) => {
    const ls = letters(word);
    // An अ between two syllables is silent: करना karnA, समझना samajhnA, जानवर jAnvara (but नमक namaka).
    const write = (beforeH: boolean) => {
      const said = ls.map((l) => l.v);
      for (let i = ls.length - 2; i > 0; i--) {
        const between = ls[i - 1].v && said[i + 1] && !(i + 1 === ls.length - 1 && said[i + 1] === 'a');
        if (ls[i].c && said[i] === 'a' && ls[i + 1].c && (beforeH || ls[i + 1].c !== 'h') && (inner === 'none' || (inner === 'said' && between))) said[i] = '';
      }
      return ls.map((l, i) => l.c + said[i]).join('');
    };
    // Before ह it is typed or not: दोपहर dopahar, कटहल kathal.
    const form = write(true);
    const forms = [...new Set([form, inner === 'said' ? write(false) : form])];
    if (/Aya$/.test(form)) forms.push(form.replace(/ya$/, 'i'));
    if (/A~?va$/.test(form)) forms.push(form.replace(/(~?)va$/, 'o$1'));
    if (/[uU][aA]/.test(form)) forms.push(form.replace(/([uU])(?=[aA])/, '$1v')); // कुआँ: kuan, kuwan
    return [...forms, ...(ALSO[word.normalize('NFD').replace(/़/g, '')] ?? [])];
  }).reduce<string[]>((acc, forms) => acc.flatMap((a) => forms.map((f) => a + f)), ['']);
}

const LONG: Record<string, string> = { aa: 'A', ee: 'I', ii: 'I', oo: 'U', uu: 'U' };

/** Spelling variants that never tell two words apart, written one way. Typed long vowels become capitals. */
function tidy(text: string): string {
  return text.replace(/[^a-zAIUR~]/g, '').replace(/aa|ee|ii|oo|uu/g, (v) => LONG[v])
    .replace(/ph/g, 'f').replace(/w/g, 'v').replace(/q/g, 'k').replace(/x/g, 'ks').replace(/ay(?=y)/g, 'ai')
    .replace(/([aeiouAIU])y(?=[ieI])/g, '$1').replace(/([iI])y(?=[aouAU]|$)/g, '$1') // chahiye चाहिए, dunia दुनिया
    .replace(/ehe/g, 'aha').replace(/e(?=h)/g, 'a') // sheher शहर, kehna कहना
    .replace(/n(?=[pbf])/g, 'm');
}

/** Latin text with spelling variants folded but every vowel kept: aspirate h, long vowels, doubled letters. */
export function hinglishFold(text: string): string {
  return tidy(text).replace(/[AIU]/g, (v) => v.toLowerCase()).replace(/z/g, 'j')
    .replace(/a+i/g, 'e').replace(/a+u/g, 'o')
    .replace(/([bcdfgjklmnpqrstvxyzR])h+/g, '$1') // the h of an aspirate or of sh/ch: kh → k, chh → c, sh → s
    .replace(/(.)\1+/g, '$1');
}

/** The loose key for Latin text (a query, or a romanized Hindi word); the search index. Spaces are ignored. */
export function hinglishKey(text: string): string {
  const fold = hinglishFold(text);
  // A nasal before a consonant (हँसना: hansna / hasna, अंदर: andar / adar, लंबा: lamba), then the short a inside words
  // (samajhna / samajhana).
  const key = fold.replace(/n(?=[bcdfgjklmpqrstvxyz])|m(?=[bpf])/g, '').replace(/(?!^)a/g, '');
  return key.length > 1 ? key : fold; // maa
}

/** Every key a Hindi word or phrase is found by. */
export function hinglishKeys(hindi: string): string[] {
  const forms = [...romanize(hindi, 'every'), ...romanize(hindi, 'none')]
    .flatMap((f) => (f.includes('R') ? [f.replace(/R/g, 'd'), f.replace(/R/g, 'r')] : [f]))
    .flatMap((f) => (f.includes('~') ? [f.replace(/~/g, 'n'), f.replace(/~/g, '')] : [f]));
  return [...new Set(forms.map(hinglishKey))].filter((key) => key.length > 1);
}

// The अ at the end of a word is silent (जीन is jeen), but after two consonants it is often typed (मित्र, mitra).
const SILENT_END = /([aeiouAIU]~?(?:[a-zR]h?|chh|cH))a$/;
// What tells close words apart: long vowels, aspirates, ai and au, z, doubled consonants, chh (छ, as cH) and ch.
const asTyped = (text: string) => tidy(text).replace(/chh/g, 'cH').replace(/ch(?=c[hH])/g, 'c');
const isNasal = (s: string, i: number) => /^(?:n[bcdfgjklmpqrstvxyzR]|m[bpf])/.test(s.slice(i, i + 2));
// The book prints many a ज़ without its dot (बाजार), so a typed z fits any ज, except where ज makes another everyday word:
// राज is reign, राज़ secret; जंग war, ज़ंग rust.
const NOT_Z = /(?:^| )(?:राजा?|जंग|जीना|सजा)(?= |$)/;

/**
 * How closely a query spells the start of a Hindi word or phrase, once the key has matched: the number of letters
 * one side has and the other leaves out (an unwritten a, a nasal before a consonant), or null if a vowel differs.
 * A final a typed by the reader is a real vowel (khana is खाना, not the start of कानून). With `exact`, whatever the
 * reader spelled out must be there too: aa, ee and oo are long (maarna is मारना, not मरना), an h is an aspirate (baat is
 * बात, not भात), chh is छ, z is not the ज of राज, a doubled letter is doubled (patta is पत्ता, not पता). What they left out
 * costs little or nothing.
 */
export function spellingDistance(query: string, hindi: string, exact = false): number | null {
  const q = exact ? asTyped(query) : hinglishFold(query);
  const notZ = NOT_Z.test(hindi);
  // What a typed letter costs for the Hindi one: 0 the same, null another letter.
  const letter = (typed: string, h: string): number | null => {
    if (typed === h || (/[AIU]/.test(h) && typed.toUpperCase() === h) || (typed === 'j' && h === 'z')) return 0;
    if (typed === 'z' && h === 'j') return notZ ? null : 0;
    if (h === 'R') return typed === 'd' ? 0 : typed === 'r' ? (exact ? 0.5 : 0) : null; // mor is मोर, then मोड़
    return typed === 'h' && h === 'H' ? 0.5 : null; // chota छोटा
  };
  // The Hindi word goes on: with the h of an aspirate, or a nasal, that was not typed (saat is सात, then साथ; daya दया, then दायाँ).
  const left = (typed: string, h: string | undefined) => (!exact ? 0 : h === 'h' && /[bcdgjkptR]/.test(typed) ? 0.5 : h === '~' ? 0.25 : 0);
  let best: number | null = null;
  for (const form of romanize(hindi)) {
    const h = exact ? asTyped(form).replace(SILENT_END, '$1') : hinglishFold(form);
    // Fewest skips aligning all of q with a prefix of h.
    const memo = new Map<string, number | null>();
    const align = (i: number, j: number): number | null => {
      if (i === q.length) return left(q[i - 1], h[j]);
      const id = `${i},${j}`;
      if (memo.has(id)) return memo.get(id)!;
      let res: number | null = null;
      const consider = (r: number | null, cost: number) => { if (r !== null && (res === null || r + cost < res)) res = r + cost; };
      if (j < h.length) {
        const cost = letter(q[i], h[j]);
        if (cost !== null) consider(align(i + 1, j + 1), cost);
        if (h[j] === '~') consider(align(i, j + 1), exact ? 0.5 : 0);
        // tidy() writes n before p, b or f as m, on one side only when the other has an अ there: manpasand मनपसंद.
        if (/[nm]/.test(q[i]) && (h[j] === '~' || (/[nm]/.test(h[j]) && (isNasal(q, i) || isNasal(h, j))))) consider(align(i + 1, j + 1), 0);
        if (h[j] === 'a') consider(align(i, j + 1), 1);
        if (exact && h[j] === h[j + 1]) consider(align(i, j + 1), h[j] !== 'c' && h[j + 2] === 'h' ? 0.25 : 0); // bacha बच्चा; gadha गधा, then गड्ढा
      }
      if (q[i] === 'a' && (i < q.length - 1 || (exact && j === h.length))) consider(align(i + 1, j), 1);
      if (exact && i === q.length - 1 && q[i] === q[i - 1]) consider(align(i + 1, j), 0.5); // darr डर
      if (isNasal(q, i)) consider(align(i + 1, j), 1);
      if (isNasal(h, j)) consider(align(i, j + 1), 1);
      memo.set(id, res);
      return res;
    };
    const d = align(0, 0);
    if (d !== null && (best === null || d < best)) best = d;
  }
  return best;
}

/**
 * Whether the query spells the whole Hindi word, not just its start: pyaar is प्यार but only begins प्यारा. The loose
 * key must agree, and so must the ending: a word ending in आ, or not.
 */
export function spellsWhole(query: string, hindi: string): boolean {
  if (!hinglishKeys(hindi).includes(hinglishKey(query))) return false;
  const q = hinglishFold(query);
  // Typed either way: यहाँ (yahan, yaha) and मित्र (mitra, mitr).
  return romanize(hindi).some((r) => (/a$/.test(r) && !SILENT_END.test(r)) || (/A~$/.test(r) ? /an?$/.test(q) : /A$/.test(r) === q.endsWith('a')));
}

/** Little words inside Hindi meanings that are not worth matching on their own. */
export const HINDI_STOPWORDS = new Set(['के', 'की', 'का', 'को', 'में', 'से', 'पर', 'है', 'और', 'या', 'एक', 'कि', 'ना', 'न', 'हुआ', 'हुई', 'हुए']);
