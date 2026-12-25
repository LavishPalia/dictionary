// App chrome (redesign step 2): header, ⋯ menu and phone bottom bar, at desktop and phone sizes.
// Usage: node scripts/test-shell-browser.mjs   (needs the app running on localhost:3000)
import { spawn, spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
// The page Camel is on: tests open it to tap a known entry (page numbers change when the book grows).
const CAMEL_PAGE = new Database('data/dictionary.db', { readonly: true })
  .prepare("SELECT page_number FROM entries WHERE normalized = 'camel'").get().page_number;

const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9315 + Number(process.env.PANNA_CDP_OFFSET || 0);
const BASE = process.env.PANNA_BASE || 'http://localhost:3000';
const USER_DATA = path.join(process.cwd(), 'scratch', `panna-shell-edge-${process.pid}-${Date.now()}`);
let checks = 0;
let failures = 0;
function check(label, ok, detail) {
  checks++;
  if (ok) console.log(`✓ ${label}`);
  else { failures++; console.error(`✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// View Transitions started from now on (T3): for each, what <html> said and what was named as it started, the transition's
// own animations once ready (and whether the bar's old picture is hidden), and what is still named once it is over.
const VT_WATCH = `(() => { if (window.__vtLog) { window.__vtLog.length = 0; return true; } window.__vtLog = [];
  const orig = document.startViewTransition?.bind(document); if (!orig) return false;
  const named = () => [...document.querySelectorAll('body *')].flatMap((e) => { const n = getComputedStyle(e).viewTransitionName;
    return n && n !== 'none' ? [n + '@' + (e.id || (typeof e.className === 'string' ? e.className.split(' ')[0] : e.tagName))] : []; });
  document.startViewTransition = (cb) => {
    const html = document.documentElement, rec = { kind: html.dataset.vt ?? null, slide: html.getAttribute('data-vt-slide'), named: named() };
    window.__vtLog.push(rec);
    const t = orig(cb);
    t.ready.then(() => { rec.anims = document.getAnimations().filter((a) => a.effect?.pseudoElement?.startsWith('::view-transition'))
      .map((a) => a.effect.pseudoElement + ' ' + a.animationName + ' ' + Math.round(a.effect.getComputedTiming().duration)).sort();
      rec.barOld = getComputedStyle(html, '::view-transition-old(place-bar)').display; }, (e) => { rec.error = String(e?.message ?? e); });
    t.finished.then(() => setTimeout(() => { rec.after = { kind: html.dataset.vt ?? null, slide: html.getAttribute('data-vt-slide'), named: named() }; }, 50));
    return t; };
  return true; })()`;
// The transitions logged since VT_WATCH, once each one is over (up to 3 s).
const VT_LOG = `(async () => { const t0 = performance.now();
  while (performance.now() - t0 < 3000 && !(window.__vtLog.length && window.__vtLog.every((r) => r.after || r.error))) await new Promise((r) => setTimeout(r, 20));
  return window.__vtLog; })()`;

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
    // One trip to another place: the tab's button is clicked; returns the transitions it started and whether `screen` showed.
    const move = async (button, screen) => {
      await evaluate(VT_WATCH);
      await evaluate(`document.querySelector(${JSON.stringify(button)}).click(); true`);
      const log = await evaluate(VT_LOG);
      return { log, shown: await evaluate(`Boolean(document.querySelector(${JSON.stringify(screen)}))`) };
    };
    const pickMotion = async (id) => {
      await evaluate(`document.querySelector('#menu-btn').click(); true`);
      await sleep(300);
      await evaluate(`document.querySelector('#${id}').click(); true`);
      await key('Escape');
      await sleep(500);
    };
    const anims = (rec) => (rec?.anims ?? []).join(' | ');

    // ── Desktop ──────────────────────────────────────────────
    const desktop = { width: 1440, height: 900, mobile: false };
    check('desktop: app hydrates', await open(`/page/${CAMEL_PAGE}`, desktop));
    check('desktop: wordmark, search, Saved and ⋯ are visible',
      (await visible('.app-wordmark')) && (await visible('#lookup-input')) && (await visible('#open-bookmarks-btn')) && (await visible('#menu-btn')));
    check('desktop: no bottom bar', !(await visible('.app-bottomnav')));

    await evaluate(`document.activeElement?.blur(); document.body.focus(); true`);
    await key('/', 'Slash', '/');
    check('desktop: "/" focuses the search box', await evaluate(`document.activeElement?.id === 'lookup-input'`));
    check('desktop: "/" is not typed into the box', await evaluate(`document.querySelector('#lookup-input').value === ''`));
    await evaluate(`document.activeElement.blur(); true`);

    await evaluate(`document.querySelector('#menu-btn').click(); true`);
    await sleep(300);
    check('desktop: ⋯ opens the reading settings dialog', await evaluate(`Boolean(document.querySelector('#reading-menu[role="dialog"]'))`));
    check('desktop: focus moves into the menu', await evaluate(`Boolean(document.activeElement?.closest('#reading-menu'))`));
    check('desktop: the menu row "How to learn with Panna" comes directly after Guided tours',
      await evaluate(`(() => { const rows = [...document.querySelectorAll('#reading-menu .menu-row')]; const i = rows.findIndex((r) => r.id === 'guided-tours-btn'); return i >= 0 && rows[i + 1]?.id === 'learn-btn'; })()`),
      await evaluate(`[...document.querySelectorAll('#reading-menu .menu-row')].map((r) => r.id)`));
    await evaluate(`document.querySelector('[role="radio"][aria-checked="true"]').focus(); true`);
    await key('ArrowRight');
    await sleep(800);
    check('desktop: arrow keys inside the menu do not turn the page', await evaluate(`location.pathname === '/page/${CAMEL_PAGE}'`), await evaluate('location.pathname'));
    check('desktop: arrow keys move the lighting choice from Auto to Day',
      await evaluate(`[...document.querySelectorAll('[role="radio"][aria-checked="true"]')].some((r) => r.textContent === 'Day')`));
    await key('Escape');
    await sleep(300);
    check('desktop: Escape closes the menu and returns focus to ⋯',
      await evaluate(`!document.querySelector('#reading-menu') && document.activeElement?.id === 'menu-btn'`));

    // Go to page lives on the page number now (the ⋯ menu no longer has it).
    await evaluate(`document.querySelector('#page-number-btn').click(); true`);
    await sleep(300);
    await evaluate(`(() => { const input = document.querySelector('#goto-page-input'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(input, '40'); input.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await sleep(100);
    await evaluate(`document.querySelector('#goto-go-btn').click(); true`);
    await sleep(2500);
    check('desktop: Go to from the page number turns to page 40', await evaluate(`location.pathname === '/page/40' && !document.querySelector('#goto-sheet')`), await evaluate('location.pathname'));
    const title = await evaluate('document.title');
    check('desktop: the tab title follows the page', /^Pages 40–41 \(.+ to .+\) — पन्ना \(Panna\)$/.test(title), title);
    const icon = await evaluate(`(async () => { const href = document.querySelector('link[rel="icon"]')?.getAttribute('href'); const res = href && await fetch(href); const ico = await fetch('/favicon.ico'); return { href, type: res?.headers.get('content-type'), ico: ico.ok && ico.url.includes('/icon.svg') }; })()`);
    check('desktop: the site icon is linked, and /favicon.ico leads to it', icon.href?.startsWith('/icon.svg') && icon.type === 'image/svg+xml' && icon.ico, icon);

    await evaluate(`document.querySelector('#menu-btn').click(); true`);
    await sleep(300);
    await evaluate(`document.querySelector('#sounds-switch').click(); true`);
    check('desktop: Page sounds switch toggles', await evaluate(`document.querySelector('#sounds-switch').getAttribute('aria-checked') === 'false'`));
    await key('Escape');
    await sleep(500);

    // ── Moving between places (T3) ──
    check('desktop: this browser has View Transitions (the checks below rely on them)', await evaluate(VT_WATCH));
    let trip = await move('#open-bookmarks-btn', '#saved-screen');
    let rec = trip.log[0];
    check('desktop: Book → Saved is one place transition: a plain 160 ms cross-fade, no slide',
      trip.shown && trip.log.length === 1 && rec.kind === 'place' && !rec.slide && !rec.error
        && anims(rec) === '::view-transition-new(root) place-in 160 | ::view-transition-old(root) place-out 160', trip);
    check('desktop: once it is over, <html> has no transition marks and nothing keeps a view-transition-name',
      rec?.after?.kind === null && rec.after.slide === null && rec.after.named.length === 0, rec?.after);
    trip = await move('#open-review-btn', '#review-screen, .review');
    check('desktop: Saved → Review cross-fades too', trip.log.length === 1 && trip.log[0].kind === 'place' && !trip.log[0].slide, trip.log);
    await pickMotion('motion-off');
    trip = await move('#open-book-btn', '.entry-text');
    check('desktop: Motion Off: the switch is instant, with no transition', trip.shown && trip.log.length === 0, trip);
    await pickMotion('motion-full');
    check('desktop: no view-transition errors in the console', vtErrors.length === 0, vtErrors);

    // ── Phone ────────────────────────────────────────────────
    const phone = { width: 390, height: 844, mobile: true };
    // The menu is measured without its "Install Panna" row, which comes only once the browser has offered to install.
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.addEventListener('beforeinstallprompt', (e) => e.stopImmediatePropagation(), true);` });
    check('phone: app hydrates', await open(`/page/${CAMEL_PAGE}`, phone));
    check('phone: search and ⋯ visible, wordmark and header Saved hidden',
      (await visible('#lookup-input')) && (await visible('#menu-btn')) && !(await visible('.app-wordmark')) && !(await visible('#open-bookmarks-btn')));
    check('phone: bottom bar shows Book (current) and Saved',
      (await visible('#nav-book-btn')) && (await visible('#nav-saved-btn')) && await evaluate(`document.querySelector('#nav-book-btn').getAttribute('aria-current') === 'page'`));
    check('phone: nothing overflows sideways', await evaluate(`document.documentElement.scrollWidth <= innerWidth`), await evaluate('document.documentElement.scrollWidth'));
    const covered = await evaluate(`(async () => {
      window.scrollTo(0, document.documentElement.scrollHeight);
      await new Promise((r) => setTimeout(r, 300));
      const bar = document.querySelector('.app-bottomnav').getBoundingClientRect();
      const turn = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '→').getBoundingClientRect();
      return { barTop: bar.top, turnBottom: turn.bottom };
    })()`);
    check('phone: bottom bar never covers the page-turn buttons', covered && covered.turnBottom <= covered.barTop, covered);
    const tapTargets = await evaluate(`[...document.querySelectorAll('#menu-btn, #nav-book-btn, #nav-saved-btn')].map((b) => { const r = b.getBoundingClientRect(); return Math.min(r.width, r.height); })`);
    check('phone: header and bar buttons are at least 44px', tapTargets.every((s) => s >= 44), tapTargets);

    await evaluate(`document.querySelector('#nav-saved-btn').click(); true`);
    await sleep(400);
    check('phone: Saved tab opens the Saved screen and becomes current',
      await evaluate(`Boolean(document.querySelector('#saved-screen')) && document.querySelector('#nav-saved-btn').getAttribute('aria-current') === 'page'`));
    await evaluate(`document.querySelector('#nav-book-btn').click(); true`);
    await sleep(400);
    check('phone: Book tab returns to the page', await evaluate(`!document.querySelector('#saved-screen') && Boolean(document.querySelector('.entry-text'))`));

    // ── Moving between places (T3): on phones the screen slides the bottom bar's way; the bar and header hold still ──
    trip = await move('#nav-saved-btn', '#saved-screen');
    rec = trip.log[0];
    const SLIDE = '::view-transition-new(root) place-in 160 | ::view-transition-new(root) place-slide-in 160 | ::view-transition-old(root) place-out 160 | ::view-transition-old(root) place-slide-out 160';
    check('phone: Book → Saved (a tab to the right) fades and slides in from the right over 160 ms',
      trip.shown && trip.log.length === 1 && rec.kind === 'place' && rec.slide === 'right' && !rec.error && anims(rec) === SLIDE, trip);
    check('phone: the bottom bar and the header are pictured on their own and do not move (the bar\'s old picture is hidden)',
      rec?.named.includes('place-bar@app-bottomnav') && rec.named.includes('place-header@app-header')
        && !anims(rec).includes('place-bar') && !anims(rec).includes('place-header') && rec.barOld === 'none', rec);
    check('phone: once it is over, nothing keeps a view-transition-name', rec?.after?.kind === null && rec.after.named.length === 0, rec?.after);
    trip = await move('#nav-book-btn', '.entry-text');
    check('phone: Saved → Book (a tab to the left) slides in from the left', trip.log.length === 1 && trip.log[0].slide === 'left' && anims(trip.log[0]) === SLIDE, trip.log);
    await move('#nav-saved-btn', '#saved-screen');
    trip = await move('#saved-learn-link', '#learn-title');
    check('phone: Saved → the study guide (no tab of its own) cross-fades without sliding',
      trip.shown && trip.log.length === 1 && trip.log[0].kind === 'place' && !trip.log[0].slide, trip.log);
    await pickMotion('motion-calm');
    trip = await move('#nav-book-btn', '.entry-text');
    check('phone: Calm: a plain cross-fade, no slide',
      trip.shown && trip.log.length === 1 && !trip.log[0].slide && anims(trip.log[0]) === '::view-transition-new(root) place-in 160 | ::view-transition-old(root) place-out 160', trip.log);
    await pickMotion('motion-off');
    trip = await move('#nav-saved-btn', '#saved-screen');
    check('phone: Off: instant, with no transition', trip.shown && trip.log.length === 0, trip);
    await pickMotion('motion-full');
    await evaluate(`document.querySelector('#nav-book-btn').click(); true`);
    await sleep(500);
    check('phone: no view-transition errors in the console', vtErrors.length === 0, vtErrors);

    await evaluate(`document.querySelector('#menu-btn').click(); true`);
    await sleep(300);
    const sheet = await evaluate(`(() => { const r = document.querySelector('#reading-menu').getBoundingClientRect(); return { left: r.left, right: r.right, bottom: Math.round(r.bottom), top: r.top, h: innerHeight }; })()`);
    check('phone: menu is a full-width sheet anchored to the bottom', sheet && sheet.left === 0 && sheet.right === 390 && sheet.bottom === sheet.h && sheet.top > 0, sheet);
    check('phone: the menu row "How to learn with Panna" comes directly after Guided tours',
      await evaluate(`(() => { const rows = [...document.querySelectorAll('#reading-menu .menu-row')]; const i = rows.findIndex((r) => r.id === 'guided-tours-btn'); return i >= 0 && rows[i + 1]?.id === 'learn-btn'; })()`),
      await evaluate(`[...document.querySelectorAll('#reading-menu .menu-row')].map((r) => r.id)`));
    const fit = await evaluate(`(() => { const m = document.querySelector('#reading-menu'); const c = document.querySelector('#open-credits-btn').getBoundingClientRect();
      const l = document.querySelector('#lighting-auto').getBoundingClientRect(), t = document.querySelector('#reading-menu [aria-label="Desk lighting"]').closest('.menu-row').querySelector('.menu-title').getBoundingClientRect();
      const tiles = ['explore-btn', 'cover-toggle-btn', 'restore-btn'].map((id) => document.getElementById(id).getBoundingClientRect());
      return { scroll: m.scrollHeight - m.clientHeight, creditsBottom: c.bottom, h: innerHeight, lightingBeside: l.top < t.bottom, shared: tiles[0].top === tiles[1].top, small: Math.min(c.height, ...tiles.map((r) => r.height)) }; })()`);
    check('phone: the whole menu fits on a 390×844 screen, Sources & credits included', fit && fit.scroll <= 0 && fit.creditsBottom <= fit.h, fit);
    check('phone: Desk lighting fits on one line; the book actions share a row; every target is 44px+', fit?.lightingBeside && fit.shared && fit.small >= 44, fit);
    // Its 95% is of the screen the browser's bars leave (dvh), with 95vh first for browsers without dvh.
    const menuMax = await evaluate(`(() => { const out = []; const walk = (list) => { for (const r of list) { if (r.cssRules) walk(r.cssRules); if (r.selectorText === '#reading-menu') out.push(r.style.maxHeight); } };
      for (const s of document.styleSheets) { try { walk(s.cssRules); } catch {} } return { rules: out, now: getComputedStyle(document.querySelector('#reading-menu')).maxHeight, h: innerHeight }; })()`);
    check('phone: the menu may rise to 95dvh (95% of the visible screen)', menuMax.rules.includes('95dvh') && Math.abs(parseFloat(menuMax.now) - 0.95 * menuMax.h) < 1, menuMax);
    await evaluate(`document.querySelector('#open-credits-btn').click(); true`);
    await sleep(300);
    check('phone: Sources & credits opens from the menu', await evaluate(`Boolean(document.querySelector('[aria-labelledby="credits-title"]')) && !document.querySelector('#reading-menu')`));
  } finally {
    if (socket) { try { socket.send(JSON.stringify({ id: 999999, method: 'Browser.close' })); } catch {} socket.close(); }
    if (edge.pid) spawnSync('taskkill', ['/PID', String(edge.pid), '/T', '/F'], { stdio: 'ignore' });
    await sleep(500);
    try { fs.rmSync(USER_DATA, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 }); } catch {}
  }
  console.log(`App chrome: ${checks - failures}/${checks} checks passed.`);
  if (failures) process.exitCode = 1;
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
