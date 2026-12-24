// Usage counts in the browser, against a fake PostHog: every request to /relay is answered here (Edge's Fetch domain)
// and its payload decoded and kept, so nothing reaches the real project. Checks that nothing loads without the switch,
// that page views are one per screen and none per page turn, the events and the profile, that no payload ever holds a
// word, a search or a page number, the Usage counts switch (and Do Not Track), the service worker, the CSP, and axe.
// Usage: node scripts/test-analytics-browser.mjs   (needs the app running on localhost:3000, built off Vercel)
import { spawn, spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import Database from 'better-sqlite3';

const CAMEL_PAGE = new Database('data/dictionary.db', { readonly: true })
  .prepare("SELECT page_number FROM entries WHERE normalized = 'camel'").get().page_number;
const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = process.env.PANNA_BASE || 'http://localhost:3000';
const USER_DATA = path.join(process.cwd(), 'scratch', `panna-analytics-edge-${process.pid}-${Date.now()}`);
const AXE = fs.readFileSync(path.join(process.cwd(), 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
// The CSP as it stood before usage counts (next.config.mjs): /relay is same-origin, so nothing in it changes.
const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
const DESKTOP = { width: 1440, height: 900, mobile: false };
const PHONE = { width: 390, height: 844, mobile: true };

let checks = 0;
let failures = 0;
function check(label, ok, detail) {
  checks++;
  if (ok) console.log(`✓ ${label}`);
  else { failures++; console.error(`✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 600)}` : ''}`); }
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** A request body as PostHog sent it: gzip, base64 form data, or plain JSON. */
function decodeBody(request) {
  let buf = request.postDataEntries?.length
    ? Buffer.concat(request.postDataEntries.map((e) => Buffer.from(e.bytes ?? '', 'base64')))
    : Buffer.from(request.postData ?? '', 'utf8');
  if (buf[0] === 0x1f && buf[1] === 0x8b) buf = zlib.gunzipSync(buf);
  let text = buf.toString('utf8');
  if (text.startsWith('data=')) text = Buffer.from(decodeURIComponent(text.slice(5).split('&')[0]), 'base64').toString('utf8');
  return text;
}
/** The events in one body: a list, a { batch } or a single event. */
function eventsIn(text) {
  try {
    const parsed = JSON.parse(text);
    const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.batch) ? parsed.batch : parsed?.event ? [parsed] : [];
    return list;
  } catch {
    return [];
  }
}

async function main() {
  // Port 0: Edge picks a free port and writes it into its own profile, so this can only ever drive the Edge it started
  // (never one left running by an earlier run, whose storage would carry that run's state).
  const edge = spawn(EDGE_PATH, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${USER_DATA}`,
    '--disable-gpu', '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
  let socket;
  try {
    let endpoint;
    for (let i = 0; i < 60 && !endpoint; i++) {
      await sleep(250);
      try {
        const port = fs.readFileSync(path.join(USER_DATA, 'DevToolsActivePort'), 'utf8').split(/\s+/)[0];
        endpoint = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page')?.webSocketDebuggerUrl;
      } catch {}
    }
    if (!endpoint) throw new Error('Could not connect to Edge DevTools');
    socket = new WebSocket(endpoint);
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
    let nextId = 1;
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = nextId++;
      const onMessage = (event) => {
        const message = JSON.parse(event.data);
        if (message.id !== id) return;
        socket.removeEventListener('message', onMessage);
        message.error ? reject(new Error(message.error.message)) : resolve(message.result);
      };
      socket.addEventListener('message', onMessage);
      socket.send(JSON.stringify({ id, method, params }));
    });
    const evaluate = async (expression) =>
      (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.value;
    const key = async (keyName, code = keyName) => {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: keyName, code });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: keyName, code });
    };

    // ── The fake PostHog: every /relay request is kept and answered here ──
    const requests = []; // { url, method, body }
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.method !== 'Fetch.requestPaused') return;
      const { requestId, request } = message.params;
      let body = '';
      try { body = decodeBody(request); } catch (e) { body = `UNDECODABLE ${e.message}`; }
      requests.push({ url: request.url, method: request.method, body });
      send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }],
        body: Buffer.from('{"status":1}').toString('base64') }).catch(() => {});
    });
    await send('Fetch.enable', { patterns: [{ urlPattern: '*/relay*' }] });
    const events = () => requests.flatMap((r) => eventsIn(r.body));
    const named = (name, from = 0) => events().slice(from).filter((e) => e.event === name);
    // PostHog sends $pageview at once and batches everything else for about 3 s: settle() waits past one batch.
    const settle = () => sleep(4000);
    const waitFor = async (test, ms = 12000) => {
      for (let t = 0; t < ms; t += 200) { if (test()) return true; await sleep(200); }
      return test();
    };

    const open = async (url, size) => {
      await send('Emulation.setDeviceMetricsOverride', { width: size.width, height: size.height, deviceScaleFactor: 1, mobile: size.mobile });
      await send('Page.navigate', { url: `${BASE}${url}` });
      for (let i = 0; i < 60; i++) {
        await sleep(250);
        try {
          if (await evaluate(`(() => { const el = document.querySelector('#lookup-input'); return Boolean(el && Object.keys(el).some((k) => k.startsWith('__reactFiber$'))); })()`)) return true;
        } catch {}
      }
      return false;
    };
    const type = async (text) => {
      await evaluate(`(() => { const input = document.querySelector('#lookup-input'); input.focus(); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(input, ${JSON.stringify(text)}); input.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      for (let i = 0; i < 30; i++) {
        await sleep(150);
        if (await evaluate(`Boolean(document.querySelector('#lookup-panel[data-state="open"] [role="option"]'))`)) break;
      }
      await sleep(150);
    };
    const pickFirst = () => evaluate(`(() => { const o = document.querySelector('#lookup-panel[data-state="open"] [role="option"]'); if (!o) return false; o.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); o.click(); return true; })()`);
    const openMenu = async () => { await evaluate(`document.querySelector('#menu-btn').click(); true`); await sleep(500); };
    const closeMenu = async () => { await key('Escape'); await sleep(400); };
    const switchState = () => evaluate(`(() => { const s = document.querySelector('#usage-counts-switch'); return s && { checked: s.getAttribute('aria-checked'), disabled: s.disabled, sub: document.querySelector('#usage-counts-sub')?.textContent }; })()`);
    const axeMenu = () => evaluate(`(async () => {
      if (!window.axe) { const s = document.createElement('script'); s.textContent = ${JSON.stringify(AXE)}; document.head.appendChild(s); }
      const r = await axe.run(document.querySelector('#reading-menu'), { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } });
      return r.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(' ')).slice(0, 3) }));
    })()`);
    const setStorage = (pairs) => evaluate(`(() => { ${Object.entries(pairs).map(([k, v]) => v === null ? `localStorage.removeItem(${JSON.stringify(k)});` : `localStorage.setItem(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join(' ')} return true; })()`);

    await send('Page.enable');
    await send('Runtime.enable');

    // ── 1. A local build without the tests' switch loads nothing and sends nothing ──
    check('desktop: app hydrates', await open('/', DESKTOP));
    await setStorage({ panna_analytics_test: null, panna_tours: JSON.stringify({ welcomeDone: true, tipsOff: true }) });
    await open('/', DESKTOP);
    await sleep(6500);
    check('without the switch (a local build, no token), nothing is sent', requests.length === 0, requests.map((r) => r.url));
    check('…and PostHog never loads (no PostHog keys in storage)', await evaluate(`!Object.keys(localStorage).some((k) => k.startsWith('ph_'))`));

    // ── 2. Counting on, opened from the share sheet with one word ──
    await setStorage({ panna_analytics_test: '1', panna_saved_words: null });
    await open('/?share_text=camel&utm_source=whatsapp&utm_campaign=launch', DESKTOP);
    check('a share launch: the first page view arrives (PostHog loaded late, through /relay)', await waitFor(() => named('$pageview').length > 0), requests.map((r) => r.url));
    check('every request goes to the same-origin /relay', requests.every((r) => new URL(r.url).origin === BASE && new URL(r.url).pathname.startsWith('/relay/')), requests.map((r) => r.url));
    await waitFor(() => named('word_looked_up').length > 0 && named('$pageview').some((e) => e.properties?.screen === 'word'));
    const first = named('$pageview')[0];
    check('the first page view is Today, at "/"', first?.properties?.screen === 'today' && first?.properties?.$pathname === '/' && new URL(first?.properties?.$current_url).pathname === '/', first?.properties);
    check('every event carries env = test, display_mode, launched_from = share and surface = browser', events().filter((e) => !e.event.startsWith('$set') && e.event !== '$identify').every((e) => e.properties?.env === 'test' && e.properties?.display_mode === 'browser' && e.properties?.launched_from === 'share' && e.properties?.surface === 'browser'),
      events().map((e) => [e.event, e.properties?.env, e.properties?.display_mode, e.properties?.launched_from, e.properties?.surface]));
    const shareLookup = named('word_looked_up')[0];
    check('the shared word counts as a lookup via share, found', shareLookup?.properties?.via === 'share' && shareLookup?.properties?.found === true, shareLookup?.properties);
    check('the word card counts as a page view at /word/[word]', named('$pageview').some((e) => e.properties?.screen === 'word' && e.properties?.$pathname === '/word/[word]'));
    check('…opened from a share, so from: other', named('$pageview').find((e) => e.properties?.screen === 'word')?.properties?.from === 'other', named('$pageview').map((e) => e.properties?.from));
    // Campaign tags: read at the start, before the app strips the launch query, and sent under PostHog's own names.
    const counted = events().filter((e) => !e.event.startsWith('$set') && e.event !== '$identify');
    check('every event of a tagged open carries utm_source and utm_campaign, and no other utm', counted.every((e) => e.properties?.utm_source === 'whatsapp' && e.properties?.utm_campaign === 'launch' && !('utm_medium' in e.properties)),
      counted.map((e) => [e.event, e.properties?.utm_source, e.properties?.utm_campaign]));
    check('the person gets the first tags as $initial_utm_* (on the first event)', events()[0]?.$set_once?.$initial_utm_source === 'whatsapp' && events()[0]?.$set_once?.$initial_utm_campaign === 'launch', events()[0]?.$set_once);
    check('no address carries the shared text', counted.every((e) => !/share_text/.test(JSON.stringify(e))), counted.map((e) => e.properties?.$current_url));
    // page_ready: once for this page load, with the time since it started and the screen.
    await waitFor(() => named('page_ready').length > 0);
    const ready = named('page_ready');
    check('page_ready is sent once for the load, with whole milliseconds and the screen', ready.length === 1 && Number.isInteger(ready[0].properties?.ms) && ready[0].properties.ms > 0
      && ['today', 'book', 'word'].includes(ready[0].properties?.screen), ready.map((e) => e.properties));
    check('…and the connection type where the browser says it', ready[0]?.properties?.connection === undefined || /^(slow-2g|2g|3g|4g)$/.test(ready[0].properties.connection), ready[0]?.properties);
    check('nothing left before it was ready', named('left_before_ready').length === 0);
    // The profile: the nickname and the counts.
    await waitFor(() => events().some((e) => (e.$set ?? e.properties?.$set)?.nickname) && events().some((e) => 'saved_words' in ((e.$set ?? e.properties?.$set) ?? {})));
    const sets = events().map((e) => e.$set ?? e.properties?.$set).filter(Boolean);
    const nick = sets.find((s) => s.nickname)?.nickname;
    check('the profile gets a nickname like "Indigo Owl 3f2", also as its name', /^[A-Z][a-z]+ [A-Z][a-z]+ [0-9a-z]{3}$/.test(nick ?? '') && sets.some((s) => s.name === nick), sets);
    const distinct = events().find((e) => e.properties?.distinct_id)?.properties?.distinct_id ?? '';
    check('the nickname\'s tag is the device ID\'s last 3 characters', nick?.endsWith(distinct.replace(/[^0-9a-z]/gi, '').slice(-3).toLowerCase()), { nick, distinct });
    const opening = events()[0];
    // The first event is the first page view, or page_ready when the screen was ready before the launch's page view.
    check('the open\'s first event (a page view or page_ready) carries the nickname and the profile, so the person is named from it',
      ['$pageview', 'page_ready'].includes(opening?.event) && opening?.$set?.nickname === nick && 'saved_words' in (opening?.$set ?? {}), { event: opening?.event, $set: opening?.$set });
    check('…and no separate "Set person properties" event is spent on the open', named('$set').length === 0, named('$set').length);
    const profile = sets.find((s) => 'saved_words' in s);
    check('the reading profile is counts only', profile && profile.installed === false && profile.surface === 'browser' && profile.saved_words === 0 && typeof profile.mastered_words === 'number'
      && typeof profile.review_streak === 'number' && typeof profile.duel_games === 'number' && profile.bookplate === false, profile);
    check('PostHog keeps its state in localStorage, never a cookie', await evaluate(`Object.keys(localStorage).some((k) => k.startsWith('ph_')) && !document.cookie.includes('ph_')`));

    // ── 3. Search, Hindi search, saving; page turns send nothing ──
    await key('Escape'); await sleep(500);
    let mark = events().length;
    await type('camel'); await pickFirst();
    check('opening the search sends search_opened once', await waitFor(() => named('search_opened', mark).length === 1) && named('search_opened', mark).length === 1, named('search_opened', mark).length);
    check('a search lookup counts via search', await waitFor(() => named('word_looked_up', mark).some((e) => e.properties?.via === 'search' && e.properties?.found === true)), named('word_looked_up', mark).map((e) => e.properties));
    check('…and opening the book from Today counts the Book once', await waitFor(() => named('$pageview', mark).filter((e) => e.properties?.screen === 'book').length === 1), named('$pageview', mark).map((e) => e.properties?.screen));
    await settle();
    check('a picked result sends no search_result (word_looked_up has it)', named('search_result', mark).length === 0, named('search_result', mark).map((e) => e.properties));
    // A typed search left without a pick: one search_result, found or not, and never what was typed.
    mark = events().length;
    await type('zqxjv'); await sleep(600);
    await evaluate('document.querySelector("#lookup-input").blur(); true');
    check('a search with no entry, then left: search_result found: false, via: search', await waitFor(() => named('search_result', mark).length === 1)
      && named('search_result', mark)[0].properties?.found === false && named('search_result', mark)[0].properties?.via === 'search', named('search_result', mark).map((e) => e.properties));
    await evaluate('document.querySelector("#lookup-input").focus(); true');
    await type('camel'); await sleep(600);
    await evaluate('document.querySelector("#lookup-input").blur(); true');
    check('a search with entries, left without a pick: search_result found: true', await waitFor(() => named('search_result', mark).length === 2) && named('search_result', mark)[1].properties?.found === true, named('search_result', mark).map((e) => e.properties));
    check('…the search still open from the pick goes on; a new focus after leaving is one new search_opened', named('search_opened', mark).length === 1, named('search_opened', mark).length);
    check('…and no search event holds the text', !/zqxjv|camel/i.test(JSON.stringify([...named('search_result', mark), ...named('search_opened', mark)])));
    await type(''); await evaluate('document.querySelector("#lookup-input").blur(); true');
    await settle();
    mark = events().length;
    await type('ऊंट'); await pickFirst();
    check('a Hindi search lookup counts via hindi', await waitFor(() => named('word_looked_up', mark).some((e) => e.properties?.via === 'hindi')), named('word_looked_up', mark).map((e) => e.properties));
    await settle();
    mark = events().length;
    const before = await evaluate('location.pathname');
    await evaluate('document.activeElement?.blur(); true');
    for (let i = 0; i < 3; i++) { await key('ArrowRight'); await sleep(1600); }
    const after = await evaluate('location.pathname');
    await settle();
    check('desktop: three page turns happened', before !== after && /^\/page\/\d+$/.test(after), { before, after });
    check('desktop: page turns send no page view (or anything else)', events().length === mark, events().slice(mark).map((e) => e.event));

    mark = events().length;
    await open('/word/camel', DESKTOP);
    await waitFor(() => named('$pageview', mark).some((e) => e.properties?.screen === 'word'));
    check('a /word/ link opens the card with from: link', named('$pageview', mark).find((e) => e.properties?.screen === 'word')?.properties?.from === 'link', named('$pageview', mark).map((e) => e.properties));
    mark = events().length;
    await evaluate(`document.querySelector('#save-word-btn').click(); true`);
    check('saving a word sends word_saved, with nothing else in it', await waitFor(() => named('word_saved', mark).length === 1)
      && Object.keys(named('word_saved', mark)[0].properties).every((k) => k.startsWith('$') || k.startsWith('utm_') || ['env', 'display_mode', 'launched_from', 'surface', 'token', 'distinct_id'].includes(k)), named('word_saved', mark)[0]?.properties);
    await sleep(400);
    await evaluate(`document.querySelector('#save-word-btn').click(); true`);
    check('unsaving sends word_unsaved', await waitFor(() => named('word_unsaved', mark).length === 1));
    await settle();

    // ── 3a. A shared link: its visit's events carry the utm tags; Share counts word_shared, the method only ──
    mark = events().length;
    await open('/word/camel?utm_source=share&utm_medium=reader&utm_campaign=word', DESKTOP);
    const tagged = (e) => e.properties?.utm_source === 'share' && e.properties?.utm_medium === 'reader' && e.properties?.utm_campaign === 'word';
    check('a shared link\'s visit: its word page view carries the utm tags', await waitFor(() => named('$pageview', mark).some((e) => e.properties?.screen === 'word' && tagged(e))),
      named('$pageview', mark).map((e) => e.properties));
    await evaluate(`(() => { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { window.__copied = t; } } }); return true; })()`);
    await evaluate(`document.querySelector('#share-word-btn').click(); true`);
    const shared = await waitFor(() => named('word_shared', mark).length === 1) ? named('word_shared', mark)[0].properties : null;
    check('Share sends word_shared with method: copy and from: word', shared?.method === 'copy' && shared?.from === 'word', shared);
    check('…and nothing else of ours in it', shared && Object.keys(shared).every((k) => k.startsWith('$') || ['env', 'display_mode', 'launched_from', 'surface', 'token', 'distinct_id', 'method', 'from', 'utm_source', 'utm_medium', 'utm_campaign'].includes(k)), shared);
    await settle();

    // ── 3b. Leaving a screen sends $pageleave (scrubbed); Today's buttons and tour starts are counted ──
    mark = events().length;
    await setStorage({ panna_tours: JSON.stringify({ tipsOff: true }) }); // the welcome card shows on Today
    await open('/', DESKTOP);
    const leave = await waitFor(() => named('$pageleave', mark).length > 0) ? named('$pageleave', mark)[0] : null;
    check('leaving the word card sends $pageleave, at /word/[word]', leave?.properties?.$pathname === '/word/[word]' && new URL(leave?.properties?.$current_url).pathname === '/word/[word]', leave?.properties);
    await waitFor(() => named('$pageview', mark).some((e) => e.properties?.screen === 'today'));
    await settle();
    mark = events().length;
    await evaluate(`document.querySelector('#today-take-tour').click(); true`);
    check('Take the tour sends tour_started for the start tour', await waitFor(() => named('tour_started', mark).some((e) => e.properties?.tour === 'start')), named('tour_started', mark).map((e) => e.properties));
    check('…and today_card_clicked with card: tour', await waitFor(() => named('today_card_clicked', mark).some((e) => e.properties?.card === 'tour')), named('today_card_clicked', mark).map((e) => e.properties));
    await setStorage({ panna_tours: JSON.stringify({ welcomeDone: true, tipsOff: true }) });
    await open('/', DESKTOP);
    await settle();
    mark = events().length;
    await evaluate(`document.querySelector('#today-continue-btn').click(); true`);
    check('the desk book (Open book) on Today sends today_card_clicked with card: continue', await waitFor(() => named('today_card_clicked', mark).some((e) => e.properties?.card === 'continue')), named('today_card_clicked', mark).map((e) => e.properties));
    await settle();

    // ── 4. Phone: the book once, page turns nothing ──
    check('phone: app hydrates', await open(`/page/${CAMEL_PAGE}`, PHONE));
    await waitFor(() => named('$pageview').some((e) => e.properties?.screen === 'book' && e.properties?.$current_url && e.properties.$pathname === '/page/[n]'));
    await settle();
    mark = events().length;
    for (let i = 0; i < 2; i++) { await evaluate(`document.querySelector('[aria-label="Next page"]')?.click(); true`); await sleep(1200); }
    await settle();
    check('phone: two page turns happened', await evaluate(`location.pathname !== '/page/${CAMEL_PAGE}'`), await evaluate('location.pathname'));
    check('phone: page turns send nothing', events().length === mark, events().slice(mark).map((e) => e.event));

    // ── 4b. The other screens: Saved, Review (a finished round), the study guide, Play ──
    await open('/word/camel', PHONE);
    await waitFor(() => named('$pageview').filter((e) => e.properties?.screen === 'word').length >= 3);
    await evaluate(`document.querySelector('#save-word-btn').click(); true`);
    await sleep(400);
    await key('Escape'); await sleep(500);
    await settle();
    mark = events().length;
    await evaluate(`document.querySelector('#nav-saved-btn').click(); true`);
    check('Saved counts as one page view at /saved', await waitFor(() => named('$pageview', mark).some((e) => e.properties?.screen === 'saved' && e.properties?.$pathname === '/saved')), named('$pageview', mark).map((e) => e.properties?.screen));
    await sleep(600);
    await evaluate(`document.querySelector('#nav-review-btn').click(); true`);
    check('Review counts as one page view at /review', await waitFor(() => named('$pageview', mark).some((e) => e.properties?.screen === 'review' && e.properties?.$pathname === '/review')));
    for (let i = 0; i < 12; i++) {
      for (let j = 0; j < 30 && !(await evaluate(`Boolean(document.querySelector('.review-option:not([disabled]), #review-done'))`)); j++) await sleep(150);
      if (await evaluate(`Boolean(document.querySelector('#review-done'))`)) break;
      await evaluate(`document.querySelector('.review-option')?.click(); true`);
      await sleep(500);
      await evaluate(`document.querySelector('#review-next-btn')?.click(); true`);
      await sleep(500);
    }
    check('a finished Review round sends review_finished with cards and right answers only', await waitFor(() => named('review_finished', mark).length === 1)
      && Number.isInteger(named('review_finished', mark)[0].properties.cards) && Number.isInteger(named('review_finished', mark)[0].properties.right) && named('review_finished', mark)[0].properties.practice === false,
      named('review_finished', mark)[0]?.properties);
    const screens = named('$pageview', mark).map((e) => e.properties?.screen);
    check('each screen opened counts once', screens.filter((s) => s === 'saved').length === 1 && screens.filter((s) => s === 'review').length === 1, screens);
    await open('/learn', DESKTOP);
    check('the study guide opened at /learn counts once, at /learn', await waitFor(() => named('$pageview').filter((e) => e.properties?.screen === 'learn' && e.properties?.$pathname === '/learn').length === 1));
    await send('Page.navigate', { url: `${BASE}/play` });
    check('Play counts as a page view at /play', await waitFor(() => named('$pageview').some((e) => e.properties?.screen === 'play' && e.properties?.$pathname === '/play'), 20000));

    // ── The first duel: its start, how far it got and how it ended, and never a word, a letter or a square ──
    await settle();
    mark = events().length;
    await send('Page.navigate', { url: `${BASE}/play/game/first?seed=4897` }); // the deal its guide leads through
    const shows = async (expr, ms = 20000) => { for (let t = 0; t < ms; t += 150) { try { if (await evaluate(expr)) return true; } catch {} await sleep(150); } return false; };
    const says = (k) => shows(`document.querySelector('#duel-guide')?.dataset.k === '${k}' && !document.querySelector('.duel-game.busy')`);
    const turn = async (moves) => {
      for (const [letter, cell] of moves) {
        await evaluate(`[...document.querySelectorAll('.duel-slot .duel-tile')].find((x) => x.textContent === '${letter}').click(); true`);
        await evaluate(`document.querySelector('.duel-board [data-cell="${cell}"]').click(); true`);
        await shows(`Boolean(document.querySelector('.duel-board [data-cell="${cell}"] .duel-tile.pend'))`, 4000);
      }
      await evaluate(`document.querySelector('[data-act="submit"]').click(); true`);
    };
    await says('tile');
    await turn([['T', 7], ['A', 8], ['R', 9]]);
    await says('your-turn');
    await turn([['H', 11], ['I', 16], ['P', 21], ['E', 22], ['D', 17]]);
    check('the first duel is played to its end', await shows(`Boolean(document.querySelector('.duel-end'))`, 40000), await evaluate('location.href'));
    await waitFor(() => named('duel_finished', mark).length > 0);
    const duel = events().slice(mark).filter((e) => e.event.startsWith('duel_'));
    // (Batches can arrive in any order; test:duel-controller pins the order they are counted in.)
    const sentOnce = duel.map((e) => [e.event, e.properties?.mode, e.properties?.step ?? e.properties?.result ?? ''].join(' ').trim()).sort();
    check('it sends its start, each step and how it ended, each once', eq(sentOnce, ['duel_finished first won', 'duel_progress first half', 'duel_progress first quarter', 'duel_progress first submit',
      'duel_progress first three_quarters', 'duel_progress first tile', 'duel_started first']), sentOnce);
    check('…and nothing else of ours in them', duel.every((e) => Object.keys(e.properties).every((k) => k.startsWith('$') || k.startsWith('utm_') || ['env', 'display_mode', 'launched_from', 'surface', 'token', 'distinct_id', 'mode', 'step', 'result'].includes(k))), duel.map((e) => Object.keys(e.properties)));

    // ── 4c. A reader who leaves before PostHog has loaded: the beacon ──
    // A fresh device (no PostHog state), with PostHog held back as on a slow first open; the page is left at once.
    await settle();
    await evaluate(`(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('ph_') || k === 'panna_ph_boot') localStorage.removeItem(k); sessionStorage.clear(); return true; })()`);
    await setStorage({ panna_analytics_test_hold: '1' });
    await open('/?utm_source=yt&utm_medium=video', PHONE);
    await sleep(1500); // the last page's own $pageleave is sent as it goes
    let count = requests.length;
    await sleep(1500);
    check('held: PostHog sends nothing while the page stays', requests.length === count, requests.slice(count).map((r) => r.url));
    // DevTools doesn't see a beacon sent by a page being navigated away, so the page's own pagehide is fired here: the
    // beacon it sends is real (navigator.sendBeacon), and the page staying lets the interception see it.
    await evaluate(`window.dispatchEvent(new PageTransitionEvent('pagehide')); true`);
    await waitFor(() => requests.length > count, 5000);
    const beacons = requests.slice(count);
    const beaconEvents = beacons.flatMap((r) => eventsIn(r.body));
    check('leaving sends one beacon to the relay\'s capture endpoint', beacons.length === 1 && new URL(beacons[0].url).pathname === '/relay/e/', beacons.map((r) => r.url));
    check('…holding the page view and page_ready, both marked beacon', eq(beaconEvents.map((e) => e.event), ['$pageview', 'page_ready']) && beaconEvents.every((e) => e.properties?.beacon === true),
      beaconEvents.map((e) => [e.event, e.properties?.beacon]));
    const bId = beaconEvents[0]?.properties?.distinct_id;
    const bSession = beaconEvents[0]?.properties?.$session_id;
    check('…as PostHog would send them: the token, a device ID, a session, env and the tags', beaconEvents.every((e) => e.properties?.token && e.properties?.distinct_id === bId && e.properties?.$session_id === bSession
      && e.properties?.env === 'test' && e.properties?.launched_from === 'normal' && e.properties?.utm_source === 'yt' && e.properties?.utm_medium === 'video') && /^[0-9a-f-]{36}$/.test(bId ?? ''), beaconEvents.map((e) => e.properties));
    check('…the first one naming the person, with the first tags', /^[A-Z][a-z]+ [A-Z][a-z]+ [0-9a-z]{3}$/.test(beaconEvents[0]?.$set?.nickname ?? '') && 'saved_words' in (beaconEvents[0]?.$set ?? {}) && beaconEvents[0]?.$set_once?.$initial_utm_source === 'yt',
      { $set: beaconEvents[0]?.$set, $set_once: beaconEvents[0]?.$set_once });
    // Back again, PostHog loads and carries on as the same device and session.
    await open('/', PHONE);
    await setStorage({ panna_analytics_test_hold: null });
    count = requests.length;
    mark = events().length;
    const loadedFrom = Date.now(); // the held page, left here, sends its own beacon: of events made before this
    await open('/', PHONE);
    await waitFor(() => named('$pageview', mark).length > 0);
    const next = named('$pageview', mark)[0];
    check('PostHog then counts as the beacon\'s device and session (its bootstrap)', next?.properties?.distinct_id === bId && next?.properties?.$session_id === bSession, { bId, bSession, got: [next?.properties?.distinct_id, next?.properties?.$session_id] });
    check('…and drops the hand-over key once it has them', await evaluate(`localStorage.getItem('panna_ph_boot') === null`));
    check('…and no beacon is sent while PostHog is loaded', requests.slice(count).every((r) => !eventsIn(r.body).some((e) => e.properties?.beacon && Date.parse(e.timestamp) >= loadedFrom)), requests.slice(count).flatMap((r) => eventsIn(r.body).map((e) => [e.event, e.properties?.beacon, e.timestamp, e.properties?.distinct_id])));
    await settle();
    // A device PostHog knows (the hand-over key is gone): a beacon reads PostHog's own saved state (ph_<token>_posthog)
    // for its device ID and session. This fails if a posthog-js update changes how it saves them.
    await settle();
    await setStorage({ panna_analytics_test_hold: '1' });
    await open('/', PHONE);
    await sleep(1500);
    count = requests.length;
    await evaluate(`window.dispatchEvent(new PageTransitionEvent('pagehide')); true`);
    await waitFor(() => requests.length > count, 5000);
    const known = requests.slice(count).flatMap((r) => eventsIn(r.body)).filter((e) => e.properties?.beacon);
    check('a known device\'s beacon goes as PostHog\'s saved device and live session', known.length > 0 && known.every((e) => e.properties?.distinct_id === bId && e.properties?.$session_id === bSession && e.properties?.$device_id === bId),
      known.map((e) => [e.event, e.properties?.distinct_id, e.properties?.$session_id, e.properties?.$device_id]));
    check('…and makes no hand-over key of its own', await evaluate(`localStorage.getItem('panna_ph_boot') === null || !JSON.parse(localStorage.getItem('panna_ph_boot')).id`));
    await setStorage({ panna_analytics_test_hold: null });

    // ── 5. No word, search, Hindi or page number ever leaves the device ──
    const everything = requests.map((r) => `${r.url}\n${r.body}`).join('\n');
    const leaks = ['camel', 'ऊंट', 'ऊँट', 'share_text', `/page/${CAMEL_PAGE}`, '/word/camel'].filter((w) => everything.toLowerCase().includes(w.toLowerCase()));
    const pagePaths = everything.match(/\/page\/\d+/g) ?? [];
    check('no payload holds a headword, the search text, Hindi typed, a page address or the share text', leaks.length === 0 && pagePaths.length === 0, { leaks, pagePaths });
    check('no payload carries a page title', !/"\$?title"\s*:/.test(everything));
    check('every payload decoded', requests.every((r) => !r.body.startsWith('UNDECODABLE')), requests.filter((r) => r.body.startsWith('UNDECODABLE')).map((r) => r.body));
    check('only the events of the plan are sent', events().every((e) => ['$pageview', '$pageleave', 'page_ready', 'left_before_ready', 'search_opened', 'search_result', 'word_looked_up', 'word_saved', 'word_unsaved', 'review_finished', 'today_card_clicked', 'tour_started', 'first_look', 'bookplate_offer', 'install_offer', 'word_shared', 'duel_started', 'duel_progress', 'duel_finished', '$set', '$identify'].includes(e.event)), [...new Set(events().map((e) => e.event))]);

    // ── 6. The Usage counts switch ──
    for (const [sizeName, size] of [['desktop', DESKTOP], ['phone', PHONE]]) {
      await open(`/page/${CAMEL_PAGE}`, size);
      await openMenu();
      const s = await switchState();
      check(`${sizeName}: the menu has a Usage counts row, switched on`, s?.checked === 'true' && s.disabled === false, s);
      const violations = await axeMenu();
      check(`${sizeName}: axe finds nothing in the menu with the Usage counts row`, Array.isArray(violations) && violations.length === 0, violations);
      await closeMenu();
    }
    await settle(); // let this open's own events arrive first
    await openMenu();
    await evaluate(`document.querySelector('#usage-counts-switch').click(); true`);
    await sleep(300);
    check('switching it off shows off', (await switchState())?.checked === 'false');
    check('…and saves analytics: false in panna_settings', await evaluate(`JSON.parse(localStorage.getItem('panna_settings')).analytics === false`), await evaluate(`localStorage.getItem('panna_settings')`));
    check('…and PostHog is opted out on this device', await evaluate(`Object.entries(localStorage).some(([k, v]) => k.includes('opt') && k.includes('out') || /__ph_opt_in_out_/.test(k) && v === '0')`), await evaluate(`Object.keys(localStorage)`));
    await closeMenu();
    count = requests.length;
    await type('camel'); await pickFirst();
    await sleep(3000);
    check('off: a lookup sends nothing', requests.length === count, requests.slice(count).map((r) => r.url));
    // A lighting change rewrites panna_settings: the choice must survive it.
    await openMenu();
    await evaluate(`[...document.querySelectorAll('[role="radio"]')].find((r) => r.textContent === 'Evening')?.click(); true`);
    await sleep(300);
    await closeMenu();
    check('off survives a lighting change (panna_settings rewritten)', await evaluate(`(() => { const s = JSON.parse(localStorage.getItem('panna_settings')); return s.analytics === false && s.lighting === 'evening'; })()`), await evaluate(`localStorage.getItem('panna_settings')`));
    count = requests.length;
    await open('/', DESKTOP);
    await sleep(6500);
    check('off: a fresh open sends nothing', requests.length === count, requests.slice(count).map((r) => r.url));
    await openMenu();
    check('off: the switch stays off after a reload', (await switchState())?.checked === 'false');
    // The counts from before are still held, so Credits still gives the nickname a reader quotes to have them deleted.
    const heldAs = events().map((e) => (e.$set ?? e.properties?.$set)?.nickname).filter(Boolean).at(-1);
    await evaluate(`document.querySelector('#open-credits-btn').click(); true`);
    await sleep(600);
    const quoted = await evaluate(`[...document.querySelectorAll('.usage-nickname')].map((el) => el.textContent.trim())`);
    check('off: Credits still gives the nickname the counts went under', Boolean(heldAs) && quoted?.length === 2 && quoted.every((n) => n === heldAs), { heldAs, quoted });
    await key('Escape'); await sleep(400);
    await openMenu();
    await evaluate(`document.querySelector('#usage-counts-switch').click(); true`);
    await sleep(300);
    await closeMenu();
    check('on again: analytics is removed from panna_settings', await evaluate(`!('analytics' in JSON.parse(localStorage.getItem('panna_settings')))`));
    mark = events().length;
    await type('camel'); await pickFirst();
    check('on again: counting resumes', await waitFor(() => named('word_looked_up', mark).length > 0));

    // ── 7. Do Not Track ──
    await settle();
    const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: `Object.defineProperty(Navigator.prototype, 'doNotTrack', { get: () => '1' });` });
    // Leave the counted page first: its $pageleave is sent as it goes, and belongs to it, not to the Do Not Track open.
    await send('Page.navigate', { url: 'about:blank' }); await sleep(3000); // a beacon sent as a page goes can arrive late
    count = requests.length;
    await open('/', DESKTOP);
    await sleep(6500);
    check('Do Not Track: nothing is sent', requests.length === count, requests.slice(count).flatMap((r) => eventsIn(r.body).map((e) => [e.event, e.properties?.beacon, e.timestamp, e.properties?.$current_url])));
    await openMenu();
    const dnt = await switchState();
    check('Do Not Track: the switch shows off and can\'t be turned on, and says why', dnt?.checked === 'false' && dnt.disabled === true && /browser/i.test(dnt.sub ?? ''), dnt);
    const dntAxe = await axeMenu();
    check('Do Not Track: axe finds nothing in the menu', Array.isArray(dntAxe) && dntAxe.length === 0, dntAxe);
    await closeMenu();
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier });

    // ── 8. The service worker keeps nothing from /relay, and the CSP is unchanged ──
    await open('/', DESKTOP);
    await evaluate(`Promise.race([navigator.serviceWorker.ready.then(() => true), new Promise((ok) => setTimeout(() => ok(false), 15000))])`);
    await sleep(5000);
    const cached = await evaluate(`(async () => { const out = []; for (const name of await caches.keys()) for (const r of await (await caches.open(name)).keys()) out.push(r.url); return out; })()`);
    check('the service worker has cached pages (so it ran)', Array.isArray(cached) && cached.length > 0, cached?.length);
    check('the service worker caches nothing under /relay', Array.isArray(cached) && !cached.some((u) => new URL(u).pathname.startsWith('/relay')), cached?.filter((u) => u.includes('relay')));
    const csp = await evaluate(`fetch('/').then((r) => r.headers.get('content-security-policy'))`);
    check('the CSP header is unchanged (connect-src \'self\')', csp === CSP, csp);
    // /relay needs Next's trailing-slash redirect off; every other address keeps it (next.config.mjs).
    for (const [from, to] of [['/learn/', '/learn'], [`/page/${CAMEL_PAGE}/`, `/page/${CAMEL_PAGE}`], ['/word/camel/', '/word/camel'], ['/play/', '/play']]) {
      const res = await fetch(`${BASE}${from}`, { redirect: 'manual' });
      check(`${from} still redirects to ${to}`, [301, 308].includes(res.status) && new URL(res.headers.get('location'), BASE).pathname === to, { status: res.status, location: res.headers.get('location') });
    }
  } finally {
    socket?.close();
    if (edge.pid) spawnSync('taskkill', ['/PID', String(edge.pid), '/T', '/F'], { stdio: 'ignore' });
    // Edge can outlive its launcher here: stop every process using this run's profile.
    spawnSync('powershell', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -like '*${path.basename(USER_DATA)}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`], { stdio: 'ignore' });
    await sleep(500);
    try { fs.rmSync(USER_DATA, { recursive: true, force: true }); } catch {}
  }
  console.log(`\n${checks - failures}/${checks} checks passed`);
  process.exit(failures ? 1 : 0);
}

main().catch((error) => { console.error(error); process.exit(1); });
