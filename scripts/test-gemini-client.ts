// Checks the shared Gemini client (scripts/lib/gemini.ts) against stubbed answers and a small local server; no network.
// Usage: npx tsx scripts/test-gemini-client.ts
process.env.GEMINI_BACKOFF_MS = '1'; // keep retry waits instant
import http from 'http';
import type { AddressInfo } from 'net';
import { askGemini, callGeminiJson, currentModel, DailyQuotaError, GEMINI_MODELS, post, wire } from './lib/gemini';

let failures = 0;
function check(label: string, ok: boolean, detail?: unknown) {
  if (ok) console.log(`✓ ${label}`);
  else { failures++; console.error(`✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}

type Stub = { status: number; body: unknown } | { throws: string };
const calls: Array<{ url: string; body: any }> = [];
let queue: Stub[] = [];
wire.post = async (url, _headers, body) => {
  calls.push({ url, body: JSON.parse(body) });
  const s = queue.shift() ?? { status: 500, body: {} };
  if ('throws' in s) throw new Error(s.throws);
  return s;
};

const okBody = (items: unknown[]) => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(items) }] } }] });
const perDay = { error: { details: [{ violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel' }] }] } };
const req = { system: 'SYS', contents: [{ role: 'user', parts: [{ text: 'hi' }] }], schema: { type: 'ARRAY' } };
const usedModel = (i: number) => calls[i].url.split('/models/')[1].split(':')[0];

async function main() {
  check('has several models configured', GEMINI_MODELS.length >= 2);
  check('currentModel starts at the first model', currentModel() === GEMINI_MODELS[0]);

  // Request shape, and a 503 that is retried then succeeds.
  queue = [{ status: 503, body: {} }, { status: 200, body: okBody([{ a: 1 }]) }];
  let r = await callGeminiJson<{ a: number }>('KEY', req);
  check('503 is retried then succeeds', calls.length === 2 && r.items[0].a === 1);
  check('retry stays on the same model', usedModel(0) === GEMINI_MODELS[0] && usedModel(1) === GEMINI_MODELS[0] && r.model === GEMINI_MODELS[0]);
  const b = calls[1].body;
  check('body carries systemInstruction', b.systemInstruction?.parts?.[0]?.text === 'SYS');
  check('body carries contents', JSON.stringify(b.contents) === JSON.stringify(req.contents));
  check('body carries generationConfig.responseSchema', JSON.stringify(b.generationConfig?.responseSchema) === JSON.stringify(req.schema));
  check('body asks for JSON', b.generationConfig?.responseMimeType === 'application/json');

  // A dropped connection (the request throws) is retried like a 5xx.
  const before = calls.length;
  queue = [{ throws: 'socket hang up' }, { status: 200, body: okBody([{ a: 2 }]) }];
  const rn = await callGeminiJson<{ a: number }>('KEY', req);
  check('network error is retried then succeeds', calls.length - before === 2 && rn.items[0].a === 2);

  // The real thing, against a local server: Hindi both ways, an answer that takes its time, one that never comes.
  const server = http.createServer((q, res) => {
    let text = '';
    q.setEncoding('utf8').on('data', (c) => { text += c; }).on('end', () => {
      if (q.url === '/never') return;
      setTimeout(() => { res.statusCode = q.url === '/page' ? 503 : 200; res.end(q.url === '/page' ? '<html>busy</html>' : JSON.stringify({ got: JSON.parse(text).word, key: q.headers['x-goog-api-key'] })); }, 150);
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const slow = await post(`${at}/slow`, { 'x-goog-api-key': 'KEY' }, JSON.stringify({ word: 'शब्द' }), 5000);
  check('a slow answer arrives whole', slow.status === 200 && slow.body.got === 'शब्द' && slow.body.key === 'KEY', slow);
  const page = await post(`${at}/page`, {}, '{}', 5000);
  check('an answer that is not JSON keeps its status', page.status === 503 && JSON.stringify(page.body) === '{}', page);
  const never = await post(`${at}/never`, {}, '{}', 100).then(() => 'answered', (e: Error) => e.message);
  check('an answer that never comes ends with the patience', never === 'no answer in 0.1s', never);
  server.closeAllConnections();
  server.close();

  // Per-day 429 on model 1 moves to model 2, and it sticks for the next call.
  calls.length = 0;
  queue = [{ status: 429, body: perDay }, { status: 200, body: okBody([]) }];
  r = await callGeminiJson('KEY', req);
  check('per-day 429 switches to the next model', usedModel(0) === GEMINI_MODELS[0] && usedModel(1) === GEMINI_MODELS[1] && r.model === GEMINI_MODELS[1]);
  check('currentModel reports the new model', currentModel() === GEMINI_MODELS[1]);
  calls.length = 0;
  queue = [{ status: 200, body: okBody([]) }];
  r = await callGeminiJson('KEY', req);
  check('the next call starts on model 2', usedModel(0) === GEMINI_MODELS[1]);

  // A non-daily 429 backs off and retries on the same model.
  calls.length = 0;
  queue = [{ status: 429, body: { error: 'rate' } }, { status: 200, body: okBody([]) }];
  r = await callGeminiJson('KEY', req);
  check('other 429 is retried on the same model', calls.length === 2 && r.model === GEMINI_MODELS[1]);

  // A single request is left to its caller to pace: no retry, no other model.
  calls.length = 0;
  queue = [{ status: 503, body: {} }, { status: 429, body: perDay }, { throws: 'socket hang up' }, { status: 200, body: okBody([{ a: 3 }]) }];
  const once = async () => (await askGemini<{ a: number }>('KEY', 'gemini-x', req));
  const kinds = [await once(), await once(), await once(), await once()];
  check('one request says busy, out of quota or ok, once each', kinds.map((k) => k.kind).join() === 'busy,quota,busy,ok' && calls.length === 4, kinds);
  check('and goes to the model it was given', [0, 1, 2, 3].every((i) => usedModel(i) === 'gemini-x'));

  // Every model out of daily quota.
  queue = GEMINI_MODELS.map(() => ({ status: 429, body: perDay }));
  let err: unknown;
  try { await callGeminiJson('KEY', req); } catch (e) { err = e; }
  check('all models out of quota throws DailyQuotaError', err instanceof DailyQuotaError, String(err));
  check('currentModel is undefined when exhausted', currentModel() === undefined);

  if (failures) { console.error(`\n${failures} check(s) failed`); process.exit(1); }
  console.log('\nAll Gemini client checks passed');
}
main().catch((e) => { console.error(e); process.exit(1); });
