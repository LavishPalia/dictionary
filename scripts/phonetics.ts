/**
 * How Hindi writes an English word. CMUdict gives its sounds; where they leave a choice, the word's spelling makes it, as in
 * the hand-written entries: a faint vowel is written the way it is spelled (कैबिन, पॉकेट, मेलोडी), and a word made of two
 * keeps both whole (नोटबुक). scripts/lib/hindi-spellings.ts holds the words Hindi has long written its own way.
 */
import { HINDI_SPELLINGS } from './lib/hindi-spellings';

type Dict = Record<string, string>;

/** One sound of a word: its CMUdict name, its stress (−1 for a consonant) and the letters that spell it. */
interface Sound { p: string; stress: number; by: string; at: number }

const isVowel = (x: Sound | undefined): x is Sound & { stress: 0 | 1 | 2 } => x !== undefined && x.stress >= 0;

// ── Which letters spell which sound ──

const list = (s: string) => new Set(s.split(' '));
const SPELLS: Record<string, Set<string>> = {
  AA: list('a o ah ow au aw e ea al oh ach ou'), AE: list('a ai au i al'),
  AH: list('a e i o u y ou oo ai ei oi au ah ua ui oe ough'), AO: list('o a au aw augh ough oa al ou oo oh ao'),
  AW: list('ou ow ough au ao'), AY: list('i y ie igh ai ei eigh uy ye eye ui ey is ig ay'),
  EH: list('e ea a ai ay ie eo u ei ae'), ER: list('er ir ur or ar ear our re yr err irr urr orr arr eur oar ier olo r ere ure ro uer oor eer aur yre eir rr'),
  EY: list('a ai ay ei ey ea eigh aigh e et ee ae au ao er'), IH: list('i y e a u ui ie ee ea o ei ai ia ey'),
  IY: list('e ee ea ie ei i y ey ay eo oe ae is uay'), OW: list('o oa ow oe ou ough ew eau au oo ol oh ot aux eo'),
  OY: list('oi oy uoy eu'), UH: list('oo u ou o oul eu ew'), UW: list('oo u ue ew ui ou o oe wo ough eu ieu oup ueue eau ous'),
  B: list('b bb bh pb'), CH: list('ch tch t c cz te ti ci'), D: list('d dd ed ld'), DH: list('th'), F: list('f ff ph gh lf pph ft'),
  G: list('g gg gh gu gue x'), HH: list('h wh j'), JH: list('j g dg gg d dj di ge gi'), K: list('c k ck ch cc q qu que x kh cqu cch lk'),
  L: list('l ll le el lle'), M: list('m mm mb mn lm gm'), N: list('n nn kn gn pn mn nd'), NG: list('ng n ngue nd'),
  P: list('p pp ph'), R: list('r rr wr rh rrh'), S: list('s ss c sc ps st sw z sch ts'), SH: list('sh ti ci si ssi ch s ss sch sc ce sci chsi t c'),
  T: list('t tt ed bt pt th ct ght d tw z'), TH: list('th tth phth'), V: list('v f ph vv lv'), W: list('w wh u o ju'),
  Y: list('y i u e j ll g'), Z: list('z s zz x ss cz sc sth'), ZH: list('s si g ge z zi j ti'),
};

/** Lines a word's letters up with its sounds: the cheapest way to spell every sound, with as few silent letters as can be. */
function lineUp(word: string, pronunciation: string): Sound[] {
  const phones = pronunciation.trim().split(/\s+/).map((x) => x.replace(/\d$/, ''));
  const stress = pronunciation.trim().split(/\s+/).map((x) => (/\d$/.test(x) ? Number(x.slice(-1)) : -1));
  const price = (j: number, i: number, k: number): number => {
    const p = phones[j], by = word.slice(i, i + k);
    if (SPELLS[p]?.has(by)) return 0;
    if (k > 1) return Infinity;
    if (k === 1) return stress[j] >= 0 && /[aeiouy]/.test(by) ? 1.2 : 3;
    if (/^(S|Z|SH|ZH)$/.test(p) && word[i - 1] === 'x') return 0;
    if (p === 'Y') return /^(u|eu|ew|eau)/.test(word.slice(i)) ? 0.1 : 2;
    return p === 'AH' ? 1 : p === 'W' ? 1.2 : 2.5;
  };
  const best = phones.concat('').map(() => new Array<number>(word.length + 1).fill(Infinity));
  const from = best.map(() => new Array<[number, number]>(word.length + 1));
  best[0][0] = 0;
  for (let j = 0; j <= phones.length; j++) {
    for (let i = 0; i <= word.length; i++) {
      const relax = (j2: number, i2: number, cost: number) => {
        if (best[j][i] + cost < best[j2][i2]) { best[j2][i2] = best[j][i] + cost; from[j2][i2] = [j, i]; }
      };
      if (i < word.length) relax(j, i + 1, word[i] === 'e' ? 0.5 : /[a-z]/.test(word[i]) ? 1 : 0);
      if (j < phones.length) for (let k = 0; k <= Math.min(5, word.length - i); k++) relax(j + 1, i + k, price(j, i, k));
    }
  }
  const out: Sound[] = [];
  for (let j = phones.length, i = word.length; j > 0;) {
    const [j2, i2] = from[j][i];
    if (j2 < j) out.unshift({ p: phones[j2], stress: stress[j2], by: word.slice(i2, i), at: i2 });
    [j, i] = [j2, i2];
  }
  return out;
}

// ── Writing Devanagari: a word is a list of consonants, vowels (as whole letters), ं and | (the next one starts afresh) ──

const SIGN: Dict = { अ: '', आ: 'ा', इ: 'ि', ई: 'ी', उ: 'ु', ऊ: 'ू', ए: 'े', ऐ: 'ै', ओ: 'ो', ऑ: 'ॉ' };
const CONSONANT: Dict = {
  B: 'ब', CH: 'च', D: 'ड', DH: 'द', F: 'फ़', G: 'ग', HH: 'ह', JH: 'ज', K: 'क', L: 'ल', M: 'म', N: 'न', P: 'प', R: 'र', S: 'स',
  SH: 'श', T: 'ट', TH: 'थ', V: 'व', W: 'व', Y: 'य', Z: 'ज़', ZH: 'ज़',
};

function write(units: string[]): string {
  let out = '', open = false; // open: the last consonant has no vowel yet
  units.forEach((u, i) => {
    if (u === '|') return;
    const joined = open && units[i - 1] !== '|';
    if (u in SIGN) out += joined ? SIGN[u] : u;
    else out += (joined && u !== 'ं' ? '्' : '') + u;
    open = !(u in SIGN) && u !== 'ं';
  });
  return out;
}

// ── Vowels ──

/** Where Hindi says आ for the a of cat: after, class, dance, plant, graph, program… */
const BROAD = /^(aft|a[sl]k|asp|ass(?=$|es|ed|ing|room|port|word|work|ic|if|y$)|ast(?!e?r[aeiou]|eri|on|h)|a(nc|ns)(?=e$|ed|ing|er)|a(?=th(s|way|room|tub)?$)|al[fv]|al$|augh|aunt|affe?$|aph|am(?=$|s$|m[ae]|at)|ans|ana$)/;
function broad(before: string, tail: string): boolean {
  if (before === '' && !/^(aft|ask|alm|aunt|answ)/.test(tail)) return false;
  if (/^a[nm]/.test(tail)) {
    return /^answ/.test(tail) || /(^|\W)tr$/.test(before) && /^ans/.test(tail) || /(d|ch|gl|v|fr|h|rom|st|pr|l|tr)$/.test(before) && /^anc(e|es|ed|ing|er|ers)$/.test(tail) && !/(fin|bal|val)$/.test(before)
      || /(comm|dem|rem|rim)$/.test(before) && /^and/.test(tail) || /(pl|gr|sl|dv)$/.test(before) && /^ant/.test(tail)
      || /br$/.test(before) && /^anch/.test(tail) || /ex$/.test(before) && /^am/.test(tail) || /gr$/.test(before) && /^am/.test(tail) || /ban$/.test(before) && /^ana/.test(tail);
  }
  if (/^ath/.test(tail)) return /[bp]$/.test(before) && BROAD.test(tail);
  if (/^aph/.test(tail)) return /gr$/.test(before);
  if (/^aff/.test(tail)) return /(st|gir)$/.test(before);
  if (/^al$/.test(tail)) return false;
  return BROAD.test(tail);
}

/** True where o stands before one consonant (or a pair that can start a syllable) and another vowel: hot-el, dem-o-crat. */
const OPEN = /^o(?:[bcdfgjklmnprstvz]|ch|ph|th|sh|[bcfgp][rl]|dr|tr|thr|qu)(?=[aiouy]|e(?!$|s$|d$))/;

/** A faint vowel, written the way it is spelled. */
function faint(w: string, all: Sound[], i: number): string[] {
  const { p, by, at } = all[i], prev = all[i - 1], next = all[i + 1];
  const tail = w.slice(at), before = w.slice(0, at);
  const first = !all.slice(0, i).some(isVowel), after = prev?.p ?? '';
  const glide = after === 'IY' || after === 'AY' || after === 'OY' || (after === 'Y' && prev.by !== '') || after === 'EY';
  if (by === '') return ['अ'];
  if (/^(ci|ti)$/.test(prev?.by ?? '') && /^(al(ly|s|ist|ists|ism|ize)?|ans?)$/.test(tail) && !/(spe|so|mar)(ci|ti)$/.test(before)) return ['इ', 'य', 'अ']; // official ऑफ़िशियल
  if (prev?.by === 'ci' && /^ent/.test(tail)) return ['इ', 'ए']; // efficient इफ़िशिएंट
  if (/^(ai|ei)$/.test(by)) return ['ए'];
  if (by === 'ui') return ['इ'];
  if (/^(ou|oo|oi|ua|oe|au)$/.test(by)) return ['अ'];
  switch (by[0]) {
    case 'a':
      if (!next) return ['आ'];
      if (after === 'IY' && /^abl|^at/.test(tail)) return ['ए'];
      if (glide) return ['अ'];
      if (/^a(g(e|ing)|te(s|d|ly|ness)?$|tiv|tor(s|y|ies)?$|ture|cy|cies|ce(s|d)?$|bl[ey]|bil)/.test(tail)) return ['ए'];
      if (p === 'IH') return [/^act/.test(tail) ? 'ए' : 'इ'];
      if (/^an(t|c[ey]|cies|ge)/.test(tail) && !first) return ['ए'];
      if (/^ans?$/.test(tail) && /m$/.test(before) && !/^(wo|hu|ro|ger|nor|otto|sha|talis|brah|cay)/.test(w)) return ['ऐ']; // fireman फ़ायरमैन
      if (/^athy/.test(tail)) return ['ऐ'];
      if (/^aph/.test(tail) || /^(par|met(?=$)|ultr|extr|infr|contr|meg|gig)$/.test(before) && !/^al/.test(tail)) return ['आ'];
      return [!before && /^ad[mv]/.test(tail) ? 'ऐ' : 'अ'];
    case 'e':
      if (!before) return [/^e(x|[snm][^aeiouy]|ss)/.test(tail) ? 'ए' : 'इ'];
      if (after === 'OW') return ['ए'];
      if (glide || !next) return ['अ'];
      if (before === 'tel') return ['ई'];
      if (first) return [/^(b|d|r|pr|s(?!em))$/.test(before) && !/^sem/.test(w) ? 'इ' : 'ए'];
      if (/^e(n(s|ed|er|ers|ing)?|l(s|l?ed|l?[eo]rs?|l?ing|ly|ry|l?ous(ly)?)?|m(s|at.*)?)$/.test(tail)) return ['अ'];
      if (/^eters?$/.test(tail) && before.endsWith('m')) return ['ई'];
      return [/^e(t|[dg]y|st|ss|d$|s$)/.test(tail) || !/^e([bcdfgklmnprstvz]|ph|th|ch|qu|[bcfgpt][rl])[aeiouy]/.test(tail) || /^e[lmn]?[a-z]e$/.test(tail) ? 'ए' : 'इ'];
    case 'i': case 'y':
      if (/^ile$|^i[sz]ation/.test(tail)) return ['आ', 'इ'];
      return [before === 'mult' || (/^(sem|ant|cent|mill)$/.test(before) && !/^i[aceno]/.test(tail)) ? 'ई' : 'इ'];
    case 'o':
      if (/^og(y|ies|ists?)$/.test(tail) || (/on$/.test(before) && /^om(y|ies|ists?|ers?)$/.test(tail)) || (before === 'atm' && /^osph/.test(tail))) return ['ऑ'];
      if (!next || /^o(sph|scop|stat|wave)/.test(tail)) return ['ओ']; // microscope माइक्रोस्कोप
      if (!before) return [/^o(ff|b[^aeiou])/.test(tail) ? 'ऑ' : /^o([a-z])\1/.test(tail) ? 'अ' : 'ओ'];
      if (/^to(day|night|morrow|gether|ward)/.test(w) && first) return ['उ'];
      if (/i$/.test(before) && /^on/.test(tail) || /^viol/.test(w)) return ['अ'];
      if (!first && /^o(n(al|er|ing|ed|s|ry|y|ies|ist|abl|ment)|m(er|ing|ed)s?$|p(ers?|ing|ed|ments?)$)/.test(tail)) return ['अ'];
      return [OPEN.test(tail) || (first && /^pr$/.test(before)) ? 'ओ' : 'अ'];
    default: // u
      if (/^ul[aeiou]/.test(tail) || (before.endsWith('f') && /^ull?(y|ness)?$/.test(tail))) return ['उ'];
      if (/^ument/.test(tail)) return ['ऊ'];
      if (after === 'Y' && prev.by === '') return [/^u[bcdfgklmnprstvz][aeiouy]/.test(tail) ? 'ऊ' : 'उ'];
      return [/^(CH|JH)$/.test(after) && /^u[a-z][aeiou]/.test(tail) ? 'उ' : 'अ'];
  }
}

/** A vowel before R: care केयर, clear क्लियर, sure श्योर, story स्टोरी. The R itself follows. */
function beforeR(w: string, all: Sound[], i: number): string[] {
  const { p, stress, by, at } = all[i], tail = w.slice(at), before = w.slice(0, at), prev = all[i - 1]?.p ?? '';
  const vowelNext = isVowel(all[i + 2]);
  if (/^(hydro)?chlor|^fluor/.test(w) && /^(o|uo)$/.test(by)) return ['ओ'];
  switch (p) {
    case 'EH':
      if (/^arily$/.test(tail)) return ['ए'];
      if (/^aero/.test(w) && i === 0) return ['ए', 'य', 'अ'];
      if (!vowelNext) return ['ए', 'य', 'अ'];
      if (stress !== 1 && /^ar(y|ies|ily)$/.test(tail)) return [/R$/.test(prev) ? 'ए' : 'अ'];
      if (/^(ai|ay|ea|ei)/.test(by) || /^ar(ing|ers?|est)$/.test(tail)) return ['ए', 'य', 'अ'];
      return [/^a(rr|r[ao]|ri[^aeiou])/.test(tail) ? 'ऐ' : 'ए'];
    case 'IH': case 'IY':
      if (prev === 'Y' && i === 1) return ['ई', 'य', 'अ'];
      if (!vowelNext || /^(ea|ee|ie|ei)/.test(by)) return ['इ', 'य', 'अ'];
      return [by === 'e' && (stress > 0 || (i > 0 && before !== 'd')) ? 'ई' : 'इ']; // derange डिरेंज
    case 'UH': case 'UW':
      if (/^(SH|CH|ZH)$/.test(prev)) return ['य', 'ओ'];
      if (prev === 'Y') return [!vowelNext || /^ur(ing|ity|anc|er)/.test(tail) ? 'ओ' : 'ऊ'];
      if (/^(T|D|N)$/.test(prev) && /^(u|eu)$/.test(by)) return ['य', 'ऊ'];
      return by === 'oo' ? ['उ', 'अ'] : ['ऊ'];
    case 'AO':
      if (/^or(y|ies)$/.test(tail) && stress !== 1) return ['अ'];
      if (/^(ore(?!i|st)|oar|oor|our)/.test(tail) || /^or(y|ies|ials?|ially|ious|iously|ian?s?|ium|als?|as?|us|um|ing|ers?)$/.test(tail)) return ['ओ'];
      if (/p$/.test(before) && /^or(t|k|ch|c)/.test(tail) || /f$/.test(before) && /^or(t(?!un)|c[ei]|th|d)/.test(tail) || /vorc|sword|torn|worn/.test(w)) return ['ओ'];
      return ['ऑ'];
    default: // AA
      return [by === 'o' ? 'ऑ' : 'आ'];
  }
}

function vowel(w: string, all: Sound[], i: number): string[] {
  const { p, stress, by, at } = all[i], prev = all[i - 1], next = all[i + 1];
  const tail = w.slice(at), before = w.slice(0, at), after = prev?.p ?? '';
  if (next?.p === 'R' && /^(EH|IH|IY|UH|UW|AO|AA)$/.test(p)) return beforeR(w, all, i);
  switch (p) {
    case 'AA':
      if (/^olog(y|ies|ists?)$|^onom(y|ies|ists?|ers?)$|^ograph(y|ers?)$|^ocracy|^opath|^omet(er|ers|re|ry)$|^oscop/.test(tail) || /bi$/.test(before)) return ['ओ']; // biology बायोलॉजी
      if (/^a/.test(by) && !/^a[uwc]/.test(by)) return [/(w|wh|qu)$/.test(before) || (by === 'al' && next?.p === 'K') ? 'ऑ' : 'आ'];
      return ['ऑ'];
    case 'AE': return [broad(before, tail) ? 'आ' : 'ऐ'];
    case 'AH':
      if (by === '' && (next?.p === 'W' || (after === 'Z' && next?.p === 'M'))) return []; // usual यूज़ुअल, -ism इज़्म
      if (stress > 0) return [!next && by === 'a' ? 'आ' : 'अ'];
      return faint(w, all, i);
    case 'AO': return [/bi$/.test(before) ? 'ओ' : 'ऑ'];
    case 'AW': return next?.p === 'ER' ? ['आ', 'व'] : next?.p === 'AH' ? ['ऑ', 'व'] : ['आ', 'उ'];
    case 'AY':
      if (!next) return ['आ', 'ई'];
      if (by === 'i' && /^(ant|mult|sem)$/.test(before)) return ['ई'];
      if (next.p === 'R') return ['आ', 'य', 'अ'];
      if (next.p === 'IY') return ['आ'];
      if (next.p === 'IH' || !isVowel(next) || /^e(n[tcd]|t)/.test(w.slice(next.at))) return ['आ', 'इ'];
      return ['आ', 'य'];
    case 'EH': return ['ए'];
    case 'EY': return next?.p === 'ER' || next?.p === 'AH' ? ['ए', 'य'] : ['ए'];
    case 'IH':
      if (after === 'AY' || isVowel(next)) return isVowel(next) ? ['इ'] : [];
      return stress === 0 || (i === 0 && by === 'e') ? faint(w, all, i) : ['इ'];
    case 'IY':
      if (isVowel(next)) {
        if (next.p === 'IH' || next.p === 'UW') return ['ई'];
        if (/^(AH|ER|OW|AA|AO)$/.test(next.p) && !/^a(bl|t)/.test(w.slice(next.at))) return ['इ', 'य'];
        return ['इ'];
      }
      if (/^ile$/.test(tail)) return ['आ', 'इ'];
      if (/^ied$/.test(tail)) return ['इ'];
      return [stress !== 1 && by === 'e' && next && /^(b|d|r|pr|)$/.test(before) ? 'इ' : 'ई'];
    case 'OW': return [/^ony$/.test(tail) && /m$/.test(before) ? 'अ' : 'ओ'];
    case 'OY':
      if (next?.p === 'IH' || next?.p === 'IY') return ['ऑ'];
      if (/^oid/.test(tail) && !/v$/.test(before)) return ['ऑ', 'य', 'अ']; // steroid स्टेरॉयड, but avoid अवॉइड
      return !next || isVowel(next) ? ['ऑ', 'य'] : by === 'oy' || next.p === 'L' ? ['ऑ', 'य', 'अ'] : ['ऑ', 'इ'];
    case 'UH': return ['उ'];
    default: { // UW
      const yod = /^(u|ue|ew|eu|ui)$/.test(by) && (/^[TDN]$/.test(after) && !/^s$/.test(before.slice(0, -1)) || (after === 'L' && by === 'u' && isVowel(all[i - 2])) || (/s$/.test(before) && /^um[eip]/.test(tail)));
      return [...(yod ? ['य'] : []), isVowel(next) || before + by === 'su' && /^super/.test(w) ? 'उ' : 'ऊ'];
    }
  }
}

/** ER: worker वर्कर, energy एनर्जी, but understand अंडरस्टैंड. */
function er(w: string, all: Sound[], i: number): string[] {
  const { stress, by, at } = all[i], prev = all[i - 1], next = all[i + 1], tail = w.slice(at), before = w.slice(0, at);
  if (prev?.p === 'Y' && /^ure/.test(w.slice(prev.at))) return ['ओ', 'र'];
  if (prev?.p === 'Y' && /^u?r$/.test(prev.by + by) && isVowel(next)) return ['ऊ', 'र']; // uranium यूरेनियम
  if (!next) return by === 'a' ? ['आ'] : ['अ', 'र'];
  if (isVowel(next)) {
    if (stress === 0 && /^(inter|under|over|super|hyper|counter)$/.test(before + by) && !/^inter(est|i)/.test(w)) return ['अ', 'र', '|']; // interact इंटरऐक्ट
    if (/^err?$/.test(by) && !all.slice(0, i).some(isVowel)) return ['ए', 'र']; // terrific टेरिफ़िक
    if (/^(T|D)$/.test(prev?.p ?? '') && !isVowel(all[i - 2]) && next.p === 'IY' && !all[i + 2] && i > 2) return ['र']; // history हिस्ट्री
    if (/^orat/.test(tail) || /mem$/.test(before)) return ['ओ', 'र'];
    if (stress === 0 && /^(ir|yr|irrh)$/.test(by)) return ['इ', 'र']; // inspiration इन्स्पिरेशन
    if (!all.slice(0, i).some(isVowel) && by.length === 2 && w[at + 2] !== 'r') {
      if (by === 'or') return ['ओ', 'र'];
      if (/^(paral|paren|garag|variet)/.test(w)) return ['ऐ', 'र'];
    }
    return [prev?.p === 'CH' && /^ury$/.test(tail) ? 'उ' : 'अ', 'र'];
  }
  if (/^orm/.test(tail) && /f$/.test(before)) return ['ऑ', 'र']; // information इन्फ़ॉर्मेशन, but worm वर्म
  if (before + by === 'for' && stress === 0) return ['ऑ', 'र', '|']; // forget फ़ॉरगेट
  const whole = stress === 0 && all.slice(i + 1).some(isVowel) && !/^surv/.test(w) && (/^(int|und|ov|aft|sup|hyp|count|ent|p|s)(er|ur)$/.test(before + by) || /^er(c|t)i[sz]/.test(tail) || SUFFIX.test(w.slice(next.at)) || /^m[ae]n$/.test(w.slice(next.at)) || (next.p !== 'JH' && all.slice(i + 1).find(isVowel)?.stress === 2)); // exercise एक्सरसाइज़
  return whole ? ['अ', 'र', '|'] : ['अ', 'र'];
}

// ── Consonants ──

const SUFFIX = /^(ness|less|ment|ful|ship|hood|ward|wards|some|wise|like|day|ly(?=$))/;

/** Whether two neighbouring consonants stay apart: पार्टनर, हेलमेट, not पार्ट्नर, हेल्मेट. */
function apart(w: string, all: Sound[], i: number): boolean {
  const a = all[i], b = all[i + 1];
  if (!all.slice(0, i).some(isVowel) || !all.slice(i + 1).some(isVowel)) return false; // in one cluster, at either end of the word
  const c = all[i + 2], tail = w.slice(b.at), between = w.slice(a.at + a.by.length, b.at), pair = `${a.p} ${b.p}`;
  if (b.p === 'Y') return false;
  if (b.p === 'HH') return true; // mishap मिसहैप
  if (/[aeiouy]/.test(between) || /^(trans|out)$/.test(w.slice(0, b.at))) return true; // a vowel no longer said: sev(e)ral सेवरल
  if (SUFFIX.test(tail) && !/^ly/.test(tail) || (/^m[ae]n$/.test(tail) && !/^(ger|nor)/.test(w))) return true;
  if (b.p === 'L' && (/^ly$/.test(tail) && c?.p === 'IY' || /^l(ing|ers?)$/.test(tail)) && a.p !== 'R') return true;
  if (a.p === 'S' && w[a.at - 1] === 'x') return true; // expert एक्सपर्ट
  if (a.p === 'K' && a.by === 'ck') return true;
  if (/^[TD] [NLMWVBKGFP]$|^(DH|CH|JH|V|SH) [A-Z]+$|^TH [A-QS-Z]+$|^N [LRWM]$|^N HH$|^M [NLRW]$|^Z [A-LN-Z]+$|^S [BDG]$|^B M$|^R W$|^L [RW]$/.test(pair)) return true;
  if (pair === 'N V') return !/con$/.test(w.slice(0, b.at)); // invite इनवाइट, convent कॉन्वेंट
  if (pair === 'L M') return !/film/.test(w);
  if (pair === 'L K') return /(we|ca|ta|ba)lc/.test(w);
  if (pair === 'G M') return /^me/.test(tail);
  if (/^S [NML]$/.test(pair)) return !(isVowel(c) && c.stress === 1);
  return false;
}

/** A word's sounds and letters, as Hindi writes them. */
function spell(w: string, pronunciation: string): string {
  const all = lineUp(w, pronunciation), units: string[] = [];
  for (let i = 0; i < all.length; i++) {
    const { p, by, at } = all[i], prev = all[i - 1], next = all[i + 1];
    if (isVowel(all[i])) {
      if (p === 'ER') units.push(...er(w, all, i));
      else if (!(p === 'AH' && prev?.p === 'AY' && /^e(n[tcd]|t)/.test(w.slice(at)))) units.push(...vowel(w, all, i)); // science साइंस
      continue;
    }
    const last = units[units.length - 1], join = next && !isVowel(next) ? !apart(w, all, i) : true;
    if (p === 'N' && i === 1 && all[0].stress !== 1 && /^un(?!der|cle|t(il|o)$)/.test(w) && all[0].p === 'AH') { units.push('न', '|'); continue; } // unexpected अनएक्सपेक्टेड
    // Not in a plural or a past form: बोन्स, ओपन्ड.
    if (p === 'NG' || (p === 'N' && next && join && /^(T|D|CH|JH|TH|DH|SH|S|Z|ZH)$/.test(next.p) && next.by !== 'ed' && !(next.p === 'Z' && next.by === 's' && !all[i + 2]))) {
      units.push(last === 'ऑ' || !(last in SIGN) ? 'न' : 'ं');
      if (p === 'NG' && next?.p === 'K' && all[i + 2]?.p === 'TH') i++; // length लेंथ
      else if (p === 'NG' && next?.p !== 'K' && next?.p !== 'G') units.push('ग', ...(next && !isVowel(next) && all.slice(i + 1).some(isVowel) && by === 'ng' ? ['|'] : []));
      continue;
    }
    if (p === 'Y') {
      if (i === 0 && next.p !== 'UH' && all[2]?.p === 'R' && /^I[HY]$/.test(next.p)) continue; // year ईयर
      if (next?.p === 'AH' && /^[KGPB]$/.test(prev?.p ?? '') && /^ul/.test(w.slice(next.at))) continue; // popular पॉपुलर
      units.push(...(by === 'i' && !/^U/.test(next.p) ? ['इ', 'य'] : ['य']));
      continue;
    }
    if (p === 'W' && by === 'wh') units.push('व', 'ह');
    else if (p === 'W' && by === 'u' && ((next?.p === 'AH' && !/^[KG]$/.test(prev?.p ?? '')) || (prev?.p === 'AH' && prev.by === ''))) { // usual यूज़ुअल, fluctuate फ़्लक्चुएट
      if (last === '|') units.pop();
      units.push('उ');
      continue;
    }
    else if (p === 'S' && next?.p === 'CH' && /^sti/.test(w.slice(at))) units.push('श'); // question क्वेश्चन
    else if (p === 'ZH' && /^g/.test(by)) units.push('ज');
    else if (p === 'Z' && (/^trans$/.test(w.slice(0, at + by.length)) && !isVowel(next) || /^cosm/.test(w) || (/itis$/.test(w) && !next))) units.push('स'); // translation ट्रांसलेशन
    else if (p === 'CH' && /^[tc]i$/.test(by) && prev?.p === 'N') units.push('श'); // intention इंटेंशन
    else if (p === 'Z' && (!next || /^m[ae]n/.test(w.slice(next.at))) && by === 's' && prev && (!isVowel(prev) || prev.p === 'ER')) units.push('स'); // goods गुड्स
    else units.push(CONSONANT[p]);
    if (!join) units.push('|');
  }
  return write(units);
}

// ── Whole words ──

export interface SpellerSources {
  cmu: Dict;
  heteronyms: Record<string, Dict>;
  /** Pronunciations already written by hand, by word: a longer word made with one keeps it. */
  written?: Map<string, string>;
  /** Words that may be half of another one (notebook, airport). */
  words?: Set<string>;
}

const PREFIX: [string, string, string][] = [['un', 'अन', 'AH N'], ['up', 'अप', 'AH P'], ['dis', 'डिस', 'D IH S'], ['mis', 'मिस', 'M IH S'], ['non', 'नॉन', 'N AA N'], ['sub', 'सब', 'S AH B'],
  ['trans', 'ट्रांस', 'T R AE N S'], ['inter', 'इंटर', 'IH N T ER'], ['super', 'सुपर', 'S UW P ER'], ['over', 'ओवर', 'OW V ER'], ['under', 'अंडर', 'AH N D ER'], ['out', 'आउट', 'AW T'],
  ['micro', 'माइक्रो', 'M AY K R OW'], ['multi', 'मल्टी', 'M AH L T IY'], ['anti', 'ऐंटी', 'AE N T IY'], ['semi', 'सेमी', 'S EH M IY'], ['cyber', 'साइबर', 'S AY B ER']];
/** Halves of other words that aren't headwords here themselves. */
const HALVES = new Set(`mark bob jack ware god mal smith front bill fox mega times quarters fisher made bred socio towns neuro tom cob jay sports caster brown works
  cardio thermo flint neighbour borne brides ways berg roads lolli doors hopper wright lifting seeing petti munk shipman spokes dooms skirts inner doing glasses violet
  clad biz mason luke held brained guards sided staffed gone nova lined stile astro welter walker tribes sucking staking lights hazel locking prick spun locked gastro
  thorn sayer buzz geo trotter nourished molly shod logged aqua stood infra eco frost`.split(/\s+/));
/** Words that only look like two: they are written as one. */
const WHOLE = new Set('carton carbide cartoon cartel carpet carnation canteen mandate castrate stylist antagonize wanton mistrust crystalline dissenter tattoo committee portray'.split(' '));
/** Words that open or close many longer ones without being half of them: contact, repress, intend, carton. */
const NOT_HALF = /^(con|com|comp|per|pro|par|sub|dis|mis|rep|res|rec|sup|imp|pre|ass|cur|int|gen|tat|ail|ire|and|err|ability)$/;
/** Endings that leave the word before them whole: certainly सर्टनली, careful केयरफ़ुल. */
const ENDINGS: [string, string, RegExp][] = [
  ['ly', 'ली', /^L IY$/], ['ness', 'नेस', /^N [AI]H S$/], ['ment', 'मेंट', /^M AH N T$/], ['ments', 'मेंट्स', /^M AH N T S$/], ['ful', 'फ़ुल', /^F [AU]H L$/],
  ['fully', 'फ़ुली', /^F [AU]H L IY$/], ['less', 'लेस', /^L [AI]H S$/], ['lessly', 'लेसली', /^L [AI]H S L IY$/], ['lessness', 'लेसनेस', /^L [AI]H S N AH S$/],
  ['ship', 'शिप', /^SH IH P$/], ['hood', 'हुड', /^HH UH D$/], ['ward', 'वर्ड', /^W ER D$/], ['wards', 'वर्ड्स', /^W ER D Z$/], ['some', 'सम', /^S AH M$/],
  ['wise', 'वाइज़', /^W AY Z$/], ['like', 'लाइक', /^L AY K$/], ['dom', 'डम', /^D AH M$/], ['man', 'मैन', /^M A[HE] N$/], ['men', 'मेन', /^M (EH|IH|AH) N$/],
];
/** Endings that lean on the last consonant of a word written its own way: processing प्रोसेसिंग. */
const LEANING: [string, string, RegExp][] = [['ing', 'िंग', /^IH NG$/], ['er', 'र', /^ER$/], ['ers', 'र्स', /^ER Z$/], ['or', 'र', /^ER$/], ['ors', 'र्स', /^ER Z$/], ['ed', '्ड', /^D$/], ['ed', '्ट', /^T$/], ['ed', 'ेड', /^[AI]H D$/], ['s', '्स', /^[SZ]$/], ['al', 'ल', /^AH L$/]];
const LETTERS: Dict = Object.fromEntries('EY ए|B IY बी|S IY सी|D IY डी|IY ई|EH F एफ़|JH IY जी|EY CH एच|AY आई|JH EY जे|K EY के|EH L एल|EH M एम|EH N एन|OW ओ|P IY पी|K Y UW क्यू|AA R आर|EH S एस|T IY टी|Y UW यू|V IY वी|D AH B AH L Y UW डब्ल्यू|EH K S एक्स|W AY वाई|Z IY ज़ेड'
  .split('|').map((x, i) => [String.fromCharCode(97 + i), x]));
const bare = (pronunciation: string) => pronunciation.replace(/\d/g, '');
/** The sounds as they count when a word is taken apart: CMUdict wavers between some of them. */
const even = (pronunciation: string) => bare(pronunciation).replace(/\bAO\b/g, 'AA').replace(/\bIY R\b/g, 'IH R').replace(/\b(AY|AW) ER\b/g, '$1 R');

/** What every spelling in the book has in common, the hand-written ones too: फ़ for f, डांस and लाइसेंस for ns (but कॉन्सर्ट, बोन्स). */
export function house(word: string, spelling: string): string {
  const plural = /ne?s$/.test(word);
  return spelling.normalize('NFC').replace(/फ(?!़)/g, 'फ़').replace(plural ? /(?<![ॉऑ])न्(?=[सज]़?.)/g : /(?<![ॉऑ])न्(?=स|ज़)/g, 'ं');
}

/** A spelling from somewhere else, in the book's own hand: no hyphens, फ़ for f, ज़ for z, अंडर not अन्डर, व्ह for wh. */
function tidy(word: string, spelling: string): string {
  let s = house(word, spelling.replace(/्?-|[.\s\u200c\u200d]/g, '')).replace(/ॅ/g, 'ै').replace(/ऍ/g, 'ऐ').replace(/ौ/g, 'ॉ').replace(/औ/g, 'ऑ')
    .replace(/([^ॉ]|^)[नणञ]्(?=[चछजटठडढतथदध](?!़)|श)/g, '$1ं').replace(/्$/, '')
    .replace(/िअ|ीअ(?=[रलसनम])/g, 'िय').replace(/ेअ(?=र)/g, 'ेय').replace(/ाइज(?=(्ड|र|िंग|ेशन)?$)/, 'ाइज़');
  if (!/[jg]/.test(word)) s = s.replace(/ज(?!़)/g, 'ज़');
  if (/^wh/.test(word)) s = s.replace(/^व(?!्ह)/, 'व्ह');
  if (/^un(?!der|cle|(til|to)$|gu|ct)/.test(word)) s = s.replace(/^अ(ं|न्)(?=[क-ह])/, 'अन');
  if (/abl[ey]$/.test(word)) s = s.replace(/([क-मर-ह]़?)(बली?)$/, '$1े$2');
  if (/ism$/.test(word)) s = s.replace(/(ज़?|स)्?म$/, 'ज़्म');
  return s;
}
/** The consonants of a spelling, for telling whether two of them can be the same word. */
const bones = (s: string) => s.replace(/[मणञ]्(?=[क-ह])/g, '').replace(/[^क-ह]|[नय]/g, '').replace(/वह|हव/g, 'व');
/** British spellings of words CMUdict has the American way. */
const BRITISH: [RegExp, string][] = [[/ae|oe/, 'e'], [/our/, 'or'], [/is(?=(e|ed|er|ers|es|ing|ation)$)/, 'iz'], [/ll(?=(ed|ing|er|ers)$)/, 'l'], [/re$/, 'er'], [/lph/, 'lf'], [/^sc(?=e)|sc$/, 'sk']];

/**
 * Spells words out: the hand-written way if there is one, else from their parts, else sound by sound. A word CMUdict doesn't have comes
 * from its parts if they agree with the spelling on file, else from that spelling; without one it is null.
 */
export function speller({ cmu, heteronyms, written = new Map(), words = new Set() }: SpellerSources): (word: string, pos: string, onFile?: string) => string | null {
  const phonesOf = (word: string, pos: string): string | undefined => {
    const kind = /\b(v|verb)\b/i.test(pos) ? 'verb' : /\b(adj|adjective)\b/i.test(pos) ? 'adjective' : /\b(adv|adverb)\b/i.test(pos) ? 'adverb' : 'noun';
    return heteronyms[word]?.[kind] ?? cmu[word];
  };
  /** Every way to say a word that can be half of a longer one; none if it can't. */
  const half = (word: string): string[] => ((word.length > 2 || /^(in|up|on|by|no)$/.test(word)) && !NOT_HALF.test(word) && (words.has(word) || written.has(word) || HALVES.has(word))
    ? [...new Set([cmu[word], ...Object.values(heteronyms[word] ?? {})])].filter(Boolean) : []);
  const part = (word: string, sounds: string) => (heteronyms[word] ? say(word, sounds) : HINDI_SPELLINGS[word] ?? written.get(word) ?? say(word, sounds));

  /** Two words in one (toolbox, windshield), or a prefix before a word (interview). */
  function split(word: string, pronunciation: string): string | null {
    if (WHOLE.has(word)) return null;
    const sounds = even(pronunciation);
    for (let cut = 2; cut < word.length - 1; cut++) {
      const a = word.slice(0, cut), b = word.slice(cut).replace(/^-/, '');
      if (b.length < 3 && !/^(up|by)$/.test(b)) continue;
      const prefix = PREFIX.find(([x]) => x === a);
      for (const pb of half(b)) {
        const last = pronunciation.split(' ').slice(-pb.split(' ').length);
        if (/^.{1,2}ing$/.test(b) && !last.some((s) => /[12]$/.test(s))) continue; // parking is not par + king
        for (const pa of half(a)) {
          if (a === 'in' && !/^IH1/.test(pronunciation)) continue;
          const once = a[a.length - 1] === b[0] && last.some((s) => /[12]$/.test(s)) ? even(`${pa} ${pb.split(' ').slice(1).join(' ')}`) : ''; // teammate says one m
          if (even(`${pa} ${pb}`) === sounds || once === sounds) return part(a, pa) + part(b, pb);
        }
        if (prefix && sounds === even(`${prefix[2]} ${pb}`) && !(/^[dm]is$/.test(a) && /^[kptcq]/.test(b))) return prefix[1] + part(b, pb);
      }
    }
    return null;
  }

  function say(word: string, pronunciation: string): string {
    if (word.length < 5 && bare(pronunciation) === [...word].map((l) => LETTERS[l]?.replace(/ [^ ]+$/, '')).join(' ')) return [...word].map((l) => LETTERS[l].split(' ').pop()).join(''); // GPS जीपीएस
    const parts = split(word, pronunciation);
    if (parts) return parts;
    for (const [ending, hindi, sound] of ENDINGS) {
      if (!word.endsWith(ending)) continue;
      const stem = word.slice(0, -ending.length);
      for (const base of [stem, stem.replace(/i$/, 'y')]) for (const pb of half(base)) {
        if (!even(pronunciation).startsWith(`${even(pb)} `)) continue;
        const rest = even(pronunciation).slice(even(pb).length + 1);
        if (sound.test(rest)) return part(base, pb) + hindi;
        if (ending === 'ly' && rest === 'IY' && pb.endsWith(' L')) return part(base, pb) + 'ी'; // finally फ़ाइनली
      }
    }
    for (const [ending, hindi, sound] of LEANING) {
      if (!word.endsWith(ending)) continue;
      const stem = word.slice(0, -ending.length);
      for (const base of [stem, `${stem}e`, stem.replace(/(.)\1$/, '$1')]) {
        const pb = cmu[base];
        if (!pb || !even(pronunciation).startsWith(`${even(pb)} `) || !sound.test(even(pronunciation).slice(even(pb).length + 1))) continue;
        const own = HINDI_SPELLINGS[base] ?? written.get(base) ?? split(base, pb);
        if (own && /[क-ह]़?$/.test(own)) return own + hindi;
      }
    }
    return spell(word, pronunciation);
  }

  /** Every way to take apart a word without sounds of its own, as spellings. */
  function* guesses(word: string): Generator<string> {
    const known = (base: string) => half(base).slice(0, 1).map((p) => HINDI_SPELLINGS[base] ?? written.get(base) ?? part(base, p));
    for (let cut = 2; cut < word.length - 2; cut++) {
      const a = word.slice(0, cut), b = word.slice(cut).replace(/^-/, '');
      if (/^(able|age|ant|ice|ion|tie|uncle|.{1,2}ing)$/.test(b) || (/^[dm]is$/.test(a) && /^[kptcq]/.test(b))) continue; // more often an ending: personage
      const prefix = PREFIX.find(([x]) => x === a);
      for (const second of known(b)) {
        if (prefix) yield prefix[1] + second;
        for (const first of known(a)) yield first + second;
      }
    }
    for (const [british, american] of BRITISH) {
      const other = word.replace(british, american);
      if (other !== word && cmu[other]) yield HINDI_SPELLINGS[other] ?? written.get(other) ?? say(other, cmu[other]);
    }
    for (const [ending, hindi] of ENDINGS) {
      if (!word.endsWith(ending)) continue;
      const stem = word.slice(0, -ending.length);
      for (const first of known(stem)) yield first + hindi;
      if (stem.endsWith('i')) for (const first of known(stem.replace(/i$/, 'y'))) yield (ending === 'ly' ? first.replace(/ी$/, 'ि') : first) + hindi; // stealthily स्टेल्थिली
    }
    for (const [ending, hindi] of LEANING) {
      const stem = word.slice(0, -ending.length);
      const fits = (first: string) => /[क-ह]़?$/.test(first) && (ending !== 'ed' || hindi === (/[टड]$/.test(first) ? 'ेड' : /(क|प|स|श|च|थ|फ़)$/.test(first) ? '्ट' : '्ड'));
      if (word.endsWith(ending) && !ending.startsWith('or')) for (const base of [`${stem}e`, stem, stem.replace(/(.)\1$/, '$1')]) for (const first of known(base)) if (fits(first)) yield first + hindi;
    }
  }

  return (word, pos, onFile) => {
    const key = word.toLowerCase(), pronunciation = phonesOf(key, pos);
    if (HINDI_SPELLINGS[key]) return HINDI_SPELLINGS[key];
    if (pronunciation) return say(key, pronunciation);
    if (!onFile) return null;
    const own = tidy(key, onFile);
    for (const guess of guesses(key)) if (bones(guess) === bones(own)) return guess;
    return own;
  };
}

/** One word on its own, sound by sound. */
export function cmuToDevanagari(pronunciation: string, word: string): string {
  return spell(word.toLowerCase(), pronunciation);
}
