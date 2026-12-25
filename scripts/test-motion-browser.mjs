// Motion pass: page-to-sheet glide, drawn underline, save stamp, Instant speed, saved settings, the reduce-motion
// setting, the Motion levels (Full, Calm, Off) with their ticks, dragging a phone sheet down, a phone's long jump and an
// offer sent into ⋯, at desktop and phone sizes.
// Usage: node scripts/test-motion-browser.mjs   (needs the app running on localhost:3000)
import { spawn, spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import { buildSync } from 'esbuild'; // already installed with tsx: bundles the usePresence probe below
// The page Camel is on: tests open it to tap a known entry (page numbers change when the book grows).
const CAMEL_PAGE = new Database('data/dictionary.db', { readonly: true })
  .prepare("SELECT page_number FROM entries WHERE normalized = 'camel'").get().page_number;
// Desktop spreads start on an even page; the next spread is two pages on. Guide word: the spread's first headword.
const SPREAD = CAMEL_PAGE - (CAMEL_PAGE % 2);
const NEXT_SPREAD = SPREAD + 2;
const guideOf = (page) => new Database('data/dictionary.db', { readonly: true })
  .prepare('SELECT headword FROM entries WHERE page_number = ? ORDER BY col_idx, position_in_col LIMIT 1').get(page).headword;
const [GUIDE, NEXT_GUIDE] = [guideOf(SPREAD), guideOf(NEXT_SPREAD)];
// The motion tokens (globals.css), and the TypeScript mirror of them (src/lib/motion.ts), read through tsx.
const DUR = { press: 90, quick: 150, base: 220, sheet: 260, calm: 700 };
const EASE = { out: [0.2, 0.8, 0.2, 1], in: [0.4, 0, 1, 1], ink: [0.3, 0.7, 0.3, 1], stamp: [0.3, 1.6, 0.5, 1] };
const MIRROR = JSON.parse(spawnSync(process.execPath, ['node_modules/tsx/dist/cli.mjs', '-e',
  `import('./src/lib/motion.ts').then((m) => console.log(JSON.stringify({ DUR: m.DUR, EASE: m.EASE, sheetExit: m.exitMs(260), scale: m.MOTION_SCALE,
    slow: [[Array(40).fill(17).map((d, i) => (i % 5 ? d : 40)), 16.7], [Array(40).fill(20), 20], [Array(40).fill(33), 33.3], [Array(40).fill(33), 16.7],
      [Array(40).fill(70), 16.7], [Array(40).fill(17).map((d, i) => (i === 3 ? 60 : d)), 16.7], [Array(5).fill(90), 16.7], [Array(6).fill(90), 16.7], [Array(40).fill(70), 0]]
      .map(([d, screen]) => m.turnRanSlow(d, screen)) })))`],
  { encoding: 'utf8' }).stdout);

// usePresence on its own: a bundle of React and src/lib/motion.ts that renders one element through the hook, for a blank
// page. `render(props)` renders synchronously; `log` holds every presence the hook returned.
const PRESENCE_PROBE = buildSync({
  stdin: { resolveDir: process.cwd(), loader: 'tsx', sourcefile: 'presence-probe.tsx', contents: `
    import { createElement as h, useRef } from 'react';
    import { flushSync } from 'react-dom';
    import { createRoot } from 'react-dom/client';
    import { overlaysShown, usePresence, whenOverlaysGone } from './src/lib/motion';
    const log = [];
    function Thing({ open, exitTime, withRef, covers, cls }) {
      const ref = useRef(null);
      const presence = usePresence(open, exitTime, { ref: withRef ? ref : undefined, covers });
      log.push(presence);
      return presence ? h('div', { ref, id: 'thing', className: cls ?? 'thing', 'data-state': presence }, h('i')) : null;
    }
    const root = createRoot(document.getElementById('probe-root'));
    window.__presence = { log, overlaysShown, whenOverlaysGone, render: (props) => flushSync(() => root.render(h(Thing, props))) };` },
  bundle: true, write: false, format: 'iife', platform: 'browser', target: 'es2020', logLevel: 'silent',
  define: { 'process.env.NODE_ENV': '"production"' },
}).outputFiles[0].text;

const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9323 + Number(process.env.PANNA_CDP_OFFSET || 0);
const BASE = process.env.PANNA_BASE || 'http://localhost:3000';
const USER_DATA = path.join(process.cwd(), 'scratch', `panna-motion-edge-${process.pid}-${Date.now()}`);
let checks = 0;
let failures = 0;
function check(label, ok, detail) {
  checks++;
  if (ok) console.log(`✓ ${label}`);
  else { failures++; console.error(`✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}
// The browser's own offer to install comes when it likes and renders the app once more: kept out of what is counted here.
const NO_INSTALL_OFFER = { source: `window.addEventListener('beforeinstallprompt', (e) => e.stopImmediatePropagation(), true);` };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// View Transitions started from now on (T3, W6): for each, what <html> said and what was named as it started, whether it
// was cut short, and what is still named once it is over.
const VT_WATCH = `(() => { if (window.__vtLog) { window.__vtLog.length = 0; return true; } window.__vtLog = [];
  const orig = document.startViewTransition?.bind(document); if (!orig) return false;
  const named = () => [...document.querySelectorAll('body *')].flatMap((e) => { const n = getComputedStyle(e).viewTransitionName;
    return n && n !== 'none' ? [n + '@' + (e.id || (typeof e.className === 'string' ? e.className.split(' ')[0] : e.tagName))] : []; });
  document.startViewTransition = (cb) => {
    const html = document.documentElement, rec = { kind: html.dataset.vt ?? null, named: named() };
    window.__vtLog.push(rec);
    const t = orig(cb);
    t.ready.catch((e) => { rec.cut = e?.name ?? String(e); });
    t.finished.then(() => setTimeout(() => { rec.after = { kind: html.dataset.vt ?? null, named: named() }; }, 50));
    return t; };
  return true; })()`;
const VT_LOG = `(async () => { const t0 = performance.now();
  while (performance.now() - t0 < 3000 && !(window.__vtLog.length && window.__vtLog.every((r) => r.after))) await new Promise((r) => setTimeout(r, 20));
  return window.__vtLog; })()`;
// What <html> and the page still carry: transition marks, and elements with a view-transition-name.
const VT_LEFT = `({ marks: ['data-vt', 'data-vt-slide'].filter((a) => document.documentElement.hasAttribute(a)),
  named: [...document.querySelectorAll('body *')].filter((e) => getComputedStyle(e).viewTransitionName !== 'none').map((e) => e.id || e.className) })`;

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
    await send('Page.addScriptToEvaluateOnNewDocument', NO_INSTALL_OFFER);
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

    // ── usePresence on a blank page (C3, C4): when an exit ends, an exit time of 0, reopening, the overlay store ──
    await send('Page.navigate', { url: 'about:blank' });
    await sleep(300);
    await evaluate(`document.body.innerHTML = '<div id="probe-root"></div>'; const st = document.createElement('style');
      st.textContent = '.thing, .plain { width: 20px; height: 20px; } .thing[data-state="closing"] { animation: probe-out 100ms forwards; } @keyframes probe-out { to { opacity: 0; } }'
        + ' .thing > i { display: block; width: 5px; height: 5px; transition: transform 400ms linear; } .thing[data-state="closing"] > i { transform: translateX(10px); }';
      document.head.appendChild(st); true`);
    await evaluate(`${PRESENCE_PROBE}; true`);
    // Renders it open, then closed: its state right after closing, the presences returned since, and how long until it went.
    const exitTook = (props) => evaluate(`(async () => {
      const p = window.__presence, props = ${JSON.stringify(props)};
      p.render({ ...props, open: true });
      await new Promise((r) => setTimeout(r, 50));
      p.log.length = 0;
      const t0 = performance.now(); p.render({ ...props, open: false });
      const state = document.querySelector('#thing')?.dataset.state ?? null;
      while (document.querySelector('#thing') && performance.now() - t0 < 2000) await new Promise((r) => requestAnimationFrame(r));
      return { state, ms: Math.round(performance.now() - t0), log: [...p.log] };
    })()`);
    const zero = await exitTook({ exitTime: 0 });
    check('C3: usePresence with an exit time of 0 unmounts at once, with no closing render', zero.state === null && !zero.log.includes('closing') && zero.ms < 50, zero);
    const timed = await exitTook({ exitTime: 300 });
    check('C3: without a ref, the exit ends on its timer (300 ms plus two frames\' slack)', timed.state === 'closing' && timed.ms >= 300 && timed.ms < 700, timed);
    const ended = await exitTook({ exitTime: 300, withRef: true });
    check('C3: with a ref, the exit ends when its animation does (100 ms here), well before the 300 ms cap (a 400 ms transition inside does not hold it)',
      ended.state === 'closing' && ended.ms >= 90 && ended.ms < 250, ended);
    const capped = await exitTook({ exitTime: 300, withRef: true, cls: 'plain' });
    check('C3: with a ref but no exit animation to end, the timer is the cap', capped.state === 'closing' && capped.ms >= 300 && capped.ms < 700, capped);
    const reopened = await evaluate(`(async () => { const p = window.__presence;
      p.render({ open: true, exitTime: 300, withRef: true }); await new Promise((r) => setTimeout(r, 50));
      p.render({ open: false, exitTime: 300, withRef: true }); await new Promise((r) => setTimeout(r, 40));
      const during = document.querySelector('#thing')?.dataset.state;
      p.render({ open: true, exitTime: 300, withRef: true }); const back = document.querySelector('#thing')?.dataset.state;
      await new Promise((r) => setTimeout(r, 500));
      const later = document.querySelector('#thing')?.dataset.state ?? null;
      p.render({ open: false, exitTime: 0 }); return { during, back, later }; })()`);
    check('C3: reopened during its exit, it is open again at once and stays', reopened.during === 'closing' && reopened.back === 'open' && reopened.later === 'open', reopened);
    const store = await evaluate(`(async () => { const p = window.__presence, wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const props = { exitTime: 300, withRef: true, covers: true };
      const before = p.overlaysShown();
      p.render({ ...props, open: true }); await wait(50);
      const open = p.overlaysShown();
      const t0 = performance.now(); let doneAt = null;
      p.render({ ...props, open: false }); await wait(0);
      p.whenOverlaysGone(() => { doneAt = performance.now() - t0; });
      const closing = p.overlaysShown();
      while (document.querySelector('#thing') && performance.now() - t0 < 2000) await new Promise((r) => requestAnimationFrame(r));
      const goneAt = performance.now() - t0;
      await wait(50);
      const t1 = performance.now(); const capAt = await new Promise((r) => p.whenOverlaysGone(() => r(performance.now() - t1)));
      return { before, open, closing, after: p.overlaysShown(), doneAt: doneAt && Math.round(doneAt), goneAt: Math.round(goneAt), capAt: Math.round(capAt) }; })()`);
    check('C3: a covering presence counts in the overlay store while open and while leaving, and whenOverlaysGone fires as it goes',
      store.before === 0 && store.open === 1 && store.closing === 1 && store.after === 0 && store.doneAt !== null && store.doneAt >= 60 && store.doneAt <= store.goneAt + 40, store); // its 100 ms exit counts from the last frame, so it may end a little early
    check('C3: with no overlay counted, whenOverlaysGone falls back to its 1 s cap', store.capAt >= 990 && store.capAt < 1300, store);

    const desktop = { width: 1440, height: 900, mobile: false };
    const phone = { width: 390, height: 844, mobile: true };
    const reduce = (on) => send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: on ? 'reduce' : 'no-preference' }] });
    // The motion tokens as the page resolves them: each --dur-* in ms (after --motion-scale) and each --ease-* curve.
    const tokens = () => evaluate(`(() => {
      const probe = document.createElement('div'); document.body.appendChild(probe);
      const out = { scale: getComputedStyle(document.documentElement).getPropertyValue('--motion-scale').trim(), dur: {}, ease: {} };
      for (const k of ${JSON.stringify(Object.keys(DUR))}) { probe.style.transitionDuration = 'var(--dur-' + k + ')'; out.dur[k] = Math.round(parseFloat(getComputedStyle(probe).transitionDuration) * 10000) / 10; }
      for (const k of ${JSON.stringify(Object.keys(EASE))}) { probe.style.transitionTimingFunction = 'var(--ease-' + k + ')'; out.ease[k] = getComputedStyle(probe).transitionTimingFunction.match(/-?[\\d.]+/g).map(Number); }
      probe.remove();
      return out;
    })()`);
    // Holds the mouse down on an element for `ms`, reads how it looks pressed, then lets go away from it (nothing is clicked).
    const press = async (selector, ms = 200) => {
      const c = await evaluate(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
      const look = `(() => { const e = document.querySelector(${JSON.stringify(selector)}); const s = getComputedStyle(e);
        return { active: e.matches(':active'), transform: s.transform, filter: s.filter, shadow: s.boxShadow, duration: s.transitionDuration, flash: s.webkitTapHighlightColor }; })()`;
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: c[0], y: c[1] });
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: c[0], y: c[1], button: 'left', buttons: 1, clickCount: 1 });
      await sleep(ms);
      const down = await evaluate(look);
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2, button: 'left', buttons: 1 });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 2, y: 2, button: 'left', buttons: 0, clickCount: 1 });
      await sleep(300);
      return { down, up: await evaluate(look) };
    };
    // Buttons with no actions, to press: one of each kind the shared press rules cover.
    const addPressButtons = () => evaluate(`(() => { document.querySelector('#t-press')?.remove();
      document.body.insertAdjacentHTML('beforeend', '<div id="t-press" style="position:fixed;top:120px;left:20px;z-index:99999;display:flex;gap:12px">'
        + '<button class="ui-btn" id="t-paper">Paper</button><button class="ui-btn ui-btn--primary" id="t-primary">Primary</button>'
        + '<button class="ui-btn" id="t-off" disabled>Off</button></div>'); return true; })()`);
    const scaled = (t) => t === 'matrix(0.97, 0, 0, 0.97, 0, 0)';
    // A part's own animation under Off: cut to an instant (0.01 ms) while open, none while closing.
    const cut = (anim) => anim.startsWith('none') || / 1e-05s /.test(anim);
    const sunk = (t) => t === 'matrix(1, 0, 0, 1, 0, 2)';
    const clickEntry = (headword) => evaluate(`(() => { const p = [...document.querySelectorAll('.entry-text')].find((e) => e.textContent.startsWith(${JSON.stringify(headword)}) && e.style.cursor === 'pointer'); if (!p) return false; p.click(); return true; })()`);
    // Counts View Transitions started from now on.
    const watchTransitions = () => evaluate(`(() => { window.__vt = 0; const orig = document.startViewTransition?.bind(document); if (orig) document.startViewTransition = (cb) => { window.__vt++; return orig(cb); }; return Boolean(orig); })()`);
    // Turns forward one spread; reports how long the URL took to change and what the page shows 150ms later.
    const timeTurn = () => evaluate(`(async () => {
      const from = location.pathname; const t0 = performance.now();
      document.querySelector('button[aria-label="Next spread"]').click();
      for (let i = 0; i < 160; i++) { await new Promise((r) => setTimeout(r, 25)); if (location.pathname !== from) break; }
      const ms = Math.round(performance.now() - t0);
      await new Promise((r) => setTimeout(r, 150));
      return { ms, path: location.pathname, guide: document.querySelector('.guide-word')?.textContent };
    })()`);

    // The word card and its scrim as the page resolves them: how far into its animation, how solid, where, which animation,
    // the scrim's dark layer (its ::before) and the scrim itself, its closing state, and what has focus.
    const sheetLook = `(() => { const d = document.querySelector('#word-sheet'), s = document.querySelector('#word-drawer-backdrop');
      if (!d || !s) return null;
      const cs = getComputedStyle(d), ss = getComputedStyle(s), sb = getComputedStyle(s, '::before'), m = new DOMMatrix(cs.transform), f = document.activeElement;
      return { at: Math.round(s.getAnimations({ subtree: true })[0]?.currentTime ?? -1), opacity: cs.opacity, x: Math.round(m.m41), y: Math.round(m.m42),
        anim: [cs.animationName, cs.animationDuration, cs.animationTimingFunction].join(' '), dark: +sb.opacity,
        darkAnim: [sb.animationName, sb.animationDuration, sb.animationTimingFunction].join(' '), whole: +ss.opacity, wholeAnim: [ss.animationName, ss.animationDuration].join(' '),
        state: s.dataset.state, inert: s.inert, role: d.getAttribute('role'), focus: f?.closest('.entry-open') ? f.textContent : f?.id || f?.tagName };
    })()`;
    // Opens Camel's card from its headword (which has focus, so it is the opener) and reads the card `ms` into its entrance.
    const openCamelAt = (ms) => evaluate(`(async () => {
      const b = [...document.querySelectorAll('.entry-open')].find((e) => e.textContent === 'Camel' && e.getBoundingClientRect().width > 0);
      b.focus(); b.click();
      for (let i = 0; i < 90; i++) {
        await new Promise((r) => requestAnimationFrame(r));
        const a = document.querySelector('#word-drawer-backdrop')?.getAnimations({ subtree: true })[0];
        if (a && a.currentTime >= ${ms}) break;
      }
      return ${sheetLook};
    })()`);
    // The card once it has started closing (the closers below are asynchronous: Back goes through popstate).
    const closingLook = () => evaluate(`(async () => {
      const t0 = performance.now();
      while (document.querySelector('#word-drawer-backdrop')?.dataset.state !== 'closing' && performance.now() - t0 < 1000) await new Promise((r) => setTimeout(r, 10));
      return ${sheetLook};
    })()`);
    // Waits (up to 3 s) until the card's headword glide (a View Transition, slow on a busy machine) is over and a press
    // beside the card reaches its scrim again.
    const cardSettled = () => evaluate(`(async () => {
      const t0 = performance.now();
      while (document.elementFromPoint(200, 450)?.id !== 'word-drawer-backdrop' && performance.now() - t0 < 3000) await new Promise((r) => setTimeout(r, 20));
      return document.elementFromPoint(200, 450)?.id === 'word-drawer-backdrop';
    })()`);
    // True once nothing matches `selector` (an exit has played and the element is unmounted), within a second.
    const goneSoon = (selector) => evaluate(`(async () => {
      const t0 = performance.now();
      while (document.querySelector(${JSON.stringify(selector)}) && performance.now() - t0 < 1000) await new Promise((r) => setTimeout(r, 20));
      return !document.querySelector(${JSON.stringify(selector)});
    })()`);
    // The search panel the moment it is put on the page (before a frame has passed), and once it has settled.
    const searchFor = (text) => evaluate(`(async () => {
      const look = (p) => { const cs = getComputedStyle(p); return { opacity: +cs.opacity, y: new DOMMatrix(cs.transform).m42, anim: [cs.animationName, cs.animationDuration, cs.animationTimingFunction].join(' ') }; };
      const input = document.querySelector('#lookup-input');
      const first = new Promise((resolve) => {
        const mo = new MutationObserver(() => { const p = document.querySelector('#lookup-panel'); if (p) { mo.disconnect(); resolve(look(p)); } });
        mo.observe(document.body, { childList: true, subtree: true });
      });
      input.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(text)});
      input.dispatchEvent(new Event('input', { bubbles: true }));
      const appeared = await first;
      for (let i = 0; i < 40 && !document.querySelector('#lookup-panel[data-state="open"] .lookup-option ~ .lookup-option'); i++) await new Promise((r) => setTimeout(r, 100));
      await new Promise((r) => setTimeout(r, 300));
      return { appeared, settled: look(document.querySelector('#lookup-panel')) };
    })()`);
    const panelLook = () => evaluate(`(() => { const p = document.querySelector('#lookup-panel'); if (!p) return null; const cs = getComputedStyle(p);
      return { state: p.dataset.state, inert: p.inert, anim: [cs.animationName, cs.animationDuration, cs.animationTimingFunction].join(' '), expanded: document.querySelector('#lookup-input').getAttribute('aria-expanded') }; })()`);

    // B1: turns forward one spread and samples every frame: whether the leaf's cast shadow and sheens are shown, how many
    // distinct transforms and opacities they take, their peaks, and how far (spread px) the shadow's dark edge is from
    // the leaf's outer edge as seen, while the leaf stands between 30° and 85° over the page it uncovers. Then its rest.
    // The sampling reads boxes every frame, so it clears the session's count of slow turns before and after (a slow
    // sampled turn must not add up with another and put the session on the lite tier).
    const sampleTurn = () => evaluate(`(async () => {
      const frame = () => new Promise((r) => requestAnimationFrame(r));
      sessionStorage.removeItem('panna_motion_slow');
      document.querySelector('button[aria-label="Next spread"]').click();
      let leaf = null;
      for (let i = 0; i < 120 && !leaf; i++) { await frame(); leaf = document.querySelector('.flip-leaf[style*="rotateY"]'); }
      if (!leaf) return null;
      const castBox = leaf.parentElement.querySelector('.flip-cast'), shadow = castBox?.firstElementChild;
      const [front, back] = [...leaf.querySelectorAll('.flip-leaf-sheen > i')];
      const shown = (el) => Boolean(el) && getComputedStyle(el).display !== 'none' && getComputedStyle(el.parentElement).display !== 'none';
      const scale = document.querySelector('#book-spread-container').getBoundingClientRect().width / 1120;
      const cheap = (el) => !el || ([...el.style].every((p) => p === 'transform' || p === 'opacity') && el.getAnimations().length === 0);
      const out = { tier: document.documentElement.dataset.motionTier ?? null, show: { cast: shown(shadow), sheen: shown(front) && shown(back) }, frames: 0,
        castPeak: 0, frontPeak: 0, backPeak: 0, edgeFrames: 0, edgeGap: 0, frontLate: 0, backEarly: 0, onlyCheap: true };
      const seen = { cast: new Set(), castOpacity: new Set(), front: new Set(), back: new Set() };
      while (document.querySelector('[data-book-base][data-flipping]') && out.frames < 300) {
        out.frames++;
        const angle = Math.abs(parseFloat(leaf.style.transform.match(/-?[\\d.]+/)?.[0] ?? '0'));
        if (shadow) { seen.cast.add(shadow.style.transform); seen.castOpacity.add(shadow.style.opacity); out.castPeak = Math.max(out.castPeak, +shadow.style.opacity); }
        if (front) { seen.front.add(front.style.transform); out.frontPeak = Math.max(out.frontPeak, +front.style.opacity); if (angle > 95 && +front.style.opacity > 0) out.frontLate++; }
        if (back) { seen.back.add(back.style.transform); out.backPeak = Math.max(out.backPeak, +back.style.opacity); if (angle < 85 && +back.style.opacity > 0) out.backEarly++; }
        if (shadow && angle > 30 && angle < 85) {
          out.edgeFrames++;
          out.edgeGap = Math.max(out.edgeGap, Math.abs(shadow.getBoundingClientRect().left - leaf.getBoundingClientRect().right) / scale);
        }
        out.onlyCheap = out.onlyCheap && cheap(shadow) && cheap(front) && cheap(back);
        await frame();
      }
      for (let i = 0; i < 3; i++) await frame();
      sessionStorage.removeItem('panna_motion_slow');
      Object.assign(out, { cast: seen.cast.size, castOpacity: seen.castOpacity.size, front: seen.front.size, back: seen.back.size, edgeGap: Math.round(out.edgeGap * 10) / 10,
        rest: { castDisplay: castBox && getComputedStyle(castBox).display, leafDisplay: leaf.style.display, inline: [shadow, front, back].map((el) => el?.style.cssText ?? '').join('') } });
      return out;
    })()`);
    // N7: the boxes of everything in the spread (the lifts' art left out), to show a lift moves nothing.
    const spreadLayout = `JSON.stringify([...document.querySelectorAll('#book-spread-container *')].filter((e) => !e.closest('.page-corner-lift, [data-flip-layer]'))
      .map((e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map((v) => Math.round(v * 10)); }))`;
    // N7: a corner's lift as the page resolves it: its transform, a running transform transition, its box, whether its
    // art stays inside the corner's trigger, and what a click at its centre reaches.
    const liftLook = (which) => `(() => { const c = document.querySelector('.page-corner[data-corner="${which}"]'), l = c.querySelector('.page-corner-lift'), s = getComputedStyle(l);
      const t = l.getAnimations().find((a) => a.transitionProperty === 'transform'), cr = c.getBoundingClientRect(), r = l.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      const inside = [l, ...l.querySelectorAll('*')].every((e) => { const b = e.getBoundingClientRect(); return b.left >= cr.left - 0.5 && b.right <= cr.right + 0.5 && b.top >= cr.top - 0.5 && b.bottom <= cr.bottom + 0.5; });
      return { t: s.transform, pe: s.pointerEvents, cursor: getComputedStyle(c).cursor, w: l.offsetWidth, h: l.offsetHeight, inside, hit: hit === c ? 'page-corner' : hit?.className || hit?.tagName,
        running: t ? { prop: t.transitionProperty, ms: Math.round(parseFloat(s.transitionDuration) * 1000), ease: s.transitionTimingFunction } : null }; })()`;
    // N7: the lift's hover rule is only inside @media (hover: hover) and (pointer: fine).
    const liftMedia = `(() => { let inMedia = 0, outside = 0;
      const walk = (rules, fine) => { for (const r of rules) { if (r.cssRules && !r.selectorText) walk(r.cssRules, fine || (r.media && /hover:\\s*hover/.test(r.media.mediaText) && /pointer:\\s*fine/.test(r.media.mediaText)));
        else if ((r.selectorText || '').includes(':hover .page-corner-lift')) fine ? inMedia++ : outside++; } };
      for (const sheet of document.styleSheets) { try { walk(sheet.cssRules, false); } catch {} }
      return inMedia > 0 && outside === 0; })()`;
    // N8: one page corner's dog-ear as drawn: every element's tag, state and computed look, what follows it, any animation
    // on it, and a screenshot of the corner.
    const cornerState = async (selector) => {
      const s = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null;
        const keys = ['position', 'top', 'left', 'right', 'width', 'height', 'opacity', 'transform', 'filter', 'clipPath', 'backgroundImage', 'backgroundColor',
          'borderBottom', 'borderLeft', 'borderRight', 'zIndex', 'cursor', 'backfaceVisibility', 'display', 'visibility', 'transition'];
        const look = (e) => { const cs = getComputedStyle(e); return [e.tagName, e.getAttribute('aria-pressed'), e.getAttribute('aria-hidden'), keys.map((k) => cs[k]).join('|'), [...e.children].map(look)]; };
        const p = el.parentElement.getBoundingClientRect();
        return { id: el.id, look: JSON.stringify([look(el), el.nextElementSibling?.className ?? null]),
          anims: el.parentElement.getAnimations({ subtree: true }).filter((a) => a.effect?.target?.closest?.('[id^="dog-ear-"], .dog-ear-unfolding')).length,
          clip: { x: p.right - 80, y: p.top, width: 80, height: 56, scale: 1 } }; })()`);
      if (!s) return {};
      return { ...s, png: (await send('Page.captureScreenshot', { format: 'png', clip: s.clip })).data };
    };
    // N8: clicks a dog-ear control and reads the fold it starts: the flap's turn, the shadow's fade, the paper side, how
    // many distinct poses the flap takes over a few frames; then, once it has played, what is left.
    const foldPlays = (selector) => `(async () => {
      const frame = () => new Promise((r) => requestAnimationFrame(r));
      const target = document.querySelector('${selector}'); if (!target) return null;
      const page = target.parentElement;
      const mine = () => page.getAnimations({ subtree: true }).filter((a) => a.effect?.target?.closest?.('[id^="dog-ear-"], .dog-ear-unfolding'));
      target.click();
      await new Promise((r) => setTimeout(r, 0)); // the click's render commits and the fold starts
      const anims = mine().filter((a) => a.constructor.name === 'Animation'); // the fold's own (Web Animations), not CSS transitions
      const props = (a) => new Set(a.effect.getKeyframes().flatMap((f) => Object.keys(f).filter((k) => !['offset', 'computedOffset', 'easing', 'composite'].includes(k))));
      const describe = (a) => { if (!a) return null; const k = a.effect.getKeyframes(), t = a.effect.getTiming();
        return { ms: t.duration, ease: t.easing, from: k[0].transform ?? null, to: k[k.length - 1].transform ?? null, props: [...props(a)] }; };
      const flap = anims.find((a) => props(a).has('transform') && !props(a).has('opacity'));
      const paper = anims.find((a) => props(a).has('transform') && props(a).has('opacity'));
      const hole = anims.find((a) => a.effect.getKeyframes().some((f) => f.opacity === '0.35'));
      const fades = anims.filter((a) => !props(a).has('transform')).map(describe);
      const out = { n: anims.length, flap: describe(flap), paper: Boolean(paper), hole: describe(hole), fades, button: page.querySelector('[id^="dog-ear-"]')?.id,
        leaving: page.querySelectorAll('.dog-ear-unfolding').length };
      const poses = new Set();
      for (let i = 0; i < 6 && flap; i++) { poses.add(getComputedStyle(flap.effect.target).transform); await frame(); }
      out.moving = poses.size;
      await Promise.all(anims.map((a) => a.finished.catch(() => undefined)));
      await new Promise((r) => setTimeout(r, 60));
      for (let i = 0; i < 3; i++) await frame();
      out.after = { anims: mine().length, paper: Boolean(page.querySelector('[id^="dog-ear-"] [aria-hidden="true"]')), leaving: page.querySelectorAll('.dog-ear-unfolding').length };
      return out;
    })()`;

    // ── Desktop, normal motion ──────────────────────────────
    await reduce(false);
    check('desktop: app hydrates', await open(`/page/${CAMEL_PAGE}`, desktop));
    // Day lighting, pinned: Auto follows the clock, and after 7 pm Evening's spotlight (light B) is so slow to draw in headless
    // Edge that the timing checks below can't be met.
    await evaluate(`localStorage.removeItem('panna_saved_words'); localStorage.setItem('panna_settings', JSON.stringify({ lighting: 'day' })); true`);
    check('desktop: page 16 reloads with no saved state (only Day lighting)', await open(`/page/${CAMEL_PAGE}`, desktop));

    // ── Motion tokens and press feedback ──
    const normal = await tokens();
    check('tokens: five durations and four curves on :root, with their exact values (scale 1 at Normal)',
      normal.scale === '1' && JSON.stringify(normal.dur) === JSON.stringify(DUR) && JSON.stringify(normal.ease) === JSON.stringify(EASE), normal);
    const mirrored = MIRROR && Object.fromEntries(Object.entries(MIRROR.EASE).map(([k, v]) => [k, v.match(/-?[\d.]+/g).map(Number)]));
    check('tokens: the TypeScript mirror has the same values, an exit takes 70% (a sheet: 182 ms) and the speed scales are 1.3, 1, 0.7, 1',
      JSON.stringify(MIRROR?.DUR) === JSON.stringify(DUR) && JSON.stringify(mirrored) === JSON.stringify(EASE) && MIRROR.sheetExit === 182
        && JSON.stringify(MIRROR.scale) === JSON.stringify({ slow: 1.3, realistic: 1, brisk: 0.7, instant: 1 }), MIRROR);
    check('C5: a turn is slow past 8% of frames clearly over the screen\'s own frame interval (60 Hz hitches yes; steady 50 Hz on a 50 Hz screen and 33 ms on a 30 Hz screen no; a steady 33 ms turn on a 60 Hz screen yes; a crawl yes; one hitch no; 5 frames too few, 6 enough; screen not measured: not judged)',
      JSON.stringify(MIRROR?.slow) === '[true,false,false,true,true,false,false,true,false]', MIRROR?.slow);
    await addPressButtons();
    const paper = await press('#t-paper');
    check('press: a .ui-btn shrinks to .97 and darkens while held (in over 90 ms), with no tap flash',
      paper.down.active && scaled(paper.down.transform) && paper.down.filter === 'brightness(0.9)' && paper.down.duration === '0.09s' && paper.down.flash === 'rgba(0, 0, 0, 0)', paper.down);
    check('press: let go, it comes back over 150 ms', paper.up.transform === 'none' && paper.up.filter === 'none' && paper.up.duration.startsWith('0.15s'), paper.up);
    const primary = await press('#t-primary');
    check('press: a primary button sinks 2 px into its edge instead (shadow 3 px → 1 px), like the Duel\'s',
      sunk(primary.down.transform) && /0px 1px 0px/.test(primary.down.shadow) && /0px 3px 0px/.test(primary.up.shadow) && primary.up.transform === 'none', primary);
    const off = await press('#t-off');
    check('press: a disabled button does not react', off.down.transform === 'none' && off.down.filter === 'none', off.down);
    const iconbtn = await press('#menu-btn');
    check('press: the ⋯ icon button answers too', scaled(iconbtn.down.transform), iconbtn.down);
    // iOS Safari applies :active on touch only when the page listens for touchstart: the head script adds one, passive.
    const touchListeners = (await send('DOMDebugger.getEventListeners', { objectId: (await send('Runtime.evaluate', { expression: 'document' })).result.objectId }))
      .listeners.filter((l) => l.type === 'touchstart');
    check('press: a passive touchstart listener on the document, so iOS shows presses', touchListeners.some((l) => l.passive), touchListeners);
    await evaluate(`document.querySelector('#t-press').remove(); true`);

    const hasVT = await watchTransitions();
    check('desktop: tapping an entry opens its sheet', await clickEntry('Camel'));
    await sleep(80);
    const underline = await evaluate(`[...document.querySelectorAll('.pencil-underlined')].find((e) => e.textContent.trim() === 'Camel')?.getAnimations().map((a) => a.animationName) ?? []`);
    check('desktop: the pencil underline draws itself', underline.includes('pencil-draw'), underline);
    await sleep(600);
    check('desktop: the headword glides into the sheet (View Transition) when the browser supports it',
      !hasVT || await evaluate('window.__vt === 1'), { hasVT, calls: await evaluate('window.__vt') });
    check('desktop: sheet title carries the shared transition name',
      await evaluate(`getComputedStyle(document.querySelector('#word-sheet-title')).viewTransitionName === 'word-headword'`));
    // ── The Saved count (W3, W4, N3) ──
    // Header: every child's box, so a save can be shown not to move any of them.
    const headerBoxes = `[...document.querySelectorAll('.app-header > *')].map((e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map((n) => Math.round(n * 10) / 10); })`;
    const savedLook = `(() => { const b = document.querySelector('#open-bookmarks-btn'); const c = b.querySelector('.app-count');
      return { count: c ? c.textContent : null, countHidden: c?.getAttribute('aria-hidden'), name: (() => { const k = b.cloneNode(true); k.querySelectorAll('[aria-hidden="true"]').forEach((e) => e.remove()); return k.textContent.replace(/ +/g, ' ').trim(); })(),
        filled: b.querySelector('.saved-star').hasAttribute('data-filled'),
        fill: [...b.querySelector('.saved-star-fill').getAnimations()].map((a) => a.animationName + ' ' + a.effect.getTiming().duration + ' ' + getComputedStyle(b.querySelector('.saved-star-fill')).animationTimingFunction),
        cols: [...b.querySelectorAll('.odo-col')].map((e) => e.textContent + ' ' + getComputedStyle(e).animationDuration + ' ' + getComputedStyle(e).animationTimingFunction) }; })()`;
    // Presses Escape: how long until the Saved button shows a count, and what it shows then. Timed in the page from the key
    // itself: a slow machine that began to look only once the count was there would read 0 ms.
    const countArrives = async () => {
      await evaluate(`window.__arrived = new Promise((done) => window.addEventListener('keydown', () => {
        const t0 = performance.now();
        (function look() {
          if (!document.querySelector('#open-bookmarks-btn .app-count') && performance.now() - t0 < 3000) { setTimeout(look, 10); return; }
          done({ after: Math.round(performance.now() - t0), look: ${savedLook}, stamp: document.querySelector('#open-bookmarks-btn .app-count')?.getAnimations().map((a) => a.animationName) });
        })();
      }, { capture: true, once: true })); true`);
      await key('Escape');
      return evaluate('window.__arrived');
    };
    const hdrBefore = await evaluate(headerBoxes);
    const savedBefore = await evaluate(savedLook);
    check('N3: with nothing saved the Saved button has no count and an empty star', savedBefore.count === null && !savedBefore.filled && savedBefore.name === 'Saved', savedBefore);
    await evaluate(`document.querySelector('#save-word-btn').click(); true`);
    await sleep(100);
    const stamp = await evaluate(`({ star: Boolean(document.querySelector('.motion-flying-star')), anims: document.querySelector('#save-word-btn svg').getAnimations().map((a) => a.animationName), count: document.querySelector('#open-bookmarks-btn .app-count')?.textContent ?? null })`);
    check('W3: saving stamps the star, but none flies to Saved (it is under the panel), and the count has not ticked yet',
      !stamp.star && stamp.anims.includes('ink-stamp') && stamp.count === null, stamp);
    // Something else on its way out elsewhere (not a sheet: a toast, a row folding) must not hold the count back.
    await evaluate(`document.body.insertAdjacentHTML('beforeend', '<div id="t-stray" data-state="closing"></div>'); true`);
    const arrived = await countArrives();
    await evaluate(`document.querySelector('#t-stray')?.remove(); true`);
    check('W3: the count ticks once the panel has gone (not before, and not a second slide later), and reads 1; something else closing elsewhere does not hold it',
      arrived.after >= 120 && arrived.after < 600 && arrived.look.count === '1', arrived);
    check('N3: the first count stamps in, 220 ms, and the Saved star fills with ink over 250 ms, ease-out',
      arrived.stamp?.includes('count-stamp') && arrived.look.fill.some((f) => f.startsWith('saved-fill 250 ') && /cubic-bezier\(0\.2, 0\.8, 0\.2, 1\)/.test(f)) && arrived.look.filled, arrived);
    check('N3: screen readers hear only the final number: the digits are hidden, the name reads "Saved 1 item"',
      arrived.look.countHidden === 'true' && arrived.look.name === 'Saved 1 item', arrived.look);
    await sleep(500);
    const hdrAfter = await evaluate(headerBoxes);
    check('W4: saving the first word moves nothing in the header (every box identical)',
      JSON.stringify(hdrBefore) === JSON.stringify(hdrAfter), { hdrBefore, hdrAfter });
    // A second word: the 1 rolls up to a 2 (only that digit moves).
    const second = await evaluate(`(() => { const p = [...document.querySelectorAll('.entry-text')].find((e) => !e.textContent.startsWith('Camel') && e.style.cursor === 'pointer'); if (!p) return false; p.click(); return true; })()`);
    await sleep(700);
    await evaluate(`document.querySelector('#save-word-btn').click(); true`);
    await key('Escape');
    const rolled = await evaluate(`(async () => {
      const t0 = performance.now();
      while (!document.querySelector('#open-bookmarks-btn .odo-col') && performance.now() - t0 < 3000) await new Promise((r) => setTimeout(r, 10));
      return ${savedLook};
    })()`);
    check('N3: the second save rolls the digit 1 → 2 over 220 ms, ease-out, and the star does not fill again',
      second && rolled.cols.length === 1 && rolled.cols[0] === '12 0.22s cubic-bezier(0.2, 0.8, 0.2, 1)' && rolled.fill.length === 0 && rolled.name === 'Saved 2 items', { second, rolled });
    await sleep(500);
    const settled = await evaluate(savedLook);
    check('N3: once rolled, the count is the plain digit 2', settled.count === '2' && settled.cols.length === 0, settled);
    check('W4: nor does the second save move the header', JSON.stringify(await evaluate(headerBoxes)) === JSON.stringify(hdrBefore));
    // Put both back: unsave each (a drop is shown at once).
    for (const w of [second && 'second', 'camel']) {
      if (w === 'camel') { await clickEntry('Camel'); await sleep(700); } else { await evaluate(`(() => { const p = [...document.querySelectorAll('.entry-text')].find((e) => !e.textContent.startsWith('Camel') && e.style.cursor === 'pointer'); p?.click(); return true; })()`); await sleep(700); }
      await evaluate(`document.querySelector('#save-word-btn').click(); true`);
      await key('Escape');
      await sleep(400);
    }
    const emptied = await evaluate(savedLook);
    check('N3: back to nothing saved, the count goes and the star empties', emptied.count === null && !emptied.filled, emptied);
    await sleep(300);

    // A reload with words saved before: the count is simply there, nothing rolls, stamps or fills (only changes the
    // reader makes now animate). Every CSS animation that starts from the first moment of the load is recorded.
    const countAnims = ['odo-roll', 'count-stamp', 'saved-fill'];
    const animWatch = (await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__anims = [];
      document.addEventListener('animationstart', (e) => window.__anims.push(e.animationName), true);` })).identifier;
    await evaluate(`localStorage.setItem('panna_saved_words', JSON.stringify(Array.from({ length: 12 }, (_, i) => ({ normalized: 'w' + i, headword: 'W' + i, saved_at: Date.now() })))); true`);
    for (const [name, size, btn] of [['desktop', desktop, '#open-bookmarks-btn'], ['phone', phone, '#nav-saved-btn']]) {
      await open(`/page/${CAMEL_PAGE}`, size);
      await sleep(800);
      const reloaded = await evaluate(`(() => { const b = document.querySelector('${btn}'), c = b.querySelector('.app-count');
        return { count: c?.textContent ?? null, filled: b.querySelector('.saved-star').hasAttribute('data-filled'), stamped: c?.hasAttribute('data-new') ?? false,
          cols: b.querySelectorAll('.odo-col').length, anims: window.__anims.filter((a) => ${JSON.stringify(countAnims)}.includes(a)) }; })()`);
      check(`N3 ${name}: reloaded with 12 words saved, the count reads 12 and the star is filled, with no roll, stamp or fill`,
        reloaded.count === '12' && reloaded.filled && !reloaded.stamped && reloaded.cols === 0 && reloaded.anims.length === 0, reloaded);
    }
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: animWatch });
    await evaluate(`localStorage.removeItem('panna_saved_words'); true`);

    // The flight (N3). At 1920 × 1080 the header's Saved button is clear of the 460 px word panel, so this is the normal
    // desktop path: at Full a star flies there and the count ticks once it has landed; at Calm no star, the count ticks at once.
    const wide = { width: 1920, height: 1080, mobile: false };
    // (On a slow machine the card may still be gliding open after the wait below, and then nothing can be hit or tapped.)
    const saveAndWatch = () => evaluate(`(async () => {
      for (let i = 0; i < 60 && document.documentElement.matches(':active-view-transition'); i++) await new Promise((r) => setTimeout(r, 50));
      const b = document.querySelector('#open-bookmarks-btn').getBoundingClientRect(), hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      const clear = Boolean(hit && (hit.closest('#open-bookmarks-btn') || hit.classList.contains('ui-scrim')));
      const t0 = performance.now(); document.querySelector('#save-word-btn').click();
      let starAt = null, starGone = null, countAt = null;
      while (performance.now() - t0 < 2500) {
        const now = Math.round(performance.now() - t0), star = document.querySelector('.motion-flying-star');
        if (star && starAt === null) starAt = now;
        if (!star && starAt !== null && starGone === null) starGone = now;
        if (countAt === null && document.querySelector('#open-bookmarks-btn .app-count')) countAt = now;
        if (countAt !== null && (starAt === null ? now > 1000 : starGone !== null)) break;
        await new Promise((r) => requestAnimationFrame(r));
      }
      return { clear, starAt, starGone, countAt, count: document.querySelector('#open-bookmarks-btn .app-count')?.textContent ?? null };
    })()`);
    for (const level of ['full', 'calm']) {
      await evaluate(`localStorage.setItem('panna_settings', JSON.stringify({ lighting: 'day'${level === 'calm' ? ", motion: 'calm'" : ''} })); true`);
      await open(`/page/${CAMEL_PAGE}`, wide);
      await clickEntry('Camel');
      await sleep(700);
      const flight = await saveAndWatch();
      if (level === 'full') {
        check('N3 1920: Full: a star flies from Save to the Saved button (which the panel leaves clear), and the count ticks only once it has landed',
          flight.clear && flight.starAt !== null && flight.starAt < 150 && flight.starGone >= 500 && flight.countAt >= flight.starGone && flight.count === '1', flight);
      } else {
        check('N3 1920: Calm: no star flies, and the count ticks at once',
          flight.clear && flight.starAt === null && flight.countAt !== null && flight.countAt < 200 && flight.count === '1', flight);
      }
      await evaluate(`document.querySelector('#save-word-btn').click(); true`);
      await key('Escape');
      await sleep(400);
    }
    await evaluate(`localStorage.removeItem('panna_saved_words'); localStorage.setItem('panna_settings', JSON.stringify({ lighting: 'day' })); true`);
    await open(`/page/${CAMEL_PAGE}`, desktop);

    // ── Coming and going: the word card slides in solid and back out (W1, W2, C3) ──
    const opening = await openCamelAt(60);
    check('W1: 60 ms into opening, the desktop word card is solid (opacity 1) and still sliding in from the right edge',
      opening?.at >= 60 && opening.at < 150 && opening.opacity === '1' && opening.x > 0 && opening.x < 460 && opening.y === 0, opening);
    check('W1: it slides in over 260 ms, ease-out; only the scrim behind it fades in, over 200 ms (and is still fading)',
      opening?.anim === 'ui-sheet-side 0.26s cubic-bezier(0.2, 0.8, 0.2, 1)' && opening.darkAnim === 'motion-fade-in 0.2s cubic-bezier(0.2, 0.8, 0.2, 1)'
        && opening.dark > 0 && opening.dark < 1 && opening.whole === 1, opening);
    await cardSettled();
    await key('Escape');
    const closing = await evaluate(sheetLook);
    check('W2: right after Escape the card is still there, closing (inert, no longer a dialog), sliding out over 182 ms, ease-in, as its scrim fades',
      closing?.state === 'closing' && closing.inert && closing.role === null && closing.anim === 'ui-sheet-side-out 0.182s cubic-bezier(0.4, 0, 1, 1)'
        && closing.darkAnim === 'motion-fade-out 0.182s cubic-bezier(0.4, 0, 1, 1)', closing);
    check('W2: focus is already back on the headword that opened it', closing?.focus === 'Camel', closing?.focus);
    // 90 ms into the exit, by its own clock (sought, so a busy machine's slow frames cannot skip past it).
    const midway = await evaluate(`(() => { const a = document.querySelector('#word-sheet')?.getAnimations()[0]; if (!a) return null;
      a.pause(); a.currentTime = 90; const look = ${sheetLook}; a.play(); return look; })()`);
    check('W2: on its way out it stays solid and moves right', midway?.state === 'closing' && midway.opacity === '1' && midway.x > 0 && midway.x < 460, midway);
    check('W2: once the exit has played, the card and its scrim are gone, and focus stays on the headword',
      await goneSoon('#word-drawer-backdrop') && await evaluate(`!document.querySelector('#word-sheet') && document.activeElement?.textContent === 'Camel'`),
      await evaluate(sheetLook));
    // The close button, a click on the scrim, and the browser's Back play the same exit.
    for (const how of ['the close button', 'a click on the scrim', "the browser's Back"]) {
      await openCamelAt(0);
      await cardSettled();
      if (how === 'the close button') await evaluate(`document.querySelector('#close-word-drawer').click(); true`);
      else if (how === "the browser's Back") await evaluate(`history.back(); true`);
      // A press on the book beside the card lands on the scrim (its dark layer is the scrim's own ::before).
      else await evaluate(`(() => { const s = document.elementFromPoint(200, 450); if (s?.id !== 'word-drawer-backdrop') return false;
        s.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 200, clientY: 450 })); return true; })()`);
      const c = await closingLook();
      check(`W2: ${how} closes it with the same exit, then it goes`,
        c?.state === 'closing' && c.anim.startsWith('ui-sheet-side-out') && await goneSoon('#word-sheet'), c);
    }
    // Reopened during its exit: it comes straight back, and stays.
    await openCamelAt(0);
    await cardSettled();
    await key('Escape');
    // Still leaving when its headword is clicked again.
    const wasClosing = await evaluate(`(() => { const state = document.querySelector('#word-drawer-backdrop')?.dataset.state;
      [...document.querySelectorAll('.entry-open')].find((e) => e.textContent === 'Camel' && e.getBoundingClientRect().width > 0).click(); return state; })()`);
    // Once its entrance has finished (or 3 s have passed).
    const back = await evaluate(`(async () => {
      const t0 = performance.now();
      while ((document.querySelector('#word-drawer-backdrop')?.getAnimations({ subtree: true }).length ?? 1) > 0 && performance.now() - t0 < 3000) await new Promise((r) => setTimeout(r, 20));
      await new Promise((r) => setTimeout(r, 100));
      return ${sheetLook};
    })()`);
    check('C3: reopening the card during its exit brings it back open, and it stays',
      wasClosing === 'closing' && back?.state === 'open' && back.role === 'dialog' && !back.inert && back.x === 0, { wasClosing, back });
    await key('Escape');
    await sleep(400);
    // A centred dialog (the ⋯ menu on desktop) must not show text through text either: it rises solid from below.
    const menuIn = await evaluate(`(async () => {
      document.querySelector('#menu-btn').click();
      for (let i = 0; i < 90; i++) { await new Promise((r) => requestAnimationFrame(r)); const a = document.querySelector('#reading-menu')?.getAnimations()[0]; if (a && a.currentTime >= 60) break; }
      const cs = getComputedStyle(document.querySelector('#reading-menu'));
      return { opacity: cs.opacity, y: Math.round(new DOMMatrix(cs.transform).m42), anim: cs.animationName };
    })()`);
    check('W1: a centred dialog (the ⋯ menu) rises from below the screen, solid all the way', menuIn.opacity === '1' && menuIn.y > 0 && menuIn.anim === 'ui-sheet-rise', menuIn);
    await sleep(400);
    await key('Escape');
    const menuOut = await evaluate(`(() => { const d = document.querySelector('#reading-menu'); return d && { anim: getComputedStyle(d).animationName, focus: document.activeElement?.id }; })()`);
    check('W2: …and drops back out, focus back on ⋯', menuOut?.anim === 'ui-sheet-drop' && menuOut.focus === 'menu-btn', menuOut);
    await sleep(300);

    // ── S1: search results fade in with a 4 px drop, the highlight glides, and the panel fades out ──
    await evaluate(`localStorage.setItem('panna_history', '[]'); true`);
    await open(`/page/${CAMEL_PAGE}`, desktop);
    const search = await searchFor('cam');
    check('S1: the results panel starts transparent and 4 px up, and fades down into place over 140 ms, ease-out',
      search.appeared.opacity === 0 && search.appeared.y === -4 && search.appeared.anim === 'lookup-in 0.14s cubic-bezier(0.2, 0.8, 0.2, 1)'
        && search.settled.opacity === 1 && search.settled.y === 0, search);
    await key('ArrowDown');
    const glide = await evaluate(`[...document.querySelectorAll('#lookup-panel .lookup-option')].slice(0, 2).map((o) => ({ on: o.getAttribute('aria-selected'),
      gliding: o.getAnimations().some((a) => a.transitionProperty === 'background-color'), how: getComputedStyle(o).transitionDuration + ' ' + getComputedStyle(o).transitionTimingFunction }))`);
    check('S1: arrowing down, the highlight leaves one row and reaches the next over 80 ms (not a jump)',
      glide.length === 2 && glide[0].on === 'false' && glide[1].on === 'true' && glide.every((g) => g.gliding && g.how === '0.08s linear'), glide);
    await key('Escape');
    const fadingOut = await panelLook();
    check('S1: Escape fades the panel out (98 ms, ease-in): it stays a moment, closed and inert', fadingOut?.state === 'closing' && fadingOut.inert
      && fadingOut.expanded === 'false' && fadingOut.anim === 'lookup-out 0.098s cubic-bezier(0.4, 0, 1, 1)', fadingOut);
    check('S1: …then it is gone', await goneSoon('#lookup-panel'));
    // Typing on: the panel holds still between keystrokes (no exit, no restarted fade-in), and a real close still exits.
    await searchFor('came');
    const typing = await evaluate(`(async () => {
      const input = document.querySelector('#lookup-input');
      const panel = document.querySelector('#lookup-panel');
      const fadeIn = () => panel.getAnimations().find((a) => a.animationName === 'lookup-in');
      const first = fadeIn(); let sawClosing = false, replaced = false, removed = false, maxLeft = 0;
      const tick = () => { const p = document.querySelector('#lookup-panel'); if (p !== panel) removed = true; if (p && p.dataset.state === 'closing') sawClosing = true;
        if (p) { const a = fadeIn(); if (a && a !== first) replaced = true; maxLeft = Math.max(maxLeft, 1 - +getComputedStyle(p).opacity); } };
      const mo = new MutationObserver(tick); mo.observe(document.body, { childList: true, subtree: true, attributes: true });
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      for (const text of ['camel', 'camels', 'camelsx']) {
        set.call(input, text); input.dispatchEvent(new Event('input', { bubbles: true }));
        const t0 = performance.now(); while (performance.now() - t0 < 220) { tick(); await new Promise((r) => requestAnimationFrame(r)); }
      }
      mo.disconnect();
      return { sawClosing, replaced, removed, maxLeft, state: document.querySelector('#lookup-panel')?.dataset.state };
    })()`);
    check('S1: typing on, the panel stays open between keystrokes: no exit, no restarted fade-in, never see-through',
      typing.state === 'open' && !typing.sawClosing && !typing.replaced && !typing.removed && typing.maxLeft === 0, typing);
    await key('Escape');
    const typedClose = await panelLook();
    check('S1: …and a real close (Escape) still plays the exit', typedClose?.state === 'closing' && typedClose.anim.startsWith('lookup-out'), typedClose);
    await goneSoon('#lookup-panel');
    await evaluate(`document.activeElement.blur(); true`);

    // Every duration keeps pace with the Page-turn speed.
    await evaluate(`document.querySelector('#menu-btn').click(); true`);
    await sleep(200);
    const atSpeed = {};
    for (const label of ['Slow', 'Fast', 'Instant', 'Normal']) {
      await evaluate(`[...document.querySelectorAll('[role="radio"]')].find((r) => r.textContent === ${JSON.stringify(label)}).click(); true`);
      await sleep(100);
      const t = await tokens();
      atSpeed[label] = { scale: t.scale, press: t.dur.press, sheet: t.dur.sheet };
    }
    check('tokens: --motion-scale follows the Page-turn speed (Slow 1.3, Fast 0.7, Instant and Normal 1), and the durations with it',
      JSON.stringify(atSpeed) === JSON.stringify({ Slow: { scale: '1.3', press: 117, sheet: 338 }, Fast: { scale: '0.7', press: 63, sheet: 182 },
        Instant: { scale: '1', press: 90, sheet: 260 }, Normal: { scale: '1', press: 90, sheet: 260 } }), atSpeed);
    await key('Escape');
    await sleep(200);

    await evaluate(`document.querySelector('#menu-btn').click(); true`);
    await sleep(200);
    await evaluate(`[...document.querySelectorAll('[role="radio"]')].find((r) => r.textContent === 'Instant').click(); [...document.querySelectorAll('[role="radio"]')].find((r) => r.textContent === 'Evening').click(); true`);
    await key('Escape');
    await sleep(200);
    const instant = await timeTurn();
    check('desktop: "Instant" page turns land at once (no 3D flip)', instant.ms < 400 && instant.path === `/page/${NEXT_SPREAD}` && instant.guide === NEXT_GUIDE, instant);
    check('desktop: lighting (with the legacy evening key), speed and sounds are saved',
      await evaluate(`localStorage.getItem('panna_settings')`) === JSON.stringify({ lighting: 'evening', evening: true, speed: 'instant', sounds: true }),
      await evaluate(`localStorage.getItem('panna_settings')`));
    await open(`/page/${CAMEL_PAGE}`, desktop);
    await evaluate(`document.querySelector('#menu-btn').click(); true`);
    await sleep(200);
    const restored = await evaluate(`[...document.querySelectorAll('[role="radio"][aria-checked="true"]')].map((r) => r.textContent)`);
    check('desktop: settings are restored after a reload', restored.includes('Evening') && restored.includes('Instant'), restored);
    await sleep(800);
    check('B3: while pages turn instantly no flip layer is mounted in idle time (nothing to warm up)', await evaluate(`!document.querySelector('[data-flip-layer]')`));
    await evaluate(`[...document.querySelectorAll('[role="radio"]')].find((r) => r.textContent === 'Normal').click(); [...document.querySelectorAll('[role="radio"]')].find((r) => r.textContent === 'Day').click(); true`);
    await key('Escape');
    await sleep(200);
    const flipping = await evaluate(`(async () => {
      document.querySelector('button[aria-label="Next spread"]').click();
      for (let i = 0; i < 40; i++) { await new Promise((r) => setTimeout(r, 25)); if (location.pathname !== '/page/${CAMEL_PAGE}') break; }
      await new Promise((r) => setTimeout(r, 150));
      // Mid-turn the spread still shows the old guide word: the leaf is animating.
      return { path: location.pathname, guide: document.querySelector('.guide-word')?.textContent };
    })()`);
    check('desktop: "Normal" speed still plays the 3D page turn', flipping.path === `/page/${NEXT_SPREAD}` && flipping.guide === GUIDE, flipping);
    await sleep(1500);

    // B3: on the front page the Book section is hidden (display: none), so there is nothing to warm up: the layer waits
    // until the spread is shown, and the leaf is then warmed with a real layout (it is laid out at least once, then hidden).
    await evaluate(`localStorage.setItem('panna_visited', '1'); localStorage.setItem('panna_tours', JSON.stringify({ seen: { start: 1, word: 1, review: 1, settings: 1 }, tips: {}, welcomeDone: true, tipsOff: true, listOpened: true })); true`);
    // The Book opening from the front page is a measured turn on this machine: the session's slow-turn count is put back after.
    const slowBefore = await evaluate(`({ slow: sessionStorage.getItem('panna_motion_slow'), lite: sessionStorage.getItem('panna_motion_lite') })`);
    await open('/', desktop);
    await sleep(2500);
    const hiddenBook = await evaluate(`({ layer: Boolean(document.querySelector('[data-flip-layer]')), shown: document.querySelector('#book-spread-container')?.getClientRects().length ?? -1,
      button: Boolean(document.querySelector('#today-continue-btn')) })`);
    check('B3: while the Book section is hidden (the front page), no flip layer is mounted', hiddenBook.button && hiddenBook.shown === 0 && hiddenBook.layer === false, hiddenBook);
    const warmedOnShow = await evaluate(`(async () => {
      let laidOut = false, going = true;
      const watch = () => { const leaf = document.querySelector('[data-flip-layer] .flip-leaf'); if (leaf && leaf.getClientRects().length > 0) laidOut = true; if (going) requestAnimationFrame(watch); };
      watch();
      document.querySelector('#today-continue-btn').click();
      let rest = false;
      for (let i = 0; i < 80 && !rest; i++) { await new Promise((r) => setTimeout(r, 50)); const leaf = document.querySelector('[data-flip-layer] .flip-leaf'); rest = Boolean(leaf) && laidOut && getComputedStyle(leaf).display === 'none'; }
      going = false;
      return { laidOut, rest, layer: Boolean(document.querySelector('[data-flip-layer]')) };
    })()`);
    check('B3: once the Book is shown, the layer mounts and its leaf is laid out (warmed) before it hides again', warmedOnShow.layer && warmedOnShow.laidOut && warmedOnShow.rest, warmedOnShow);
    await evaluate(`for (const [k, v] of [['panna_motion_slow', ${JSON.stringify(slowBefore.slow)}], ['panna_motion_lite', ${JSON.stringify(slowBefore.lite)}]]) { if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } true`);
    await open(`/page/${CAMEL_PAGE}`, desktop);
    // B2/B3: the flip layer waits beneath the pages (mounted in idle time after first paint), its leaf hidden and flat.
    const layerAtRest = await evaluate(`(() => { const layer = document.querySelector('#book-spread-container [data-flip-layer]'), leaf = layer?.querySelector('.flip-leaf');
      return layer && { z: layer.style.zIndex, leaves: layer.querySelectorAll('.flip-leaf').length, display: leaf && getComputedStyle(leaf).display, inline: leaf?.style.transform,
        rotateY: document.querySelectorAll('#book-spread-container [style*="rotateY"]').length }; })()`);
    check('B3: at rest the flip layer is mounted beneath the pages (z-index 1), with one leaf, hidden and carrying no transform of its own',
      layerAtRest?.z === '1' && layerAtRest.leaves === 1 && layerAtRest.display === 'none' && layerAtRest.inline === '' && layerAtRest.rotateY === 0, layerAtRest);
    const idsAtRest = await evaluate(`(() => { const ids = [...document.querySelectorAll('[id]')].map((e) => e.id), dup = ids.filter((id, i) => ids.indexOf(id) !== i),
        layer = document.querySelector('[data-flip-layer]');
      return { dup: [...new Set(dup)], focusable: layer ? layer.querySelectorAll('a[href], button, input, textarea, select, [tabindex], [contenteditable]').length : -1, ids: layer ? layer.querySelectorAll('[id]').length : -1 }; })()`);
    check('B2: with the flip layer at rest the page has no duplicate ids, and the layer holds no ids or focusable elements', idsAtRest?.dup.length === 0 && idsAtRest.ids === 0 && idsAtRest.focusable === 0, idsAtRest);
    // B2: during a turn the leaf moves every frame, but the faces don't render again. A React render of a face gives its
    // DOM nodes a new props object (__reactProps$), so each frame compares those of every node of the faces' pages with
    // the turn's first, up to just after the turn ends. The leaf's own shade nodes render only as a turn starts and ends.
    const turnRenders = await evaluate(`(async () => {
      const frame = () => new Promise((r) => requestAnimationFrame(r));
      const props = (el) => el[Object.keys(el).find((k) => k.startsWith('__reactProps$'))];
      document.querySelector('button[aria-label="Next spread"]').click();
      let leaf = null;
      for (let i = 0; i < 120 && !leaf; i++) { await frame(); leaf = document.querySelector('.flip-leaf[style*="rotateY"]'); }
      if (!leaf) return null;
      const ids = [...document.querySelectorAll('[id]')].map((e) => e.id), dupIds = [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
      const layerIds = document.querySelector('[data-flip-layer]').querySelectorAll('[id]').length;
      const pages = [...leaf.querySelectorAll('[data-face] > :not(.flip-leaf-shade, .flip-leaf-sheen)')];
      const nodes = pages.flatMap((p) => [p, ...p.querySelectorAll('*')]), shadeNodes = [...leaf.querySelectorAll('.flip-leaf-shade')];
      // The leaf's other layers of its own (B1: each face's sheen, and its cast shadow beside it) render with it.
      const extraNodes = [...leaf.querySelectorAll('.flip-leaf-sheen, .flip-leaf-sheen > i'), ...leaf.parentElement.querySelectorAll('.flip-cast, .flip-cast-shadow')];
      const seen = nodes.map(props), shadeSeen = shadeNodes.map(props), extraSeen = extraNodes.map(props);
      // The spread's base page renders when the turn ends: the same comparison sees that render.
      const base = document.querySelector('[data-book-base] .page-inset'), baseProps = props(base);
      let frames = 0, rerenders = 0, shadeRenders = 0, extraRenders = 0, after = 0; const angles = new Set(), shades = new Set();
      while (after < 3 && frames < 300) {
        await frame(); frames++;
        if (!document.querySelector('[data-book-base][data-flipping]')) after++;
        nodes.forEach((el, i) => { if (props(el) !== seen[i]) { rerenders++; seen[i] = props(el); } });
        shadeNodes.forEach((el, i) => { if (props(el) !== shadeSeen[i]) { shadeRenders++; shadeSeen[i] = props(el); } });
        extraNodes.forEach((el, i) => { if (props(el) !== extraSeen[i]) { extraRenders++; extraSeen[i] = props(el); } });
        angles.add(leaf.style.transform); shades.add(leaf.querySelector('[data-face="front"] .flip-leaf-shade').style.opacity);
      }
      return { dupIds, layerIds, nodes: nodes.length, frames, rerenders, shadeRenders, extraNodes: extraNodes.length, extraRenders, angles: angles.size, shades: shades.size,
        baseRendered: props(base) !== baseProps, path: location.pathname };
    })()`);
    check('B2: the desktop leaf turns frame by frame (transform and shade) while its faces render once, not per frame',
      turnRenders?.nodes > 50 && turnRenders.frames >= 20 && turnRenders.angles >= 20 && turnRenders.shades >= 20 && turnRenders.rerenders === 0 && turnRenders.dupIds.length === 0 && turnRenders.layerIds === 0
        && turnRenders.shadeRenders <= 4 && turnRenders.extraNodes === 6 && turnRenders.extraRenders <= 2 * turnRenders.extraNodes && turnRenders.baseRendered, turnRenders);
    await sleep(500);

    // ── B1: the leaf's cast shadow and sheen ──
    const b1Full = await sampleTurn();
    check('B1: on Full the leaf casts a shadow on the page it uncovers: shown, moving with the turn (transform and opacity only), its dark edge on the leaf\'s outer edge as seen',
      b1Full?.show.cast && b1Full.cast >= 8 && b1Full.castOpacity >= 15 && b1Full.castPeak > 0.9 && b1Full.edgeFrames >= 5 && b1Full.edgeGap <= 2 && b1Full.onlyCheap, b1Full);
    check('B1: a sheen crosses each face while that face is up, the front in the first half and the back in the second (transform and opacity only)',
      b1Full?.show.sheen && b1Full.front >= 10 && b1Full.back >= 10 && b1Full.frontPeak > 0.8 && b1Full.backPeak > 0.8 && b1Full.frontLate === 0 && b1Full.backEarly === 0, b1Full);
    check('B1: once the turn is over the shadow is hidden with the leaf, and the shadow and sheens carry no inline values',
      b1Full?.rest.castDisplay === 'none' && b1Full.rest.inline === '' && b1Full.rest.leafDisplay === 'none', b1Full?.rest);
    // The lite tier (a slow device, set for the session): the leaf turns plain.
    await evaluate(`sessionStorage.setItem('panna_motion_lite', '1'); true`);
    await open(`/page/${SPREAD}`, desktop);
    const b1Lite = await sampleTurn();
    check('B1 lite: on the lite tier the leaf turns with neither its shadow nor its sheens shown', b1Lite?.tier === 'lite' && b1Lite.frames >= 20 && !b1Lite.show.cast && !b1Lite.show.sheen, b1Lite);
    await evaluate(`sessionStorage.removeItem('panna_motion_lite'); true`);

    // ── N7: a page's lower outer corner lifts under the pointer ──
    await open(`/page/${SPREAD}`, desktop);
    const layoutBefore = await evaluate(spreadLayout);
    const liftRest = await evaluate(liftLook('next'));
    const n7at = await evaluate(`(() => { const r = document.querySelector('.page-corner[data-corner="next"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: n7at.x, y: n7at.y });
    await sleep(30);
    const liftGoing = await evaluate(liftLook('next'));
    await sleep(300);
    const lifted = await evaluate(liftLook('next'));
    const layoutHover = await evaluate(spreadLayout);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 });
    await sleep(30);
    const liftLeaving = await evaluate(liftLook('next'));
    await sleep(400);
    const liftDown = await evaluate(liftLook('next'));
    check('N7: at rest the corner\'s lift is folded away (scale 0), art only (no pointer events)', liftRest.t === 'matrix(0, 0, 0, 0, 0, 0)' && liftRest.pe === 'none', liftRest);
    check('N7: the pointer on the lower outer corner lifts it: a transform transition of 160 ms, ease-out, ending flat at full size (about 10 px)',
      liftGoing.running?.prop === 'transform' && liftGoing.running.ms === 160 && liftGoing.running.ease === 'cubic-bezier(0.2, 0.8, 0.2, 1)' && lifted.t === 'none' && lifted.w === 10 && lifted.h === 10, { liftGoing, lifted });
    check('N7: lifted, it changes no layout, stays inside the corner\'s own trigger, and a click there still reaches the trigger',
      layoutHover === layoutBefore && lifted.inside && lifted.hit === 'page-corner', { lifted, same: layoutHover === layoutBefore });
    check('N7: the pointer leaving lets it down over 200 ms, back to scale 0', liftLeaving.running?.ms === 200 && liftDown.t === 'matrix(0, 0, 0, 0, 0, 0)', { liftLeaving, liftDown });
    check('N7: the lift is only for a fine pointer that hovers (its rule sits in @media (hover: hover) and (pointer: fine))', await evaluate(liftMedia), await evaluate(liftMedia));

    // ── N8: the dog-ear folds along its diagonal, and rests exactly as before ──
    // The right page's corner, unfolded, as a fresh page draws it.
    await evaluate(`localStorage.removeItem('panna_dog_ears'); true`);
    await open(`/page/${SPREAD}`, desktop);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 });
    const rightEar = `[id$="-${SPREAD + 1}"][id^="dog-ear-"]`;
    const unfoldedFresh = await cornerState(rightEar);
    const folding = await evaluate(foldPlays(`[id="dog-ear-trigger-${SPREAD + 1}"]`));
    check('N8: folding, the flap turns over along its diagonal (a 3D turn of its own, 240 ms, ink ease) as the paper side lifts and the shadow beneath fades in',
      folding?.flap?.ms === 240 && folding.flap.ease === 'cubic-bezier(0.3, 0.7, 0.3, 1)' && /rotate3d\(1, -1, 0, 180deg\)/.test(folding.flap.from) && /rotate3d\(1, -1, 0, 0deg\)/.test(folding.flap.to)
        && folding.paper && folding.hole?.ms === 240 && folding.moving >= 3 && folding.button === `dog-ear-corner-${SPREAD + 1}`, folding);
    check('N8: …then nothing is left playing and the paper side is gone', folding?.after.anims === 0 && !folding.after.paper && folding.after.leaving === 0, folding?.after);
    await sleep(300);
    const foldedAnimated = await cornerState(rightEar);
    await open(`/page/${SPREAD}`, desktop);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 });
    const foldedFresh = await cornerState(rightEar);
    check('N8: a page that opens with its corner folded plays no fold', foldedFresh.anims === 0, foldedFresh.anims);
    check('N8: the folded corner ends exactly as one drawn folded from the start (every element, its look, and its pixels)',
      foldedAnimated.id === `dog-ear-corner-${SPREAD + 1}` && foldedAnimated.look === foldedFresh.look && foldedAnimated.png === foldedFresh.png, { animated: foldedAnimated.look, fresh: foldedFresh.look, samePixels: foldedAnimated.png === foldedFresh.png });
    const unfolding = await evaluate(foldPlays(`[id="dog-ear-corner-${SPREAD + 1}"]`));
    check('N8: unfolding reverses it (the flap turns back up, 240 ms, ink ease) over the trigger, which is there at once',
      unfolding?.flap?.ms === 240 && /0deg\)/.test(unfolding.flap.from) && /180deg\)/.test(unfolding.flap.to) && unfolding.leaving === 1 && unfolding.moving >= 3 && unfolding.button === `dog-ear-trigger-${SPREAD + 1}`, unfolding);
    check('N8: …then the unfolding corner is gone', unfolding?.after.anims === 0 && unfolding.after.leaving === 0 && !unfolding.after.paper, unfolding?.after);
    await sleep(300);
    const unfoldedAnimated = await cornerState(rightEar);
    check('N8: the unfolded corner ends exactly as a fresh page draws it (every element, its look, and its pixels)',
      unfoldedAnimated.id === `dog-ear-trigger-${SPREAD + 1}` && unfoldedAnimated.look === unfoldedFresh.look && unfoldedAnimated.png === unfoldedFresh.png,
      { animated: unfoldedAnimated.look, fresh: unfoldedFresh.look, samePixels: unfoldedAnimated.png === unfoldedFresh.png });
    // A fold cut short by a page turn must not replay when that page shows again.
    await open(`/page/${SPREAD}`, desktop);
    const staleFold = await evaluate(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const earAnims = () => document.getAnimations({ subtree: true }).filter((a) => a.constructor.name === 'Animation' && a.effect?.target?.closest?.('[id^="dog-ear-"], .dog-ear-unfolding')).length;
      document.querySelector('[id="dog-ear-trigger-${SPREAD + 1}"]').click();
      await wait(0);
      document.querySelector('button[aria-label="Next spread"]').click(); // the turn lands during the 240 ms fold
      await wait(1800);
      document.querySelector('button[aria-label="Previous spread"]').click();
      let most = 0;
      for (let t = 0; t < 1800; t += 16) { most = Math.max(most, earAnims()); await wait(16); }
      return { most, folded: Boolean(document.querySelector('[id="dog-ear-corner-${SPREAD + 1}"]')) };
    })()`);
    check('N8: a fold cut short by a page turn does not replay when the page comes back', staleFold?.folded && staleFold.most === 0, staleFold);
    // At Instant the corners stay mounted across a page change, so a stale fold survives it: this fails without the reset.
    const prevSettings = await evaluate(`localStorage.getItem('panna_settings')`);
    await evaluate(`localStorage.setItem('panna_settings', JSON.stringify({ lighting: 'day', speed: 'instant' })); localStorage.removeItem('panna_dog_ears'); true`);
    await open(`/page/${SPREAD}`, desktop);
    const staleInstant = await evaluate(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const earAnims = () => document.getAnimations({ subtree: true }).filter((a) => a.constructor.name === 'Animation' && a.effect?.target?.closest?.('[id^="dog-ear-"], .dog-ear-unfolding')).length;
      const ear = document.querySelector('[id="dog-ear-trigger-${SPREAD + 1}"]'); ear.click();
      await wait(0);
      document.querySelector('button[aria-label="Next spread"]').click(); // lands at once, during the 240 ms fold
      await wait(500);
      const sameCorner = document.contains(ear) || document.querySelector('[id^="dog-ear-"]') !== null;
      document.querySelector('button[aria-label="Previous spread"]').click();
      let most = 0;
      for (let t = 0; t < 1200; t += 16) { most = Math.max(most, earAnims()); await wait(16); }
      return { most, sameCorner, folded: Boolean(document.querySelector('[id="dog-ear-corner-${SPREAD + 1}"]')), path: location.pathname };
    })()`);
    check('N8: at Instant, a fold cut short by a page turn does not replay when the page comes back (the corner stayed mounted)',
      staleInstant?.folded && staleInstant.most === 0 && staleInstant.path === `/page/${SPREAD}`, staleInstant);
    await evaluate(`localStorage.setItem('panna_settings', ${JSON.stringify(prevSettings ?? '{}')} ); true`);
    await evaluate(`localStorage.removeItem('panna_dog_ears'); true`);

    // ── Page 1's ‹ arrow, and the ribbon ──
    await open('/page/1', desktop);
    const arrows = await evaluate(`[...document.querySelectorAll('.spread-arrow')].map((b) => { const s = getComputedStyle(b), r = b.getBoundingClientRect();
      return { label: b.getAttribute('aria-label'), bg: s.backgroundColor, shadow: s.boxShadow, border: s.borderTopStyle, w: r.width, h: r.height, transition: s.transitionProperty }; })`);
    const [first, last] = [arrows.find((a) => a.label === 'Previous spread'), arrows.find((a) => a.label === 'Next spread')];
    check('page 1: the disabled ‹ is a faint outline (no fill, no shadow) in the same 40 × 64 box as ›',
      first?.bg === 'rgba(0, 0, 0, 0)' && first.shadow === 'none' && first.border === 'solid' && first.w === last?.w && first.h === last.h && last.w === 40 && last.h === 64
        && last.shadow !== 'none', arrows);
    check('the spread arrows transition named properties, not all', arrows.every((a) => a.transition === 'background-color, opacity'), arrows.map((a) => a.transition));
    const ribbon = await evaluate(`(async () => {
      const btn = document.querySelector('#silk-ribbon'), [silk, edges] = btn.children, star = btn.lastElementChild;
      const look = () => ({ box: btn.getBoundingClientRect().height, silk: Math.round(silk.getBoundingClientRect().height),
        gap: Math.round(silk.getBoundingClientRect().bottom - star.getBoundingClientRect().bottom), star: getComputedStyle(star).visibility,
        edge: Math.round(silk.getBoundingClientRect().bottom - edges.getBoundingClientRect().bottom) });
      // On its way: as soon as the tip has left where it was (a slow machine may take a while to draw the first step).
      const moving = async (from) => { const t0 = performance.now(); do await new Promise((r) => requestAnimationFrame(r)); while (look().silk === from && performance.now() - t0 < 400); };
      const before = look();
      btn.click();
      await moving(before.silk);
      const mid = { ...look(), moving: silk.getAnimations().map((a) => a.transitionProperty), btnMoving: btn.getAnimations().map((a) => a.transitionProperty) };
      await new Promise((r) => setTimeout(r, 700));
      const after = look();
      btn.click();
      await moving(after.silk);
      const lifting = look();
      await new Promise((r) => setTimeout(r, 700));
      return { before, mid, after, lifting, back: look() };
    })()`);
    check('the gold edge lines stay 16 px short of the tip all through the drop and the lift',
      [ribbon.before, ribbon.mid, ribbon.after, ribbon.lifting, ribbon.back].every((k) => k.edge === 16) && ribbon.lifting.silk > 96 && ribbon.lifting.silk < 360, ribbon);
    check('the ribbon lengthens by transform (no height animation), with the same 0.45 s drop',
      ribbon.before.silk === 96 && ribbon.mid.box === 360 && ribbon.mid.silk > 96 && ribbon.mid.silk < 360 && ribbon.mid.moving.join() === 'transform'
        && ribbon.mid.btnMoving.length === 0 && ribbon.after.silk === 360 && ribbon.back.silk === 96 && ribbon.back.box === 96, ribbon);
    check('the ribbon\'s star rides down with its tip, and shows only while it marks the pages',
      ribbon.mid.gap === 42 && ribbon.after.gap === 42 && ribbon.mid.star === 'visible' && ribbon.back.star === 'hidden', ribbon);

    // ── Desktop, reduce motion ──────────────────────────────
    await reduce(true);
    check('reduce motion: app hydrates', await open(`/page/${CAMEL_PAGE}`, desktop));
    await addPressButtons();
    const [stillPaper, stillPrimary] = [await press('#t-paper'), await press('#t-primary')];
    check('reduce motion: a pressed button only darkens (no shrink, no sink)',
      stillPaper.down.active && stillPaper.down.transform === 'none' && stillPaper.down.filter === 'brightness(0.9)'
        && stillPrimary.down.transform === 'none' && /0px 3px 0px/.test(stillPrimary.down.shadow) && stillPrimary.down.filter === 'brightness(0.92)', { stillPaper, stillPrimary });
    await evaluate(`document.querySelector('#t-press').remove(); true`);
    // C4: the card and its scrim fade in and out together over 120 ms, nothing slides; never a hard cut.
    const fadeIn = await openCamelAt(40);
    check('reduce motion: the word card and its scrim fade in together over 120 ms, in place (no slide, no hard cut)',
      fadeIn?.wholeAnim === 'motion-fade-in 0.12s' && fadeIn.whole > 0 && fadeIn.whole < 1 && cut(fadeIn.anim) && fadeIn.x === 0
        && cut(fadeIn.darkAnim) && fadeIn.dark === 1, fadeIn);
    await sleep(300);
    await key('Escape');
    const fadeOut = await evaluate(`(() => { const a = document.querySelector('#word-drawer-backdrop')?.getAnimations()[0]; if (!a) return null;
      a.pause(); a.currentTime = 50; const look = ${sheetLook}; a.play(); return look; })()`);
    check('reduce motion: Escape fades them out together over 120 ms, in place, focus back on the headword',
      fadeOut?.state === 'closing' && fadeOut.wholeAnim === 'motion-fade-out 0.12s' && fadeOut.whole > 0 && fadeOut.whole < 1 && fadeOut.x === 0 && fadeOut.focus === 'Camel', fadeOut);
    check('reduce motion: …then the card is gone', await goneSoon('#word-sheet'));
    const stillSearch = await searchFor('cam');
    check('reduce motion: the search panel fades in over 120 ms, without the drop', stillSearch.appeared.anim.startsWith('motion-fade-in 0.12s')
      && stillSearch.appeared.y === 0 && stillSearch.appeared.opacity === 0 && stillSearch.settled.opacity === 1, stillSearch);
    await key('Escape');
    check('reduce motion: …and fades out over 120 ms', (await panelLook())?.anim.startsWith('motion-fade-out 0.12s'), await panelLook());
    await goneSoon('#lookup-panel');
    await evaluate(`document.activeElement.blur(); true`);
    await watchTransitions();
    const reduced = await evaluate(`(async () => {
      document.querySelector('button[aria-label="Next spread"]').click();
      for (let i = 0; i < 40; i++) { await new Promise((r) => setTimeout(r, 25)); if (location.pathname !== '/page/${CAMEL_PAGE}') break; }
      await new Promise((r) => setTimeout(r, 150));
      return { path: location.pathname, guide: document.querySelector('.guide-word')?.textContent };
    })()`);
    check('reduce motion: page turns land at once', reduced.path === `/page/${NEXT_SPREAD}` && reduced.guide === NEXT_GUIDE, reduced);
    await evaluate(`document.querySelector('#menu-btn').click(); true`);
    await sleep(200);
    check('reduce motion: the menu explains why pages turn instantly', await evaluate(`document.querySelector('#reading-menu').innerText.includes('asks for less motion')`));
    await key('Escape');
    await sleep(200);
    await clickEntry('Century');
    await sleep(150);
    check('reduce motion: no glide into the sheet', await evaluate('window.__vt === 0'));
    check('reduce motion: the underline appears without drawing',
      await evaluate(`[...document.querySelectorAll('.pencil-underlined')].every((e) => getComputedStyle(e).animationName === 'none')`));
    await evaluate(`document.querySelector('#save-word-btn').click(); true`);
    await sleep(60);
    check('reduce motion: no flying star', await evaluate(`!document.querySelector('.motion-flying-star')`));
    await evaluate(`document.querySelector('#save-word-btn').click(); true`);
    await key('Escape');
    await sleep(200);
    await evaluate(`document.querySelector('#menu-btn').click(); true`);
    await sleep(200);
    await evaluate(`document.querySelector('#cover-toggle-btn').click(); true`);
    await sleep(300);
    await evaluate(`document.querySelector('#book-front-cover')?.click(); true`);
    await sleep(150);
    check('reduce motion: the cover opens without the swing',
      await evaluate(`Boolean(document.querySelector('#book-spread-container')) && !document.querySelector('#cover-cinematic-container')`));

    // ── Motion levels (C4, C7): Full · Calm · Off in the menu; the device's setting always forces Off ──
    // The head script sets data-motion (and --motion-scale) before first paint: here is what <html> says as <body> arrives.
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `new MutationObserver((_, mo) => { if (!document.body) return; mo.disconnect();
      const h = document.documentElement; window.__atBody = { motion: h.getAttribute('data-motion'), off: h.classList.contains('motion-off'), scale: h.style.getPropertyValue('--motion-scale') }; })
      .observe(document, { childList: true, subtree: true });` });
    const openMenu = async () => { await evaluate(`document.querySelector('#menu-btn').click(); true`); await sleep(250); };
    const motionRow = () => evaluate(`(() => { const g = document.querySelector('#reading-menu [role="radiogroup"][aria-label="Motion"]'); if (!g) return null;
      return { attr: document.documentElement.dataset.motion, off: document.documentElement.classList.contains('motion-off'), checked: g.querySelector('[aria-checked="true"]')?.textContent,
        options: [...g.querySelectorAll('[role="radio"]')].map((b) => b.textContent), disabled: [...g.querySelectorAll('[role="radio"]')].map((b) => b.getAttribute('aria-disabled') === 'true'),
        sub: document.querySelector('#motion-sub')?.textContent, describedBy: g.getAttribute('aria-describedby'),
        speedSub: document.querySelector('#reading-menu [aria-label="Page-turn speed"]').closest('.menu-row').querySelector('.menu-sub').textContent }; })()`);
    // Picks a Motion level in the open ⋯ menu, then watches the menu for 300 ms: every CSS animation that runs in it (its
    // scrim, the scrim's dark layer, the sheet), the lowest opacity of the scrim and the sheet, and where the sheet is.
    const pickLevel = (id) => evaluate(`(async () => {
      const menu = document.querySelector('#reading-menu'), scrim = menu.closest('.ui-scrim');
      document.querySelector('#${id}').click();
      const ran = new Set(); let minOpacity = 1; const t0 = performance.now();
      while (performance.now() - t0 < 300) {
        for (const a of scrim.getAnimations({ subtree: true })) if (a.animationName && a.playState === 'running') ran.add(a.animationName);
        minOpacity = Math.min(minOpacity, +getComputedStyle(scrim).opacity, +getComputedStyle(menu).opacity);
        await new Promise((r) => requestAnimationFrame(r));
      }
      return { ran: [...ran], minOpacity, y: Math.round(new DOMMatrix(getComputedStyle(menu).transform).m42), level: document.documentElement.dataset.motion };
    })()`);
    // Every vibration the page asks for (C7).
    const stubVibrate = () => evaluate(`window.__buzz = []; navigator.vibrate = (p) => { window.__buzz.push(p); return true; }; true`);
    // Decoration, as the page styles it: Review's wrong-answer shake, the tour ring and the voice ring.
    const decoration = () => evaluate(`(() => { document.body.insertAdjacentHTML('beforeend', '<div id="t-deco"><button class="review-option review-option--wrong">x</button>'
        + '<div class="tour-ring"></div><div class="voice-orb voice-orb--listening"><span class="voice-ring"></span></div></div>');
      const d = document.querySelector('#t-deco'), name = (s) => getComputedStyle(d.querySelector(s)).animationName;
      const out = { shake: name('.review-option--wrong'), ring: name('.tour-ring'), voice: name('.voice-ring') }; d.remove(); return out; })()`);
    // A jump to A (from C) riffles: the most ghost leaves and turning leaves seen, and whether the page changed.
    const riffle = (letter = 'A') => evaluate(`(async () => { const from = location.pathname;
      document.querySelector('[aria-label^="Letter ${letter},"]').click();
      let placeholders = 0;
      let ghosts = 0, leaves = 0, casts = 0, ghostSheens = 0, realSheens = 0;
      // The cost of a riffle: how many cast shadows show at once, and sheen layers on ghost leaves (there should be none).
      const cost = () => {
        const layer = document.querySelector('[data-flip-layer]'); if (!layer) return;
        casts = Math.max(casts, [...layer.querySelectorAll('.flip-cast')].filter((c) => getComputedStyle(c).display !== 'none').length);
        for (const leaf of layer.querySelectorAll('.flip-leaf')) {
          if (leaf.style.display !== 'none' && (leaf.textContent.includes('[Endpapers]') || leaf.textContent.includes('[End of Book]'))) placeholders++;
          const n = leaf.querySelectorAll('.flip-leaf-sheen').length;
          if (leaf.querySelector('[data-face="front"] .page-inset--back') && leaf.querySelector('[data-face="back"] .page-inset--back')) ghostSheens = Math.max(ghostSheens, n); else realSheens = Math.max(realSheens, n);
        }
      };
      for (let i = 0; i < 24; i++) { await new Promise((r) => setTimeout(r, 25)); ghosts = Math.max(ghosts, document.querySelectorAll('.page-inset--back').length);
        leaves = Math.max(leaves, document.querySelectorAll('#book-spread-container [style*="rotateY"]').length); cost(); }
      for (let i = 0; i < 160 && document.querySelector('#book-spread-container [style*="rotateY"]'); i++) { await new Promise((r) => setTimeout(r, 25)); cost(); }
      return { placeholders, ghosts, leaves, casts, ghostSheens, realSheens, moved: location.pathname !== from }; })()`);

    // Still under the device's reduce-motion setting: a stored Calm shows as Off, and can't be changed.
    await evaluate(`localStorage.setItem('panna_settings', JSON.stringify({ lighting: 'day', motion: 'calm' })); true`);
    await open(`/page/${CAMEL_PAGE}`, desktop);
    const atBodyForced = await evaluate('window.__atBody');
    await openMenu();
    const forced = await motionRow();
    check('C4: the device\'s reduce-motion setting forces Off before first paint, over a stored Calm (with the motion-off class the global cut keys to)',
      atBodyForced?.motion === 'off' && atBodyForced.off && forced?.attr === 'off' && forced.off, { atBodyForced, forced });
    check('C4: …the Motion row (Full, Calm, Off) shows Off, its choices disabled, and says why',
      forced?.checked === 'Off' && JSON.stringify(forced.options) === '["Full","Calm","Off"]' && forced.disabled.every(Boolean)
        && forced.sub === 'Off: your device asks for less motion' && forced.describedBy === 'motion-sub'
        && forced.speedSub === 'Your device asks for less motion, so pages turn instantly', forced);
    await key('Escape');
    await sleep(200);
    await reduce(false);
    await sleep(200);
    check('C4: when the device stops asking, the reader\'s Calm applies at once (no reload), and the motion-off class goes',
      await evaluate(`document.documentElement.dataset.motion === 'calm' && !document.documentElement.classList.contains('motion-off')`));

    // Full (no Motion stored): everything moves.
    await evaluate(`localStorage.setItem('panna_settings', JSON.stringify({ lighting: 'day' })); true`);
    await open(`/page/${CAMEL_PAGE}`, desktop);
    const atBodyFresh = await evaluate('window.__atBody');
    await openMenu();
    const full = await motionRow();
    check('C4: with no Motion stored, motion is Full from before first paint; the row offers all three',
      atBodyFresh?.motion === 'full' && !atBodyFresh.off && atBodyFresh.scale === '1' && full?.attr === 'full' && !full.off && full.checked === 'Full' && full.disabled.every((d) => !d)
        && full.sub === 'Calm skips the flourishes' && full.speedSub === 'How long one page takes to turn', { atBodyFresh, full });
    await key('Escape');
    await sleep(200);
    const fullDeco = await decoration();
    check('Full: the wrong-answer shake, the tour ring and the voice ring all move',
      JSON.stringify(fullDeco) === JSON.stringify({ shake: 'review-shake', ring: 'tour-ring', voice: 'voice-pulse' }), fullDeco);
    const fullRiffle = await riffle();
    check('Full: a long jump riffles with ghost leaves', fullRiffle.ghosts > 0 && fullRiffle.moved, fullRiffle);
    check('Full: a riffle costs one cast shadow at most (the last leaf), and its ghost leaves carry no sheen',
      fullRiffle.casts === 1 && fullRiffle.ghostSheens === 0 && fullRiffle.realSheens >= 2, fullRiffle);
    check('Full: mid-riffle (backward, then forward) no leaf face shows the endpaper or end-of-book label',
      fullRiffle.placeholders === 0 && (fwdRiffle => fwdRiffle.placeholders === 0 && fwdRiffle.moved)(await riffle('Z')), fullRiffle);

    // Choosing Calm: on <html>, saved, and back before first paint after a reload (with a Slow reader's scale).
    await open(`/page/${CAMEL_PAGE}`, desktop);
    await openMenu();
    await evaluate(`document.querySelector('#motion-calm').click(); [...document.querySelectorAll('[role="radio"]')].find((r) => r.textContent === 'Slow').click(); true`);
    await sleep(150);
    const chose = await evaluate(`({ attr: document.documentElement.dataset.motion, stored: JSON.parse(localStorage.getItem('panna_settings')) })`);
    check('C4: choosing Calm sets <html data-motion="calm"> and saves it in panna_settings', chose.attr === 'calm' && chose.stored?.motion === 'calm', chose);
    await key('Escape');
    await open(`/page/${CAMEL_PAGE}`, desktop);
    const atBodyCalm = await evaluate('window.__atBody');
    await openMenu();
    const calmRow = await motionRow();
    check('C4: Calm survives a reload, set before first paint, with a Slow reader\'s --motion-scale (1.3) from the start',
      atBodyCalm?.motion === 'calm' && atBodyCalm.scale === '1.3' && calmRow?.attr === 'calm' && calmRow.checked === 'Calm', { atBodyCalm, calmRow });
    await evaluate(`[...document.querySelectorAll('[role="radio"]')].find((r) => r.textContent === 'Normal').click(); true`);
    await key('Escape');
    await sleep(200);

    // Calm: the save stamp, without the flying star; decoration stops; a riffle turns one leaf.
    await stubVibrate();
    await clickEntry('Camel');
    await sleep(700);
    await evaluate(`document.querySelector('#save-word-btn').click(); true`);
    await sleep(100);
    const calmSave = await evaluate(`({ star: Boolean(document.querySelector('.motion-flying-star')), anims: document.querySelector('#save-word-btn svg').getAnimations().map((a) => a.animationName), buzz: window.__buzz })`);
    check('Calm: saving stamps the star in ink, but none flies to Saved', !calmSave.star && calmSave.anims.includes('ink-stamp'), calmSave);
    check('C7: Save gives one 10 ms tick', JSON.stringify(calmSave.buzz) === '[10]', calmSave);
    await evaluate(`document.querySelector('#save-word-btn').click(); window.__buzz = []; localStorage.setItem('panna_duel_settings', JSON.stringify({ sound: true, vibration: false })); true`);
    await evaluate(`document.querySelector('#save-word-btn').click(); true`);
    await sleep(50);
    check('C7: with the Duel\'s Vibration switch off, Save gives no tick', JSON.stringify(await evaluate('window.__buzz')) === '[]', await evaluate('window.__buzz'));
    await evaluate(`document.querySelector('#save-word-btn').click(); localStorage.removeItem('panna_duel_settings'); true`);
    await key('Escape');
    await sleep(300);
    const calmDeco = await decoration();
    check('Calm: the wrong-answer shake, the tour ring\'s pulse and the voice ring\'s pulse stop',
      JSON.stringify(calmDeco) === JSON.stringify({ shake: 'none', ring: 'none', voice: 'none' }), calmDeco);
    await clickEntry('Camel');
    await sleep(700);
    await evaluate(`document.querySelector('#save-word-btn').click(); true`);
    const calmCount = await countArrives();
    check('N3 Calm: the count still stamps in and the star still fills with ink', calmCount.look.count === '1' && calmCount.stamp?.includes('count-stamp') && calmCount.look.fill.some((f) => f.startsWith('saved-fill')), calmCount);
    await sleep(400);
    await clickEntry('Camel');
    await sleep(700);
    await evaluate(`document.querySelector('#save-word-btn').click(); true`);
    await key('Escape');
    await sleep(500);
    const calmRiffle = await riffle();
    check('Calm: a long jump still turns (one leaf), without the ghost leaves', calmRiffle.ghosts === 0 && calmRiffle.leaves > 0 && calmRiffle.moved, calmRiffle);
    // Turns earlier in this section are measured for real; on a slow runner two of them put the session on the lite tier,
    // which this check is not about. Start it on a fresh tier.
    await evaluate(`sessionStorage.removeItem('panna_motion_lite'); sessionStorage.removeItem('panna_motion_slow'); true`);
    await open(`/page/${SPREAD}`, desktop);
    const b1Calm = await sampleTurn();
    check('B1 Calm: the leaf still casts its shadow on the page it uncovers, but no sheen crosses it (decoration)',
      b1Calm?.show.cast && b1Calm.castPeak > 0.9 && b1Calm.edgeGap <= 2 && !b1Calm.show.sheen, b1Calm);

    // Off, chosen by the reader (the device doesn't ask): the reduce-motion behaviour, and no ticks.
    await open(`/page/${CAMEL_PAGE}`, desktop);
    await openMenu();
    await sleep(300);
    // Picking a level inside the open menu changes how things move from then on; the menu itself stays put: no entrance
    // plays again, and it never turns see-through.
    const toOff = await pickLevel('motion-off');
    check('C4: picking Off in the open menu: the menu does not blink (no fade replayed, never see-through)',
      toOff.ran.length === 0 && toOff.minOpacity === 1 && toOff.y === 0, toOff);
    const toFull = await pickLevel('motion-full');
    check('C4: picking Full again in the open menu: it does not rise in again, nor its scrim fade in again',
      toFull.ran.length === 0 && toFull.minOpacity === 1 && toFull.y === 0, toFull);
    await pickLevel('motion-calm');
    await evaluate(`document.querySelector('#motion-off').click(); true`);
    await sleep(150);
    const offRow = await motionRow();
    check('C4: choosing Off: <html data-motion="off">, the row stays changeable, and Page-turn speed says pages turn instantly',
      offRow?.attr === 'off' && offRow.off && offRow.checked === 'Off' && offRow.disabled.every((d) => !d) && offRow.speedSub === 'Motion is off, so pages turn instantly', offRow);
    // The level is applied in the click itself, so the Motion row's own pill jumps into Off instead of sliding.
    await evaluate(`document.querySelector('#motion-calm').click(); true`);
    await sleep(500);
    const pillIntoOff = await evaluate(`(async () => { document.querySelector('#motion-off').click(); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const pill = document.querySelector('#motion-off').closest('.ui-seg').querySelector('.ui-seg-pill'); const slides = pill.getAnimations().filter((a) => a.effect.getComputedTiming().duration >= 1); // Off leaves a 0.01 ms transition: a cut, not a slide
      return { moving: slides.length, dur: getComputedStyle(pill).transitionDuration, attr: document.documentElement.dataset.motion }; })()`);
    check('C4: the Motion row own pill jumps into Off (no slide)', pillIntoOff.attr === 'off' && pillIntoOff.moving === 0, pillIntoOff);
    await key('Escape');
    await sleep(200);
    await addPressButtons();
    const offPress = await press('#t-paper');
    check('Off: a pressed button only darkens, as under the device setting', offPress.down.active && offPress.down.transform === 'none' && offPress.down.filter === 'brightness(0.9)', offPress.down);
    await evaluate(`document.querySelector('#t-press').remove(); true`);
    await watchTransitions();
    const offFade = await openCamelAt(40);
    check('Off: the word card fades in over 120 ms in place, with no glide', offFade?.wholeAnim === 'motion-fade-in 0.12s' && cut(offFade.anim) && offFade.x === 0
      && await evaluate('window.__vt === 0'), offFade);
    await sleep(300);
    await stubVibrate();
    await evaluate(`document.querySelector('#save-word-btn').click(); true`);
    await sleep(60);
    const offSave = await evaluate(`({ star: Boolean(document.querySelector('.motion-flying-star')), buzz: window.__buzz })`);
    check('Off: Save neither sends a star nor ticks', !offSave.star && JSON.stringify(offSave.buzz) === '[]', offSave);
    const offCount = await evaluate(savedLook);
    check('N3 Off: the count and the filled star are there at once, even under the panel, with no roll or fill running',
      offCount.count === '1' && offCount.filled && offCount.fill.length === 0 && offCount.cols.length === 0 && offCount.name === 'Saved 1 item', offCount);
    await evaluate(`document.querySelector('#save-word-btn').click(); true`);
    await key('Escape');
    await goneSoon('#word-sheet');
    await evaluate(`document.activeElement.blur(); true`);
    const offTurn = await evaluate(`(async () => {
      document.querySelector('button[aria-label="Next spread"]').click();
      for (let i = 0; i < 40; i++) { await new Promise((r) => setTimeout(r, 25)); if (location.pathname !== '/page/${CAMEL_PAGE}') break; }
      await new Promise((r) => setTimeout(r, 150));
      return { path: location.pathname, guide: document.querySelector('.guide-word')?.textContent };
    })()`);
    check('Off: page turns land at once', offTurn.path === `/page/${NEXT_SPREAD}` && offTurn.guide === NEXT_GUIDE, offTurn);
    // N7 under Off: the pointer on a corner changes the cursor only.
    const offCorner = await evaluate(`(() => { const r = document.querySelector('.page-corner[data-corner="next"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: offCorner.x, y: offCorner.y });
    await sleep(300);
    const offCornerLift = await evaluate(liftLook('next'));
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 });
    check('N7 Off: under the pointer the corner does not lift; only the cursor changes', offCornerLift.t === 'matrix(0, 0, 0, 0, 0, 0)' && !offCornerLift.running && offCornerLift.cursor === 'pointer', offCornerLift);
    // N8 under Off: the folded corner fades in and out over 120 ms (no turn), and ends as it is drawn from the start.
    await sleep(200);
    const offEar = `[id$="-${NEXT_SPREAD + 1}"][id^="dog-ear-"]`;
    const offFoldIn = await evaluate(foldPlays(`[id="dog-ear-trigger-${NEXT_SPREAD + 1}"]`));
    check('N8 Off: folding fades the folded corner in over 120 ms: no turn, no paper side',
      offFoldIn?.n === 2 && !offFoldIn.flap && !offFoldIn.paper && offFoldIn.fades.every((f) => f.ms === 120 && f.props.join() === 'opacity') && offFoldIn.after.anims === 0, offFoldIn);
    await sleep(300);
    const offFolded = await cornerState(offEar);
    await open(`/page/${NEXT_SPREAD}`, desktop);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 });
    const offFoldedFresh = await cornerState(offEar);
    check('N8 Off: …and ends exactly as a corner drawn folded', offFolded.look === offFoldedFresh.look && offFolded.png === offFoldedFresh.png && offFoldedFresh.anims === 0,
      { animated: offFolded.look, fresh: offFoldedFresh.look, samePixels: offFolded.png === offFoldedFresh.png });
    const offFoldOut = await evaluate(foldPlays(`[id="dog-ear-corner-${NEXT_SPREAD + 1}"]`));
    check('N8 Off: unfolding fades the corner out over 120 ms, then it is gone',
      offFoldOut?.leaving === 1 && offFoldOut.n === 1 && offFoldOut.fades[0]?.ms === 120 && offFoldOut.fades[0].props.join() === 'opacity' && offFoldOut.after.leaving === 0 && offFoldOut.after.anims === 0, offFoldOut);
    await evaluate(`localStorage.removeItem('panna_dog_ears'); true`);
    // Back to the settings this section began with (Full, Day, Normal speed).
    await evaluate(`localStorage.setItem('panna_settings', JSON.stringify({ lighting: 'day', evening: false, speed: 'realistic', sounds: true })); true`);

    // ── Phone ───────────────────────────────────────────────
    await reduce(false);
    check('phone: app hydrates', await open(`/page/${CAMEL_PAGE}`, phone));
    const tab = await press('#nav-saved-btn');
    check('phone: a bottom-bar tab answers a press, with no tap flash', scaled(tab.down.transform) && tab.down.flash === 'rgba(0, 0, 0, 0)', tab.down);
    const rising = await openCamelAt(60);
    check('W1 phone: 60 ms in, the bottom sheet is solid and still rising from below (260 ms, ease-out)',
      rising?.opacity === '1' && rising.y > 0 && rising.x === 0 && rising.anim === 'ui-sheet-up 0.26s cubic-bezier(0.2, 0.8, 0.2, 1)', rising);
    await sleep(500);
    const navBoxes = `[...document.querySelectorAll('.app-bottomnav > *')].map((e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map((n) => Math.round(n * 10) / 10); })`;
    const navBefore = await evaluate(navBoxes);
    await evaluate(`document.querySelector('#save-word-btn').click(); true`);
    // The sheet sits over the bottom bar too, so nothing flies there either; the tab's count ticks once the sheet is on its way out.
    const noFlight = await evaluate(`(async () => {
      let star = false;
      for (let i = 0; i < 8; i++) { await new Promise((r) => setTimeout(r, 50)); if (document.querySelector('.motion-flying-star')) star = true; }
      return { star, count: document.querySelector('#nav-saved-btn .app-count')?.textContent ?? null };
    })()`);
    check('phone: the bottom sheet covers the Saved tab, so no star flies and the count waits', !noFlight.star && noFlight.count === null, noFlight);
    await evaluate(`localStorage.removeItem('panna_settings'); true`);
    await key('Escape');
    const sinking = await evaluate(sheetLook);
    check('W2 phone: Escape drops the sheet back down (182 ms, ease-in), then it goes',
      sinking?.state === 'closing' && sinking.anim === 'ui-sheet-down 0.182s cubic-bezier(0.4, 0, 1, 1)' && await goneSoon('#word-sheet'), sinking);
    const navCount = await evaluate(`(async () => {
      const t0 = performance.now();
      while (!document.querySelector('#nav-saved-btn .app-count') && performance.now() - t0 < 3000) await new Promise((r) => setTimeout(r, 10));
      const b = document.querySelector('#nav-saved-btn'), c = b.querySelector('.app-count');
      const k = b.cloneNode(true); k.querySelectorAll('[aria-hidden="true"]').forEach((e) => e.remove());
      return { after: Math.round(performance.now() - t0), count: c?.textContent, hidden: c?.getAttribute('aria-hidden'), name: k.textContent.replace(/ +/g, ' ').trim(),
        filled: b.querySelector('.saved-star').hasAttribute('data-filled'), fill: b.querySelector('.saved-star-fill').getAnimations().map((a) => a.animationName + ' ' + a.effect.getTiming().duration) };
    })()`);
    check('N3 phone: the tab count ticks to 1 (the star fills over 250 ms), read as "Saved 1 item" with the digits hidden',
      navCount.count === '1' && navCount.hidden === 'true' && navCount.name === 'Saved 1 item' && navCount.filled && navCount.fill.includes('saved-fill 250'), navCount);
    await sleep(400);
    const navAfter = await evaluate(navBoxes);
    check('W4 phone: the first save moves nothing in the bottom bar (every item box identical)',
      JSON.stringify(navBefore) === JSON.stringify(navAfter), { navBefore, navAfter });
    await clickEntry('Camel');
    await sleep(700);
    await evaluate(`document.querySelector('#save-word-btn').click(); true`);
    await key('Escape');
    await sleep(500);
    check('N3 phone: unsaved again, the count goes and the star empties',
      await evaluate(`!document.querySelector('#nav-saved-btn .app-count') && !document.querySelector('#nav-saved-btn .saved-star').hasAttribute('data-filled')`));

    // ── M1: drag a phone sheet down to close it (real touch events) ──
    // Touch emulation only for this section: it also turns on (pointer: coarse) and (hover: none).
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    const P412 = { width: 412, height: 915, mobile: true };
    const touch = (type, x = 0, y = 0, timestamp) => send('Input.dispatchTouchEvent',
      { type, touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [{ x, y, id: 0 }], ...(timestamp ? { timestamp } : {}) });
    // The word card while a finger works it: where the sheet is, how dark the scrim's layer is, and what plays.
    const dragLook = `(() => { const d = document.querySelector('#word-sheet'), s = document.querySelector('#word-drawer-backdrop'); if (!d || !s) return null;
      const cs = getComputedStyle(d), ss = getComputedStyle(s), f = document.activeElement;
      return { y: Math.round(new DOMMatrix(cs.transform).m42), h: d.offsetHeight, dark: Math.round(+getComputedStyle(s, '::before').opacity * 1000) / 1000,
        state: s.dataset.state, anim: [cs.animationName, cs.animationDuration, cs.animationTimingFunction].join(' '),
        back: [cs.transitionProperty, cs.transitionDuration, cs.transitionTimingFunction].join(' '), whole: [ss.animationName, ss.animationDuration].join(' '),
        scroll: Math.round(d.scrollTop), focus: f?.closest('.entry-open') ? f.textContent : f?.id || f?.tagName }; })()`;
    // A finger puts down at (x, y) and moves by (dx, dy) in `steps` moves, each stamped `msEach` later and sent no sooner (so its
    // speed is exact whatever else the machine is doing), then rests `rest` ms. It stays down; lift() lets go.
    let fingerEnd = 0;
    const finger = async (x, y, dy, { dx = 0, steps = 8, msEach = 40, rest = 0 } = {}) => {
      const t0 = Date.now() / 1000;
      await touch('touchStart', x, y, t0);
      for (let i = 1; i <= steps; i++) { await touch('touchMove', x + (dx * i) / steps, y + (dy * i) / steps, t0 + (i * msEach) / 1000); await sleep(msEach); }
      if (rest) await sleep(rest);
      fingerEnd = t0 + (steps * msEach + rest) / 1000;
      return evaluate(dragLook);
    };
    // Lets go, and reads the card as the page has just handled it (a listener after the sheet's own).
    const lift = () => evaluate(`window.__atLift = null; document.addEventListener('touchend', () => { window.__atLift = ${dragLook}; }, { once: true }); true`)
      .then(() => touch('touchEnd', 0, 0, fingerEnd)).then(() => evaluate('window.__atLift'));
    const centreOf = (selector) => evaluate(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]; })()`);
    // Opens Camel's card from its headword (which has focus, so it is the opener), and waits for it to settle.
    const openCard = async () => {
      await evaluate(`(() => { const b = [...document.querySelectorAll('.entry-open')].find((e) => e.textContent === 'Camel' && e.getBoundingClientRect().width > 0); b.focus(); b.click(); return true; })()`);
      await sleep(600);
      return evaluate(dragLook);
    };
    const atRest = async () => { await sleep(400); return evaluate(dragLook); };
    const springTransition = 'transform 0.22s cubic-bezier(0.2, 0.8, 0.2, 1)';

    await reduce(false);
    check('M1: phone app hydrates', await open(`/page/${CAMEL_PAGE}`, P412));
    // Whether each move of the last touch could still be stopped: the sheet leaves a move it can't stop to the browser.
    await evaluate(`window.__moves = []; document.addEventListener('touchstart', () => { window.__moves = []; }, { capture: true, passive: true });
      document.addEventListener('touchmove', (e) => window.__moves.push(e.cancelable), { capture: true, passive: true }); true`);
    const shut = await openCard();
    const handle = await evaluate(`(() => { const d = document.querySelector('#word-sheet'), g = d.querySelector('.ui-sheet-grab'), r = g.getBoundingClientRect(), bar = getComputedStyle(g, '::before');
      return { tag: g.tagName, label: g.getAttribute('aria-label'), first: d.firstElementChild === g, box: [Math.round(r.width), Math.round(r.height), Math.round(r.top - d.getBoundingClientRect().top)],
        bar: [bar.width, bar.height, bar.top], content: Math.round(d.querySelector('.word-head').getBoundingClientRect().top - d.getBoundingClientRect().top) }; })()`);
    check('M1: the handle is a button named "Close", 64 × 26 at the very top; its bar and the card under it sit where they did (bar 10 px down, content 26 px down)',
      handle.tag === 'BUTTON' && handle.label === 'Close' && handle.first && JSON.stringify(handle.box) === '[64,26,0]'
        && JSON.stringify(handle.bar) === '["40px","4px","10px"]' && handle.content === 26, handle);
    const [hx, hy] = await centreOf('#word-sheet .ui-sheet-grab');
    const held = await finger(hx, hy, 80, { steps: 8, msEach: 40 });
    check('M1: the sheet follows a finger on its handle (80 px down), and the scrim thins in step (1 − 80 / height)',
      held?.y === 80 && held.state === 'open' && Math.abs(held.dark - (1 - 80 / held.h)) < 0.01, held);
    const shortLift = await lift();
    const shortAfter = await atRest();
    check('M1: a short, slow drag (under 30% of its height) springs back over 220 ms, ease-out, the scrim with it; the card stays open',
      shortLift?.state === 'open' && shortLift.back === springTransition && shortLift.y > 0
        && shortAfter?.state === 'open' && shortAfter.y === 0 && shortAfter.dark === 1, { shortLift, shortAfter });
    check('M1: …and nothing else happens: no click on the handle, focus still in the card', shortAfter?.focus !== 'Camel' && await evaluate(`document.querySelector('#word-sheet').contains(document.activeElement)`), shortAfter);
    const far = Math.round(0.4 * shut.h);
    await finger(hx, hy, far, { steps: 10, msEach: 40 });
    const farLift = await lift();
    check(`M1: a slow drag past 30% (${far} of ${shut.h} px) closes it: its 182 ms ease-in exit starts from where the finger left it`,
      farLift?.state === 'closing' && farLift.anim === 'ui-sheet-down 0.182s cubic-bezier(0.4, 0, 1, 1)' && farLift.y >= far - 2 && farLift.dark < 1 - 0.35, farLift);
    check('M1: …then it goes, and focus is back on the headword, as for any close',
      await goneSoon('#word-sheet') && await evaluate(`document.activeElement?.textContent === 'Camel'`), await evaluate(`document.activeElement?.outerHTML.slice(0, 80)`));
    await openCard();
    await finger(hx, hy, 80, { steps: 4, msEach: 8 });
    await evaluate(`window.__sprang = false; new MutationObserver(() => { if (document.querySelector('#word-drawer-backdrop')?.dataset.drag === 'back') window.__sprang = true; })
      .observe(document.querySelector('#word-drawer-backdrop'), { attributes: true, attributeFilter: ['data-drag'] }); true`);
    // After the card's own close handler, the main thread stalls for 150 ms (more than the old two-frame wait): a close that
    // is slow to start must not make the card spring back and then leave.
    await evaluate(`document.addEventListener('touchend', () => { const t = performance.now(); while (performance.now() - t < 150); }, { once: true }); true`);
    const flick = await lift();
    check('M1: a closing release is held where it was left: it never springs back before it leaves, even when the main thread stalls after the lift',
      await evaluate('window.__sprang') === false && await goneSoon('#word-sheet'), flick);
    check('M1: a quick flick (80 px at 2.5 px/ms, under 30%) closes it too', flick?.state === 'closing' && flick.anim.startsWith('ui-sheet-down') && await goneSoon('#word-sheet'), flick);
    await openCard();
    await finger(hx, hy, 80, { steps: 4, msEach: 8, rest: 200 });
    const stopped = await lift();
    check('M1: a quick move that stops before the finger lifts is no flick: it springs back', stopped?.state === 'open' && stopped.back === springTransition, stopped);
    await atRest();
    const up = await finger(hx, hy, -80, { steps: 6 });
    await lift();
    const [tx, ty] = await centreOf('#word-sheet-title');
    const side = await finger(tx, ty, 10, { dx: 120, steps: 6 });
    await lift();
    check('M1: upward and sideways drags do nothing to the sheet', up?.y === 0 && up.state === 'open' && side?.y === 0 && side.state === 'open', { up, side });
    await atRest(); // while a flick still glides, Chrome lets no page stop the next touch: the sheet would leave it to the browser
    const [cx, cy] = await centreOf('#word-sheet .word-def');
    const fromContent = await finger(cx, cy, 70, { steps: 7 });
    const stoppable = await evaluate('window.__moves');
    await lift();
    check('M1: content scrolled to the top drags the sheet when the finger moves down', fromContent?.y === 70 && fromContent.scroll === 0, { ...fromContent, stoppable });
    await atRest();
    // A flick that starts on a text field (the report form's note) must not close the sheet and lose what was typed.
    await evaluate(`document.querySelector('#report-btn')?.click(); true`);
    await sleep(500);
    await evaluate(`const n = document.querySelector('#report-note'); if (n) { n.focus(); n.value = n.value; } true`);
    const [nx, ny] = await centreOf('#report-note');
    await finger(nx, ny, 200, { steps: 4, msEach: 8 });
    const noteLift = await lift();
    const noteAfter = await atRest();
    check('M1: a downward flick that starts on the focused report note does not drag or close the sheet',
      noteLift?.state === 'open' && noteLift.y === 0 && noteAfter?.state === 'open' && noteAfter.y === 0 && await evaluate(`document.activeElement?.id === 'report-note'`), { noteLift, noteAfter });
    await evaluate(`document.querySelector('#report-cancel-btn')?.click(); true`);
    await sleep(400);
    await touch('touchStart', hx, hy, Date.now() / 1000);
    await touch('touchEnd', hx, hy, Date.now() / 1000 + 0.06);
    const tapped = await closingLook();
    check('M1: a tap on the handle closes the card', tapped?.state === 'closing' && await goneSoon('#word-sheet'), tapped);
    await openCard();
    await evaluate(`document.querySelector('#word-sheet .ui-sheet-grab').focus(); true`);
    await key('Enter', 'Enter', '\r');
    check('M1: so does Enter on the handle, with focus back on the headword',
      (await closingLook())?.state === 'closing' && await goneSoon('#word-sheet') && await evaluate(`document.activeElement?.textContent === 'Camel'`));

    // A long card on a short screen: content scrolled down scrolls back up, instead of dragging the sheet.
    await open(`/page/${CAMEL_PAGE}`, { width: 412, height: 480, mobile: true });
    await openCard();
    const [sx, sy] = await evaluate(`(() => { const r = document.querySelector('#word-sheet').getBoundingClientRect(); return [Math.round(r.left + 150), Math.round(r.top + r.height * 0.6)]; })()`);
    await finger(sx, sy, -160, { steps: 8 });
    await lift();
    const scrolled = await atRest(); // and any fling is over
    const downAgain = await finger(sx, sy - 60, 60, { steps: 6 });
    await lift();
    const backAfter = await atRest();
    check('M1: content scrolled down scrolls back up under a downward drag; the sheet does not move',
      scrolled?.scroll > 20 && downAgain?.y === 0 && downAgain.state === 'open' && backAfter?.state === 'open' && backAfter.y === 0 && backAfter.scroll < scrolled.scroll,
      { scrolled, downAgain, backAfter });

    // Desktop: the side panel has no handle and ignores a finger.
    await open(`/page/${CAMEL_PAGE}`, desktop);
    await openCard();
    const [dx0, dy0] = await evaluate(`(() => { const r = document.querySelector('#word-sheet').getBoundingClientRect(); return [Math.round(r.left + 120), Math.round(r.top + 140)]; })()`);
    const desk = await finger(dx0, dy0, 300, { steps: 8 });
    await lift();
    const deskAfter = await atRest();
    check('M1 desktop: a finger dragging the side panel down moves nothing, and it stays open',
      desk?.y === 0 && desk.state === 'open' && deskAfter?.state === 'open' && deskAfter.y === 0 && await evaluate(`!document.querySelector('#word-sheet').style.transform && getComputedStyle(document.querySelector('#word-sheet .ui-sheet-grab')).display === 'none'`), { desk, deskAfter });
    // The focus trap skips the hidden handle: Tab from the last control comes round to the first one shown.
    const wrap = await evaluate(`(() => { const items = [...document.querySelectorAll('#word-sheet button:not([disabled]), #word-sheet a[href]')].filter((e) => e.getClientRects().length);
      items[items.length - 1].focus(); return items[0].id || items[0].textContent; })()`);
    await key('Tab', 'Tab');
    check('M1 desktop: Tab from the card\'s last control wraps to its first shown one, not to the hidden handle',
      await evaluate(`(document.activeElement.id || document.activeElement.textContent) === ${JSON.stringify(wrap)}`), { wrap, now: await evaluate('document.activeElement.id || document.activeElement.textContent') });
    await key('Escape');
    await goneSoon('#word-sheet');

    // Off: the sheet still follows the finger, but letting go closes it with the 120 ms fade, where the finger left it.
    await reduce(true);
    await open(`/page/${CAMEL_PAGE}`, P412);
    await openCard();
    const offHeld = await finger(hx, hy, 220, { steps: 8 });
    const offLift = await lift();
    check('M1 Off: the sheet still follows the finger', offHeld?.y === 220, offHeld);
    check('M1 Off: let go past 30%, the card fades out over 120 ms where it is (no slide), then focus is back on the headword',
      offLift?.state === 'closing' && offLift.whole === 'motion-fade-out 0.12s' && offLift.anim.startsWith('none') && offLift.y === 220
        && await goneSoon('#word-sheet') && await evaluate(`document.activeElement?.textContent === 'Camel'`), offLift);
    await reduce(false);
    await send('Emulation.setTouchEmulationEnabled', { enabled: false });

    // ── One View Transition at a time (T3 with W6): one started before the last is over cuts it short, cleanly ──
    await reduce(false);
    check('overlap: app hydrates', await open(`/page/${CAMEL_PAGE}`, desktop));
    await sleep(500);
    const shownNow = () => evaluate(`document.querySelector('#review-screen') ? 'review' : document.querySelector('#saved-screen') ? 'saved' : 'book'`);
    await evaluate(VT_WATCH);
    await evaluate(`document.querySelector('#open-bookmarks-btn').click(); document.querySelector('#open-review-btn').click(); true`);
    let vtLog = await evaluate(VT_LOG);
    let left = await evaluate(VT_LEFT);
    check('T3: a second switch before the first is over cuts it short (no error): Review shows, and no mark or name is left',
      vtLog.length === 2 && vtLog.every((r) => r.kind === 'place') && vtLog[0].cut === 'AbortError' && !vtLog[1].cut
        && (await shownNow()) === 'review' && left.marks.length === 0 && left.named.length === 0, { vtLog, left });
    await evaluate(`history.back(); true`);
    await sleep(700);
    check('T3: the quick pair spent one Back step, as two taps one after the other would', (await shownNow()) === 'book', await shownNow());
    await evaluate(VT_WATCH);
    await evaluate(`document.querySelector('#open-bookmarks-btn').click();
      [...document.querySelectorAll('.entry-text')].find((p) => p.textContent.startsWith('Camel') && p.style.cursor === 'pointer').click(); true`);
    vtLog = await evaluate(VT_LOG);
    left = await evaluate(VT_LEFT);
    check('T3 + W6: a word tapped while a switch is starting cuts the switch short: the glide names only that headword, and after it only the title of the card',
      vtLog.map((r) => r.kind).join() === 'place,glide' && vtLog[1].named.length === 1 && vtLog[1].named[0].startsWith('word-headword@') && !vtLog[1].cut
        && (await evaluate(`document.querySelector('#word-sheet-title')?.textContent`)) === 'Camel' && left.marks.length === 0 && left.named.join() === 'word-sheet-title', { vtLog, left });
    await key('Escape');
    await sleep(500);
    check('overlap: no view-transition errors in the console', vtErrors.length === 0, vtErrors);

    // ── N9: a long jump on a phone flicks three page edges past, then the new page fades in ──
    // Each frame while it plays: the copy of the page jumped from (its page label and opacity), and where each edge is.
    const jumpWatch = (ms) => `(async () => { const t0 = performance.now(), rows = []; let timing = null, last = '';
      while (performance.now() - t0 < ${ms}) {
        const j = document.querySelector('.phone-turn-jump'), edges = j ? [...j.querySelectorAll('.phone-jump-edge')] : [];
        if (j && !timing && j.getAnimations().length) timing = { fade: j.getAnimations().map((a) => { const t = a.effect.getTiming(); return [t.duration, t.delay, t.easing]; })[0],
          edges: edges.map((e) => e.getAnimations().map((a) => { const t = a.effect.getTiming(); return [t.duration, t.delay, t.easing]; })[0] ?? null), width: j.offsetWidth };
        const row = j ? { copy: j.querySelector('.page-number-btn')?.textContent, live: document.querySelector('#mobile-page .page-number-btn')?.textContent,
          opacity: Number(getComputedStyle(j).opacity), hidden: j.getAttribute('aria-hidden'), taps: getComputedStyle(j).pointerEvents,
          x: edges.map((e) => Math.round(new DOMMatrix(getComputedStyle(e).transform).m41)), vt: document.documentElement.dataset.vt ?? null } : null;
        const key = JSON.stringify(row);
        if (key !== last) { rows.push({ t: Math.round(performance.now() - t0), ...(row ?? { gone: true }) }); last = key; }
        await new Promise((r) => requestAnimationFrame(r));
      }
      return { rows, timing }; })()`;
    const goToPage = async (n) => {
      await evaluate(`document.querySelector('#page-number-btn').click(); true`);
      await sleep(500);
      await evaluate(`(() => { const input = document.querySelector('#goto-page-input'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        set.call(input, '${n}'); input.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      const watch = evaluate(jumpWatch(1500));
      await evaluate(`document.querySelector('#goto-go-btn').click(); true`);
      return watch;
    };
    await reduce(false);
    for (const level of ['full', 'calm', 'off']) {
      await evaluate(`localStorage.setItem('panna_settings', JSON.stringify({ lighting: 'day'${level === 'full' ? '' : `, motion: '${level}'`} })); true`);
      await open('/page/40', phone);
      await sleep(600);
      const jump = await goToPage(200);
      const seen = jump.rows.filter((r) => !r.gone);
      const moved = (i) => seen.findIndex((r) => r.x[i] < 0);
      const gone = jump.rows.at(-1)?.gone === true;
      if (level === 'full') {
        check('N9 phone: Go to page 200 from 40 keeps page 40 on top of page 200, out of the way of taps and screen readers, then lets it go',
          seen.length > 0 && seen.every((r) => r.copy === '40' && r.live === '200' && r.hidden === 'true' && r.taps === 'none') && gone, jump.rows);
        check('N9 phone: three page edges flick past, right to left, one after the other (60 ms each, 40 ms apart, ease-in), then the page fades in over 120 ms: 260 ms in all',
          jump.timing?.edges.length === 3 && jump.timing.edges.every((e, i) => e && e[0] === 60 && e[1] === i * 40 && e[2] === 'cubic-bezier(0.4, 0, 1, 1)')
            && jump.timing.fade[0] === 120 && jump.timing.fade[1] === 140 && jump.timing.fade[1] + jump.timing.fade[0] < 300, jump.timing);
        check('N9 phone: each edge crosses the whole page, starting after the one before',
          seen.some((r) => r.x.every((x) => x === -(jump.timing.width + 36))) && moved(0) >= 0 && moved(0) <= moved(1) && moved(1) <= moved(2)
            && seen.slice(0, moved(2)).every((r) => r.opacity === 1), { moved: [0, 1, 2].map(moved), rows: jump.rows });
        // Four pages or fewer is not a long jump (the desktop riffles from five).
        await sleep(400);
        const near = await goToPage(204);
        check('N9 phone: a jump of four pages has no flick', near.rows.every((r) => r.gone) && (await evaluate(`document.querySelector('#mobile-page .page-number-btn')?.textContent`)) === '204', near.rows);
        await sleep(400);
        const step = evaluate(jumpWatch(1000));
        await evaluate(`document.querySelector('button[aria-label="Next page"]').click(); true`);
        const one = await step;
        check('N9 phone: a one-page turn has no flick (the leaf turns as before)', one.rows.every((r) => r.gone)
          && (await evaluate(`document.querySelector('#mobile-page .page-number-btn')?.textContent`)) === '205', one.rows);
        // A search from Today: the book arrives (T3) open at the page it was left at, and flicks on once it is on screen.
        await evaluate(`document.querySelector('#nav-today-btn').click(); true`);
        await sleep(800);
        await evaluate(`(() => { const input = document.querySelector('#lookup-input'); input.focus(); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
          set.call(input, 'zebra'); input.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
        await evaluate(`(async () => { for (let i = 0; i < 40 && !document.querySelector('#lookup-panel[data-state="open"] [role="option"]'); i++) await new Promise((r) => setTimeout(r, 100)); return true; })()`);
        const fromToday = evaluate(jumpWatch(1500));
        await evaluate(`[...document.querySelectorAll('#lookup-panel[data-state="open"] [role="option"]')].find((o) => o.querySelector('.lookup-hw')?.textContent === 'Zebra').click(); true`);
        const far = await fromToday;
        const shown = far.rows.filter((r) => !r.gone), firstMove = shown.findIndex((r) => r.x.some((x) => x < 0));
        check('N9 phone: a search from Today moves to the book open at page 205, and its edges flick only once the switch is over',
          shown.length > 0 && shown.every((r) => r.copy === '205') && shown.some((r) => r.vt === 'place') && firstMove > 0
            && shown.slice(firstMove).every((r) => r.vt === null) && far.rows.at(-1).gone, far.rows);
      } else {
        check(`N9 phone, ${level}: the long jump only fades (120 ms, no edges)`, seen.length > 0 && seen.every((r) => r.copy === '40' && r.live === '200' && r.x.length === 0)
          && jump.timing?.edges.length === 0 && jump.timing.fade[0] === 120 && jump.timing.fade[1] === 0 && gone, jump);
      }
    }

    // ── N10: "Not now" sends the offer into ⋯, which bumps once ──
    const lookedUp = Date.now() - 60000;
    const notNow = () => evaluate(`(async () => {
      const card = document.querySelector('#today-bookplate').getBoundingClientRect(), menu = document.querySelector('#menu-btn').getBoundingClientRect();
      const t0 = performance.now(), rows = []; let ghost = null, bumps = [], bumpAt = null;
      document.querySelector('#bookplate-not-now').click();
      while (performance.now() - t0 < 800) {
        const g = document.querySelector('.motion-flying-card'), real = document.querySelector('#today-bookplate');
        if (g && !ghost) ghost = { ids: g.querySelectorAll('[id]').length + (g.id ? 1 : 0), hidden: g.getAttribute('aria-hidden'), inert: g.inert,
          timing: g.getAnimations().map((a) => a.effect.getTiming().duration) };
        const r = g?.getBoundingClientRect();
        rows.push({ t: Math.round(performance.now() - t0), ghost: r ? [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2), Math.round(r.width)] : null,
          real: real ? getComputedStyle(real).visibility : null, dock: document.querySelector('#offer-dock')?.dataset.state ?? null });
        for (const a of document.querySelector('#menu-btn').getAnimations()) if (!bumps.includes(a)) { bumps.push(a); bumpAt ??= rows.at(-1).t; }
        await new Promise((r) => requestAnimationFrame(r));
      }
      const goneAt = rows.find((r, i) => i > 0 && r.ghost === null && rows[i - 1].ghost !== null)?.t ?? null;
      return { card: [Math.round(card.left + card.width / 2), Math.round(card.top + card.height / 2), Math.round(card.width)],
        menu: [Math.round(menu.left + menu.width / 2), Math.round(menu.top + menu.height / 2)], ghost, rows,
        bumps: bumps.map((a) => ({ ms: a.effect.getTiming().duration, frames: a.effect.getKeyframes().map((k) => k.transform) })), bumpAt, goneAt,
        after: { card: Boolean(document.querySelector('#today-bookplate')), ghost: Boolean(document.querySelector('.motion-flying-card')), dock: Boolean(document.querySelector('#offer-dock')),
          stored: JSON.parse(localStorage.getItem('panna_settings') || '{}').bookplateOffer ?? null } };
    })()`);
    for (const level of ['full', 'calm']) {
      await evaluate(`localStorage.setItem('panna_tours', JSON.stringify({ welcomeDone: true, tipsOff: true }));
        localStorage.setItem('panna_history', JSON.stringify([{ normalized: 'calm', headword: 'Calm', meaning_hi: 'शांत', first_at: ${lookedUp}, last_at: ${lookedUp}, count: 1, lookups: [${lookedUp}], source: 'search', page: null }]));
        localStorage.setItem('panna_settings', JSON.stringify({ lighting: 'day'${level === 'calm' ? ", motion: 'calm'" : ''} })); true`);
      await open('/page/40', phone);
      const offered = await evaluate(`(async () => { for (let i = 0; i < 60 && !document.querySelector('#offer-dock #today-bookplate'); i++) await new Promise((r) => setTimeout(r, 100)); return Boolean(document.querySelector('#offer-dock #today-bookplate')); })()`);
      await sleep(500);
      const out = offered ? await notNow() : null;
      const flown = out?.rows.filter((r) => r.ghost) ?? [];
      if (level === 'full') {
        check('N10 phone: the bookplate offer shows in the dock', offered);
        check('N10 phone: Not now hides the card at once, and a copy of it (no ids, hidden from screen readers, inert) flies for 280 ms',
          out?.rows[0]?.real === 'hidden' && out.ghost?.ids === 0 && out.ghost.hidden === 'true' && out.ghost.inert === true && out.ghost.timing[0] === 280, out);
        check("N10 phone: the copy leaves from the card's place, rises above ⋯ on the save star's arc, and lands on ⋯ at 6% of its size",
          flown.length > 3 && Math.abs(flown[0].ghost[0] - out.card[0]) <= 2 && Math.abs(flown[0].ghost[1] - out.card[1]) <= 2
            && flown.some((r) => r.ghost[1] < out.menu[1] - 10) && Math.abs(flown.at(-1).ghost[0] - out.menu[0]) <= 3 && Math.abs(flown.at(-1).ghost[1] - out.menu[1]) <= 3
            && flown.at(-1).ghost[2] <= Math.round(out.card[2] * 0.06) + 2, { card: out?.card, menu: out?.menu, flown: flown.map((r) => r.ghost) });
        check('N10 phone: ⋯ bumps once (200 ms) as the copy lands', out?.bumps.length === 1 && out.bumps[0].ms === 200 && out.bumps[0].frames[1] === 'scale(1.22)' && out.goneAt !== null && out.bumpAt >= out.goneAt, { bumps: out?.bumps, bumpAt: out?.bumpAt, goneAt: out?.goneAt });
      } else {
        check('N10 phone, calm: no copy flies and ⋯ stays still: the card leaves with the dock (its slide and fade)',
          offered && flown.length === 0 && out.bumps.length === 0 && out.rows[0].real === 'visible' && out.rows.some((r) => r.dock === 'closing'), out);
      }
      check(`N10 phone, ${level}: afterwards no card, no copy and no dock are left, and the answer is kept`,
        out?.after.card === false && !out.after.ghost && !out.after.dock && out.after.stored === 'done', out?.after);
    }
    await evaluate(`localStorage.removeItem('panna_history'); localStorage.setItem('panna_settings', JSON.stringify({ lighting: 'day' })); true`);

    // ── PR E final review: the cross-fades keep their additive blend; closing Saved shows the list scrolled; taps go through; the lite tier; /word/ popstates; the tapped row ──
    const pixelsAt = async (points) => {
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      return evaluate(`(async () => { const img = new Image(); img.src = 'data:image/png;base64,${data}'; await img.decode();
        const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0);
        return ${JSON.stringify(points)}.map(([a, b]) => Array.from(x.getImageData(a, b, 1, 1).data).slice(0, 3)); })()`);
    };
    const quiet = `localStorage.setItem('panna_tours', JSON.stringify({ welcomeDone: true, tipsOff: true })); localStorage.setItem('panna_visited', '1');`;
    for (const lighting of ['day', 'evening']) {
      await evaluate(`${quiet} localStorage.setItem('panna_settings', JSON.stringify({ lighting: '${lighting}' })); true`);
      await open('/page/40', desktop);
      await sleep(1200);
      // Three bare spots of the header itself (not on a button or the search box).
      const header = await evaluate(`(() => { const h = document.querySelector('.app-header'), r = h.getBoundingClientRect(), out = [];
        for (let x = Math.round(r.left) + 4; x < r.right - 4 && out.length < 3; x += 7) for (const y of [Math.round(r.top + 3), Math.round(r.bottom - 3), Math.round(r.top + r.height / 2)])
          if (document.elementFromPoint(x, y) === h) { out.push([x, y]); break; } return out; })()`);
      const rest = await pixelsAt(header);
      // Paused 80 ms into the cross-fade: the header is the same in both pictures, so it must keep its brightness.
      const mid = async (extra = '') => {
        await evaluate(`(async () => { ${extra}
          window.__mid = null; document.querySelector('#open-bookmarks-btn').click();
          for (let i = 0; i < 200; i++) { await new Promise((r) => requestAnimationFrame(r)); const a = document.getAnimations().filter((x) => x.effect?.pseudoElement); if (a.length) { a.forEach((x) => { x.pause(); x.currentTime = 80; }); break; } }
          await new Promise((r) => requestAnimationFrame(r)); await new Promise((r) => requestAnimationFrame(r));
          const cs = (p) => getComputedStyle(document.documentElement, p).mixBlendMode;
          window.__mid = { old: cs('::view-transition-old(root)'), nw: cs('::view-transition-new(root)'), n: document.getAnimations().filter((x) => x.effect?.pseudoElement).length };
          return true; })()`);
        const got = await pixelsAt(header);
        const info = await evaluate(`(async () => { const r = window.__mid; document.getAnimations().filter((x) => x.effect?.pseudoElement).forEach((x) => x.play());
          await new Promise((res) => setTimeout(res, 700)); return r; })()`);
        return { got, info };
      };
      const fixed = await mid();
      check(`T3 ${lighting}: both pictures of a switch keep the browser's additive blend (plus-lighter)`, fixed.info?.old === 'plus-lighter' && fixed.info?.nw === 'plus-lighter' && fixed.info.n > 0, fixed.info);
      // (Saved's own lighting under the header can differ a little from the book's, so the 80 ms picture may sit between the two rests.)
      const after = await pixelsAt(header);
      const between = fixed.got.every((p, i) => p.every((v, j) => v >= Math.min(rest[i][j], after[i][j]) - 3 && v <= Math.max(rest[i][j], after[i][j]) + 3));
      check(`T3 ${lighting}: paused at 80 ms the header keeps its brightness: between its rest before and after (within 3 of 255), no dip`, between, { rest, mid: fixed.got, after });
      await evaluate(`document.querySelector('#open-bookmarks-btn').click(); true`);
      await sleep(900);
      // Without the blend (as the browser's own animation was replaced before), the same moment dips: shows the check can fail.
      const broken = await mid(`window.__s = document.createElement('style'); window.__s.textContent = ':root[data-vt]::view-transition-old(root), :root[data-vt]::view-transition-new(root) { mix-blend-mode: normal !important; }'; document.head.appendChild(window.__s);`);
      console.log(`  (info) ${lighting} header pixels: rest ${JSON.stringify(rest)}, after ${JSON.stringify(after)}, paused 80 ms ${JSON.stringify(fixed.got)}, same moment without the blend ${JSON.stringify(broken.got)}`);
      await evaluate(`window.__s?.remove(); document.querySelector('#open-bookmarks-btn').click(); true`);
      await sleep(900);
    }
    await evaluate(`localStorage.setItem('panna_settings', JSON.stringify({ lighting: 'day' })); true`);

    // Closing Saved back to Today: the list goes to the top when the switch is made, not before (the old picture shows it scrolled).
    await open('/page/40', desktop);
    await sleep(800);
    await evaluate(`document.querySelector('#open-today-btn').click(); true`);
    await sleep(700);
    await evaluate(`document.querySelector('#open-bookmarks-btn').click(); true`);
    await sleep(700);
    const closingSaved = await evaluate(`(async () => {
      const pad = document.createElement('div'); pad.id = 't-pad'; pad.style.cssText = 'height:4000px'; document.body.appendChild(pad);
      window.scrollTo(0, 900); await new Promise((r) => setTimeout(r, 100));
      const rec = { before: window.scrollY, calledAt: null, inCallback: null };
      const orig = document.startViewTransition.bind(document);
      document.startViewTransition = (cb) => { rec.calledAt = window.scrollY; return orig(() => { rec.inCallback = window.scrollY; return cb(); }); };
      document.querySelector('#open-bookmarks-btn').click();
      await new Promise((r) => setTimeout(r, 900));
      rec.after = window.scrollY; rec.shown = document.querySelector('#saved-screen') ? 'saved' : 'other'; pad.remove(); document.startViewTransition = orig;
      return rec; })()`);
    check('T3: closing Saved to Today keeps the list scrolled until the switch is made, then takes it to the top',
      closingSaved.before === 900 && closingSaved.calledAt === 900 && closingSaved.inCallback === 900 && closingSaved.after === 0 && closingSaved.shown === 'other', closingSaved);

    // (Taps during a switch: with the pictures up, Chromium hit-tests only <html>, even with pointer-events: none on the
    // pseudo-tree, so a tap in those ms is lost; DictionaryApp's pendingSectionRef is the keyboard backstop. Nothing to test.)
    await evaluate(`${quiet} localStorage.setItem('panna_settings', JSON.stringify({ lighting: 'day' })); true`);

    // Lite tier: a phone's switch is a cross-fade only (no slide).
    for (const lite of [false, true]) {
      await evaluate(`${quiet} localStorage.setItem('panna_settings', JSON.stringify({ lighting: 'day' })); ${lite ? "sessionStorage.setItem('panna_motion_lite', '1')" : "sessionStorage.removeItem('panna_motion_lite')"}; true`);
      await open('/page/40', phone);
      await sleep(800);
      const seenSlide = await evaluate(`(async () => { const r = { tier: document.documentElement.getAttribute('data-motion-tier'), slide: null, vt: false };
        document.querySelector('#nav-saved-btn').click();
        for (let i = 0; i < 40; i++) { await new Promise((x) => requestAnimationFrame(x)); const h = document.documentElement; if (h.dataset.vt === 'place') r.vt = true; if (h.hasAttribute('data-vt-slide')) r.slide = h.getAttribute('data-vt-slide'); }
        return r; })()`);
      check(`T3 phone, ${lite ? 'lite tier: a cross-fade only, no slide' : 'full tier: the screen slides'}`, seenSlide.vt && (lite ? seenSlide.slide === null && seenSlide.tier === 'lite' : seenSlide.slide !== null), seenSlide);
    }
    await evaluate(`sessionStorage.removeItem('panna_motion_lite'); true`);

    // A popstate to a /word/ address opens the card without a place switch started under it.
    await open('/page/40', desktop);
    await sleep(800);
    await evaluate(`document.querySelector('#open-today-btn').click(); true`);
    await sleep(800);
    await evaluate(VT_WATCH);
    await evaluate(`{ const { panna, ...rest } = history.state ?? {}; history.replaceState(rest, '', '/word/Camel'); window.dispatchEvent(new PopStateEvent('popstate', { state: rest })); } true`);
    await sleep(1200);
    const popped = await evaluate(`({ log: window.__vtLog.map((r) => r.kind), title: document.querySelector('#word-sheet-title')?.textContent ?? null })`);
    check('T3: a popstate to /word/Camel starts no place transition, and the card opens', !popped.log.includes('place') && popped.title === 'Camel', popped);

    // The Saved glide starts from the tapped row, even when another visible headword reads the same.
    await evaluate(`${quiet} localStorage.setItem('panna_saved_words', JSON.stringify([{ normalized: 'zebra', headword: 'Zebra', meaning_hi: 'ज़ेबरा', saved_at: Date.now() }, { normalized: 'camel', headword: 'Camel', meaning_hi: 'ऊँट', saved_at: Date.now() - 1000 }])); true`);
    await open('/page/40', desktop);
    await sleep(800);
    await evaluate(`document.querySelector('#open-bookmarks-btn').click(); true`);
    await sleep(900);
    const rowSource = await evaluate(`(async () => {
      const rows = [...document.querySelectorAll('#saved-screen .saved-open')];
      const row = rows.find((r) => r.querySelector('.saved-hw')?.textContent.trim() === 'Camel');
      const decoy = document.createElement('span'); decoy.className = 'saved-hw'; decoy.id = 't-decoy'; decoy.textContent = 'Camel';
      document.querySelector('#saved-screen').prepend(decoy);
      const rec = {}; const orig = document.startViewTransition.bind(document);
      document.startViewTransition = (cb) => { if (document.documentElement.dataset.vt === 'glide') { rec.decoy = getComputedStyle(decoy).viewTransitionName; rec.row = getComputedStyle(row.querySelector('.saved-hw')).viewTransitionName; } return orig(cb); };
      row.click();
      await new Promise((r) => setTimeout(r, 900)); document.startViewTransition = orig; decoy.remove(); return rec; })()`);
    check('W6: the Saved glide starts from the tapped row, not the first visible headword with the same text', rowSource.row === 'word-headword' && rowSource.decoy === 'none', rowSource);
    await evaluate(`localStorage.removeItem('panna_saved_words'); true`);

    // N10 follows Page-turn speed: Slow (x1.3) flies for 364 ms and bumps for 260 ms.
    await evaluate(`localStorage.setItem('panna_history', JSON.stringify([{ normalized: 'calm', headword: 'Calm', meaning_hi: 'शांत', first_at: ${lookedUp}, last_at: ${lookedUp}, count: 1, lookups: [${lookedUp}], source: 'search', page: null }]));
      localStorage.setItem('panna_settings', JSON.stringify({ lighting: 'day', speed: 'slow' })); true`);
    await open('/page/40', phone);
    await evaluate(`(async () => { for (let i = 0; i < 60 && !document.querySelector('#offer-dock #today-bookplate'); i++) await new Promise((r) => setTimeout(r, 100)); return true; })()`);
    await sleep(500);
    const slowOut = await notNow();
    check('N10 phone, Slow speed: the copy flies for 364 ms and ⋯ bumps for 260 ms (x the speed)',
      slowOut.ghost?.timing[0] === 364 && slowOut.bumps.length === 1 && slowOut.bumps[0].ms === 260, { timing: slowOut.ghost?.timing, bumps: slowOut.bumps });
    await evaluate(`localStorage.removeItem('panna_history'); localStorage.setItem('panna_settings', JSON.stringify({ lighting: 'day' })); true`);

    // ── Ink lines while a page loads (a slow connection) ──
    // Page requests are held back 2.5 s from the very start, so even the pages fetched ahead are still on their way.
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `if (localStorage.getItem('test-slow-pages')) {
      const real = window.fetch.bind(window);
      window.fetch = (input, init) => (String(input?.url ?? input).includes('/api/page/') ? new Promise((r) => setTimeout(r, 2500)).then(() => real(input, init)) : real(input, init));
    }` });
    // `late`: when to look for the lines after the first 120 ms. A phone's leaf turns first (500 ms) onto a copy with ink
    // lines; the page is asked for as the leaf lands, and its own lines show 180 ms later, under the stage.
    const slowTurn = (label, inside, late = 180) => evaluate(`(async () => {
      const from = location.pathname;
      document.querySelector('button[aria-label="${label}"]').click();
      const seen = { at300: null, inside: false, said: '' };
      await new Promise((r) => setTimeout(r, 120));
      seen.early = Boolean(document.querySelector('#page-loading'));
      seen.leafOntoLines = Boolean(document.querySelector('.phone-turn-under .ink-lines'));
      await new Promise((r) => setTimeout(r, ${late}));
      const lines = document.querySelector('#page-loading');
      seen.at300 = Boolean(lines);
      seen.inside = Boolean(lines?.closest('${inside}'));
      seen.said = lines?.textContent ?? '';
      seen.anim = lines ? getComputedStyle(lines.querySelector('i')).animationName : null;
      for (let i = 0; i < 200; i++) { await new Promise((r) => setTimeout(r, 25)); if (location.pathname !== from) break; }
      await new Promise((r) => setTimeout(r, 100));
      seen.turned = location.pathname !== from;
      seen.gone = !document.querySelector('#page-loading');
      return seen;
    })()`);
    // The server sends both pages of a spread, so on a phone only a right-hand page's next one is still on its way.
    for (const [name, size, label, inside, from] of [['desktop', desktop, 'Next spread', '#book-spread-container', CAMEL_PAGE], ['phone', phone, 'Next page', '#mobile-page', SPREAD + 1]]) {
      await reduce(false);
      await open(`/page/${from}`, size);
      await evaluate(`localStorage.setItem('test-slow-pages', '1'); true`);
      await open(`/page/${from}`, size);
      const seen = await slowTurn(label, inside, name === 'phone' ? 700 : 180);
      if (name === 'phone') check('phone: the leaf turns onto ink lines while the next page loads', seen.leafOntoLines, seen);
      check(`${name}: a slow page shows ink lines over the book, and says it is loading`,
        seen.at300 && seen.inside && seen.said.startsWith('Loading page') && seen.anim === 'ink-write', seen);
      check(`${name}: a quick wait shows nothing (no lines in the first 120 ms)`, seen.early === false, seen);
      check(`${name}: the lines go once the page arrives and the turn happens`, seen.turned && seen.gone, seen);
      if (name === 'desktop') {
        await reduce(true);
        await open(`/page/${CAMEL_PAGE}`, size);
        const still = await slowTurn(label, inside);
        check('reduce motion: the ink lines show still, without writing', still.at300 && still.anim === 'none' && still.turned && still.gone, still);
        await reduce(false);
      }
      await evaluate(`localStorage.removeItem('test-slow-pages'); true`);
    }
  } finally {
    if (socket) { try { socket.send(JSON.stringify({ id: 999999, method: 'Browser.close' })); } catch {} socket.close(); }
    if (edge.pid) spawnSync('taskkill', ['/PID', String(edge.pid), '/T', '/F'], { stdio: 'ignore' });
    await sleep(500);
    try { fs.rmSync(USER_DATA, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 }); } catch {}
  }
  // After the main browser has closed, so its work doesn't load the machine while frames are timed.
  await touchAudioWarmUp();
  await firstTurnAfterLoad();
  console.log(`Motion: ${checks - failures}/${checks} checks passed.`);
  if (failures) process.exitCode = 1;
}

/**
 * B3, on touch: a touch's pointerdown is not a user activation, so the audio context waits for the finger to lift
 * (pointerup). Before that none exists; after, one does; and the browser says nothing about not being allowed to start.
 */
async function touchAudioWarmUp() {
  const port = 9326 + Number(process.env.PANNA_CDP_OFFSET || 0);
  const userData = path.join(process.cwd(), 'scratch', `panna-motion-touch-edge-${process.pid}-${Date.now()}`);
  const edge = spawn(EDGE_PATH, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${userData}`, '--disable-gpu', '--window-size=412,915', 'about:blank'], { stdio: 'ignore' });
  let socket;
  try {
    let endpoint;
    for (let i = 0; i < 40 && !endpoint; i++) {
      await sleep(250);
      try { endpoint = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page')?.webSocketDebuggerUrl; }
      catch {}
    }
    if (!endpoint) throw new Error('Could not connect to Edge DevTools (touch browser)');
    socket = new WebSocket(endpoint);
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
    let nextId = 1;
    const logs = [];
    socket.addEventListener('message', (event) => {
      const m = JSON.parse(event.data);
      if (m.method === 'Log.entryAdded') logs.push(m.params.entry.text);
      if (m.method === 'Runtime.consoleAPICalled') logs.push(m.params.args.map((a) => a.value).join(' '));
    });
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
    await send('Page.enable');
    await send('Page.addScriptToEvaluateOnNewDocument', NO_INSTALL_OFFER);
    await send('Runtime.enable');
    await send('Log.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 412, height: 915, deviceScaleFactor: 1, mobile: true });
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    await send('Page.navigate', { url: `${BASE}/api/meta` });
    await sleep(1000);
    await evaluate(`localStorage.setItem('panna_visited', '1'); localStorage.setItem('panna_tours', JSON.stringify({ seen: { start: 1, word: 1, review: 1, settings: 1 }, tips: {}, welcomeDone: true, tipsOff: true, listOpened: true })); true`);
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__ctxMade = 0; const A = window.AudioContext; window.AudioContext = class extends A { constructor(...a) { super(...a); window.__ctxMade++; } };` });
    await send('Page.navigate', { url: `${BASE}/page/${CAMEL_PAGE}` });
    for (let i = 0; i < 60; i++) {
      await sleep(250);
      try { if (await evaluate(`(() => { const el = document.querySelector('#lookup-input'); return Boolean(el && document.querySelector('.entry-text') && Object.keys(el).some((k) => k.startsWith('__reactFiber$'))); })()`)) break; } catch {}
    }
    await sleep(500);
    const point = { x: 206, y: 20, id: 0 };
    const ctxBefore = await evaluate('window.__ctxMade');
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await sleep(300);
    const ctxDown = await evaluate('window.__ctxMade');
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(500);
    const ctxUp = await evaluate('window.__ctxMade');
    const warned = logs.filter((l) => /not allowed to start/i.test(l));
    check('B3 (touch): no audio context before the touch, none while the finger is down, one once it lifts, and no "not allowed to start" warning',
      ctxBefore === 0 && ctxDown === 0 && ctxUp === 1 && warned.length === 0, { ctxBefore, ctxDown, ctxUp, warned });
  } finally {
    if (socket) { try { socket.send(JSON.stringify({ id: 999999, method: 'Browser.close' })); } catch {} socket.close(); }
    if (edge.pid) spawnSync('taskkill', ['/PID', String(edge.pid), '/T', '/F'], { stdio: 'ignore' });
    await sleep(500);
    try { fs.rmSync(userData, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 }); } catch {}
  }
}

/**
 * B3: the first desktop turn after load has no frame over 50 ms. It needs a browser that has never turned a page or made
 * a sound (the GPU's first 3D set-up and the first audio context are per browser, not per page), with the GPU on (the
 * stall is the GPU's), so it gets one of its own. The page waits for its idle-time warm-up before the turn.
 */
async function firstTurnAfterLoad() {
  const port = 9324 + Number(process.env.PANNA_CDP_OFFSET || 0);
  const userData = path.join(process.cwd(), 'scratch', `panna-motion-gpu-edge-${process.pid}-${Date.now()}`);
  const edge = spawn(EDGE_PATH, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${userData}`, '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
  let socket;
  try {
    let endpoint;
    for (let i = 0; i < 40 && !endpoint; i++) {
      await sleep(250);
      try { endpoint = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page')?.webSocketDebuggerUrl; }
      catch {}
    }
    if (!endpoint) throw new Error('Could not connect to Edge DevTools (GPU browser)');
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
    await send('Page.enable');
    await send('Page.addScriptToEvaluateOnNewDocument', NO_INSTALL_OFFER);
    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    // Storage is set from a plain JSON page on the same origin, so the app loads once only (a load warms the browser up).
    await send('Page.navigate', { url: `${BASE}/api/meta` });
    await sleep(1000);
    await evaluate(`localStorage.setItem('panna_visited', '1'); localStorage.setItem('panna_tours', JSON.stringify({ seen: { start: 1, word: 1, review: 1, settings: 1 }, tips: {}, welcomeDone: true, tipsOff: true, listOpened: true })); true`);
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__ctxMade = 0; const A = window.AudioContext; window.AudioContext = class extends A { constructor(...a) { super(...a); window.__ctxMade++; } };` });
    await send('Page.navigate', { url: `${BASE}/page/${CAMEL_PAGE}` });
    let warm = false;
    for (let i = 0; i < 60 && !warm; i++) {
      await sleep(250);
      try {
        warm = await evaluate(`(() => { const el = document.querySelector('#lookup-input'), leaf = document.querySelector('[data-flip-layer] .flip-leaf');
          return Boolean(el && Object.keys(el).some((k) => k.startsWith('__reactFiber$')) && leaf && getComputedStyle(leaf).display === 'none'); })()`);
      } catch {}
    }
    await sleep(300);
    // No audio context before a gesture (no autoplay warning); a pointerdown makes it, ahead of the turn.
    const ctxBefore = await evaluate('window.__ctxMade');
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 4, y: 4, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 4, y: 4, button: 'left', clickCount: 1 });
    await sleep(500);
    const ctxAfterGesture = await evaluate('window.__ctxMade');
    const turn = await evaluate(`(async () => {
      const gaps = []; let last = 0, going = true;
      const step = (now) => { if (last) gaps.push(Math.round((now - last) * 10) / 10); last = now; if (going) requestAnimationFrame(step); };
      await new Promise((r) => requestAnimationFrame(r));
      requestAnimationFrame(step);
      const from = location.pathname;
      document.querySelector('button[aria-label="Next spread"]').click();
      let started = false;
      for (let i = 0; i < 200; i++) {
        await new Promise((r) => setTimeout(r, 20));
        const flipping = Boolean(document.querySelector('[data-book-base][data-flipping]'));
        if (flipping) started = true;
        if (started && !flipping) break;
      }
      await new Promise((r) => setTimeout(r, 100));
      going = false;
      return { ctxDuringTurn: window.__ctxMade, started, moved: location.pathname !== from, frames: gaps.length, max: Math.max(...gaps), over50: gaps.filter((g) => g > 50) };
    })()`);
    check('B3: no audio context exists before a gesture; a pointerdown makes it, and the first turn makes no second one', ctxBefore === 0 && ctxAfterGesture === 1 && turn?.ctxDuringTurn === 1, { ctxBefore, ctxAfterGesture, turn: turn?.ctxDuringTurn });
    // CI runners have no GPU, so the number proves nothing there (a loaded runner's slow frame would fail the build): report only.
    const ci = Boolean(process.env.CI);
    if (ci) console.log(`B3 (CI: report only): first desktop turn max frame gap ${turn?.max} ms, over 50 ms: ${JSON.stringify(turn?.over50)}`);
    check(`B3: the first desktop turn after load (a fresh browser, GPU on) has no frame over 50 ms (rAF timestamps)${ci ? ' (CI: needs only a warm page and a completed turn)' : ''}`,
      warm && turn?.started && turn.moved && turn.frames >= 30 && (ci || turn.max <= 50), { warm, ...turn });
  } finally {
    if (socket) { try { socket.send(JSON.stringify({ id: 999999, method: 'Browser.close' })); } catch {} socket.close(); }
    if (edge.pid) spawnSync('taskkill', ['/PID', String(edge.pid), '/T', '/F'], { stdio: 'ignore' });
    await sleep(500);
    try { fs.rmSync(userData, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 }); } catch {}
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
