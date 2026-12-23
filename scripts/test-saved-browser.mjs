// Saved screen: words grouped by date, marked pages, pencil notes, remove with Undo, Back, at desktop and phone sizes.
// Usage: node scripts/test-saved-browser.mjs   (needs the app running on localhost:3000)
import { spawn, spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
// The page Camel is on: tests open it to tap a known entry (page numbers change when the book grows).
const CAMEL_PAGE = new Database('data/dictionary.db', { readonly: true })
  .prepare("SELECT page_number FROM entries WHERE normalized = 'camel'").get().page_number;

const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9325 + Number(process.env.PANNA_CDP_OFFSET || 0);
const BASE = process.env.PANNA_BASE || 'http://localhost:3000';
const USER_DATA = path.join(process.cwd(), 'scratch', `panna-saved-edge-${process.pid}-${Date.now()}`);
let checks = 0;
let failures = 0;
function check(label, ok, detail) {
  checks++;
  if (ok) console.log(`✓ ${label}`);
  else { failures++; console.error(`✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// View Transitions started from now on (W6): for each, what <html> said and what was named (with where) as it started,
// and what is still named once it is over.
const VT_WATCH = `(() => { if (window.__vtLog) { window.__vtLog.length = 0; return true; } window.__vtLog = [];
  const orig = document.startViewTransition?.bind(document); if (!orig) return false;
  const named = () => [...document.querySelectorAll('body *')].flatMap((e) => { const n = getComputedStyle(e).viewTransitionName;
    return n && n !== 'none' ? [{ name: n, id: e.id, cls: typeof e.className === 'string' ? e.className : '', text: e.textContent.trim(), top: Math.round(e.getBoundingClientRect().top) }] : []; });
  document.startViewTransition = (cb) => {
    const html = document.documentElement, rec = { kind: html.dataset.vt ?? null, named: named() };
    window.__vtLog.push(rec);
    const t = orig(cb);
    t.ready.catch((e) => { rec.error = String(e?.message ?? e); });
    t.finished.then(() => setTimeout(() => { rec.after = { kind: html.dataset.vt ?? null, named: named() }; }, 50));
    return t; };
  return true; })()`;
// The transitions logged since VT_WATCH, once each one is over (up to 3 s).
const VT_LOG = `(async () => { const t0 = performance.now();
  while (performance.now() - t0 < 3000 && !(window.__vtLog.length && window.__vtLog.every((r) => r.after || r.error))) await new Promise((r) => setTimeout(r, 20));
  return window.__vtLog; })()`;
// A glide (W6) that named only `cls` with `text` as it started, and left only the card's title named once over.
const glidOnly = (log, cls, text) => {
  const g = log.filter((r) => r.kind === 'glide');
  return g.length === 1 && !g[0].error && g[0].named.length === 1 && g[0].named[0].name === 'word-headword' && g[0].named[0].cls.split(' ').includes(cls)
    && g[0].named[0].text === text && g[0].after?.kind === null && g[0].after.named.length === 1 && g[0].after.named[0].id === 'word-sheet-title';
};
// Measures `measure` (an expression that may use `el`) while an animation on `target` (an expression for the element, its subtree
// included) is running and has played at least `minMs`, whatever the machine's speed: it reads the animation's own clock, so
// no fixed wait is left to guess. Null if none got that far in 3 s.
const midwayScript = (target, measure, minMs = 30) => `(async () => { const t0 = performance.now();
  while (performance.now() - t0 < 3000) { const el = (${target});
    const a = el && el.getAnimations({ subtree: true }).find((x) => x.playState === 'running' && Number(x.currentTime) >= ${minMs});
    if (a) return (${measure}); await new Promise(requestAnimationFrame); } return null; })()`;

async function main() {
  const edge = spawn(EDGE_PATH, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${USER_DATA}`,
    '--disable-gpu', '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
  let socket;
  try {
    let endpoint;
    for (let i = 0; i < 40 && !endpoint; i++) {
      await sleep(250);
      try { endpoint = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((t) => t.type === 'page')?.webSocketDebuggerUrl; }
      catch {}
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
    const key = async (keyName, code = keyName, text) => {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: keyName, code, text });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: keyName, code });
    };
    const open = async (url, size) => {
      await send('Emulation.setDeviceMetricsOverride', { width: size.width, height: size.height, deviceScaleFactor: 1, mobile: size.mobile });
      await send('Page.navigate', { url: `${BASE}${url}` });
      for (let i = 0; i < 60; i++) {
        await sleep(250);
        try {
          if (await evaluate(`(() => { const el = document.querySelector('#lookup-input'); return Boolean(el && document.querySelector('.entry-text') && Object.keys(el).some((k) => k.startsWith('__reactFiber$'))); })()`)) return true;
        } catch {}
      }
      return false;
    };
    const visible = (selector) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; })()`);
    await send('Page.enable');
    await send('Runtime.enable');
    // Console messages about view transitions (a duplicate view-transition-name, a transition that failed).
    const vtErrors = [];
    socket.addEventListener('message', (event) => {
      const m = JSON.parse(event.data);
      const text = m.method === 'Log.entryAdded' ? m.params.entry.text
        : m.method === 'Runtime.exceptionThrown' ? (m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text)
        : m.method === 'Runtime.consoleAPICalled' ? m.params.args.map((a) => a.value ?? a.description).join(' ') : '';
      if (/view-transition|transition was/i.test(text)) vtErrors.push(text);
    });
    await send('Log.enable');

    const DAY = 24 * 60 * 60 * 1000;
    // Saved items as the app stores them, with known save times.
    const seed = () => evaluate(`(async () => {
      const word = async (h) => (await (await fetch('/api/word/' + h)).json()).entry;
      const now = Date.now();
      const words = [
        { ...(await word('Camel')), saved_at: now - 60000 },
        { ...(await word('Ceremony')), saved_at: now - ${DAY} - 60000 },
        { ...(await word('About')) },
      ];
      localStorage.setItem('panna_saved_words', JSON.stringify(words));
      localStorage.setItem('panna_bookmarks', JSON.stringify([16]));
      localStorage.setItem('panna_dog_ears', JSON.stringify([23]));
      localStorage.setItem('panna_marginalia', JSON.stringify([{ id: 'n1', page_number: 18, text: 'learn this one', color: 'blue', created_at: now }]));
      return true;
    })()`);
    const saved = () => evaluate(`(() => {
      const s = document.querySelector('#saved-screen');
      if (!s) return null;
      return {
        text: s.innerText,
        groups: [...s.querySelectorAll('.ui-list-group')].map((g) => g.textContent),
        tabs: [...s.querySelectorAll('.saved-tabs [role="radio"]')].map((r) => r.textContent),
        rows: [...s.querySelectorAll('.saved-hw, .saved-note')].map((e) => e.textContent),
      };
    })()`);
    const tab = async (name) => { await evaluate(`[...document.querySelectorAll('#saved-screen .saved-tabs [role="radio"]')].find((r) => r.textContent.startsWith('${name}')).click(); true`); await sleep(200); };
    const openSaved = async (sizeName) => {
      await evaluate(`document.querySelector(${JSON.stringify(sizeName === 'phone' ? '#nav-saved-btn' : '#open-bookmarks-btn')}).click(); true`);
      await sleep(400);
    };

    for (const [sizeName, size] of [['desktop', { width: 1440, height: 900, mobile: false }], ['phone', { width: 390, height: 844, mobile: true }]]) {
      check(`${sizeName}: app hydrates`, await open(`/page/${CAMEL_PAGE}`, size));
      await seed();
      check(`${sizeName}: reloads with saved items`, await open(`/page/${CAMEL_PAGE}`, size));

      await openSaved(sizeName);
      let s = await saved();
      check(`${sizeName}: Saved opens as a screen and the book is hidden`, Boolean(s) && !(await visible('.entry-text')));
      check(`${sizeName}: tabs show counts`, s?.tabs.join('|') === 'Words · 3|Pages · 2|Notes · 1|History · 0', s?.tabs);
      check(`${sizeName}: words are grouped by when they were saved`, s?.groups.join('|') === 'Today|Yesterday|Earlier' && s.rows.join('|') === 'Camel|Ceremony|About', s);
      check(`${sizeName}: each word shows its Hindi meaning`, s?.text.includes('ऊँट') && s.text.includes('समारोह'));
      check(`${sizeName}: nothing overflows sideways`, await evaluate(`document.documentElement.scrollWidth <= innerWidth`));
      if (sizeName === 'phone') check('phone: Saved tab is current', await evaluate(`document.querySelector('#nav-saved-btn').getAttribute('aria-current') === 'page'`));
      else check('desktop: header Saved button shows it is active', await evaluate(`document.querySelector('#open-bookmarks-btn').getAttribute('aria-pressed') === 'true'`));

      const ROWFIND = `[...document.querySelectorAll('#saved-screen .saved-item')].find((e) => e.textContent.startsWith('Camel'))`;
      const rowH = `(() => { const r = [...document.querySelectorAll('#saved-screen .saved-item')].find((e) => e.textContent.startsWith('Camel')); return r ? Math.round(r.getBoundingClientRect().height) : null; })()`;
      const fullH = await evaluate(rowH);
      await evaluate(`document.querySelector('[aria-label="Remove Camel from saved words"]').click(); true`);
      const midH = await evaluate(midwayScript(`${ROWFIND}`, `Math.round(el.getBoundingClientRect().height)`, 40));
      check(`${sizeName}: a removed word's row is folding shut (SV2), not yet gone`, midH !== null && midH > 0 && midH < fullH, { fullH, midH });
      await sleep(600);
      s = await saved();
      const toastBox = await evaluate(`(() => { const t = document.querySelector('.saved-toast'); if (!t) return null; const r = t.getBoundingClientRect(); const bar = document.querySelector('.app-bottomnav'); const b = bar && getComputedStyle(bar).display !== 'none' ? bar.getBoundingClientRect().top : innerHeight; return { text: t.innerText, bottom: r.bottom, limit: b }; })()`);
      check(`${sizeName}: removing a word shows an Undo message`, !s?.rows.includes('Camel') && toastBox?.text.includes('Removed “Camel”') && toastBox.text.includes('Undo'), toastBox);
      check(`${sizeName}: the Undo message is not hidden behind the bottom bar`, toastBox && toastBox.bottom <= toastBox.limit, toastBox);
      await evaluate(`document.querySelector('.saved-undo').click(); true`);
      const unfoldH = await evaluate(midwayScript(`${ROWFIND}`, `Math.round(el.getBoundingClientRect().height)`, 30));
      check(`${sizeName}: Undo unfolds the row (SV2)`, unfoldH !== null && unfoldH < fullH, { fullH, unfoldH });
      const toastOut = await evaluate(midwayScript(`document.querySelector('.saved-toast')`, `(() => { const t = el; const cs = getComputedStyle(t);
        return { state: t.dataset.state, inert: t.inert, anim: [cs.animationName, cs.animationDuration, cs.animationTimingFunction].join(' ') }; })()`, 10));
      check(`${sizeName}: the Undo message slides away (154 ms, ease-in), no longer usable as it goes`,
        toastOut?.state === 'closing' && toastOut.inert && toastOut.anim === 'saved-toast-out 0.154s cubic-bezier(0.4, 0, 1, 1)', toastOut);
      await sleep(300);
      check(`${sizeName}: …then it is gone`, !(await evaluate(`Boolean(document.querySelector('.saved-toast'))`)));
      check(`${sizeName}: Undo puts the word back, in its group`, (await saved())?.rows[0] === 'Camel'
        && await evaluate(`JSON.parse(localStorage.getItem('panna_saved_words')).some((w) => w.headword === 'Camel')`));

      // SV1: one pill under the chosen segment; it slides when the choice changes and is right after a resize and on first draw.
      const pillExpr = (sel) => `(() => { const seg = document.querySelector(${JSON.stringify(sel)}); const pill = seg.querySelector('.ui-seg-pill');
        const b = seg.querySelector('[aria-checked="true"]'); const m = new DOMMatrix(getComputedStyle(pill).transform);
        return { left: m.e, right: seg.clientWidth - m.e - m.a * 100, want: [b.offsetLeft, seg.clientWidth - b.offsetLeft - b.offsetWidth], moving: pill.getAnimations().length }; })()`;
      const pillState = (sel) => evaluate(pillExpr(sel));
      const pillAt = (st) => Math.abs(st.left - st.want[0]) < 1.5 && Math.abs(st.right - st.want[1]) < 1.5;
      let ps = await pillState('.saved-tabs .ui-seg');
      check(`${sizeName}: Saved opens with its pill already under Words, not moving (SV1)`, pillAt(ps) && ps.moving === 0, ps);
      check(`${sizeName}: the list has not faded on the first draw`, await evaluate(`!document.querySelector('.saved-swap')?.hasAttribute('data-swapped')`));
      await evaluate(`[...document.querySelectorAll('#saved-screen .saved-tabs [role="radio"]')].find((r) => r.textContent.startsWith('Pages')).click(); true`);
      const midPill = await evaluate(midwayScript(`document.querySelector('.saved-tabs .ui-seg .ui-seg-pill')`,
        `({ ps: ${pillExpr('.saved-tabs .ui-seg')}, fade: (() => { const e = document.querySelector('.saved-swap'); const cs = getComputedStyle(e); return [e.hasAttribute('data-swapped'), cs.animationName, cs.animationDuration].join(' '); })() })`, 30));
      ps = midPill?.ps;
      const fadeNow = midPill?.fade;
      check(`${sizeName}: the pill slides to Pages (mid-slide)`, ps && !pillAt(ps) && ps.left > 0 && ps.moving > 0, ps);
      check(`${sizeName}: the list cross-fades over 120 ms when the segment changes`, fadeNow === 'true motion-fade-in 0.12s', fadeNow);
      await sleep(400);
      ps = await pillState('.saved-tabs .ui-seg');
      check(`${sizeName}: the pill ends under Pages`, pillAt(ps) && ps.moving === 0, ps);
      for (const w of sizeName === 'phone' ? [340, 412] : [1200, 1440]) {
        await send('Emulation.setDeviceMetricsOverride', { width: w, height: size.height, deviceScaleFactor: 1, mobile: size.mobile });
        await sleep(450);
        ps = await pillState('.saved-tabs .ui-seg');
        check(`${sizeName}: after a resize to ${w} px the pill is still under Pages`, pillAt(ps), ps);
      }
      await send('Emulation.setDeviceMetricsOverride', { width: size.width, height: size.height, deviceScaleFactor: 1, mobile: size.mobile });
      await tab('Words');
      await sleep(300);
      await evaluate(`[...document.querySelectorAll('.saved-filter [role="radio"]')].find((r) => r.textContent.startsWith('New')).click(); true`);
      await sleep(400);
      ps = await pillState('.saved-filter .ui-seg');
      check(`${sizeName}: the All / New / Learning / Mastered pill follows its choice`, pillAt(ps) && ps.left > 0, ps);
      await evaluate(`[...document.querySelectorAll('.saved-filter [role="radio"]')].find((r) => r.textContent.startsWith('All')).click(); true`);
      await sleep(400);

      // P2: the phone bar's brass marker slides under the current tab.
      if (sizeName === 'phone') {
        const markExpr = `(() => { const nav = document.querySelector('.app-bottomnav'); const m = nav.querySelector('.app-bottomnav-mark'); const t = nav.querySelector('[aria-current="page"]');
          const x = new DOMMatrix(getComputedStyle(m).transform).m41; return { x, want: t.offsetLeft + t.offsetWidth * 0.3, w: m.offsetWidth, wantW: t.offsetWidth * 0.4, moving: m.getAnimations().length, op: getComputedStyle(m).opacity }; })()`;
        const markState = () => evaluate(markExpr);
        let ms = await markState();
        check('phone: the marker sits over the Saved tab, not moving', Math.abs(ms.x - ms.want) < 1.5 && Math.abs(ms.w - ms.wantW) < 1.5 && ms.moving === 0 && ms.op === '1', ms);
        await evaluate(`document.querySelector('#nav-book-btn').click(); true`);
        ms = await evaluate(midwayScript(`document.querySelector('.app-bottomnav-mark')`, markExpr, 30));
        check('phone: the marker slides to Book (mid-slide)', ms && ms.moving > 0 && ms.x > ms.want + 1 && ms.x < ms.want + 400, ms);
        await sleep(400);
        ms = await markState();
        check('phone: the marker ends over Book', Math.abs(ms.x - ms.want) < 1.5 && ms.moving === 0, ms);
        await send('Emulation.setDeviceMetricsOverride', { width: 340, height: size.height, deviceScaleFactor: 1, mobile: true });
        await sleep(450);
        ms = await markState();
        check('phone: after a resize the marker is still over the current tab', Math.abs(ms.x - ms.want) < 1.5 && Math.abs(ms.w - ms.wantW) < 1.5, ms);
        await send('Emulation.setDeviceMetricsOverride', { width: size.width, height: size.height, deviceScaleFactor: 1, mobile: true });
        await sleep(300);
        await openSaved('phone');
        ms = await markState();
        check('phone: back on Saved the marker is over Saved again', Math.abs(ms.x - ms.want) < 1.5, ms);
        // Before the marker is placed (the server's page, before hydration) the old ::before shows the current tab.
        const before = await evaluate(`(() => { const nav = document.querySelector('.app-bottomnav'); const t = nav.querySelector('[aria-current="page"]');
          const had = nav.hasAttribute('data-mark'); nav.removeAttribute('data-mark');
          const c = getComputedStyle(t, '::before'); const out = { had, content: c.content, h: c.height, bg: c.backgroundColor };
          nav.setAttribute('data-mark', ''); const c2 = getComputedStyle(t, '::before').content; return { ...out, after: c2 }; })()`);
        check('phone: before the marker is placed the current tab shows the plain mark, and not after', before.had && before.content === '""' && before.h === '2px' && before.after === 'none', before);
        // Coming back from the study guide: the marker was hidden there, so it appears at once on the tab, with no slide.
        await evaluate(`document.querySelector('#menu-btn').click(); true`);
        await sleep(500);
        await evaluate(`document.querySelector('#learn-btn')?.click(); true`);
        await sleep(800);
        const hidden = await evaluate(`(() => { const m = document.querySelector('.app-bottomnav-mark'); return { op: getComputedStyle(m).opacity, tab: document.querySelector('.app-bottomnav [aria-current="page"]')?.id ?? null }; })()`);
        await evaluate(`document.querySelector('#nav-book-btn').click(); true`);
        await sleep(60);
        ms = await markState();
        check('phone: from the study guide the marker is placed at once (no slide from the old tab)', hidden?.op === '0' && hidden.tab === null && ms.moving === 0 && ms.op === '1' && Math.abs(ms.x - ms.want) < 1.5, { hidden, ms });
        await sleep(300);
        await openSaved('phone');
      }

      // SV2 under Off: the row fades over 120 ms and does not fold; the segment pill jumps (the global cut makes its slide instant).
      if (sizeName === 'desktop') {
        await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
        await sleep(200);
        const rowOpacity = `(() => { const r = [...document.querySelectorAll('#saved-screen .saved-item')].find((e) => e.textContent.startsWith('Camel')); return r ? [Math.round(r.getBoundingClientRect().height), +getComputedStyle(r).opacity] : null; })()`;
        const still = await evaluate(rowOpacity);
        await evaluate(`document.querySelector('[aria-label="Remove Camel from saved words"]').click(); true`);
        const fading = await evaluate(midwayScript(`[...document.querySelectorAll('#saved-screen .saved-item')].find((e) => e.textContent.startsWith('Camel'))`,
          `[Math.round(el.getBoundingClientRect().height), +getComputedStyle(el).opacity]`, 30));
        check('desktop: with motion Off the removed row fades without folding', fading && fading[0] === still[0] && fading[1] < 1, { still, fading });
        await sleep(400);
        check('desktop: …and is then gone', (await evaluate(rowOpacity)) === null);
        await evaluate(`document.querySelector('.saved-undo').click(); true`);
        await sleep(500);
        await send('Emulation.setEmulatedMedia', { features: [] });
        await sleep(200);
      }

      await tab('Pages');
      s = await saved();
      check(`${sizeName}: Pages lists the ribbon spread and the folded page`, s?.text.includes('Pages 16–17') && s.text.includes('Ribbon') && s.text.includes('Page 23') && s.text.includes('Folded corner'), s?.text);
      await sleep(600);
      const covers = await evaluate(`[...document.querySelectorAll('#saved-screen .saved-sub')].map((e) => e.textContent)`);
      const spread = await evaluate(`(async () => { const [l, r] = await Promise.all([16, 17].map(async (n) => (await fetch('/api/page/' + n)).json())); return l.first_headword + ' – ' + r.last_headword; })()`);
      check(`${sizeName}: each page shows the words it covers (a ribbon spans both pages)`, covers[0] === spread && covers.every((c) => / – /.test(c)), { covers, spread });
      await tab('Notes');
      s = await saved();
      check(`${sizeName}: Notes shows the pencil note and its page`, s?.text.includes('learn this one') && s.text.includes('on page 18'), s?.text);

      await tab('Words');
      await evaluate(`document.activeElement?.blur(); true`);
      await key('ArrowRight');
      await sleep(600);
      check(`${sizeName}: arrow keys do not turn the hidden book's pages`, await evaluate(`location.pathname`) === `/page/${CAMEL_PAGE}`, await evaluate('location.pathname'));
      await evaluate(VT_WATCH);
      await evaluate(`[...document.querySelectorAll('#saved-screen .saved-open')].find((b) => b.textContent.startsWith('Ceremony')).click(); true`);
      let glides = await evaluate(VT_LOG);
      await sleep(300);
      check(`${sizeName}: tapping a saved word opens its sheet over Saved`,
        await evaluate(`document.querySelector('#word-sheet-title')?.textContent === 'Ceremony' && Boolean(document.querySelector('#saved-screen'))`));
      check(`${sizeName}: W6: its headword glides into the card: only the tapped row's headword is named as it starts, and only the card's title after`,
        glidOnly(glides, 'saved-hw', 'Ceremony'), glides);
      await evaluate(`document.querySelector('#see-on-page-btn').click(); true`);
      await sleep(1800);
      check(`${sizeName}: "See on page" goes back to the book at that word`,
        !(await saved()) && await evaluate(`[...document.querySelectorAll('.pencil-underlined')].some((e) => e.textContent.trim() === 'Ceremony')`));

      await openSaved(sizeName);
      await evaluate(`history.back(); true`);
      await sleep(500);
      check(`${sizeName}: the Back button closes Saved`, !(await saved()) && await visible('.entry-text'));

      await openSaved(sizeName);
      await tab('Pages');
      await evaluate(`[...document.querySelectorAll('#saved-screen .saved-open')].find((b) => b.textContent.startsWith('Page 23')).click(); true`);
      await sleep(1800);
      check(`${sizeName}: tapping a saved page turns the book to it`, !(await saved()) && await evaluate(`location.pathname === '/page/23'`), await evaluate('location.pathname'));

      // W6 from History: the tapped row (the second) moves to the top as the card opens; the glide starts where it was tapped.
      await evaluate(`(() => { const now = Date.now(), row = (normalized, headword, meaning_hi, at) => ({ normalized, headword, meaning_hi, first_at: at, last_at: at, count: 1, lookups: [at], source: 'search', page: null });
        localStorage.setItem('panna_history', JSON.stringify([row('camel', 'Camel', 'ऊँट', now - 60000), row('ceremony', 'Ceremony', 'समारोह', now - 120000)])); return true; })()`);
      await open(`/page/${CAMEL_PAGE}`, size);
      await openSaved(sizeName);
      await tab('History');
      const tappedTop = await evaluate(`Math.round([...document.querySelectorAll('#saved-screen .history-hw')].find((e) => e.textContent === 'Ceremony').getBoundingClientRect().top)`);
      await evaluate(VT_WATCH);
      await evaluate(`[...document.querySelectorAll('.history-row')].find((r) => r.querySelector('.history-hw')?.textContent === 'Ceremony').querySelector('.history-open').click(); true`);
      glides = await evaluate(VT_LOG);
      await sleep(300);
      check(`${sizeName}: W6: a History row's headword glides into the card, named only on that row, from where it was tapped`,
        (await evaluate(`document.querySelector('#word-sheet-title')?.textContent`)) === 'Ceremony' && glidOnly(glides, 'history-hw', 'Ceremony')
          && glides.find((r) => r.kind === 'glide')?.named[0].top === tappedTop, { glides, tappedTop });
      await key('Escape');
      await sleep(500);
      check(`${sizeName}: no view-transition errors in the console`, vtErrors.length === 0, vtErrors);

      await evaluate(`['panna_saved_words', 'panna_bookmarks', 'panna_dog_ears', 'panna_marginalia', 'panna_history'].forEach((k) => localStorage.removeItem(k)); true`);
      await open(`/page/${CAMEL_PAGE}`, size);
      await openSaved(sizeName);
      s = await saved();
      check(`${sizeName}: empty Saved explains how to save words`, s?.text.includes('Nothing saved yet') && s.text.includes('Save word'), s?.text);
      await evaluate(`document.querySelector(${JSON.stringify(sizeName === 'phone' ? '#nav-book-btn' : '#close-saved-btn')}).click(); true`);
      await sleep(400);
      check(`${sizeName}: ${sizeName === 'phone' ? 'Book tab' : '"Back to the book"'} returns to the page`, !(await saved()) && await visible('.entry-text'));
    }
  } finally {
    if (socket) { try { socket.send(JSON.stringify({ id: 999999, method: 'Browser.close' })); } catch {} socket.close(); }
    if (edge.pid) spawnSync('taskkill', ['/PID', String(edge.pid), '/T', '/F'], { stdio: 'ignore' });
    await sleep(500);
    try { fs.rmSync(USER_DATA, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 }); } catch {}
  }
  console.log(`Saved screen: ${checks - failures}/${checks} checks passed.`);
  if (failures) process.exitCode = 1;
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
