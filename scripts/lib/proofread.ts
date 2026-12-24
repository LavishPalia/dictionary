// The proofreading pass (scripts/proofread-gemini.ts): what a reader is asked, and how an answer becomes a suggested
// correction. Nothing is applied by itself: a person goes through the suggestions before they reach corrections.jsonl.
import type { Correction } from './corrections';
import { MAX_DEF, MAX_HI } from './gloss';
import { isName, withCapitals } from './names';

export interface ProofEntry {
  normalized: string; headword: string; pos: string; definition_en: string; meaning_hi: string;
  en: string | null; hi: string | null; freq_rank: number | null;
}
export interface Finding {
  word: string; kind?: string; serious?: boolean; why?: string;
  pos?: string; definition?: string; meaning?: string; example_en?: string; example_hi?: string;
}
export interface Answer extends Finding { n: number; ok: boolean }
/** One reader's look at one entry. */
export interface Reading { model: string; findings: number }

export const PROOF_SYSTEM = `You proofread "Panna", a pocket English-to-Hindi dictionary for ordinary Hindi speakers in India. A machine wrote these entries. Most are right; find the ones that are wrong. A careful Hindi editor checks everything you report, so report real mistakes only, but miss none.

An entry has a number, the English word, its part of speech, the definition, the Hindi meaning and, mostly, an example sentence with its Hindi translation.

Report a mistake of these kinds:
- "hindi": the Hindi meaning is not what the word means (the wrong animal, plant or tool, a different idea, the opposite), is not a real Hindi word, is misspelt or has broken letters, or does not fit the part of speech (a noun given for a verb).
- "sense": the entry gives only a rare, technical, slang or old sense, while most people would look the word up for a common sense that is missing.
- "definition": the English definition is wrong or describes another word, or the part of speech does not fit it.
- "example": the English sentence is wrong or makes no sense, or uses the word in another sense or part of speech than the one defined; or the Hindi sentence mistranslates it, or has a wrong, misspelt or broken word or bad grammar.
- "unfit": the text is vulgar, or insults a religion, caste, community, gender or disability, in a book that schoolchildren use.

Do not report: a missing example, spellings that are both in use (with or without the nukta: बाज/बाज़; ँ or ं; ठण्डा/ठंडा; गए/गये), a meaning that is right but could be fuller or more elegant, English loanwords used in Hindi, style, punctuation, or American and British spelling.

Look at every Hindi word letter by letter: a machine's slips are often one wrong letter (डिफेक्ट्री for डायरेक्टरी) or a word that looks like Hindi but is not.

Answer with one object for every entry, in the same order: "n" (its number), "word" (the English word) and "ok" (true or false). When ok is false, also give "kind", "serious" (true when the reader would learn something wrong), "why" (in English, a few words) and the corrected text of each field that must change, complete and ready to print:
- "meaning": 1 to 3 Hindi equivalents in Devanagari, comma-separated, at most ${MAX_HI} characters in all, the words people really use; verbs end in -ना, adjectives are adjectives. When a word has two common senses, separate them with a semicolon, the commoner first.
- "definition": one plain definition, at most ${MAX_DEF} characters, starting in lower case and ending with a period, without the headword.
- "pos": one of n., v. t., v. i., adj., adv., pron., prep., conj., interj., num.
- "example_en": a natural sentence of 6 to 16 words that contains the word exactly once, in the sense defined.
- "example_hi": its natural Hindi translation, in Devanagari only.
Write Hindi in its standard spelling, with nukta and chandrabindu (ज़रूरी, फ़ोन, ख़ुश, हाँ, गाँव). Leave out the fields that are fine.`;

const TEXT = { type: 'STRING' };
export const PROOF_SCHEMA = {
  type: 'ARRAY',
  items: {
    type: 'OBJECT',
    properties: {
      n: { type: 'INTEGER' }, word: TEXT, ok: { type: 'BOOLEAN' },
      kind: { type: 'STRING', enum: ['hindi', 'sense', 'definition', 'example', 'unfit'] }, serious: { type: 'BOOLEAN' }, why: TEXT,
      pos: TEXT, definition: TEXT, meaning: TEXT, example_en: TEXT, example_hi: TEXT,
    },
    required: ['n', 'word', 'ok'],
    propertyOrdering: ['n', 'word', 'ok', 'kind', 'serious', 'why', 'pos', 'definition', 'meaning', 'example_en', 'example_hi'],
  },
};

export function proofLine(e: ProofEntry, n: number): string {
  return `${n}. ${[e.headword, e.pos, e.definition_en, e.meaning_hi, ...(e.en && e.hi ? [e.en, e.hi] : [])].join(' | ')}`;
}

// A reader sometimes gets stuck on one letter ("गया।ीाााााा").
const stuck = (a: Answer) => [a.definition, a.meaning, a.example_en, a.example_hi].some((s) => /(.)\1{4}/u.test(s ?? ''));

/** Matches the answers to the entries by number and word; an entry without a sound answer is left unread. */
export function readAnswers(batch: ProofEntry[], answers: Answer[]): { read: string[]; unread: string[]; findings: Finding[] } {
  const byNumber = new Map(answers.map((a) => [a.n, a]));
  const read: string[] = [], unread: string[] = [], findings: Finding[] = [];
  batch.forEach((e, i) => {
    const a = byNumber.get(i + 1);
    if (!a || typeof a.ok !== 'boolean' || a.word?.trim().toLowerCase() !== e.normalized || stuck(a)) { unread.push(e.normalized); return; }
    read.push(e.normalized);
    if (a.ok) return;
    const { n: _n, ok: _ok, ...finding } = a;
    findings.push({ ...finding, word: e.normalized });
  });
  return { read, unread, findings };
}

const tidy = (s: string | undefined) => s?.normalize('NFC').replace(/\s+/g, ' ').trim() ?? '';
const FIELDS = [['pos', 'pos', 'label'], ['definition', 'definition_en', 'definition'], ['meaning', 'meaning_hi', 'meaning']] as const;

/** What changes between two texts, word by word: "a big [cat → dog] ran". */
export function changes(from: string, to: string): string {
  const a = from.split(' '), b = to.split(' ');
  // The longest common run of words, by the usual table.
  const t = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) t[i][j] = a[i] === b[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
  const out: string[] = [];
  let gone: string[] = [], come: string[] = [];
  const flush = () => { if (gone.length || come.length) out.push(`[${gone.join(' ') || '∅'} → ${come.join(' ') || '∅'}]`); gone = []; come = []; };
  let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { flush(); out.push(a[i]); i++; j++; }
    else if (j >= b.length || (i < a.length && t[i + 1][j] >= t[i][j + 1])) gone.push(a[i++]);
    else come.push(b[j++]);
  }
  flush();
  return out.join(' ');
}

/** One suggestion on one line: the entry as far as it matters, and what would change. */
export function suggestionLine(e: ProofEntry, f: Finding): string {
  const c = toCorrection(e, f);
  if (!c) return `${e.normalized} | (changes nothing) ${f.why ?? ''}`;
  const x = c.entry, parts: string[] = [];
  if (x?.pos) parts.push(`${e.pos} → ${x.pos}`);
  if (x?.meaning_hi) parts.push(`${e.meaning_hi} → ${x.meaning_hi}`);
  if (x?.definition_en) parts.push(`→ ${x.definition_en}`);
  if (c.example) parts.push(c.example.en === e.en ? changes(e.hi ?? '', c.example.hi) : `→ ${c.example.en} | ${c.example.hi}`);
  // The definition says which sense is meant, so it matters to a new meaning; the example's English, to its translation.
  const why = (f.why ?? '').length > 110 ? `${f.why!.slice(0, 107)}…` : f.why ?? '';
  return [`${e.normalized} ${x?.pos ? '' : e.pos}`.trim(), ...(x ? [e.definition_en] : []), ...(c.example && c.example.en === e.en ? [e.en] : []), ...parts, `(${why})`].join(' | ');
}

/** The correction a finding asks for, holding only what changes; null when nothing does. Check it with validateCorrection. */
export function toCorrection(e: ProofEntry, f: Finding): Correction | null {
  const entry: Record<string, string> = {}, was: string[] = [];
  for (const [from, to, name] of FIELDS) {
    let v = tidy(f[from]);
    if (!v) continue;
    if (from === 'definition') {
      const first = /^[A-Za-z]+/.exec(v)?.[0] ?? '';
      if (first && !isName(first)) v = v[0].toLowerCase() + v.slice(1);
      v = withCapitals(/[.?!]$/.test(v) ? v : `${v}.`, e.normalized);
    }
    if (v === e[to]) continue;
    entry[to] = v; was.push(`${name} "${e[to]}"`);
  }
  const en = withCapitals(tidy(f.example_en), e.normalized) || e.en || '', hi = tidy(f.example_hi) || e.hi || '';
  const example = en && hi && (en !== e.en || hi !== e.hi) ? { en, hi } : undefined;
  if (example && e.en && en !== e.en) was.push(`example "${e.en}"`);
  if (example && e.hi && hi !== e.hi) was.push(`example in Hindi "${e.hi}"`);
  if (!Object.keys(entry).length && !example) return null;
  return { normalized: e.normalized, note: was.length ? `proofreading; was: ${was.join('; ')}` : 'proofreading; had no example',
    ...(Object.keys(entry).length ? { entry } : {}), ...(example ? { example } : {}) };
}

/** The entry as it would read with the correction. */
export function corrected(e: ProofEntry, c: Correction): ProofEntry {
  return { ...e, pos: c.entry?.pos ?? e.pos, definition_en: c.entry?.definition_en ?? e.definition_en, meaning_hi: c.entry?.meaning_hi ?? e.meaning_hi,
    en: c.example?.en ?? e.en, hi: c.example?.hi ?? e.hi };
}

export interface Decision { yes: boolean; own: Partial<Finding> }
const OWN = ['pos', 'definition', 'meaning', 'example_en', 'example_hi'];

/**
 * decisions.txt. A line "# applied <time>" stands where the decisions above it went into corrections.jsonl, so `open` holds
 * only those below the last one; `done` says when each earlier word was dealt with, `written` when its text changed.
 */
export function readDecisions(lines: string[]): { open: Map<string, Decision>; done: Map<string, string>; written: Map<string, string> } {
  const done = new Map<string, string>(), written = new Map<string, string>();
  let open = new Map<string, Decision>();
  for (const line of lines) {
    const applied = /^# applied (\S+)/.exec(line)?.[1];
    if (applied) { for (const [w, d] of open) { done.set(w, applied); if (d.yes) written.set(w, applied); } open = new Map(); }
    if (line.startsWith('#')) continue;
    const [word, what, ...rest] = line.split(' | ');
    const d = open.get(word) ?? { yes: true, own: {} };
    if (what === 'n' || what === 'y') d.yes = what === 'y';
    else if (OWN.includes(what) && rest.length) d.own[what as 'meaning'] = rest.join(' | ').trim();
    else throw new Error(`decisions.txt: ${line}`);
    open.set(word, d);
  }
  return { open, done, written };
}

/** Adds corrections to the rows of corrections.jsonl: one row per word, sorted. */
export function addCorrections(rows: Correction[], extra: Correction[]): Correction[] {
  const byWord = new Map(rows.map((r) => [r.normalized, r]));
  for (const c of extra) {
    const old = byWord.get(c.normalized);
    const entry = old?.entry || c.entry ? { ...old?.entry, ...c.entry } : undefined, example = c.example ?? old?.example;
    byWord.set(c.normalized, old ? { ...old, note: old.add ? old.note : `${old.note}; ${c.note}`, ...(entry ? { entry } : {}), ...(example ? { example } : {}) } : c);
  }
  return [...byWord.values()].sort((a, b) => (a.normalized < b.normalized ? -1 : 1));
}

/**
 * The next entries for one of today's readers: those that fewer than `reads` of these readers have read, and not this one.
 * What nobody has read at all comes first, then the commonest.
 */
export function nextBatch(entries: ProofEntry[], readings: Map<string, Reading[]>, readers: string[], model: string, size: number, reads: number, held: Set<string>): ProofEntry[] {
  const by = (e: ProofEntry) => readings.get(e.normalized) ?? [];
  return entries.filter((e) => !held.has(e.normalized) && by(e).filter((r) => readers.includes(r.model)).length < reads && !by(e).some((r) => r.model === model))
    .sort((a, b) => by(a).length - by(b).length || (a.freq_rank ?? 1e9) - (b.freq_rank ?? 1e9) || (a.normalized < b.normalized ? -1 : 1)).slice(0, size);
}
