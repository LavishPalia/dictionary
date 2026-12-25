// Shared Gemini transport for the offline generators (gloss, related words, example sentences).
// Never called at build or runtime. Handles model fallback on daily quota and backoff on transient errors.
import http from 'http';
import https from 'https';

/** Models tried in order; on a daily-quota 429 the next one is used. Override with GEMINI_MODEL. */
export const GEMINI_MODELS = (process.env.GEMINI_MODEL || [
  'gemini-3.8-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash-lite',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
].join(',')).split(',').map((m) => m.trim());
export const THINKING_LEVEL = process.env.GEMINI_THINKING_LEVEL || ''; // '' = model default

export class DailyQuotaError extends Error {}

let modelIndex = 0;
/** The model the next request will use, or undefined once every model is out of daily quota. */
export function currentModel(): string | undefined {
  return GEMINI_MODELS[modelIndex];
}

export interface GeminiJsonRequest {
  system: string;
  contents: unknown[];
  schema: object;
}

export type GeminiReply<T> =
  | { kind: 'ok'; items: T[]; usage?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number } }
  /** Out of this model's requests for today. */
  | { kind: 'quota'; detail: string }
  /** Worth another try later: too many requests this minute, an overloaded server, a dropped connection. */
  | { kind: 'busy'; detail: string };

interface HttpAnswer { status: number; body: any }

/**
 * One POST that waits as long as a slow model needs. Node's fetch gives up when no answer has begun after five minutes;
 * a big batch can take longer than that, and a request given up is spent all the same.
 */
export function post(url: string, headers: Record<string, string>, body: string, patienceMs = 15 * 60_000): Promise<HttpAnswer> {
  return new Promise((resolve, reject) => {
    const req = (url.startsWith('https:') ? https : http).request(url, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('error', reject);
      res.on('end', () => {
        let parsed: unknown = {};
        try { parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { /* an error page, not JSON */ }
        resolve({ status: res.statusCode ?? 0, body: parsed });
      });
    });
    req.setTimeout(patienceMs, () => req.destroy(new Error(`no answer in ${patienceMs / 1000}s`)));
    req.on('socket', (s) => s.setKeepAlive(true, 30_000)); // a router forgets a connection that is silent for minutes
    req.on('error', reject);
    req.end(body);
  });
}
/** What sends the requests; the tests put their own here. */
export const wire = { post };

/** The limits a 429 names, such as " (GenerateRequestsPerDayPerProjectPerModel-FreeTier: 20)". */
function limits(body: { error?: { details?: Array<{ violations?: Array<{ quotaId?: string; quotaValue?: string }> }> } }): string {
  const hit = body.error?.details?.flatMap((d) => d.violations ?? []).map((v) => `${v.quotaId}: ${v.quotaValue}`) ?? [];
  return hit.length ? ` (${hit.join(', ')})` : '';
}

/** One request to one model, without retrying. Anything a retry can't mend throws. */
export async function askGemini<T>(apiKey: string, model: string, req: GeminiJsonRequest): Promise<GeminiReply<T>> {
  let answer: HttpAnswer;
  try {
    answer = await wire.post(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { 'x-goog-api-key': apiKey }, JSON.stringify({
      systemInstruction: { parts: [{ text: req.system }] },
      contents: req.contents,
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: req.schema,
        ...(THINKING_LEVEL ? { thinkingConfig: { thinkingLevel: THINKING_LEVEL } } : {}),
      },
    }));
  } catch (err) {
    // Network drops (ECONNRESET, DNS) are transient, like a 5xx.
    return { kind: 'busy', detail: `network error (${(err as Error).message})` };
  }
  const { status, body } = answer;
  if (status === 429 && /PerDay/.test(JSON.stringify(body))) return { kind: 'quota', detail: `daily quota exhausted${limits(body)}` };
  if (status === 429 || status >= 500) return { kind: 'busy', detail: `HTTP ${status}${limits(body)}` };
  if (status < 200 || status > 299) throw new Error(`Gemini HTTP ${status}: ${JSON.stringify(body).slice(0, 300)}`);
  const parts = body.candidates?.[0]?.content?.parts ?? [];
  const text = parts.filter((p: { thought?: boolean }) => !p.thought).map((p: { text?: string }) => p.text ?? '').join('');
  if (!text) throw new Error(`Empty Gemini response: ${JSON.stringify(body).slice(0, 300)}`);
  return { kind: 'ok', items: JSON.parse(text) as T[], usage: body.usageMetadata };
}

/** Asks the first model with quota left, backing off while it is busy and moving on when its day's quota is gone. */
export async function callGeminiJson<T>(apiKey: string, req: GeminiJsonRequest): Promise<{ model: string; items: T[] }> {
  const backoffMs = Number(process.env.GEMINI_BACKOFF_MS || 2000); // tests shrink this
  for (let attempt = 0; ; attempt++) {
    const model = GEMINI_MODELS[modelIndex];
    if (!model) throw new DailyQuotaError('All configured Gemini models are out of daily quota');
    const reply = await askGemini<T>(apiKey, model, req);
    if (reply.kind === 'ok') return { model, items: reply.items };
    if (reply.kind === 'quota') {
      process.stderr.write(`[gemini] ${model}: ${reply.detail}, switching model\n`);
      modelIndex++;
      continue;
    }
    if (attempt >= 6) throw new Error(`Gemini ${reply.detail} after retries`);
    process.stderr.write(`[gemini] ${model}: ${reply.detail}, backing off ${(backoffMs * 2 ** attempt) / 1000}s\n`);
    await new Promise((r) => setTimeout(r, backoffMs * 2 ** attempt));
  }
}
