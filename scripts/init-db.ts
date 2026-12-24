// Builds data/dictionary.db (SQLite + FTS5) from committed sources. Run by `npm run build:data` (predev/prebuild).
//
// Phase 2 contents: the 453 hand-written editorial entries + the closed-class layer (data/sources/closed-class-words.jsonl).
// Pages are dense and data-driven: entries are collated alphabetically and laid out 8 per page (4 per column),
// starting at page 1. No page numbers are hard-coded anywhere.
//
// Deterministic: the same sources always produce the same rows (verify with `npm run verify:determinism`).
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import Database from 'better-sqlite3';
import { dictionary as CMU } from 'cmu-pronouncing-dictionary';
import { DictionaryEntry } from '../src/lib/types';
import { normalizeHindi } from '../src/lib/hindi';
import { HINDI_STOPWORDS, hinglishKeys } from '../src/lib/hinglish';
import { SEED_ENTRIES } from './seed-entries';
import { COMPANION_PAGES } from './companion-entries';
import { EXPANDED_PAGES } from './expanded-entries';
import { SOURCES_DIR, WordNet, loadAgid, verifyChecksums } from './lib/lexicon';
import { ExampleRow, toExampleDbRows } from './lib/examples';
import { CORRECTIONS_FILE, applyEntryCorrections, correctExamples, loadCorrections } from './lib/corrections';
import { GeminiRow, applyHandLinks, findRelated, mergeGeminiLinks, wnPosesOf } from './lib/related';
import { GeneratedGloss, toPhase4Entry } from './lib/phase4';
import { wordLinks } from './lib/word-links';
import { HINDI_SPELLINGS } from './lib/hindi-spellings';
import { house, speller } from './phonetics';
import { copyPublished } from './duel/build-copy';

const EXAMPLES_REAL_FILE = path.join(SOURCES_DIR, 'examples.jsonl');
const RELATED_GEMINI_FILE = path.join(SOURCES_DIR, 'related-gemini.jsonl');
export const DB_PATH = path.join(process.cwd(), 'data', 'dictionary.db');
export const ENTRIES_PER_COLUMN = 4;
export const ENTRIES_PER_PAGE = ENTRIES_PER_COLUMN * 2;

type SourceEntry = Omit<DictionaryEntry, 'id' | 'page_number' | 'column' | 'position_in_column'> & { reviewed: 0 | 1 };

interface LaidOutEntry extends SourceEntry {
  id: string;
  page_number: number;
  col_idx: 1 | 2;
  position_in_col: number;
}

interface PageRow {
  page_number: number;
  guide_left: string;
  guide_right: string;
  first_headword: string;
  last_headword: string;
  footer_hints: string;
  entry_ids: string[];
}

export interface BuildReport {
  entries: number;
  pages: number;
  editorial: number;
  closed_class: number;
  generated: number;
  /** Editorial headwords that appeared more than once; the first source in precedence order was kept. */
  editorial_duplicates_dropped: string[];
  /** Headwords defined in both layers; the closed-class (everyday function-word) sense was kept. */
  closed_class_overrides: string[];
  /** Similar / opposite links stored. */
  related: number;
  examples: number;
  /** Words fixed or added by data/sources/corrections.jsonl. */
  corrected: { changed: string[]; added: string[] };
  data_version: string;
}

const REQUIRED_FIELDS = ['headword', 'normalized', 'pos', 'pronunciation_deva', 'definition_en', 'meaning_hi',
  'source', 'license_attribution'] as const;

const collator = new Intl.Collator('en', { sensitivity: 'base' });

function validate(e: SourceEntry, origin: string): void {
  for (const f of REQUIRED_FIELDS) {
    if (typeof e[f] !== 'string' || !e[f].trim()) throw new Error(`${origin}: "${e.headword}" has empty ${f}`);
  }
  if (e.normalized !== e.headword.trim().toLowerCase()) {
    throw new Error(`${origin}: normalized "${e.normalized}" does not match headword "${e.headword}"`);
  }
}

/** Merges the source layers into one entry per normalized headword, in collation order. */
export function collectEntries(): { entries: SourceEntry[]; duplicates: string[]; overrides: string[]; editorial: number; closed: number; generated: number;
  corrected: { changed: string[]; added: string[] } } {
  // Editorial precedence for duplicate headwords: seed list, then companion pages, then expanded pages.
  const byPage = (pages: Record<number, Omit<SourceEntry, 'reviewed'>[]>) =>
    Object.keys(pages).map(Number).sort((a, b) => a - b).flatMap((p) => pages[p]);
  const editorialSources = [...SEED_ENTRIES, ...byPage(COMPANION_PAGES), ...byPage(EXPANDED_PAGES)];

  const merged = new Map<string, SourceEntry>();
  const duplicates = new Set<string>();
  for (const raw of editorialSources) {
    const e: SourceEntry = { ...raw, reviewed: 1 };
    validate(e, 'editorial');
    if (merged.has(e.normalized)) duplicates.add(e.normalized);
    else merged.set(e.normalized, e);
  }
  const editorial = merged.size;

  const pinnedInputs = ['data/sources/closed-class-words.jsonl', 'data/sources/infl.txt'];
  const glossFile = path.join(SOURCES_DIR, 'hindi-glosses.jsonl');
  if (fs.existsSync(glossFile)) pinnedInputs.push('data/sources/hindi-glosses.jsonl', 'data/sources/heteronyms.json');
  if (fs.existsSync(RELATED_GEMINI_FILE)) pinnedInputs.push('data/sources/related-gemini.jsonl');
  // examples.jsonl is pinned like the others; an EXAMPLES_FILE override (test fixtures) is not.
  if (fs.existsSync(EXAMPLES_REAL_FILE) && !process.env.EXAMPLES_FILE) pinnedInputs.push('data/sources/examples.jsonl');
  if (fs.existsSync(CORRECTIONS_FILE)) pinnedInputs.push('data/sources/corrections.jsonl');
  verifyChecksums(pinnedInputs);
  const closedClass: SourceEntry[] = fs.readFileSync(path.join(SOURCES_DIR, 'closed-class-words.jsonl'), 'utf8')
    .split('\n').filter((l) => l.trim()).map((l) => {
      const { id: _id, ...rest } = JSON.parse(l);
      return { ...rest, reviewed: rest.reviewed === 1 ? 1 : 0 };
    });
  const overrides: string[] = [];
  for (const e of closedClass) {
    validate(e, 'closed-class');
    if (merged.has(e.normalized)) overrides.push(e.normalized);
    merged.set(e.normalized, e);
  }
  for (const e of merged.values()) e.pronunciation_deva = HINDI_SPELLINGS[e.normalized] ?? house(e.normalized, e.pronunciation_deva);

  let generated = 0;
  if (fs.existsSync(glossFile)) {
    const glosses = fs.readFileSync(glossFile, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l) as GeneratedGloss);
    const fresh = new Map<string, SourceEntry>();
    for (const g of glosses) {
      const entry = toPhase4Entry(g);
      if (entry && !merged.has(entry.normalized) && !fresh.has(entry.normalized)) fresh.set(entry.normalized, entry);
    }
    // How a word is said is spelled out here, from its sounds in CMUdict and its letters (scripts/phonetics.ts). A row's own
    // pronunciation serves only the words CMUdict doesn't have.
    const say = speller({
      cmu: CMU, heteronyms: JSON.parse(fs.readFileSync(path.join(SOURCES_DIR, 'heteronyms.json'), 'utf8')),
      written: new Map([...merged.values()].map((e) => [e.normalized, e.pronunciation_deva])), words: new Set([...merged.keys(), ...fresh.keys()]),
    });
    for (const entry of fresh.values()) {
      const spoken = { ...entry, pronunciation_deva: say(entry.normalized, entry.pos, entry.pronunciation_deva) ?? entry.pronunciation_deva };
      validate(spoken, 'phase-4 gloss');
      merged.set(entry.normalized, spoken);
      generated++;
    }
  }

  // Hand-made corrections go last, so they win over every generated layer.
  const corrected = applyEntryCorrections(merged, loadCorrections());

  const entries = [...merged.values()].sort((a, b) =>
    collator.compare(a.headword, b.headword) || (a.normalized < b.normalized ? -1 : a.normalized > b.normalized ? 1 : 0));
  return { entries, duplicates: [...duplicates].sort(), overrides: overrides.sort(), editorial, closed: closedClass.length, generated, corrected };
}

export function layOut(entries: SourceEntry[]): { laid: LaidOutEntry[]; pages: PageRow[]; thumbIndex: Record<string, number> } {
  const laid: LaidOutEntry[] = entries.map((e, i) => {
    const slot = i % ENTRIES_PER_PAGE;
    return {
      ...e,
      id: `entry-${e.normalized}`,
      page_number: Math.floor(i / ENTRIES_PER_PAGE) + 1,
      col_idx: slot < ENTRIES_PER_COLUMN ? 1 : 2,
      position_in_col: slot % ENTRIES_PER_COLUMN,
    };
  });

  const pages: PageRow[] = [];
  for (let start = 0; start < laid.length; start += ENTRIES_PER_PAGE) {
    const onPage = laid.slice(start, start + ENTRIES_PER_PAGE);
    const first = onPage[0].headword;
    const last = onPage[onPage.length - 1].headword;
    pages.push({
      page_number: onPage[0].page_number,
      guide_left: first,
      guide_right: last,
      first_headword: first,
      last_headword: last,
      footer_hints: onPage.slice(0, 4).map((e) => `${e.headword} ${e.pronunciation_deva}`).join(' · '),
      entry_ids: onPage.map((e) => e.id),
    });
  }

  // Thumb index: the page holding the first headword of each letter.
  const thumbIndex: Record<string, number> = {};
  for (const e of laid) {
    const letter = e.headword[0].toUpperCase();
    if (/[A-Z]/.test(letter) && !(letter in thumbIndex)) thumbIndex[letter] = e.page_number;
  }
  return { laid, pages, thumbIndex };
}

const SCHEMA = `
CREATE TABLE entries (
  rowid INTEGER PRIMARY KEY,
  id TEXT UNIQUE NOT NULL,
  headword TEXT NOT NULL,
  normalized TEXT UNIQUE NOT NULL,
  pos TEXT NOT NULL,
  pronunciation_deva TEXT NOT NULL,
  definition_en TEXT NOT NULL,
  meaning_hi TEXT NOT NULL,
  source TEXT NOT NULL,
  license_attribution TEXT NOT NULL,
  reviewed INTEGER NOT NULL DEFAULT 0,
  -- Search-only copies with Hindi spelling variants folded (src/lib/hindi.ts); never printed.
  meaning_hi_search TEXT NOT NULL,
  pronunciation_search TEXT NOT NULL,
  -- SUBTLEX-US frequency rank (1 = most common); NULL for words outside the ranked list. Orders Hindi results.
  freq_rank INTEGER,
  page_number INTEGER NOT NULL,
  col_idx INTEGER NOT NULL,
  position_in_col INTEGER NOT NULL
);
CREATE INDEX idx_entries_page ON entries(page_number);
-- Review options are the words nearest in frequency (getQuizCards), read outward from the word's rank.
CREATE INDEX idx_entries_freq ON entries(freq_rank, normalized);

-- Inflected forms and other spellings that lead to a headword (scripts/lib/word-links.ts).
CREATE TABLE forms (
  normalized_form TEXT NOT NULL,
  form TEXT NOT NULL,
  lemma_id TEXT NOT NULL REFERENCES entries(id),
  lemma_headword TEXT NOT NULL,
  page_number INTEGER NOT NULL,
  -- 1 for a headword that is mainly a word of its own ("evening", also a form of "even"): in a sentence it means itself.
  own INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (normalized_form, lemma_id)
);

-- Similar and opposite words (WordNet 3.1 first, then Gemini's, or a list written by hand; scripts/lib/related.ts); both ends are Panna entries.
CREATE TABLE related (
  entry_id TEXT NOT NULL REFERENCES entries(id),
  kind TEXT NOT NULL CHECK (kind IN ('similar', 'opposite')),
  rank INTEGER NOT NULL,
  related_id TEXT NOT NULL REFERENCES entries(id),
  source TEXT NOT NULL DEFAULT 'wordnet' CHECK (source IN ('wordnet', 'gemini', 'hand')),
  PRIMARY KEY (entry_id, kind, rank)
);
-- Review also asks which words list this one.
CREATE INDEX idx_related_to ON related(related_id, kind);

-- One example sentence per word (data/sources/examples.jsonl). The blank is a character span of en; exact = 1 when
-- the span is the headword itself (so the card can hide it), 0 when it is an inflected form.
CREATE TABLE examples (
  entry_id TEXT PRIMARY KEY REFERENCES entries(id),
  en TEXT NOT NULL,
  hi TEXT NOT NULL,
  blank_start INTEGER NOT NULL,
  blank_len INTEGER NOT NULL,
  exact INTEGER NOT NULL
);

-- Hinglish search keys (src/lib/hinglish.ts): each Hindi meaning, and each word in it, as a loose Latin key.
-- whole = 1 when hi is a complete meaning (छोड़ना), 0 for a word inside one (त्याग in त्याग देना).
CREATE TABLE hinglish (
  key TEXT NOT NULL,
  entry_id TEXT NOT NULL REFERENCES entries(id),
  hi TEXT NOT NULL,
  whole INTEGER NOT NULL,
  PRIMARY KEY (key, entry_id, hi)
) WITHOUT ROWID;

CREATE TABLE pages (
  page_number INTEGER PRIMARY KEY,
  guide_left TEXT NOT NULL,
  guide_right TEXT NOT NULL,
  first_headword TEXT NOT NULL,
  last_headword TEXT NOT NULL,
  footer_hints TEXT NOT NULL,
  entry_ids TEXT NOT NULL
);

CREATE TABLE meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE VIRTUAL TABLE entries_fts USING fts5(
  headword,
  normalized,
  meaning_hi_search,
  pronunciation_search,
  content='entries',
  content_rowid='rowid',
  tokenize = "unicode61 categories 'L* N* Co Mn Mc'"
);
`;

/** Builds the database at outPath (replacing it) and returns a summary. */
export function buildDatabase(outPath = DB_PATH): BuildReport {
  const { entries, duplicates, overrides, editorial, closed, generated, corrected } = collectEntries();
  const { laid, pages, thumbIndex } = layOut(entries);
  verifyChecksums(['data/sources/infl.txt', 'data/sources/lemmas.jsonl', 'data/sources/own-words.txt']);
  const agid = loadAgid();
  const ownWords = new Set(fs.readFileSync(path.join(SOURCES_DIR, 'own-words.txt'), 'utf8').split(/\r?\n/));
  const freqRank = new Map<string, number>();
  for (const line of fs.readFileSync(path.join(SOURCES_DIR, 'lemmas.jsonl'), 'utf8').split(/\r?\n/)) {
    if (!line.trim()) continue;
    const { lemma, rank } = JSON.parse(line) as { lemma: string; rank: number };
    if (!freqRank.has(lemma)) freqRank.set(lemma, rank);
  }
  const corrections = loadCorrections();
  for (const { normalized, rank } of corrections) if (rank) freqRank.set(normalized, rank);
  const entryByWord = new Map(laid.map((e) => [e.normalized, e]));
  const wordnet = new WordNet();
  const wordnetLinks = findRelated(wordnet, new Map(laid.map((e) => [e.normalized, e.pos])), freqRank);
  // Gemini's links (collectEntries has already verified the file's checksum) go after WordNet's.
  const geminiRows: GeminiRow[] = fs.existsSync(RELATED_GEMINI_FILE)
    ? fs.readFileSync(RELATED_GEMINI_FILE, 'utf8').split(/\r?\n/).filter((l) => l.trim()).map((l) => JSON.parse(l) as GeminiRow)
    : [];
  const posesOf = new Map(laid.map((e) => [e.normalized, wnPosesOf(e.pos)]));
  const samePos = (a: string, b: string) => posesOf.get(a)!.some((p) => posesOf.get(b)!.includes(p));
  const isEntry = (word: string) => entryByWord.has(word);
  const links = mergeGeminiLinks(wordnetLinks, geminiRows, isEntry, freqRank, samePos);
  applyHandLinks(links, new Map(corrections.flatMap((c) => (c.related ? [[c.normalized, c.related]] : []))), isEntry, freqRank, samePos);
  const related = [...links]
    .flatMap(([word, r]) => (['similar', 'opposite'] as const).flatMap((kind) => r[kind].map((link, rank) => ({
      entry_id: entryByWord.get(word)!.id, kind, rank, related_id: entryByWord.get(link.word)!.id, source: link.source,
    }))));

  const examplesFile = process.env.EXAMPLES_FILE ? path.resolve(process.env.EXAMPLES_FILE) : EXAMPLES_REAL_FILE;
  const exampleRows: ExampleRow[] = fs.existsSync(examplesFile)
    ? fs.readFileSync(examplesFile, 'utf8').split(/\r?\n/).filter((l) => l.trim()).map((l) => JSON.parse(l) as ExampleRow)
    : [];
  const formsOf = new Map([...agid.lemmaForms].map(([lemma, byPos]) => [lemma, [...byPos.values()].flatMap((set) => [...set])]));
  const examples = toExampleDbRows(process.env.EXAMPLES_FILE ? exampleRows : correctExamples(exampleRows, corrections, formsOf), entryByWord);

  // Content hash of everything the client can see; used to version /api/page caching.
  const dataVersion = crypto.createHash('sha256')
    .update(JSON.stringify({ laid, pages, thumbIndex, related, examples }))
    .digest('hex').slice(0, 12);

  // Build into a temp file and swap it in, so a reader never sees a half-written database.
  const tmpPath = `${outPath}.tmp`;
  for (const f of [tmpPath, `${tmpPath}-journal`]) fs.rmSync(f, { force: true });
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const db = new Database(tmpPath);
  try {
    db.exec(SCHEMA);
    const insertEntry = db.prepare(`INSERT INTO entries (rowid, id, headword, normalized, pos, pronunciation_deva,
      definition_en, meaning_hi, source, license_attribution, reviewed, meaning_hi_search, pronunciation_search, freq_rank,
      page_number, col_idx, position_in_col)
      VALUES (@rowid, @id, @headword, @normalized, @pos, @pronunciation_deva, @definition_en, @meaning_hi, @source,
      @license_attribution, @reviewed, @meaning_hi_search, @pronunciation_search, @freq_rank, @page_number, @col_idx,
      @position_in_col)`);
    const insertPage = db.prepare(`INSERT INTO pages (page_number, guide_left, guide_right, first_headword,
      last_headword, footer_hints, entry_ids) VALUES (@page_number, @guide_left, @guide_right, @first_headword,
      @last_headword, @footer_hints, @entry_ids)`);
    const insertForm = db.prepare(`INSERT OR IGNORE INTO forms (normalized_form, form, lemma_id, lemma_headword, page_number, own)
      VALUES (?, ?, ?, ?, ?, ?)`);
    const insertMeta = db.prepare('INSERT INTO meta (key, value) VALUES (?, ?)');
    const insertHinglish = db.prepare('INSERT OR IGNORE INTO hinglish (key, entry_id, hi, whole) VALUES (?, ?, ?, ?)');
    const insertRelated = db.prepare(`INSERT INTO related (entry_id, kind, rank, related_id, source)
      VALUES (@entry_id, @kind, @rank, @related_id, @source)`);

    const insertExample = db.prepare(`INSERT INTO examples (entry_id, en, hi, blank_start, blank_len, exact)
      VALUES (@entry_id, @en, @hi, @blank_start, @blank_len, @exact)`);

    db.transaction(() => {
      laid.forEach((e, i) => insertEntry.run({
        rowid: i + 1, id: e.id, headword: e.headword, normalized: e.normalized, pos: e.pos,
        pronunciation_deva: e.pronunciation_deva, definition_en: e.definition_en, meaning_hi: e.meaning_hi,
        source: e.source, license_attribution: e.license_attribution, reviewed: e.reviewed,
        meaning_hi_search: normalizeHindi(e.meaning_hi), pronunciation_search: normalizeHindi(e.pronunciation_deva),
        freq_rank: freqRank.get(e.normalized) ?? null,
        page_number: e.page_number, col_idx: e.col_idx, position_in_col: e.position_in_col,
      }));
      for (const p of pages) insertPage.run({ ...p, entry_ids: JSON.stringify(p.entry_ids) });
      for (const r of related) insertRelated.run(r);
      for (const x of examples) insertExample.run(x);
      for (const e of laid) {
        const meanings = e.meaning_hi.split(/[,;]/).map((m) => m.replace(/\([^)]*\)/g, '').trim()).filter((m) => m && !m.startsWith('-')); // -गा (will) is an ending
        // Whole meanings first: in "काम करना; काम" काम is one, and not only a word in another.
        for (const meaning of meanings) for (const key of hinglishKeys(meaning)) insertHinglish.run(key, e.id, meaning, 1);
        for (const meaning of meanings) {
          const words = meaning.split(/\s+/);
          if (words.length === 1) continue;
          const after = words.length === 2 && ['के', 'की', 'से', 'को'].includes(words[0]); // के बिना (without) is बिना
          for (const word of words) {
            if (HINDI_STOPWORDS.has(word)) continue;
            for (const key of hinglishKeys(word)) insertHinglish.run(key, e.id, word, after ? 1 : 0);
          }
        }
      }
      for (const [form, word] of wordLinks(entryByWord, agid, wordnet)) {
        const entry = entryByWord.get(word)!;
        insertForm.run(form, form, entry.id, entry.headword, entry.page_number, ownWords.has(form) ? 1 : 0);
      }
      insertMeta.run('data_version', dataVersion);
      insertMeta.run('total_pages', String(pages.length));
      insertMeta.run('total_entries', String(laid.length));
      insertMeta.run('thumb_index', JSON.stringify(thumbIndex));
      db.exec(`INSERT INTO entries_fts(entries_fts) VALUES('rebuild')`);
    })();
  } finally {
    db.close();
  }
  for (const f of [`${outPath}-journal`, `${outPath}-wal`, `${outPath}-shm`]) fs.rmSync(f, { force: true });
  fs.renameSync(tmpPath, outPath);

  return {
    entries: laid.length,
    pages: pages.length,
    editorial,
    closed_class: closed,
    generated,
    related: related.length,
    examples: examples.length,
    corrected,
    editorial_duplicates_dropped: duplicates,
    closed_class_overrides: overrides,
    data_version: dataVersion,
  };
}

if (require.main === module) {
  try {
    const report = buildDatabase();
    console.log(`✓ Built ${path.relative(process.cwd(), DB_PATH)}: ${report.entries} entries on ${report.pages} pages ` +
      `(${report.editorial} editorial + ${report.closed_class} closed-class + ${report.generated} generated), ` +
      `${report.related} similar/opposite links, ${report.examples} example sentences, data version ${report.data_version}`);
    const duel = copyPublished();
    console.log(`✓ Duel: ${Object.keys(duel.files).length} published puzzles, ${Object.keys(duel.dates).length} scheduled dates → public/duel/`);
    if (report.editorial_duplicates_dropped.length) {
      console.log(`  ${report.editorial_duplicates_dropped.length} duplicate editorial headwords kept once: ` +
        report.editorial_duplicates_dropped.join(', '));
    }
    if (report.corrected.changed.length || report.corrected.added.length) {
      console.log(`  Corrections: fixed ${report.corrected.changed.join(', ') || 'none'}; added ${report.corrected.added.join(', ') || 'none'}`);
    }
    if (report.closed_class_overrides.length) {
      console.log(`  Closed-class sense kept over editorial entry: ${report.closed_class_overrides.join(', ')}`);
    }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'EBUSY' || code === 'EPERM') {
      console.error(`Cannot replace ${DB_PATH}: it is open in another process (stop \`npm run dev\` and retry).`);
    } else {
      console.error(err);
    }
    process.exit(1);
  }
}
