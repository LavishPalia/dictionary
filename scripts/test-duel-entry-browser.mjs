// Panna's way into the Duel in a real browser: the Play tab (phones), the Play header item (desktop) and the Today
// card in its states, with axe on Today, and the View Transition Play on Today runs into the Duel home (D1). A stand-in
// schedule is served through CDP for the dated states.
// Usage: node scripts/test-duel-entry-browser.mjs   (needs the app running on localhost:3000)
import { spawn, spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9333 + Number(process.env.PANNA_CDP_OFFSET || 0);
const BASE = process.env.PANNA_BASE || 'http://localhost:3000';
const USER_DATA = path.join(process.cwd(), 'scratch', `panna-duel-entry-edge-${process.pid}-${Date.now()}`);
const AXE = fs.readFileSync(path.join(process.cwd(), 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
const P0 = JSON.parse(fs.readFileSync('data/duel/puzzles/p0001.json', 'utf8'));
const IST_MS = (5 * 60 + 30) * 60 * 1000;
const istDay = (offset = 0) => new Date(Date.now() + IST_MS + offset * 86400000).toISOString().slice(0, 10);
const TODAY = istDay(), YESTERDAY = istDay(-1), TWO_AGO = istDay(-2);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const dayMonth = (d) => `${Number(d.slice(8))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;
// p0000 stands in for today's and two earlier days' puzzles. (A run across IST midnight, 18:30 UTC, can fail the dates.)
const FIXTURE = { dates: { [TWO_AGO]: 'p0000.v1', [YESTERDAY]: 'p0000.v1', [TODAY]: 'p0000.v1' }, files: { 'p0000.v1': 'p0000.v1.test0000.json' } };

let failures = 0;
function check(label, ok, detail) {
  if (ok) console.log(`✓ ${label}`);
  else { failures++; console.error(`✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 600)}` : ''}`); }
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const edge = spawn(EDGE_PATH, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${USER_DATA}`,
    '--disable-gpu', '--window-size=1280,800', 'about:blank'], { stdio: 'ignore' });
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
    const evaluate = async (expression) => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result?.value;
    };
    const waitFor = async (expr, ms = 10000) => {
      for (let t = 0; t < ms; t += 100) { try { if (await evaluate(expr)) return true; } catch {} await sleep(100); }
      return false;
    };
    const visible = (selector) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).display !== 'none'; })()`);
    await send('Page.enable');
    await send('Network.enable');
    // The stand-in schedule only reaches requests the page itself makes, not ones a service worker makes for it.
    await send('Network.setBypassServiceWorker', { bypass: true });
    await send('Runtime.enable');

    // A stand-in schedule through CDP's Fetch domain: the fixture, or with route(false) an empty one (no puzzle today).
    // A paused request can be gone by the time we answer it (the page navigated away, or route(null) turned Fetch off): not a test failure.
    const quiet = (promise) => promise.catch((e) => { if (!/Invalid InterceptionId|Fetch domain is not enabled/.test(String(e?.message))) throw e; });
    let routing = false, puzzleBlocked = false;
    socket.addEventListener('message', (event) => {
      const m = JSON.parse(event.data);
      if (m.method !== 'Fetch.requestPaused') return;
      const { requestId, request } = m.params;
      const b64 = (x) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64');
      const ok = (body) => quiet(send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: b64(body) }));
      if (request.url.includes('/duel/schedule.json')) void ok(routing ? FIXTURE : { dates: {}, files: {} });
      else if (puzzleBlocked && request.url.includes('/duel/p/')) void quiet(send('Fetch.failRequest', { requestId, errorReason: 'Failed' }));
      else if (routing && request.url.includes('/duel/p/p0000.v1.test0000.json')) void ok(fs.readFileSync('data/duel/puzzles/p0000.json', 'utf8'));
      else void quiet(send('Fetch.continueRequest', { requestId }));
    });
    const route = (on) => { routing = on; };
    await send('Fetch.enable', { patterns: [{ urlPattern: '*/duel/*' }] });

    const setSize = (s) => send('Emulation.setDeviceMetricsOverride', { width: s.width, height: s.height, deviceScaleFactor: 1, mobile: s.mobile });
    // Someone new to the game is offered their first duel; everyone else, the day's.
    const known = { panna_duel_guide: { coach: true, tips: [] } }, someoneNew = { panna_duel_guide: null };
    /** Today with the given storage (cleared first), for someone who knows the game; the Duel card is awaited unless none is expected. */
    const today = async (store = {}, { card = true } = {}) => {
      await send('Page.navigate', { url: `${BASE}/icon.svg` });
      await waitFor(`location.pathname === '/icon.svg' && document.readyState === 'complete'`);
      await evaluate(`localStorage.clear(); localStorage.setItem('panna_visited', '1'); ${Object.entries({ ...known, ...store }).map(([k, v]) => `localStorage.setItem(${JSON.stringify(k)}, ${JSON.stringify(JSON.stringify(v))});`).join(' ')} true`);
      await send('Page.navigate', { url: `${BASE}/` });
      await waitFor(`Boolean(document.querySelector('#today-screen'))`, 20000);
      return card ? waitFor(`Boolean(document.querySelector('#today-duel'))`) : true;
    };
    const cardText = () => evaluate(`document.querySelector('#today-duel')?.innerText ?? ''`);
    const button = () => evaluate(`(() => { const a = document.querySelector('#today-duel-btn'); return a ? { text: a.textContent, href: a.getAttribute('href') } : null; })()`);
    const axe = async (label) => {
      await evaluate(`(() => { if (!window.axe) { const s = document.createElement('script'); s.textContent = ${JSON.stringify(AXE)}; document.head.appendChild(s); } return true; })()`);
      const out = await evaluate(`axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } })
        .then((r) => r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => ({ id: v.id, nodes: v.nodes.slice(0, 4).map((n) => n.target.join(' ')) })))`);
      check(`${label}: axe finds no serious or critical problems`, Array.isArray(out) && out.length === 0, out);
    };
    let rules; // the engine's RULES_ID, read from the game saved below
    const save = (puzzleId, you, quill, over = false) => ({ puzzleId, puzzleVersion: 1, rules, seed: 7, log: [], startedAt: '', score: { you, quill }, over });

    // ── Phone ──
    await setSize({ width: 412, height: 915, mobile: true });
    check('phone: Today opens with the Duel card', await today());
    const bar = await evaluate(`[...document.querySelectorAll('.app-bottomnav > a, .app-bottomnav > button')].map((el) => ({ id: el.id, w: el.getBoundingClientRect().width }))`);
    check('phone: five bar items, Play last', bar.length === 5 && bar[4].id === 'nav-play-btn', bar);
    check('phone: every bar item is at least 44 px wide', bar.every((b) => b.w >= 44), bar);
    check('phone: the Duel card comes before the review card', await evaluate(`(() => { const d = document.querySelector('#today-duel'), r = document.querySelector('#today-review'); return Boolean(d && r && (d.compareDocumentPosition(r) & Node.DOCUMENT_POSITION_FOLLOWING)); })()`));
    let text = await cardText();
    check('phone: no puzzle today → the practice duel', text.includes('Practice duel') && (await button())?.text === 'Play practice duel', text);
    check("phone: its button goes to today's game", (await button())?.href === `/play/game/${TODAY}`, await button());
    await axe('phone Today');

    await evaluate(`document.querySelector('#nav-play-btn').click(); true`);
    check('phone: the Play tab opens the game home', await waitFor(`location.pathname === '/play' && Boolean(document.querySelector('#duel-hero'))`, 20000));
    // One correct tile and Submit, then back to Today.
    await send('Page.navigate', { url: `${BASE}/play/game/${TODAY}?seed=7` });
    await waitFor(`Boolean(window.__duel && document.querySelector('.duel-board [data-cell]'))`, 20000);
    const move = await evaluate(`(() => {
      const st = window.__duel.snapshot().state, sol = ${JSON.stringify(P0.solution)};
      const slot = st.racks.you.findIndex((l) => l != null);
      const cell = Object.keys(sol).map(Number).find((c) => !st.filled[c] && sol[c] === st.racks.you[slot]);
      return { slot, cell };
    })()`);
    await evaluate(`document.querySelector('[data-rack="${move.slot}"] .duel-tile').click(); true`);
    await sleep(100);
    await evaluate(`document.querySelector('.duel-board [data-cell="${move.cell}"]').click(); true`);
    await waitFor(`window.__duel.snapshot().pending.length === 1`, 3000);
    await evaluate(`document.querySelector('[data-act="submit"]').click(); true`);
    check('phone: a move is made', await waitFor(`window.__duel.snapshot().state.log.length >= 1 && !window.__duel.snapshot().busy`, 30000));
    await send('Page.navigate', { url: `${BASE}/` });
    await waitFor(`Boolean(document.querySelector('#today-duel'))`, 20000);
    text = await cardText();
    check('phone: a game under way → Continue and the score', /You lead|Quill leads|Level at/.test(text) && (await button())?.text === 'Continue', text);
    rules = await evaluate(`JSON.parse(localStorage.getItem('panna_duel_game:${TODAY}')).rules`);
    check('phone: the save names its rules', typeof rules === 'string' && rules.length > 0, rules);

    route(true);
    await today({ [`panna_duel_game:${TODAY}`]: save('p0000', 55, 41, true), panna_duel_results: [{ date: TODAY, puzzle: 'p0000.v1', you: 55, quill: 41, at: 'x' }] });
    text = await cardText();
    check('phone: won today → "Won 55 to 41 ★" and the latest open day', text.includes('Won 55 to 41 ★') && (await button())?.text === `Play ${dayMonth(YESTERDAY)}`
      && (await button())?.href === `/play/game/${YESTERDAY}`, { text, b: await button() });
    await today({ [`panna_duel_game:${TODAY}`]: save('p0000', 38, 41, true) });
    text = await cardText();
    check('phone: lost today → Replay', text.includes('Quill won 41 to 38') && (await button())?.text === 'Replay', text);
    await today({ [`panna_duel_game:${TODAY}`]: save('p0000', 40, 40, true) });
    text = await cardText();
    check('phone: a tie → "A tie at 40" and Replay', text.includes('A tie at 40') && (await button())?.text === 'Replay', text);
    await today({ [`panna_duel_game:${TODAY}`]: { ...save('p0000', 24, 19), rules: 'older' } });
    check('phone: a save from other rules → a new game, not Continue', (await button())?.text === 'Play today’s duel', await button());
    await today();
    check("phone: a scheduled day → today's puzzle", (await cardText()).includes('Today’s puzzle is ready') && (await button())?.text === 'Play today’s duel');
    await today(someoneNew);
    text = await cardText();
    check('phone: someone new → their first duel, and what it is', text.includes('A two-minute word duel') && text.includes('Take turns with Professor Quill to fill a small crossword.')
      && (await button())?.text === 'Play your first duel' && (await button())?.href === '/play/game/first', { text, b: await button() });
    await today({ ...someoneNew, 'panna_duel_game:first': { ...save('first', 7, 2), log: [{ t: 'pass' }] } });
    text = await cardText();
    check('phone: …once under way, Continue and the score', text.includes('You lead 7 to 2') && (await button())?.text === 'Continue your first duel', { text, b: await button() });
    route(false);

    // ── Desktop ──
    await setSize({ width: 1280, height: 800, mobile: false });
    await today();
    check('desktop: a Play item in the header', await visible('#open-play-btn') && (await evaluate(`document.querySelector('#open-play-btn').getAttribute('href')`)) === '/play');
    check('desktop: no bottom bar', !(await visible('.app-bottomnav')));
    await axe('desktop Today');

    // ── D1: Play on Today glides the DUEL tiles into the Duel home, across a cross-document View Transition ──
    // From here every document notes how it was revealed: with a transition or not, and each frame of one.
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `addEventListener('pagereveal', (e) => {
      const t0 = performance.now(), d = window.__reveal = { vt: Boolean(e.viewTransition), frames: [] };
      if (!e.viewTransition) return;
      e.viewTransition.finished.then(() => { d.finished = Math.round(performance.now() - t0); });
      const css = (p, k) => { try { return getComputedStyle(document.documentElement, p)[k]; } catch { return null; } };
      const frame = () => { const h = document.documentElement, mini = document.querySelector('#duel-hero .mini'), r = mini?.getBoundingClientRect();
        if (d.finished !== undefined) return;
        d.frames.push({ t: Math.round(performance.now() - t0), vt: h.dataset.vt ?? null, hold: h.hasAttribute('data-vt-hold'), mini: r ? [r.left, r.top, r.width, r.height] : null,
          anims: document.getAnimations().filter((a) => a.effect?.pseudoElement).map((a) => (a.animationName ?? 'script') + ' ' + a.effect.pseudoElement.replace('::view-transition-', '')),
          group: css('::view-transition-group(duel-tiles)', 'transform'), width: css('::view-transition-group(duel-tiles)', 'width'),
          height: css('::view-transition-group(duel-tiles)', 'height') });
        if (performance.now() - t0 < 4000) requestAnimationFrame(frame); };
      requestAnimationFrame(frame); }, { once: true });` });
    const consoleErrors = [];
    socket.addEventListener('message', (event) => {
      const m = JSON.parse(event.data);
      const text = m.method === 'Runtime.exceptionThrown' ? (m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text)
        : m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error' ? m.params.args.map((a) => a.value ?? a.description).join(' ')
        : m.method === 'Log.entryAdded' && m.params.entry.level === 'error' ? m.params.entry.text : '';
      if (text) consoleErrors.push(text);
    });
    await send('Log.enable');
    /** A real tap on `selector`, then the page it opens, once it is settled: how it was revealed, and what is left over. */
    const tapAway = async (selector, done) => {
      const c = await evaluate(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: c[0], y: c[1], button: 'left', buttons: 1, clickCount: 1 });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: c[0], y: c[1], button: 'left', buttons: 0, clickCount: 1 });
      const arrived = await waitFor(`(${done}) && Boolean(window.__reveal) && (!window.__reveal.vt || window.__reveal.finished !== undefined)`, 20000);
      await sleep(300);
      return { arrived, reveal: await evaluate(`window.__reveal ?? null`), left: await evaluate(`({ marks: ['data-vt', 'data-vt-hold'].filter((a) => document.documentElement.hasAttribute(a)),
        style: Boolean(document.getElementById('panna-duel-entry')), entry: window.__pannaDuelEntry ?? null, asked: sessionStorage.getItem('panna_duel_entry'),
        // (a <track> reports an empty name)
        named: [...document.querySelectorAll('body *')].filter((e) => !['none', ''].includes(getComputedStyle(e).viewTransitionName)).length,
        anims: document.getAnimations().filter((a) => a.effect?.pseudoElement).length })`) };
    };
    const atHome = `location.pathname === '/play' && Boolean(document.querySelector('#duel-hero .mini'))`;
    const clean = (left) => left.marks.length === 0 && !left.style && left.entry === null && left.asked === null && left.named === 0 && left.anims === 0;
    const has = (frame, anim) => frame.anims.includes(anim);
    const mat = (s) => { const n = s?.match(/-?[\d.]+(?:e-?\d+)?/g)?.map(Number); return n?.length === 6 ? { a: n[0], e: n[4], f: n[5] } : null; };
    const phone = { width: 412, height: 915, mobile: true };
    for (const [name, size, play, who] of [['desktop', { width: 1280, height: 800, mobile: false }, '#open-play-btn', known], ['phone, someone new', phone, '#nav-play-btn', someoneNew], ['phone', phone, '#nav-play-btn', known]]) {
      await setSize(size);
      await today({ panna_settings: { lighting: 'day' }, ...who });
      await sleep(800);
      consoleErrors.length = 0;
      const tiles = await evaluate(`(() => { const r = document.querySelector('#today-duel .today-duel-tiles').getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; })()`);
      const full = await tapAway(play, atHome);
      const frames = full.reveal?.frames ?? [];
      const let_go = frames.findIndex((f) => !f.hold);
      check(`D1 ${name}: Play on Today reaches the Duel home through a View Transition`, full.arrived && full.reveal?.vt === true && full.reveal.finished !== undefined, full.reveal && { ...full.reveal, frames: frames.length });
      check(`D1 ${name}: Today's picture is held, with its DUEL tiles pictured on their own, while the Duel draws its home`,
        frames.length > 0 && frames[0].vt === 'duel' && frames[0].hold && ['duel-hold-out old(root)', 'duel-hold-in new(root)', 'duel-hold-out old(duel-tiles)'].every((a) => has(frames[0], a))
          && Math.abs(mat(frames[0].group)?.e - tiles[0]) < 1.5 && Math.abs(mat(frames[0].group)?.f - tiles[1]) < 1.5,
        { first: frames[0], tiles });
      check(`D1 ${name}: it lets go once the home's mini board is drawn (or at the cap)`,
        let_go > 0 && (frames[let_go].mini !== null || frames[let_go].t >= 600) && frames.slice(0, let_go).every((f) => f.hold), frames.slice(Math.max(0, let_go - 2), let_go + 2));
      const go = frames[let_go + 1] ?? frames[let_go];
      check(`D1 ${name}: then the page cross-fades (--dur-sheet) while the tiles glide by script and fade`,
        Boolean(go) && ['place-out old(root)', 'place-in new(root)', 'duel-tiles-out old(duel-tiles)', 'script group(duel-tiles)'].every((a) => has(go, a)), go);
      const end = frames.filter((f) => f.group && f.group !== 'none').at(-1), box = end?.mini, m = mat(end?.group), [w, h] = [parseFloat(end?.width ?? '0'), parseFloat(end?.height ?? '0')];
      check(`D1 ${name}: the tiles land on the mini board, as wide as it and centred on it`,
        Boolean(m && box) && Math.abs(m.a * w - box[2]) < 1.5 && Math.abs(m.e + (m.a * w) / 2 - (box[0] + box[2] / 2)) < 1.5 && Math.abs(m.f + (m.a * h) / 2 - (box[1] + box[3] / 2)) < 1.5,
        { end, w, h });
      check(`D1 ${name}: afterwards nothing is left: no marks, opt-in, names, request or animations`, clean(full.left), full.left);
      check(`D1 ${name}: no console errors on the way`, consoleErrors.length === 0, consoleErrors);
    }
    // The mini board never comes (its puzzle can't load): Today's picture is let go at the cap, not held on.
    route(true);
    puzzleBlocked = true;
    await today({ panna_settings: { lighting: 'day' } });
    await sleep(800);
    consoleErrors.length = 0;
    const capped = await tapAway('#nav-play-btn', `location.pathname === '/play' && Boolean(document.querySelector('#duel-hero'))`);
    const cf = capped.reveal?.frames ?? [], cgo = cf.findIndex((f) => !f.hold);
    check('D1 phone, no mini board: Today is let go at the cap (650 ms), not held longer', capped.arrived && capped.reveal?.vt === true && cgo > 0
      && cf[cgo].mini === null && cf[cgo].t >= 600 && cf[cgo].t <= 900 && cf.slice(0, cgo).every((f) => f.hold), { cgo, at: cf[cgo]?.t, frames: cf.length });
    check('D1 phone, no mini board: the transition ends within 1.6 s, the Duel is usable, nothing is left',
      capped.reveal?.finished !== undefined && capped.reveal.finished < 1600 && await visible('#duel-hero-btn') && clean(capped.left), { finished: capped.reveal?.finished, left: capped.left });
    puzzleBlocked = false;
    consoleErrors.length = 0; // (the blocked request logs one)
    // Phone, Calm: the tiles still glide (it explains a change); only Off is a plain navigation.
    await today({ panna_settings: { lighting: 'day', motion: 'calm' } });
    await sleep(800);
    const calm = await tapAway('#nav-play-btn', atHome);
    const calmFrames = calm.reveal?.frames ?? [];
    check('D1 phone, Calm: a cross-fade, and the tiles glide by script like Full', calm.arrived && calm.reveal?.vt === true && calmFrames.some((f) => has(f, 'place-out old(root)'))
      && calmFrames.some((f) => has(f, 'script group(duel-tiles)') && has(f, 'duel-tiles-out old(duel-tiles)')) && clean(calm.left), { reveal: calm.reveal && { ...calm.reveal, frames: calmFrames.slice(0, 3) }, left: calm.left });
    // Phone, Off: a plain navigation, as before.
    await today({ panna_settings: { lighting: 'day', motion: 'off' } });
    await sleep(800);
    const off = await tapAway('#nav-play-btn', atHome);
    check('D1 phone, Off: a plain navigation (no transition, nothing left)', off.arrived && off.reveal?.vt === false && clean(off.left), off);
    // Only Today's Play: from the Book, and back from the Duel, a plain navigation.
    await today({ panna_settings: { lighting: 'day' } });
    await evaluate(`document.querySelector('#nav-book-btn').click(); true`);
    await sleep(800);
    const fromBook = await tapAway('#nav-play-btn', atHome);
    check('D1 phone: Play from the Book is a plain navigation', fromBook.arrived && fromBook.reveal?.vt === false && clean(fromBook.left), fromBook);
    const home = await tapAway('a[aria-label="Back to Panna"]', `location.pathname === '/' && Boolean(document.querySelector('#today-screen'))`);
    check('D1 phone: Back to Panna from the Duel is a plain navigation', home.arrived && home.reveal?.vt === false && clean(home.left), home);
    check('D1: no console errors', consoleErrors.length === 0, consoleErrors);
  } finally {
    try { socket?.close(); } catch {}
    edge.kill();
    await sleep(500);
    spawnSync('cmd', ['/c', 'rmdir', '/s', '/q', USER_DATA], { stdio: 'ignore' });
  }
  if (failures) { console.error(`\n${failures} failed`); process.exit(1); }
  console.log('\nAll duel entry checks passed.');
}
main().catch((e) => { console.error(e); process.exit(1); });
