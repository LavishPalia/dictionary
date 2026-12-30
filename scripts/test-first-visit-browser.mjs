// A first visit: a newcomer's first look (the day's word, or a shared word's own link: its card open, the search box lit
// above it, never a flash of Today), what happens when the word is late or can't be had, and the offer dock's bookplate and
// install cards, held back in the first session. Existing readers and launches are unchanged. Events are checked against a
// fake PostHog that answers every /relay request here. Also axe on each card, Day and Evening, desktop and phone. And inside
// the Play app (opened with an android-app:// referrer): no install offer, and every event counted with surface = twa.
// Usage: node scripts/test-first-visit-browser.mjs   (needs the app running on localhost:3000, built off Vercel)
import { spawn, spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = process.env.PANNA_BASE || 'http://localhost:3000';
/** What Chrome gives the Play app's first page as document.referrer (the package is src/lib/surface.ts's TWA_PACKAGE). */
const TWA_REFERRER = 'android-app://app.panna.dictionary/';
const USER_DATA = path.join(process.cwd(), 'scratch', `panna-first-visit-edge-${process.pid}-${Date.now()}`);
const AXE = fs.readFileSync(path.join(process.cwd(), 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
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
function eventsIn(text) {
  try {
    const parsed = JSON.parse(text);
    return Array.isArray(parsed) ? parsed : Array.isArray(parsed?.batch) ? parsed.batch : parsed?.event ? [parsed] : [];
  } catch {
    return [];
  }
}

async function main() {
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

    // ── The fake PostHog ──
    const requests = [];
    // The day's word (/api/first-word/N): 'pass' lets it through, 'fail' loses it, hold() keeps it until its go() is called,
    // { n } answers with another word of the list. `asked` notes each request.
    let firstWord = 'pass';
    const asked = [];
    const hold = () => { let go; const until = new Promise((resolve) => { go = resolve; }); return { until, go }; };
    let scripts = hold(); // the app's own scripts, while the page is asleep()
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.method !== 'Fetch.requestPaused') return;
      const { requestId, request } = message.params;
      if (request.url.includes('/_next/static/chunks/')) {
        scripts.until.then(() => send('Fetch.continueRequest', { requestId })).catch(() => {});
        return;
      }
      if (request.url.includes('/api/first-word/')) {
        asked.push(request.url);
        const mode = firstWord;
        const answer = () => (mode === 'fail' ? send('Fetch.failRequest', { requestId, errorReason: 'Failed' })
          : send('Fetch.continueRequest', { requestId, ...(mode.n !== undefined ? { url: `${BASE}/api/first-word/${mode.n}` } : {}) })).catch(() => {}); // the page may be gone
        if (mode.until) mode.until.then(answer); else answer();
        return;
      }
      let body = '';
      try { body = decodeBody(request); } catch (e) { body = `UNDECODABLE ${e.message}`; }
      requests.push({ url: request.url, body });
      send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }],
        body: Buffer.from('{"status":1}').toString('base64') }).catch(() => {});
    });
    const PATTERNS = [{ urlPattern: '*/relay*' }, { urlPattern: '*/api/first-word/*' }];
    await send('Fetch.enable', { patterns: PATTERNS });
    const events = () => requests.flatMap((r) => eventsIn(r.body));
    const sets = (from = 0) => events().slice(from).map((e) => e.$set ?? e.properties?.$set).filter(Boolean);
    const waitFor = async (test, ms = 12000) => {
      for (let t = 0; t < ms; t += 200) { if (await test()) return true; await sleep(200); }
      return test();
    };

    const go = async (url, size) => {
      await send('Emulation.setDeviceMetricsOverride', { width: size.width, height: size.height, deviceScaleFactor: 1, mobile: size.mobile });
      await send('Page.navigate', { url: `${BASE}${url}` });
    };
    const awake = async () => {
      for (let i = 0; i < 60; i++) {
        await sleep(250);
        try {
          if (await evaluate(`(() => { const el = document.querySelector('#lookup-input'); return Boolean(el && Object.keys(el).some((k) => k.startsWith('__reactFiber$'))); })()`)) {
            await sleep(400); // the effects that read storage
            return true;
          }
        } catch {}
      }
      return false;
    };
    const open = async (url, size, referrer) => {
      // Edge drops a non-http referrer given to Page.navigate (document.referrer arrives empty), so an android-app://
      // one is put on this one load's document instead.
      const fake = referrer ? await send('Page.addScriptToEvaluateOnNewDocument', { source: `Object.defineProperty(document, 'referrer', { get: () => ${JSON.stringify(referrer)} });` }) : null;
      await go(url, size);
      const up = await awake();
      if (fake) await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: fake.identifier });
      return up;
    };
    // A slow phone: the page as the server sent it, drawn but asleep, until wake() lets the app's scripts through.
    const asleep = async (url, size) => {
      scripts = hold();
      await send('Fetch.enable', { patterns: [...PATTERNS, { urlPattern: '*/_next/static/chunks/*' }] });
      await go(url, size);
      return waitFor(() => evaluate(`(document.querySelector('#lookup-input')?.getBoundingClientRect().width ?? 0) > 0`));
    };
    const wake = async () => {
      scripts.go();
      const up = await awake();
      await send('Fetch.enable', { patterns: PATTERNS });
      return up;
    };
    const exists = (sel) => evaluate(`Boolean(document.querySelector(${JSON.stringify(sel)}))`);
    const click = (sel) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; el.click(); return true; })()`);
    const text = (sel) => evaluate(`document.querySelector(${JSON.stringify(sel)})?.textContent ?? null`);
    const chipLabel = () => evaluate(`document.querySelector('#bookplate-btn')?.getAttribute('aria-label') ?? null`);
    const settings = () => evaluate(`JSON.parse(localStorage.getItem('panna_settings') || '{}')`);
    const setSettings = (change) => evaluate(`(() => { const s = JSON.parse(localStorage.getItem('panna_settings') || '{}'); const c = ${JSON.stringify(change)}; for (const [k, v] of Object.entries(c)) { if (v === null) delete s[k]; else s[k] = v; } localStorage.setItem('panna_settings', JSON.stringify(s)); return true; })()`);
    const typeName = (value) => evaluate(`(() => { const input = document.querySelector('#bookplate-name'); input.focus(); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(input, ${JSON.stringify(value)}); input.dispatchEvent(new Event('input', { bubbles: true })); return input.value; })()`);
    const nameValue = () => evaluate(`document.querySelector('#bookplate-name')?.value`);
    const openSheetFromMenu = async () => { await click('#menu-btn'); await sleep(500); await click('#bookplate-btn'); await sleep(500); };
    const axe = (sel) => evaluate(`(async () => {
      if (!window.axe) { const s = document.createElement('script'); s.textContent = ${JSON.stringify(AXE)}; document.head.appendChild(s); }
      const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return 'missing';
      const r = await axe.run(el, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } });
      return r.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(' ')).slice(0, 3) }));
    })()`);

    /** Day or Evening, with its colours arrived: axe reads whatever is on screen, half-way through a fade too. */
    const setLight = async (light) => {
      await evaluate(`document.documentElement.setAttribute('data-light', '${light}'); true`);
      await sleep(100);
      await evaluate(`Promise.all(document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.getComputedTiming().endTime !== Infinity).map((a) => a.finished.catch(() => {}))).then(() => true)`);
      await sleep(100);
    };

    await send('Page.enable');
    await send('Runtime.enable');
    // Every visit here is someone's first: nothing comes from an earlier one's cache, or from the service worker. The page
    // counts as focused, as a reader's would.
    await send('Network.enable');
    await send('Network.setCacheDisabled', { cacheDisabled: true });
    await send('Network.setBypassServiceWorker', { bypass: true });
    await send('Emulation.setFocusEmulationEnabled', { enabled: true });
    const named = (name, from = 0) => events().slice(from).filter((e) => e.event === name);
    // Watches every frame from the document's start: was Today ever painted, and how long was history then. And notes the
    // close watchers, which Android's Back closes.
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__todayShown = false; window.__histStart = history.length; window.__watchers = [];
      if (window.CloseWatcher) window.CloseWatcher = class extends window.CloseWatcher { constructor(...a) { super(...a); window.__watchers.push(this); } };
      (function loop() { const t = document.getElementById('today-screen');
        if (t) { const r = t.getBoundingClientRect(); if (r.height > 0 && getComputedStyle(t).visibility !== 'hidden') window.__todayShown = true; }
        requestAnimationFrame(loop); })();` });
    // A clean device: storage cleared on the origin without the app running (it would write its own keys).
    const fresh = async (extra = {}) => {
      await send('Page.navigate', { url: `${BASE}/api/meta` });
      await sleep(500);
      await evaluate(`(() => { localStorage.clear(); sessionStorage.clear(); localStorage.setItem('panna_analytics_test', '1');
        const e = ${JSON.stringify(extra)}; for (const [k, v] of Object.entries(e)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); return true; })()`);
    };
    const bookShowing = () => evaluate(`[...document.querySelectorAll('.entry-headword')].some((el) => el.getBoundingClientRect().width > 0) && !document.querySelector('#today-screen')`);
    const visible = (sel) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; })()`);
    const tours = () => evaluate(`JSON.parse(localStorage.getItem('panna_tours') || '{}')`);
    const type = async (value) => {
      await evaluate(`(() => { const input = document.querySelector('#lookup-input'); input.focus(); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(input, ${JSON.stringify(value)}); input.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      for (let i = 0; i < 30; i++) { await sleep(150); if (await evaluate(`document.querySelectorAll('#lookup-panel[data-state="open"] [role="option"]').length > 3`)) break; }
      await sleep(200);
    };

    /** The word the server gives for today's date in this browser. */
    const wordOfToday = () => evaluate(`(async () => { const d = new Date(), p = (n) => String(n).padStart(2, '0');
      return (await (await fetch('/api/today?date=' + d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()))).json()).word; })()`);
    const cardWord = () => evaluate(`document.querySelector('#word-sheet[role="dialog"] #word-sheet-title')?.textContent ?? null`);
    const cardOpens = (ms = 6000) => waitFor(async () => (await cardWord()) !== null, ms);
    const cardCloses = () => waitFor(async () => !(await exists('#word-sheet')), 3000);
    /** The search box over the page: every part of it can be pressed, and the card leaves it alone. */
    const searchBox = () => evaluate(`(() => { const box = document.querySelector('.app-lookup').getBoundingClientRect(), card = document.querySelector('#word-sheet')?.getBoundingClientRect();
      const free = [0.08, 0.5, 0.92].every((f) => Boolean(document.elementFromPoint(box.left + box.width * f, box.top + box.height / 2)?.closest('.app-lookup')));
      return { free, apart: !card || card.top >= box.bottom || card.left >= box.right, lit: document.documentElement.hasAttribute('data-first-look'),
        box: [box.left, box.top, box.right, box.bottom], card: card && [card.left, card.top, card.right, card.bottom] }; })()`);
    const focused = () => evaluate(`document.activeElement?.id ?? null`);
    const firstLooks = (mark) => named('first_look', mark).map((e) => `${e.properties?.action} ${e.properties?.kind}`);
    const counted = (mark, what) => waitFor(() => firstLooks(mark).includes(what));
    /** A real press in the middle of an element: a mouse, or a finger on a phone. */
    const press = async (sel, size) => {
      const p = await evaluate(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
      if (size.mobile) { // a finger down and up: the browser itself makes the tap's mouse events and click from it
        await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p] });
        await sleep(60);
        await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await sleep(200);
        return;
      }
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...p, button: 'left', buttons: 1, clickCount: 1 });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...p, button: 'left', clickCount: 1 });
    };
    /** A real key press with its own action (Tab moves focus, a letter types). */
    const realKey = async (keyName, code, vk, { shift = false, text } = {}) => {
      const common = { key: keyName, code, windowsVirtualKeyCode: vk, modifiers: shift ? 8 : 0 };
      await send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', ...common, ...(text ? { text } : {}) });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...common });
      await sleep(80);
    };
    const tab = (shift = false) => realKey('Tab', 'Tab', 9, { shift });
    const tipText = async () => ((await visible('#tip-card')) ? text('#tip-card') : null);

    for (const [sizeName, size] of [['desktop', DESKTOP], ['phone', PHONE]]) {
      await send('Emulation.setTouchEmulationEnabled', { enabled: size.mobile, maxTouchPoints: size.mobile ? 5 : 1 });
      const firstVisit = async (word = 'pass') => { firstWord = word; asked.length = 0; await fresh(); return open('/', size); };

      // ── 1. A first visit to the front page: the day's word, its card open over the book ──
      let mark = events().length;
      check(`${sizeName}: a first visit hydrates`, await firstVisit());
      check(`${sizeName}: a word card opens by itself`, await cardOpens());
      const today = await wordOfToday();
      check(`${sizeName}: …with the day's word, the one Today shows`, (await cardWord()) === today.headword, [await cardWord(), today.headword]);
      check(`${sizeName}: …asked for once`, asked.length === 1, asked);
      check(`${sizeName}: Today was never painted`, await evaluate('window.__todayShown') === false);
      check(`${sizeName}: the address is the word's page`, await evaluate('location.pathname') === `/page/${today.page_number}`, await evaluate('location.pathname'));
      check(`${sizeName}: no history entry was added (Back leaves, never to a Today)`, await evaluate('history.length === window.__histStart'), await evaluate('[history.length, window.__histStart]'));
      check(`${sizeName}: the visit is remembered, with its time`, await evaluate(`Math.abs(Date.now() - Number(localStorage.getItem('panna_visited'))) < 60000`), await evaluate(`localStorage.getItem('panna_visited')`));
      check(`${sizeName}: the book behind is open at the word`, await evaluate(`[...document.querySelectorAll('.entry-headword')].some((el) => el.textContent.trim() === ${JSON.stringify(today.headword)} && el.getBoundingClientRect().width > 0) && !document.querySelector('#today-screen')`));
      if (sizeName === 'phone') check('phone: …with no jump from page 1 waiting under the card', !(await exists('.phone-turn-jump')));
      if (sizeName === 'desktop') check('desktop: the Book button is pressed', await evaluate(`document.querySelector('#open-book-btn').getAttribute('aria-pressed') === 'true'`));
      check(`${sizeName}: the card is labelled as today's word, in English and Hindi`, (await text('#word-first-label')) === 'Today’s word · आज का शब्द', await text('#word-first-label'));
      const note = await evaluate(`document.querySelector('#word-first-note')?.innerText ?? ''`);
      check(`${sizeName}: it says where to type another word, in English and Hindi`, note.includes('Looking for another word? Type it in the search box.') && note.includes('कोई और शब्द? ऊपर खोज में लिखिए।'), note);
      check(`${sizeName}: …above Save`, await evaluate(`document.querySelector('#word-first-note').getBoundingClientRect().bottom <= document.querySelector('#save-word-btn').getBoundingClientRect().top`));
      const box = await searchBox();
      check(`${sizeName}: the search box is lit above the dimmed page, clear of the card`, box.free && box.apart && box.lit, box);
      check(`${sizeName}: the box says what to do in both languages`, await evaluate(`document.querySelector('#lookup-input').placeholder`) === 'Type a word · शब्द लिखिए');
      // At the usual width, and at the narrowest of its layout (one row of six buttons beside it, or a small phone).
      for (const width of [size.width, size.mobile ? 360 : 1024]) {
        await send('Emulation.setDeviceMetricsOverride', { width, height: size.mobile ? 640 : 768, deviceScaleFactor: 1, mobile: size.mobile });
        await sleep(300);
        const hint = await evaluate(`(() => { const i = document.querySelector('#lookup-input'), s = getComputedStyle(i, '::placeholder'), c = document.createElement('canvas').getContext('2d'); c.font = s.fontStyle + ' ' + s.fontSize + ' ' + s.fontFamily; return { needs: c.measureText(i.placeholder).width, has: i.clientWidth, size: s.fontSize }; })()`);
        check(`${sizeName}, ${width} px wide: …which fits in it`, hint.needs <= hint.has, hint);
        const there = await searchBox();
        check(`${sizeName}, ${width} px wide: the box is free, and clear of the card`, there.free && there.apart, there);
      }
      await send('Emulation.setDeviceMetricsOverride', { width: size.width, height: size.height, deviceScaleFactor: 1, mobile: size.mobile });
      check(`${sizeName}: the card has focus, and is not modal (the box beside it is in use)`, (await focused()) === 'word-sheet' && !(await evaluate(`document.querySelector('#word-sheet').hasAttribute('aria-modal')`)));
      // What the scrim covers can't be reached any other way either (a screen reader's swipe, a script's focus).
      const reached = await evaluate(`[...document.querySelectorAll('button, a[href], input, [tabindex="0"]')].filter((el) => {
        const r = el.getBoundingClientRect(); if (!r.width || !r.height || el.closest('#word-sheet, .app-search') || el.closest('[inert]')) return false; return true; }).map((el) => el.id || el.className || el.tagName).slice(0, 8)`);
      check(`${sizeName}: only the card and the search box can be reached`, reached.length === 0, reached);
      await sleep(1200);
      check(`${sizeName}: no tip and no offer over it`, !(await visible('#tip-card')) && !(await exists('#offer-dock')));
      check(`${sizeName}: it is not a lookup`, [null, '[]'].includes(await evaluate(`localStorage.getItem('panna_history')`)) && named('word_looked_up', mark).length === 0, await evaluate(`localStorage.getItem('panna_history')`));
      check(`${sizeName}: counted as shown`, await counted(mark, 'shown today'), firstLooks(mark));
      check(`${sizeName}: page views: the book's and the card's, never Today's`, await waitFor(() => named('$pageview', mark).some((e) => e.properties?.$pathname === '/page/[n]')
        && named('$pageview', mark).some((e) => e.properties?.$pathname === '/word/[word]' && e.properties?.from === 'first')) && !named('$pageview', mark).some((e) => e.properties?.$pathname === '/'),
        named('$pageview', mark).map((e) => [e.properties?.$pathname, e.properties?.from]));
      for (const light of ['day', 'evening']) {
        await setLight(light);
        for (const [sel, what] of [['#word-sheet', 'card'], ['.app-search', 'search box']]) {
          const v = await axe(sel);
          check(`${sizeName}, ${light}: axe finds nothing in the first look's ${what}`, Array.isArray(v) && v.length === 0, v);
        }
      }

      // Which word it was stays on the device: nothing sent names it, its Hindi or its page.
      const sent = requests.map((r) => `${r.url}\n${r.body}`).join('\n').toLowerCase();
      const told = [today.headword, today.meaning_hi, `/page/${today.page_number}`, 'first-word'].filter((w) => sent.includes(String(w).toLowerCase()));
      check(`${sizeName}: no event says which word was shown`, sent.length > 0 && told.length === 0, told);

      // Closing it: the book, with its one-time tip; Today is there afterwards, with its welcome.
      mark = events().length;
      if (sizeName === 'desktop') await key('Escape'); else await click('#close-word-drawer');
      check(`${sizeName}: closing the card leaves the book where the word is`, await cardCloses() && await bookShowing() && await evaluate('location.pathname') === `/page/${today.page_number}`);
      check(`${sizeName}: …with the search box as it always is`, await waitFor(async () => !(await searchBox()).lit, 1000));
      check(`${sizeName}: …and the rest of the page in use again`, await evaluate(`document.querySelectorAll('.app-main [inert]').length`) === 0, await evaluate(`[...document.querySelectorAll('.app-main [inert]')].map((el) => el.id || el.className)`));
      check(`${sizeName}: …counted as closed`, await counted(mark, 'close today'), firstLooks(mark));
      check(`${sizeName}: …then the book's one-time tip says any word can be tapped`, await waitFor(async () => /Tap any word/.test((await tipText()) ?? ''), 4000), await tipText());
      mark = events().length;
      await click(sizeName === 'phone' ? '#nav-today-btn' : '#open-today-btn');
      check(`${sizeName}: opening Today later in the first visit counts a Today page view`, await waitFor(() => named('$pageview', mark).some((e) => e.properties?.$pathname === '/')), named('$pageview', mark).map((e) => e.properties?.$pathname));
      asked.length = 0;
      await open('/', size);
      check(`${sizeName}: the next open of / is Today, with its welcome card`, await exists('#today-screen') && await evaluate('location.pathname') === '/' && await waitFor(() => visible('#today-welcome'), 3000));
      check(`${sizeName}: …and no word was asked for or opened`, asked.length === 0 && !(await exists('#word-sheet')) && !(await searchBox()).lit, asked);

      // Pressing the search box: the card makes way, and the box is ready to type in.
      mark = events().length;
      await firstVisit();
      await cardOpens();
      await sleep(400);
      await press('#lookup-input', size);
      check(`${sizeName}: pressing the search box closes the card`, await cardCloses());
      check(`${sizeName}: …with the cursor in the box`, (await focused()) === 'lookup-input', await focused());
      await type('ca');
      const covered = await evaluate(`(() => { const p = document.querySelector('#lookup-panel').getBoundingClientRect();
        // the results shown: inside the list's own box (it scrolls) and on screen
        const opts = [...document.querySelectorAll('#lookup-panel[data-state="open"] [role="option"]')].filter((o) => { const r = o.getBoundingClientRect(); const y = r.top + r.height / 2; return r.height > 0 && y > p.top && y < p.bottom && y < innerHeight; });
        return { n: opts.length, under: opts.filter((o) => { const r = o.getBoundingClientRect(); const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !top || !document.querySelector('#lookup-panel').contains(top); }).map((o) => o.textContent.slice(0, 20)) }; })()`);
      check(`${sizeName}: every search result on screen can be pressed`, covered.n > 2 && covered.under.length === 0, covered);
      await sleep(1500);
      check(`${sizeName}: no tip while the reader is in the box`, !(await visible('#tip-card')));
      await click('#lookup-panel [role="option"]');
      check(`${sizeName}: a picked word is the first lookup`, await waitFor(() => named('word_looked_up', mark).length === 1), named('word_looked_up', mark).length);
      if (sizeName === 'phone') check('phone: …and out of the box, the tip comes', await waitFor(async () => /Tap any word/.test((await tipText()) ?? ''), 4000));
      check(`${sizeName}: the first look counts one search, and no close`, await counted(mark, 'search today') && firstLooks(mark).join() === 'shown today,search today', firstLooks(mark));

      // The note leads there too.
      await firstVisit();
      await cardOpens();
      await sleep(400);
      await click('#word-first-note');
      check(`${sizeName}: the note takes the reader to the search box`, await cardCloses() && (await focused()) === 'lookup-input', await focused());

      if (sizeName === 'phone') {
        // Android's Back reaches the card's close watcher through requestClose().
        mark = events().length;
        await firstVisit();
        await cardOpens();
        await sleep(400);
        const made = await evaluate('window.__watchers.length');
        await evaluate('window.__watchers.at(-1)?.requestClose(); true');
        check('phone: Back closes the first card, and the book stays at the word', made === 1 && await cardCloses() && await evaluate('location.pathname') === `/page/${today.page_number}` && await evaluate('history.length === window.__histStart'),
          { made, path: await evaluate('location.pathname') });
        check('phone: …counted as closed', await counted(mark, 'close today'), firstLooks(mark));
      }

      if (sizeName === 'desktop') {
        // The keyboard: Tab goes from the card into the box and back, without closing it; typing closes it.
        mark = events().length;
        await firstVisit();
        await cardOpens();
        await sleep(400);
        await evaluate(`document.querySelector('#see-on-page-btn').focus(); true`);
        await tab();
        check('keyboard: Tab from the card\'s last control goes to the search box', (await focused()) === 'lookup-input', await focused());
        check('keyboard: …and the card stays', (await cardWord()) !== null && firstLooks(mark).join() !== 'shown today,search today');
        await tab(true);
        check('keyboard: Shift+Tab goes back to the card\'s last control', (await focused()) === 'see-on-page-btn', await focused());
        await evaluate(`document.querySelector('#close-word-drawer').focus(); true`);
        await tab(true);
        const last = await evaluate(`document.activeElement?.closest('.app-search') ? document.activeElement.id : null`);
        check('keyboard: Shift+Tab from the card\'s first control goes to the end of the search box', last !== null, await focused());
        await tab();
        check('keyboard: …and Tab from there back to the card\'s first control', (await focused()) === 'close-word-drawer', await focused());
        await evaluate(`document.querySelector('#lookup-input').focus(); true`);
        await realKey('s', 'KeyS', 83, { text: 's' });
        check('keyboard: a letter typed in the box closes the card and stays in the box', await cardCloses() && await evaluate(`document.activeElement.id === 'lookup-input' && document.activeElement.value === 's'`),
          await evaluate(`[document.activeElement?.id, document.querySelector('#lookup-input').value]`));
        check('keyboard: …counted as a search', await counted(mark, 'search today'), firstLooks(mark));
        await firstVisit();
        await cardOpens();
        await realKey('/', 'Slash', 191, { text: '/' });
        check('keyboard: / closes the card and opens an empty box', await cardCloses() && await evaluate(`document.activeElement.id === 'lookup-input' && document.activeElement.value === ''`),
          await evaluate(`[document.activeElement?.id, document.querySelector('#lookup-input').value]`));
      }

      // Another word from the card: it is no longer today's, and the box stays lit.
      const related = await evaluate(`(async () => { for (let n = 0; n < 40; n++) { const f = await (await fetch('/api/first-word/' + n)).json();
        const e = f.pages.flatMap((p) => [...p.column1, ...p.column2]).find((x) => x.normalized === f.word); if (e.similar?.length) return { n, headword: e.headword }; } return null; })()`);
      mark = events().length;
      await firstVisit({ n: related.n });
      await cardOpens();
      check(`${sizeName}: a word with similar words opens`, (await cardWord()) === related.headword, await cardWord());
      await click('#word-similar .ui-chip');
      check(`${sizeName}: a similar word opens in the same card`, await waitFor(async () => ![null, related.headword].includes(await cardWord()), 4000), await cardWord());
      check(`${sizeName}: …without today's label; the note and the lit box stay`, !(await exists('#word-first-label')) && await visible('#word-first-note') && (await searchBox()).lit);
      check(`${sizeName}: …counted`, await counted(mark, 'related today'), firstLooks(mark));
      await click('#word-back-btn');
      check(`${sizeName}: back to the day's word, with its label`, await waitFor(async () => (await cardWord()) === related.headword && await exists('#word-first-label'), 3000));

      // ── 2. The word late, or not at all ──
      mark = events().length;
      await firstVisit('fail');
      check(`${sizeName}: no word to be had: the book, at its page 1`, await bookShowing() && await evaluate('location.pathname') === '/page/1' && !(await exists('#word-sheet')) && !(await searchBox()).lit, await evaluate('location.pathname'));
      check(`${sizeName}: …with its tip`, await waitFor(async () => /Tap any word/.test((await tipText()) ?? ''), 4000), await tipText());
      check(`${sizeName}: …counted as missed`, await counted(mark, 'missed today') && firstLooks(mark).length === 1, firstLooks(mark));
      let word = hold();
      await firstVisit(word);
      check(`${sizeName}: a slow word: the book meanwhile, with nothing over it`, await bookShowing() && !(await exists('#word-sheet')) && !(await visible('#tip-card')));
      word.go();
      check(`${sizeName}: …then the card`, await cardOpens(5000) && await evaluate('location.pathname') === `/page/${today.page_number}` && (await searchBox()).lit, await evaluate('location.pathname'));
      mark = events().length;
      word = hold();
      await firstVisit(word);
      await press('#lookup-input', size);
      await type('ca');
      word.go();
      await sleep(1000);
      check(`${sizeName}: a reader who is searching by then is left alone`, !(await exists('#word-sheet')) && await evaluate('location.pathname') === '/page/1' && await evaluate(`document.querySelector('#lookup-input').value === 'ca'`), await cardWord());
      check(`${sizeName}: …counted as missed`, await counted(mark, 'missed today') && firstLooks(mark).length === 1, firstLooks(mark));
      if (sizeName === 'desktop') {
        mark = events().length;
        word = hold();
        await firstVisit(word);
        check('a word that takes too long (4 s) is given up', await counted(mark, 'missed today'), firstLooks(mark));
        word.go();
        await sleep(1000);
        check('…and does not open over the book later', !(await exists('#word-sheet')) && await evaluate('location.pathname') === '/page/1');
      }
      firstWord = 'pass';

      // ── 3. A reader quicker than the app (a slow phone): the search box works before the app's scripts do ──
      const letters = async () => { await realKey('c', 'KeyC', 67, { text: 'c' }); await realKey('a', 'KeyA', 65, { text: 'a' }); };
      const inBox = (value) => evaluate(`document.activeElement?.id === 'lookup-input' && document.activeElement.value === ${JSON.stringify(value)}`);
      const listed = () => waitFor(() => evaluate(`document.querySelectorAll('#lookup-panel[data-state="open"] [role="option"]').length > 3`), 4000);
      const drawn = async (url, word = 'pass') => { firstWord = word; asked.length = 0; await fresh(); mark = events().length; return asleep(url, size); };
      check(`${sizeName}: the page is drawn before the app is awake`, await drawn('/') && !(await evaluate('window.__todayShown')));
      await press('#lookup-input', size);
      await letters();
      check(`${sizeName}: …and its box can be typed in`, await inBox('ca'), await focused());
      await sleep(500); // the day's word is in hand by now
      check(`${sizeName}: a reader typing as the app wakes up is left alone`, asked.length === 1 && await wake() && !(await sleep(800)) && !(await exists('#word-sheet')) && await inBox('ca') && await evaluate('location.pathname') === '/page/1',
        [await cardWord(), await focused(), await evaluate('location.pathname')]);
      check(`${sizeName}: …with what they typed searched for`, await listed());
      check(`${sizeName}: …counted as missed, and as a search opened`, await counted(mark, 'missed today') && firstLooks(mark).length === 1 && named('search_opened', mark).length === 1, [firstLooks(mark), named('search_opened', mark).length]);
      word = hold();
      await drawn('/', word);
      await press('#lookup-input', size);
      await wake();
      word.go();
      await sleep(1000);
      check(`${sizeName}: nor does a late word open over one who has only pressed the box`, !(await exists('#word-sheet')) && await inBox(''), [await cardWord(), await focused()]);
      await drawn('/');
      await press(size.mobile ? '.app-main' : '.app-wordmark', size);
      await wake();
      check(`${sizeName}: a press anywhere else before then changes nothing: the card opens`, await cardOpens());
      await drawn('/word/serendipity');
      check(`${sizeName}: a shared word's card, and the lit box, are there before the app is awake`, (await cardWord())?.toLowerCase() === 'serendipity' && (await searchBox()).lit && (await searchBox()).free && (await searchBox()).apart, await searchBox());
      await press('#lookup-input', size);
      await letters();
      await wake();
      check(`${sizeName}: …and the box in use then closes the card, the cursor and the letters staying`, await cardCloses() && await inBox('ca') && /^\/page\/\d+$/.test(await evaluate('location.pathname')),
        [await cardWord(), await focused(), await evaluate('location.pathname')]);
      check(`${sizeName}: …with what they typed searched for`, await listed());
      // Counted together, each in a request of its own: they can arrive in either order.
      check(`${sizeName}: …counted as shown and as searched, once each`, await counted(mark, 'search link') && await counted(mark, 'shown link') && firstLooks(mark).length === 2, firstLooks(mark));

      // ── 4. Who else ──
      const quietReader = async (url, extra) => { asked.length = 0; await fresh(extra); await open(url, size); await sleep(600); };
      await quietReader('/', { panna_saved_words: [{ normalized: 'camel', headword: 'Camel', saved_at: Date.now() }] });
      check(`${sizeName}: an existing reader (saved words, no visited mark) gets Today`, await exists('#today-screen') && !(await exists('#word-sheet')) && await evaluate('location.pathname') === '/' && asked.length === 0);
      await quietReader('/?utm_source=instagram&fbclid=abc');
      check(`${sizeName}: a link with tracking parameters is still a first visit`, await cardOpens() && await exists('#word-first-label'), await evaluate('location.pathname'));
      await quietReader('/?share_text=camel');
      check(`${sizeName}: a share launch on / is not a first visit`, !(await exists('#word-first-label')) && !(await searchBox()).lit && asked.length === 0);
      mark = events().length;
      await quietReader('/word/serendipity');
      check(`${sizeName}: a first open at a word's address: its card, with the note and the lit box`, (await cardWord())?.toLowerCase() === 'serendipity' && await visible('#word-first-note') && (await searchBox()).lit && (await searchBox()).free && (await searchBox()).apart, await searchBox());
      check(`${sizeName}: …but not called today's word`, !(await exists('#word-first-label')) && asked.length === 0);
      check(`${sizeName}: …and counted as a link`, await counted(mark, 'shown link'), firstLooks(mark));
      await press('#lookup-input', size);
      check(`${sizeName}: …pressing the box closes it, at the word's page`, await cardCloses() && /^\/page\/\d+$/.test(await evaluate('location.pathname')) && (await focused()) === 'lookup-input', await evaluate('location.pathname'));
      await open('/', size);
      check(`${sizeName}: …and the next open of / is Today`, await exists('#today-screen') && !(await exists('#word-sheet')));
      await quietReader('/word/serendipity', { panna_visited: '1', panna_tours: { welcomeDone: true, tipsOff: true } });
      check(`${sizeName}: a returning reader's word link is as it was: a modal card, no note, no lit box`, (await cardWord()) !== null && !(await visible('#word-first-note')) && !(await searchBox()).lit
        && await evaluate(`document.querySelector('#word-sheet').getAttribute('aria-modal') === 'true'`));
      await evaluate(`document.querySelector('#see-on-page-btn').focus(); true`);
      await tab();
      check(`${sizeName}: …whose Tab stays in the card`, await evaluate(`document.querySelector('#word-sheet').contains(document.activeElement)`), await focused());

      // ── 5. The offers: the bookplate after the first lookup, install after the second; one at a time. In the first
      // session (the first visit was just now) nothing until the third. ──
      // A controlled install prompt: the browser's own is stopped, and a fake one (with prompt and userChoice) fired.
      const { identifier: fakePrompt } = await send('Page.addScriptToEvaluateOnNewDocument', { source: `
        window.addEventListener('beforeinstallprompt', (e) => { if (!e.__fake) e.stopImmediatePropagation(); }, true);
        window.__fire = () => { const e = new Event('beforeinstallprompt'); e.__fake = true; e.prompt = async () => { window.__prompted = true; };
          Object.defineProperty(e, 'userChoice', { get: () => Promise.resolve({ outcome: window.__outcome || 'dismissed' }) }); window.dispatchEvent(e); };
        window.addEventListener('load', () => { for (const t of [300, 1500, 3000]) setTimeout(window.__fire, t); });` });
      const openWord = (n) => evaluate(`(() => { const el = [...document.querySelectorAll('.entry-text')].filter((el) => { const r = el.getBoundingClientRect(); return el.style.cursor === 'pointer' && r.width > 0 && r.top < innerHeight && r.bottom > 0; })[${n}]; if (!el) return false; el.click(); return true; })()`);
      const axeBoth = async (sel, what) => {
        for (const light of ['day', 'evening']) {
          await setLight(light);
          const v = await axe(sel);
          check(`${sizeName}, ${light}: axe finds nothing in the ${what}`, Array.isArray(v) && v.length === 0, v);
        }
        await setLight('day');
      };
      const closeCard = async () => { await sleep(400); await key('Escape'); await cardCloses(); };
      await fresh({ panna_visited: String(Date.now() - 60000), panna_tours: { welcomeDone: true, tipsOff: true } });
      await open('/page/16', size);
      for (const n of [0, 1]) {
        await openWord(n); await cardOpens(); await closeCard();
        await sleep(1200);
        check(`${sizeName}: first session, lookup ${n + 1}: nothing is offered`, !(await exists('#offer-dock')));
      }
      await openWord(2); await cardOpens(); await closeCard();
      check(`${sizeName}: first session: the bookplate after the third`, await waitFor(() => exists('#offer-dock #today-bookplate'), 4000));
      await fresh({ panna_visited: '1', panna_tours: { welcomeDone: true, tipsOff: true } });
      await open('/page/16', size);
      await sleep(2500);
      check(`${sizeName}: no lookup yet: no bookplate offer`, !(await exists('#today-bookplate')));
      mark = events().length;
      check(`${sizeName}: a word on the page opens`, await openWord(0) && await waitFor(() => exists('#word-sheet'), 4000));
      await sleep(600);
      check(`${sizeName}: the dock stays hidden while the word card is open`, !(await exists('#offer-dock')));
      await key('Escape');
      check(`${sizeName}: after the first lookup the bookplate offer shows in the dock`, await waitFor(() => exists('#offer-dock #today-bookplate'), 4000));
      check(`${sizeName}: …and only it`, !(await exists('#install-offer')));
      check(`${sizeName}: …counted as shown`, await waitFor(() => named('bookplate_offer', mark).some((e) => e.properties?.action === 'shown')));
      if (sizeName === 'phone') {
        const r = await evaluate(`(() => { const d = document.querySelector('#offer-dock').getBoundingClientRect(); const n = document.querySelector('.app-bottomnav').getBoundingClientRect(); return { dock: d.bottom, nav: n.top }; })()`);
        check('phone: the dock sits above the bottom bar', r && r.dock <= r.nav, r);
      }
      await axeBoth('#today-bookplate', 'bookplate offer');
      // Clicked and read in one go: the slide lasts only 154 ms.
      const dockOut = await evaluate(`(async () => {
        document.querySelector('#bookplate-not-now').click();
        await new Promise((r) => requestAnimationFrame(r));
        const d = document.querySelector('#offer-dock'); if (!d) return null;
        const cs = getComputedStyle(d);
        return { state: d.dataset.state, inert: d.inert, anim: [cs.animationName, cs.animationDuration, cs.animationTimingFunction].join(' ') };
      })()`);
      check(`${sizeName}: Not now slides the dock away (154 ms, ease-in), no longer usable as it goes`,
        dockOut?.state === 'closing' && dockOut.inert && dockOut.anim === 'offer-out 0.154s cubic-bezier(0.4, 0, 1, 1)', dockOut);
      await sleep(400);
      check(`${sizeName}: Not now hides the bookplate offer`, !(await exists('#today-bookplate')));
      check(`${sizeName}: …counted`, await waitFor(() => named('bookplate_offer', mark).some((e) => e.properties?.action === 'dismiss')));
      check(`${sizeName}: one lookup: no install offer yet`, !(await exists('#install-offer')));
      check(`${sizeName}: a second word opens`, await openWord(1) && await waitFor(() => exists('#word-sheet'), 4000));
      await sleep(600);
      await key('Escape');
      check(`${sizeName}: after the second lookup the install offer shows`, await waitFor(() => exists('#offer-dock #install-offer'), 4000));
      check(`${sizeName}: …with its Install button`, await exists('#install-offer-install') && /Open Panna like an app/.test((await text('#install-offer')) ?? ''), await text('#install-offer'));
      check(`${sizeName}: …counted as shown, with the prompt platform`, await waitFor(() => named('install_offer', mark).some((e) => e.properties?.action === 'shown' && e.properties?.platform === 'prompt')));
      await axeBoth('#install-offer', 'install offer');
      await click(sizeName === 'phone' ? '#nav-review-btn' : '#open-review-btn');
      check(`${sizeName}: the dock is hidden on Review`, await waitFor(async () => await exists('#close-review-btn') && !(await exists('#offer-dock')), 4000));
      await click('#close-review-btn');
      await sleep(800);
      check(`${sizeName}: …and back after it`, await waitFor(() => exists('#install-offer'), 3000));
      await click('#install-offer-not-now');
      await sleep(400);
      check(`${sizeName}: Not now hides the install offer`, !(await exists('#install-offer')));
      check(`${sizeName}: …once, remembered`, (await settings()).installOffer?.times === 1, (await settings()).installOffer);
      check(`${sizeName}: …counted`, await waitFor(() => named('install_offer', mark).some((e) => e.properties?.action === 'dismiss')));
      await open('/', size);
      await sleep(3500);
      check(`${sizeName}: not again within the week`, !(await exists('#install-offer')));
      await setSettings({ installOffer: { times: 1, lastAt: Date.now() - 8 * 24 * 60 * 60 * 1000 } });
      await open('/', size);
      check(`${sizeName}: a week later it comes back once`, await waitFor(() => exists('#install-offer'), 5000));
      await evaluate(`window.__outcome = 'dismissed'; true`);
      await click('#install-offer-install');
      await sleep(600);
      check(`${sizeName}: Install opens the browser's install prompt`, await evaluate('window.__prompted === true'));
      check(`${sizeName}: cancelling the browser's dialog counts as the second Not now: never again`, (await settings()).installOffer?.times === 2 && !(await exists('#install-offer')), (await settings()).installOffer);
      check(`${sizeName}: …counted as cancel`, await waitFor(() => named('install_offer', mark).some((e) => e.properties?.action === 'cancel')));
      // Accepted on its first showing: never offered again, counted as install.
      await fresh({ panna_visited: '1', panna_tours: { welcomeDone: true, tipsOff: true }, panna_history: (() => { const t = Date.now() - 60000; return [{ normalized: 'calm', headword: 'Calm', meaning_hi: 'शांत', first_at: t, last_at: t, count: 2, lookups: [t, t + 1000], source: 'search', page: null }]; })(), panna_settings: { bookplateOffer: 'done' } });
      await open('/', size);
      check(`${sizeName}: the install offer shows for a reader with two lookups`, await waitFor(() => exists('#install-offer'), 5000));
      mark = events().length;
      await evaluate(`window.__outcome = 'accepted'; true`);
      await click('#install-offer-install');
      await sleep(600);
      check(`${sizeName}: accepting the browser's dialog: never offered again`, (await settings()).installOffer?.times === 2 && !(await exists('#install-offer')), (await settings()).installOffer);
      check(`${sizeName}: …counted as install`, await waitFor(() => named('install_offer', mark).some((e) => e.properties?.action === 'install')));
      await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: fakePrompt });

      // A browser that can't install (no prompt, not an iPhone): no install offer, whatever the lookups.
      const twoLookups = (() => { const t = Date.now() - 60000; return [{ normalized: 'calm', headword: 'Calm', meaning_hi: 'शांत', first_at: t, last_at: t, count: 2, lookups: [t, t + 1000], source: 'search', page: null }]; })();
      const { identifier: noPrompt } = await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.addEventListener('beforeinstallprompt', (e) => e.stopImmediatePropagation(), true);` });
      await fresh({ panna_visited: '1', panna_tours: { welcomeDone: true, tipsOff: true }, panna_history: twoLookups, panna_settings: { bookplateOffer: 'done' } });
      await open('/', size);
      await sleep(3500);
      check(`${sizeName}: no way to install: no install offer`, !(await exists('#install-offer')));
      await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: noPrompt });

      // Inside the Play app: Chrome opens it with an android-app:// referrer. Even if an install prompt fires there, and
      // the same reader in a browser tab would get the install offer (above), it is never offered; a reload, which has
      // no such referrer, still knows. Every event is counted with surface = twa.
      const { identifier: twaPrompt } = await send('Page.addScriptToEvaluateOnNewDocument', { source: `
        window.__fired = 0;
        window.addEventListener('beforeinstallprompt', (e) => { if (!e.__fake) e.stopImmediatePropagation(); }, true);
        window.__fire = () => { const e = new Event('beforeinstallprompt'); e.__fake = true; e.prompt = async () => {};
          Object.defineProperty(e, 'userChoice', { get: () => Promise.resolve({ outcome: 'dismissed' }) }); window.__fired++; window.dispatchEvent(e); };
        window.addEventListener('load', () => { for (const t of [300, 1500, 3000]) setTimeout(window.__fire, t); });` });
      await fresh({ panna_visited: '1', panna_tours: { welcomeDone: true, tipsOff: true }, panna_history: twoLookups, panna_settings: { bookplateOffer: 'done' } });
      mark = events().length;
      await open('/', size, TWA_REFERRER);
      check(`${sizeName}, Play app: the page sees the android-app:// referrer`, await evaluate('document.referrer') === TWA_REFERRER, await evaluate('document.referrer'));
      await sleep(3500);
      check(`${sizeName}, Play app: the install prompt fired`, await evaluate('window.__fired') === 3, await evaluate('window.__fired'));
      check(`${sizeName}, Play app: no install offer`, !(await exists('#install-offer')));
      check(`${sizeName}, Play app: remembered for the session`, await evaluate(`sessionStorage.getItem('panna_surface')`) === 'twa');
      check(`${sizeName}, Play app: events are counted with surface = twa`, await waitFor(() => named('$pageview', mark).length > 0)
        && events().slice(mark).filter((e) => !e.event.startsWith('$set')).every((e) => e.properties?.surface === 'twa'),
        events().slice(mark).map((e) => [e.event, e.properties?.surface]));
      check(`${sizeName}, Play app: …and so is the reading profile`, sets(mark).some((s) => s.surface === 'twa'), sets(mark));
      await open('/', size);
      check(`${sizeName}, Play app: a reload has no android-app:// referrer`, !(await evaluate('document.referrer')).startsWith('android-app://'), await evaluate('document.referrer'));
      await sleep(3500);
      check(`${sizeName}, Play app: …and still no install offer`, await evaluate('window.__fired') === 3 && !(await exists('#install-offer')), await evaluate('window.__fired'));
      await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: twaPrompt });

      // iPhone Safari: the Share steps, with Got it only.
      if (sizeName === 'phone') {
        const ua = await evaluate('navigator.userAgent');
        await send('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
        const { identifier: noPrompt2 } = await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.addEventListener('beforeinstallprompt', (e) => e.stopImmediatePropagation(), true);` });
        await fresh({ panna_visited: '1', panna_tours: { welcomeDone: true, tipsOff: true }, panna_history: twoLookups, panna_settings: { bookplateOffer: 'done' } });
        await open('/', size);
        check('iPhone: the install offer gives the Share steps', await waitFor(() => exists('#install-offer'), 5000) && /Add to Home Screen/.test((await text('#install-offer')) ?? ''), await text('#install-offer'));
        check('iPhone: …with Got it, and no Install button', !(await exists('#install-offer-install')) && (await text('#install-offer-not-now')) === 'Got it');
        check('iPhone: …counted with the ios platform', await waitFor(() => named('install_offer').some((e) => e.properties?.action === 'shown' && e.properties?.platform === 'ios')));
        await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: noPrompt2 });
        await send('Emulation.setUserAgentOverride', { userAgent: ua });
      }
    }
  } finally {
    socket?.close();
    if (edge.pid) spawnSync('taskkill', ['/PID', String(edge.pid), '/T', '/F'], { stdio: 'ignore' });
    spawnSync('powershell', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -like '*${path.basename(USER_DATA)}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`], { stdio: 'ignore' });
    await sleep(500);
    try { fs.rmSync(USER_DATA, { recursive: true, force: true }); } catch {}
  }
  console.log(`\n${checks - failures}/${checks} checks passed`);
  process.exit(failures ? 1 : 0);
}

main().catch((error) => { console.error(error); process.exit(1); });
