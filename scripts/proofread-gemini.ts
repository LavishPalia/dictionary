// Proofreads the built book with Gemini. Offline and resumable; the build never runs it, and it changes nothing by itself:
// it lists suggestions, a person decides on each, and what they accept goes into data/sources/corrections.jsonl.
//
//   npm run data:proofread                      read every entry nobody has read yet, commonest first
//     --reads 2                                 have each entry read by two different models
//     --words a,b | --file words.txt            read only these (new words, say)
//     --models a,b --size 200 --max-requests n
//   npm run data:proofread -- --check           only measure: how many of 65 known mistakes does each model find?
//   npm run data:proofread -- --status          what has been read, and what share of the planted mistakes was found
//   npm run data:proofread -- --list [from to]  the suggestions waiting for a decision, only what they change
//   npm run data:proofread -- --accept <word>   say yes to every listed one up to this word that has no decision yet
//   npm run data:proofread -- --apply           write the accepted ones (decisions.txt) to corrections.jsonl
//
// Each request also carries a few known mistakes (scripts/fixtures/known-mistakes.jsonl), so every run shows how much its
// readers miss. The work is kept in scratch/proofread/ (git-ignored): readings.jsonl, and decisions.txt with one line per
// word: "word | y", "word | n", or a value of your own, "word | meaning | …" (also pos, definition, example_en, example_hi).
import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import { CORRECTIONS_FILE, loadCorrections, validateCorrection, type Correction } from './lib/corrections';
import { askGemini } from './lib/gemini';
import { loadApiKey } from './lib/gloss';
import { pinChecksum } from './lib/lexicon';
import { PROOF_SCHEMA, PROOF_SYSTEM, addCorrections, nextBatch, proofLine, readAnswers, suggestionLine, toCorrection, type Answer, type Finding, type ProofEntry, type Reading } from './lib/proofread';

const args = process.argv.slice(2);
const value = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const MODELS = (value('--models') ?? process.env.GEMINI_MODEL ?? 'gemini-helium,gemini-4-hydrogen').split(',').map((m) => m.trim());
const SIZE = Number(value('--size') ?? 200), READS = Number(value('--reads') ?? 1), MAX_REQUESTS = Number(value('--max-requests') ?? Infinity);
const PLANTED = 6; // known mistakes in each request
const DIR = path.join(process.cwd(), 'scratch', 'proofread');
const READINGS = path.join(DIR, 'readings.jsonl'), DECISIONS = path.join(DIR, 'decisions.txt');

interface Request { at: string; model: string; read: string[]; findings: Finding[]; planted: string[]; caught: string[] }
const lines = (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => l.trim()) : []);
const known = lines(path.join('scripts', 'fixtures', 'known-mistakes.jsonl')).map((l) => JSON.parse(l) as ProofEntry);

function loadBook(): ProofEntry[] {
  const db = new Database(path.join('data', 'dictionary.db'), { readonly: true, fileMustExist: true });
  const rows = db.prepare(`SELECT e.normalized, e.headword, e.pos, e.definition_en, e.meaning_hi, x.en, x.hi, e.freq_rank
    FROM entries e LEFT JOIN examples x ON x.entry_id = e.id ORDER BY e.normalized`).all() as ProofEntry[];
  db.close();
  return rows;
}

async function read(entries: ProofEntry[], requests: Request[], checkOnly: boolean): Promise<void> {
  const apiKey = loadApiKey();
  const readings = new Map<string, Reading[]>();
  const note = (r: Request) => { for (const w of r.read) readings.set(w, [...(readings.get(w) ?? []), { model: r.model, findings: r.findings.some((f) => f.word === w) ? 1 : 0 }]); };
  requests.forEach(note);
  const held = new Set<string>();
  let sent = 0, turn = 0;
  await Promise.all(MODELS.map(async (model) => {
    for (let busy = 0; ;) {
      if (sent >= MAX_REQUESTS) return;
      const real = checkOnly ? [] : nextBatch(entries, readings, model, SIZE, READS, held);
      if (!real.length && !checkOnly) { console.log(`${model}: nothing left to read`); return; }
      const inBatch = new Set(real.map((e) => e.normalized));
      const plant = checkOnly ? known : Array.from({ length: known.length }, (_, i) => known[(turn * PLANTED + i) % known.length]).filter((e) => !inBatch.has(e.normalized)).slice(0, PLANTED);
      turn++;
      // Spread the known mistakes evenly among the others.
      const batch: ProofEntry[] = [];
      const gap = Math.max(1, Math.floor(real.length / (plant.length + 1)));
      real.forEach((e, i) => { batch.push(e); if ((i + 1) % gap === 0 && (i + 1) / gap <= plant.length) batch.push(plant[(i + 1) / gap - 1]); });
      for (const p of plant) if (!batch.includes(p)) batch.push(p);
      real.forEach((e) => held.add(e.normalized));
      sent++;
      const started = Date.now();
      let reply;
      try {
        reply = await askGemini<Answer>(apiKey, model, { system: PROOF_SYSTEM, contents: [{ role: 'user', parts: [{ text: batch.map((e, i) => proofLine(e, i + 1)).join('\n') }] }], schema: PROOF_SCHEMA });
      } catch (error) {
        reply = { kind: 'busy' as const, detail: (error as Error).message.slice(0, 200) }; // an empty or cut-off answer
      }
      real.forEach((e) => held.delete(e.normalized));
      if (reply.kind === 'quota') { console.log(`${model}: stopping, ${reply.detail}`); return; }
      if (reply.kind === 'busy') {
        if (++busy > 12) { console.log(`${model}: still busy, giving up (${reply.detail})`); return; }
        const wait = Math.min(600, 60 * busy);
        console.log(`${model}: ${reply.detail}; next try in ${wait}s`);
        await new Promise((r) => setTimeout(r, wait * 1000));
        continue;
      }
      busy = 0;
      const { read: seen, unread, findings } = readAnswers(batch, reply.items);
      const planted = new Set(plant.map((e) => e.normalized));
      const request: Request = { at: new Date().toISOString(), model, read: seen.filter((w) => !planted.has(w)), findings: findings.filter((f) => !planted.has(f.word)),
        planted: seen.filter((w) => planted.has(w)), caught: findings.filter((f) => planted.has(f.word)).map((f) => f.word) };
      if (!checkOnly) { fs.mkdirSync(DIR, { recursive: true }); fs.appendFileSync(READINGS, JSON.stringify(request) + '\n'); requests.push(request); note(request); }
      const left = entries.filter((e) => (readings.get(e.normalized)?.length ?? 0) < READS).length;
      console.log(`${model}: read ${request.read.length} in ${Math.round((Date.now() - started) / 1000)}s, ${request.findings.length} suggestions, planted ${request.caught.length}/${request.planted.length}`
        + `${unread.length ? `, ${unread.length} not answered` : ''}${checkOnly ? `; missed ${request.planted.filter((w) => !request.caught.includes(w)).join(' ')}` : `; ${left} entries left`}`);
      if (checkOnly) return;
    }
  }));
}

/** The latest suggestion for each word; where two readers disagree both are kept, the last reader's first. */
const suggestions = (requests: Request[]) => {
  const byWord = new Map<string, Array<Finding & { model: string }>>();
  for (const r of requests) for (const f of r.findings) byWord.set(f.word, [{ ...f, model: r.model }, ...(byWord.get(f.word) ?? [])]);
  return byWord;
};

function loadDecisions(): Map<string, { yes: boolean; own: Partial<Finding> }> {
  const out = new Map<string, { yes: boolean; own: Partial<Finding> }>();
  for (const line of lines(DECISIONS)) {
    if (line.startsWith('#')) continue;
    const [word, what, ...rest] = line.split(' | ');
    const d = out.get(word) ?? { yes: true, own: {} };
    if (what === 'n' || what === 'y') d.yes = what === 'y';
    else if (['pos', 'definition', 'meaning', 'example_en', 'example_hi'].includes(what) && rest.length) d.own[what as 'meaning'] = rest.join(' | ').trim();
    else throw new Error(`decisions.txt: ${line}`);
    out.set(word, d);
  }
  return out;
}

async function main(): Promise<void> {
  const book = loadBook();
  const requests = lines(READINGS).map((l) => JSON.parse(l) as Request);
  const only = value('--words')?.split(',') ?? (value('--file') ? lines(value('--file')!).map((l) => l.trim().toLowerCase()) : null);
  const entries = only ? book.filter((e) => only.includes(e.normalized)) : book;

  if (['--status', '--list', '--accept', '--apply'].some((a) => args.includes(a))) {
    const found = suggestions(requests), decisions = loadDecisions(), byWord = new Map(book.map((e) => [e.normalized, e]));
    if (args.includes('--status')) {
      const read = new Set(requests.flatMap((r) => r.read));
      console.log(`${read.size} of ${book.length} entries read, ${found.size} with suggestions, ${decisions.size} decided`);
      for (const m of new Set(requests.map((r) => r.model))) {
        const mine = requests.filter((r) => r.model === m), sum = (f: (r: Request) => number) => mine.reduce((t, r) => t + f(r), 0);
        console.log(`  ${m}: ${mine.length} requests, ${sum((r) => r.read.length)} read, ${sum((r) => r.findings.length)} suggestions, planted mistakes found ${sum((r) => r.caught.length)} of ${sum((r) => r.planted.length)}`);
      }
      return;
    }
    if (args.includes('--list')) {
      const waiting = [...found.keys()].filter((w) => !decisions.has(w) && byWord.has(w));
      const i = args.indexOf('--list'), [from, to] = [Number(args[i + 1]) || 0, Number(args[i + 2]) || waiting.length];
      console.log(`${waiting.length} waiting`);
      for (const w of waiting.slice(from, to)) {
        const e = byWord.get(w)!;
        for (const f of found.get(w)!) console.log(suggestionLine(e, f));
      }
      return;
    }
    const last = value('--accept');
    if (last) {
      const order = [...found.keys()], end = order.indexOf(last);
      if (end < 0) throw new Error(`no suggestion for ${last}`);
      const yes = order.slice(0, end + 1).filter((w) => !decisions.has(w));
      fs.appendFileSync(DECISIONS, yes.map((w) => `${w} | y\n`).join(''));
      console.log(`${yes.length} accepted`);
      return;
    }
    const rows: Correction[] = [];
    let problems = 0;
    for (const [w, d] of decisions) {
      if (!d.yes) continue;
      const e = byWord.get(w);
      if (!e) { console.log(`${w}: not in the book`); problems++; continue; }
      const c = toCorrection(e, { ...(found.get(w)?.[0] ?? {}), ...d.own, word: w });
      const problem = c && validateCorrection(c);
      if (problem) { console.log(`${w}: ${problem}`); problems++; } else if (c) rows.push(c);
    }
    if (problems) { console.log(`${problems} problems; nothing written`); process.exitCode = 1; return; }
    fs.writeFileSync(CORRECTIONS_FILE, addCorrections(loadCorrections(), rows).map((c) => JSON.stringify(c)).join('\n') + '\n');
    pinChecksum('data/sources/corrections.jsonl');
    console.log(`${rows.length} corrections written; build the data (npm run build:data) and run test:corrections and test:book-text`);
    return;
  }
  await read(entries, requests, args.includes('--check'));
}
main().catch((e) => { console.error(e); process.exit(1); });
