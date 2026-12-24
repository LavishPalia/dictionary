// The first-visit rule (src/lib/first-visit.ts), its head script (src/lib/first-visit-pre-paint.ts) and which one offer
// card shows (src/lib/offers.ts).
// The browser side (a newcomer's first look, the dock and its cards) is test-first-visit-browser.mjs.
// Usage: npx tsx scripts/test-offers.ts
import { FIRST_SESSION, inFirstSession, isFirstVisit, READER_KEYS } from '../src/lib/first-visit';
import { FIRST_VISIT_PRE_PAINT } from '../src/lib/first-visit-pre-paint';
import { INSTALL_AGAIN_AFTER, nextOffer, type OfferState } from '../src/lib/offers';
import { localDate } from '../src/lib/review';
import { FIRST_WORD_DAY, WORDS_OF_THE_DAY, wordOfDayIndex } from '../src/lib/word-of-day';

let checks = 0, failures = 0;
function check(label: string, ok: boolean, detail?: unknown) {
  checks++;
  if (ok) console.log(`✓ ${label}`);
  else { failures++; console.error(`✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}

// ── First visit ──
const none = (_k: string) => null;
const has = (key: string, v: string) => (k: string) => (k === key ? v : null);
check('no Panna storage, no query: first visit', isFirstVisit(none, ''));
check('visited before: not first', !isFirstVisit(has('panna_visited', '1'), ''));
for (const k of READER_KEYS) check(`existing reader (${k}): not first`, !isFirstVisit(has(k, k === 'panna_saved_words' ? '[{"normalized":"a"}]' : '{}'), ''));
check('an empty saved list still counts as first', isFirstVisit(has('panna_saved_words', '[]'), ''));
for (const q of ['?share_text=hello', '?share_title=a', '?share_url=https%3A%2F%2Fx.in', '?voice=1', '?open=review', '?missing=%2Fpage%2F80'])
  check(`a launch (${q}): not first`, !isFirstVisit(none, q));
for (const q of ['?utm_source=instagram', '?fbclid=abc', '?gclid=1&utm_medium=cpc'])
  check(`a tracking query (${q}) is still a first visit`, isFirstVisit(none, q));
check('storage throws: not first', !isFirstVisit(() => { throw new Error('blocked'); }, ''));

// ── The first session: from the first visit, for a few hours ──
const at = 1_800_000_000_000;
check('first session: from the first visit on', inFirstSession(String(at), at) && inFirstSession(String(at), at + FIRST_SESSION - 1));
check('…for four hours', FIRST_SESSION === 4 * 60 * 60 * 1000 && !inFirstSession(String(at), at + FIRST_SESSION));
check('a visit marked before the time was kept is long over', !inFirstSession('1', at));
check('no mark, or not a time: no first session', !inFirstSession(null, at) && !inFirstSession('', at) && !inFirstSession('yes', at));
check('a clock set back does not hold the offers back until it catches up', !inFirstSession(String(at), at - 60_000));

// ── The head script: the same rule, on the front page and on a word's own address (run with a fake page) ──
interface Page { userAgent?: string; blocked?: boolean; now?: Date; answer?: () => Promise<unknown>; noFetch?: boolean }
interface FirstWordAsk { promise: Promise<unknown>; value?: unknown }
function prePaint(path: string, search: string, store: Record<string, string>, page: Page = {}) {
  const marks: string[] = [], asked: string[] = [];
  const window: { __pannaFirstWord?: FirstWordAsk } = {};
  const localStorage = { getItem: (k: string) => { if (page.blocked) throw new Error('blocked'); return store[k] ?? null; } };
  const document = { documentElement: { setAttribute: (n: string, v: string) => { if (v === '1') marks.push(n); } } };
  const now = page.now ?? new Date();
  class FakeDate extends Date { constructor() { super(now.getTime()); } }
  const fetch = page.noFetch ? undefined : (url: string) => { asked.push(url); return (page.answer ?? (() => new Promise(() => {})))(); };
  new Function('location', 'localStorage', 'document', 'navigator', 'URLSearchParams', 'window', 'fetch', 'Date', FIRST_VISIT_PRE_PAINT)(
    { pathname: path, search }, localStorage, document,
    { userAgent: page.userAgent ?? 'Mozilla/5.0 (Linux; Android 14) Chrome/150 Mobile Safari/537.36' }, URLSearchParams, window, fetch, FakeDate);
  return { visit: marks.includes('data-first-visit'), look: marks.includes('data-first-look'), asked, first: window.__pannaFirstWord };
}
const nothing = (r: ReturnType<typeof prePaint>) => !r.visit && !r.look && r.asked.length === 0 && r.first === undefined;
const front = prePaint('/', '', {});
check('head script: marks a first visit to /, and asks for the day\'s word', front.visit && !front.look && front.asked.length === 1, front);
const link = prePaint('/word/serene', '?utm_source=whatsapp', {});
check('head script: a word link is lit from the first paint, and stays where it is', link.look && !link.visit && link.asked.length === 0 && link.first === undefined, link);
check('head script: an empty saved list still marks', prePaint('/', '', { panna_saved_words: '[]' }).visit);
check('head script: no other address', ['/page/4', '/play', '/learn', '/wordless', '/word'].every((p) => nothing(prePaint(p, '', {}))));
check('head script: not with a launch query', ['?share_text=hello', '?voice=1', '?open=review'].every((q) => nothing(prePaint('/', q, {})) && nothing(prePaint('/word/a', q, {}))));
check('head script: a tracking query still marks', prePaint('/', '?utm_source=instagram&fbclid=abc', {}).visit);
for (const userAgent of ['Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', 'Mozilla/5.0 (compatible; bingbot/2.0)', 'Mozilla/5.0 (Linux; Android 11; moto g power (2022)) Chrome/120 Mobile Safari/537.36 Chrome-Lighthouse'])
  check(`head script: a crawler (${userAgent.slice(0, 40)}…) sees the pages as they are`, nothing(prePaint('/', '', {}, { userAgent })) && nothing(prePaint('/word/a', '', {}, { userAgent })));
check('head script: not for a visited or existing reader', ([{ panna_visited: '1' }, { panna_visited: String(at) }, { panna_settings: '{}' }] as Array<Record<string, string>>).every((s) => nothing(prePaint('/', '', s)) && nothing(prePaint('/word/a', '', s))));
check('head script: blocked storage, no mark and no throw', nothing(prePaint('/', '', {}, { blocked: true })));

// Which word it asks for: the one the server picks for the same local date, whatever the hour.
const days = [new Date(2026, 11, 24, 0, 1), new Date(2026, 11, 24, 23, 59), new Date(2027, 0, 1, 12), new Date(2027, 2, 28, 1, 30), new Date(2027, 2, 28, 23, 30),
  new Date(2027, 5, 30, 9), new Date(2027, 6, 1, 9), new Date(2028, 1, 29, 9), new Date(2026, 11, 23, 9), new Date(2020, 0, 1, 9), new Date(1970, 0, 2, 9)];
check('head script: asks for the word of the reader\'s own date', days.every((now) => prePaint('/', '', {}, { now }).asked[0] === `/api/first-word/${wordOfDayIndex(localDate(now.getTime()))}`),
  days.map((now) => [localDate(now.getTime()), prePaint('/', '', {}, { now }).asked[0], wordOfDayIndex(localDate(now.getTime()))]));
check('…the first word on the first day, and always one on the list', prePaint('/', '', {}, { now: new Date(`${FIRST_WORD_DAY}T12:00:00`) }).asked[0] === '/api/first-word/0'
  && days.every((now) => Number(prePaint('/', '', {}, { now }).asked[0].slice('/api/first-word/'.length)) < WORDS_OF_THE_DAY.length));

// What it leaves for the app: a promise, and the answer once it is there.
const word = { word: 'yule', pageNumber: 2, pages: [] };
const answers: Array<[string, Page, unknown]> = [
  ['the word', { answer: () => Promise.resolve({ ok: true, json: () => Promise.resolve(word) }) }, word],
  ['null for a 404', { answer: () => Promise.resolve({ ok: false, json: () => Promise.reject(new Error('html')) }) }, null],
  ['null offline', { answer: () => Promise.reject(new TypeError('Failed to fetch')) }, null],
  ['null for an answer that is not JSON', { answer: () => Promise.resolve({ ok: true, json: () => Promise.reject(new SyntaxError('<')) }) }, null],
];
async function firstWordAnswers() {
  for (const [label, page, expected] of answers) {
    const { first } = prePaint('/', '', {}, page);
    const before = first?.value;
    check(`head script: hands on ${label}`, (await first?.promise) === expected && before === undefined && first?.value === expected, first);
  }
  const old = prePaint('/', '', {}, { noFetch: true });
  check('head script: a browser without fetch still gets the book', old.visit && old.first === undefined, old);
}

// ── Which offer ──
const base: OfferState = { firstSession: false, lookups: 0, plate: false, bookplateDone: false, install: { possible: true, times: 0, lastAt: null }, now: 1e12 };
check('nothing before a lookup', nextOffer(base) === null);
check('bookplate after the first lookup', nextOffer({ ...base, lookups: 1 }) === 'bookplate');
check('no bookplate once written or answered', nextOffer({ ...base, lookups: 1, plate: true }) === null && nextOffer({ ...base, lookups: 1, bookplateDone: true }) === null);
check('install waits for the bookplate answer', nextOffer({ ...base, lookups: 2 }) === 'bookplate');
check('install after the second lookup', nextOffer({ ...base, lookups: 2, bookplateDone: true }) === 'install');
check('a written plate also lets install through', nextOffer({ ...base, lookups: 2, plate: true }) === 'install');
check('not after one lookup', nextOffer({ ...base, lookups: 1, bookplateDone: true }) === null);
check('not when install is impossible', nextOffer({ ...base, lookups: 2, bookplateDone: true, install: { possible: false, times: 0, lastAt: null } }) === null);
const once = { possible: true, times: 1, lastAt: base.now - INSTALL_AGAIN_AFTER + 1 };
check('dismissed once: not again within 7 days', nextOffer({ ...base, lookups: 2, bookplateDone: true, install: once }) === null);
check('dismissed once: again after 7 days', nextOffer({ ...base, lookups: 2, bookplateDone: true, install: { ...once, lastAt: base.now - INSTALL_AGAIN_AFTER } }) === 'install');
check('twice: never', nextOffer({ ...base, lookups: 9, bookplateDone: true, install: { possible: true, times: 2, lastAt: 0 } }) === null);
// The first session: nothing is offered until the third lookup, then the same order.
const first = { ...base, firstSession: true };
check('first session: nothing after one lookup or two', [0, 1, 2].every((lookups) => nextOffer({ ...first, lookups }) === null && nextOffer({ ...first, lookups, bookplateDone: true }) === null));
check('first session: the bookplate after the third', nextOffer({ ...first, lookups: 3 }) === 'bookplate');
check('first session: install after the third, once the bookplate has its answer', nextOffer({ ...first, lookups: 3, bookplateDone: true }) === 'install');

firstWordAnswers().then(() => {
  console.log(`\n${checks - failures}/${checks} checks passed`);
  if (failures) process.exit(1);
});
