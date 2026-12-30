// Proofreads the built book with Gemini. Offline and resumable; the build never runs it, and it changes nothing by itself:
// it lists suggestions, a person decides on each, and what they accept goes into data/sources/corrections.jsonl.
//
//   npm run data:proofread                      read every entry that none of these models has read yet
//     --reads 2                                 have each entry read by two different models
//     --words a,b | --file words.txt            read only these (new words, say)
//     --models a,b --size 200 --max-requests n
//   npm run data:proofread -- --second          show each suggestion, as the entry would read with it, to another model
//   npm run data:proofread -- --check           only measure: how many of 65 known mistakes does each model find?
//   npm run data:proofread -- --status          what has been read, and what share of the planted mistakes was found
//   npm run data:proofread -- --list [from to]  the suggestions waiting for a decision, only what they change; those that
//                                               the second reader agreed with are left out (--agreed lists only them)
//   npm run data:proofread -- --accept <word>   say yes to every listed one up to this word that has no decision yet
//   npm run data:proofread -- --accept-agreed   say yes to every one that the second reader agreed with
//   npm run data:proofread -- --apply           write the accepted ones (decisions.txt) to corrections.jsonl
//
// Each request also carries a few known mistakes (scripts/fixtures/known-mistakes.jsonl), so every run shows how much its
// readers miss. The work is kept in scratch/proofread/ (git-ignored): readings.jsonl, second.jsonl, and decisions.txt with
// one line per word: "word | y", "word | n", or a value of your own, "word | meaning | …" (also pos, definition,
// example_en, example_hi).
import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import { CORRECTIONS_FILE, loadCorrections, validateCorrection, type Correction } from './lib/corrections';
import { askGemini } from './lib/gemini';
import { loadApiKey } from './lib/gloss';
import { pinChecksum } from './lib/lexicon';
import { PROOF_SCHEMA, PROOF_SYSTEM, addCorrections, corrected, nextBatch, proofLine, readAnswers, readDecisions, suggestionLine, toCorrection, type Answer, type Finding, type ProofEntry, type Reading } from './lib/proofread';

const args = process.argv.slice(2);
const value = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const MODELS = (value('--models') ?? process.env.GEMINI_MODEL ?? 'gemini-helium,gemini-4-hydrogen').split(',').map((m) => m.trim());
const SIZE = Number(value('--size') ?? 200), READS = Number(value('--reads') ?? 1), MAX_REQUESTS = Number(value('--max-requests') ?? Infinity);
const PLANTED = 6; // known mistakes in each request
const DB = path.join('data', 'dictionary.db');
const DIR = path.join(process.cwd(), 'scratch', 'proofread');
const READINGS = path.join(DIR, 'readings.jsonl'), SECOND = path.join(DIR, 'second.jsonl'), DECISIONS = path.join(DIR, 'decisions.txt');

interface Request { at: string; model: string; read: string[]; findings: Finding[]; planted: string[]; caught: string[] }
type Suggestion = Finding & { model: string; at: string };
const lines = (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => l.trim()) : []);
const requestsIn = (file: string) => lines(file).map((l) => JSON.parse(l) as Request);
/** Adds lines to a file of the work; a file edited by hand may lack its last line break. */
const keep = (file: string, text: string) => {
  fs.mkdirSync(DIR, { recursive: true });
  const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  fs.appendFileSync(file, before && !before.endsWith('\n') ? `\n${text}` : text);
};
const known = lines(path.join('scripts', 'fixtures', 'known-mistakes.jsonl')).map((l) => JSON.parse(l) as ProofEntry);

function loadBook(): ProofEntry[] {
  const db = new Database(DB, { readonly: true, fileMustExist: true });
  const rows = db.prepare(`SELECT e.normalized, e.headword, e.pos, e.definition_en, e.meaning_hi, x.en, x.hi, e.freq_rank
    FROM entries e LEFT JOIN examples x ON x.entry_id = e.id ORDER BY e.normalized`).all() as ProofEntry[];
  db.close();
  return rows;
}

let sent = 0, turn = 0;
/** One request about these entries, with a few known mistakes among them; null when the model has no more to give. */
async function ask(apiKey: string, model: string, real: ProofEntry[], file: string | null): Promise<Request | null> {
  const inBatch = new Set(real.map((e) => e.normalized));
  const plant = real.length ? Array.from({ length: known.length }, (_, i) => known[(turn * PLANTED + i) % known.length]).filter((e) => !inBatch.has(e.normalized)).slice(0, PLANTED) : known;
  turn++;
  // Spread the known mistakes evenly among the others.
  const batch: ProofEntry[] = [];
  const gap = Math.max(1, Math.floor(real.length / (plant.length + 1)));
  real.forEach((e, i) => { batch.push(e); if ((i + 1) % gap === 0 && (i + 1) / gap <= plant.length) batch.push(plant[(i + 1) / gap - 1]); });
  for (const p of plant) if (!batch.includes(p)) batch.push(p);
  const text = batch.map((e, i) => proofLine(e, i + 1)).join('\n');
  for (let busy = 1, blank = 0; sent < MAX_REQUESTS; busy++) {
    sent++;
    const started = Date.now();
    let reply;
    try {
      reply = await askGemini<Answer>(apiKey, model, { system: PROOF_SYSTEM, contents: [{ role: 'user', parts: [{ text }] }], schema: PROOF_SCHEMA });
    } catch (error) {
      const detail = (error as Error).message.slice(0, 200);
      if (/^Gemini HTTP 4/.test(detail)) { console.log(`${model}: stopping, ${detail}`); return null; } // a wrong key or model name stays wrong
      reply = { kind: 'busy' as const, detail }; // an empty or cut-off answer
    }
    if (reply.kind === 'ok') {
      const { read, unread, findings } = readAnswers(batch, reply.items);
      if (!read.length) {
        console.log(`${model}: an answer about none of the entries${++blank > 1 ? ' again; stopping' : ''}`);
        if (blank > 1) return null;
        continue;
      }
      const planted = new Set(plant.map((e) => e.normalized));
      const request: Request = { at: new Date().toISOString(), model, read: read.filter((w) => !planted.has(w)), findings: findings.filter((f) => !planted.has(f.word)),
        planted: read.filter((w) => planted.has(w)), caught: findings.filter((f) => planted.has(f.word)).map((f) => f.word) };
      if (file) keep(file, JSON.stringify(request) + '\n');
      console.log(`${model}: read ${request.read.length} in ${Math.round((Date.now() - started) / 1000)}s, ${request.findings.length} suggestions, planted ${request.caught.length}/${request.planted.length}`
        + `${unread.length ? `, ${unread.length} not answered` : ''}${real.length ? '' : `; missed ${request.planted.filter((w) => !request.caught.includes(w)).join(' ')}`}`);
      return request;
    }
    if (reply.kind === 'quota' || busy > 12) { console.log(`${model}: stopping, ${reply.detail}`); return null; }
    const wait = Math.min(600, 60 * busy);
    console.log(`${model}: ${reply.detail}; next try in ${wait}s`);
    await new Promise((r) => setTimeout(r, wait * 1000));
  }
  return null;
}

/** Every reader takes the next entries until nothing is left, or it is out of requests. */
async function readAll(entries: ProofEntry[], requests: Request[], written: Map<string, string>): Promise<void> {
  const apiKey = loadApiKey(), held = new Set<string>(), readings = new Map<string, Reading[]>();
  const note = (r: Request) => {
    const found = new Set(r.findings.map((f) => f.word));
    // A text that was corrected since is a new text.
    for (const w of r.read) if ((written.get(w) ?? '') < r.at) readings.set(w, [...(readings.get(w) ?? []), { model: r.model, findings: found.has(w) ? 1 : 0 }]);
  };
  requests.forEach(note);
  await Promise.all(MODELS.map(async (model) => {
    for (;;) {
      const batch = nextBatch(entries, readings, MODELS, model, SIZE, READS, held);
      if (!batch.length) { console.log(`${model}: nothing left to read`); return; }
      batch.forEach((e) => held.add(e.normalized));
      const request = await ask(apiKey, model, batch, READINGS);
      batch.forEach((e) => held.delete(e.normalized));
      if (!request) return;
      note(request);
      console.log(`  ${entries.filter((e) => (readings.get(e.normalized) ?? []).filter((r) => MODELS.includes(r.model)).length < READS).length} entries left`);
    }
  }));
}

/** The latest suggestions for each word; where two readers disagree both are kept, the last reader's first. */
function suggestions(requests: Request[], done: Map<string, string>): Map<string, Suggestion[]> {
  const byWord = new Map<string, Suggestion[]>();
  for (const r of requests) for (const f of r.findings) if ((done.get(f.word) ?? '') < r.at) byWord.set(f.word, [{ ...f, model: r.model, at: r.at }, ...(byWord.get(f.word) ?? [])]);
  return byWord;
}

async function main(): Promise<void> {
  if (args.includes('--check')) { const apiKey = loadApiKey(); for (const model of MODELS) await ask(apiKey, model, [], null); return; }

  const book = loadBook(), byWord = new Map(book.map((e) => [e.normalized, e]));
  const requests = requestsIn(READINGS), { open, done, written } = readDecisions(lines(DECISIONS));
  const found = suggestions(requests, done), waiting = [...found.keys()].filter((w) => !open.has(w) && byWord.has(w));
  // What another model said of the entry as it would read with the suggestion.
  const seconds = new Map<string, { model: string; finding?: Finding }>();
  for (const r of requestsIn(SECOND)) for (const w of r.read) if (found.has(w) && found.get(w)![0].at < r.at) seconds.set(w, { model: r.model, finding: r.findings.find((f) => f.word === w) });
  const agreed = (w: string) => seconds.has(w) && !seconds.get(w)!.finding;
  const correction = (w: string, f: Finding) => { const c = toCorrection(byWord.get(w)!, f); return { c, problem: c && validateCorrection(c) }; };

  if (args.includes('--status')) {
    const read = new Set(requests.filter((r) => MODELS.includes(r.model)).flatMap((r) => r.read.filter((w) => (written.get(w) ?? '') < r.at)));
    console.log(`${read.size} of ${book.length} entries read by ${MODELS.join(' or ')}; ${waiting.length} suggestions waiting, ${waiting.filter(agreed).length} of them agreed by a second reader; ${open.size} decided, ${done.size} dealt with earlier`);
    for (const m of new Set(requests.map((r) => r.model))) {
      const mine = requests.filter((r) => r.model === m), sum = (f: (r: Request) => number) => mine.reduce((t, r) => t + f(r), 0);
      console.log(`  ${m}: ${mine.length} requests, ${sum((r) => r.read.length)} read, ${sum((r) => r.findings.length)} suggestions, planted mistakes found ${sum((r) => r.caught.length)} of ${sum((r) => r.planted.length)}`);
    }
    return;
  }

  if (args.includes('--list')) {
    const shown = waiting.filter((w) => agreed(w) === args.includes('--agreed'));
    const i = args.indexOf('--list'), [from, to] = [Number(args[i + 1]) || 0, Number(args[i + 2]) || shown.length];
    console.log(`${waiting.length} waiting, ${waiting.filter(agreed).length} of them agreed by a second reader; ${shown.length} listed`);
    for (const w of shown.slice(from, to)) {
      const e = byWord.get(w)!, second = seconds.get(w)?.finding;
      for (const f of found.get(w)!) { const { problem } = correction(w, f); console.log(suggestionLine(e, f) + (problem ? ` !! ${problem}` : '')); }
      const { c } = correction(w, found.get(w)![0]);
      if (second && c) console.log(`   but the second reader: ${suggestionLine(corrected(e, c), second)}`);
    }
    return;
  }

  const last = value('--accept');
  if (last || args.includes('--accept-agreed')) {
    const order = [...found.keys()], end = last ? order.indexOf(last) : -1;
    if (last && end < 0) throw new Error(`no suggestion for ${last}`);
    const yes = last ? order.slice(0, end + 1).filter((w) => !open.has(w)) : waiting.filter(agreed);
    keep(DECISIONS, yes.map((w) => `${w} | y\n`).join(''));
    console.log(`${yes.length} accepted`);
    return;
  }

  if (args.includes('--apply')) {
    const rows: Correction[] = [];
    let problems = 0;
    for (const [w, d] of open) {
      if (!d.yes) continue;
      if (!byWord.has(w)) { console.log(`${w}: not in the book`); problems++; continue; }
      const { c, problem } = correction(w, { ...(found.get(w)?.[0] ?? {}), ...d.own, word: w });
      if (problem) { console.log(`${w}: ${problem}`); problems++; } else if (c) rows.push(c);
    }
    if (problems) { console.log(`${problems} problems; nothing written`); process.exitCode = 1; return; }
    fs.writeFileSync(CORRECTIONS_FILE, addCorrections(loadCorrections(), rows).map((c) => JSON.stringify(c)).join('\n') + '\n');
    pinChecksum('data/sources/corrections.jsonl');
    keep(DECISIONS, `# applied ${new Date().toISOString()}\n`);
    console.log(`${rows.length} corrections written; build the data (npm run build:data) and run test:corrections and test:book-text`);
    return;
  }

  if (fs.statSync(CORRECTIONS_FILE).mtimeMs > fs.statSync(DB).mtimeMs) throw new Error('corrections.jsonl is newer than the book: run npm run build:data first');

  if (args.includes('--second')) {
    const apiKey = loadApiKey();
    await Promise.all(MODELS.map(async (model) => {
      const mine = waiting.filter((w) => !seconds.has(w) && MODELS.find((m) => m !== found.get(w)![0].model) === model)
        .flatMap((w) => { const { c, problem } = correction(w, found.get(w)![0]); return c && !problem ? [corrected(byWord.get(w)!, c)] : []; });
      for (let i = 0; i < mine.length; i += SIZE) if (!(await ask(apiKey, model, mine.slice(i, i + SIZE), SECOND))) return;
    }));
    return;
  }

  const only = value('--words')?.split(',') ?? (value('--file') ? lines(value('--file')!).map((l) => l.trim().toLowerCase()) : null);
  const wanted = only && new Set(only);
  await readAll(wanted ? book.filter((e) => wanted.has(e.normalized)) : book, requests, written);
}
main().catch((e) => { console.error(e); process.exit(1); });
