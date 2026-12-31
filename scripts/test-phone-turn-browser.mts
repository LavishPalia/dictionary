// The phone page turn (spec §5b): a single leaf turning from the spine, for the arrows and swipes; its tick, Motion Off,
// and the lite tier.
// Usage: npx tsx scripts/test-phone-turn-browser.mts   (needs the app on :3000)
//        TURN_SHOT=path.png npx tsx scripts/test-phone-turn-browser.mts   (also saves a mid-turn frame)
import fs from 'fs';
import { run, sleep, BASE } from './duel/browser-harness.mjs';
import { SOUND_COUNT, SOUND_PROBE } from './sound-probe.mts';

const FIXTURE = 'scripts/fixtures/book-page-baseline.json';
const base = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
// Two phone pages in a row, the second the taller one at 412 px (spec §4.3), and the first word on the short one.
const { short: SHORT, tall: TALL, word: WORD } = base.pages as { short: number; tall: number; word: string };
const QUIET_TOURS = { seen: { start: 1, word: 1, review: 1, settings: 1 }, tips: {}, welcomeDone: true, tipsOff: true, listOpened: true };
const settings = (lighting: string, speed = 'realistic', motion = 'full') => ({ speed, sounds: true, lighting, ...(motion === 'full' ? {} : { motion }) });
const P412 = { width: 412, height: 915, mobile: true };
const P360 = { width: 360, height: 780, mobile: true };
const LAST = (await (await fetch(`${BASE}/api/meta`)).json()).total_pages as number;

// In every page: hear the book's sounds (sound-probe.mts), and count page requests.
const PROBES = `${SOUND_PROBE}
(() => {
  window.__pageFetches = [];
  // A slow connection when asked for: every page request is held back 5 s.
  const slow = (() => { try { return Boolean(localStorage.getItem('test-slow-pages')); } catch { return false; } })();
  const f = window.fetch.bind(window);
  window.fetch = (input, init) => { const u = String(input?.url ?? input); if (!u.includes('/api/page/')) return f(input, init);
    window.__pageFetches.push(u); return slow ? new Promise((r) => setTimeout(r, 5000)).then(() => f(input, init)) : f(input, init); };
  // React's commits, counted through the DevTools hook it looks for as it loads.
  window.__commits = 0;
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = { supportsFiber: true, renderers: new Map(), isDisabled: false, inject() { return 1; },
    onCommitFiberRoot() { window.__commits++; }, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {}, checkDCE() {} };
})();`;

// In the page: the leaf's angle (rotateY from its computed transform), and the stage.
const LEAF_JS = `const leafAngle = () => { const l = document.querySelector('.phone-turn-leaf'); if (!l) return null; const t = getComputedStyle(l).transform;
    if (!t || t === 'none') return 0; const m = new DOMMatrix(t); return Math.atan2(-m.m13, m.m11) * 180 / Math.PI; };
  const stage = () => document.querySelector('.phone-turn-stage');
  const h1 = () => document.querySelector('#book-title')?.textContent;`;

await run('Phone page turn', async (t: any) => {
  const { check, evaluate, waitFor, open, go, setSize, reduceMotion, send } = t;
  await send('Page.addScriptToEvaluateOnNewDocument', { source: PROBES });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });

  /** Opens a phone page at a size, lighting and speed, and waits for its text, fonts and the neighbours' prefetch. */
  const load = async (page: number, { size = P412, lighting = 'day', speed = 'realistic', motion = 'full', slow = false, recordings = true, touched = true } = {}) => {
    await setSize(size);
    await open(`/page/${page}`, { panna_tours: QUIET_TOURS, panna_settings: settings(lighting, speed, motion), panna_desk: { noted: true } },
      slow ? { 'test-slow-pages': '1' } : {});
    await waitFor(`document.readyState === 'complete' && document.querySelectorAll('#mobile-page .entry-text').length > 0`, 20000);
    await evaluate(`document.fonts.ready.then(() => true)`);
    await evaluate(`window.scrollTo(0, 0); true`);
    await sleep(700);
    // Headless Edge draws in software: wait for ten smooth frames in a row (at most 3 s), so a turn's timing is its own.
    await evaluate(`new Promise((done) => { let n = 0, last = performance.now(); const t0 = last;
      const tick = (t) => { n = t - last < 40 ? n + 1 : 0; last = t; if (n >= 10 || t - t0 > 3000) done(true); else requestAnimationFrame(tick); };
      requestAnimationFrame(tick); })`);
    // The reader's first touch, which downloads the recordings: said from the page, so it taps nothing.
    if (touched) await evaluate(`window.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'touch' })); true`);
    if (touched && recordings && !(await waitFor('window.__soundFileReady', 8000))) throw new Error('the page sounds did not load');
    await evaluate(`window.__sounds = []; window.__pageFetches = []; true`);
  };
  const touch = (type: string, x = 0, y = 0) => send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [{ x, y, id: 0 }] });
  /** A finger from (x0, y0) by (dx, dy) in `steps` moves `stepMs` apart; it stays down unless `lift`. */
  const swipe = async (x0: number, y0: number, dx: number, dy: number, { steps = 8, stepMs = 30, lift = true } = {}) => {
    await touch('touchStart', x0, y0);
    for (let i = 1; i <= steps; i++) { await touch('touchMove', x0 + (dx * i) / steps, y0 + (dy * i) / steps); if (stepMs) await sleep(stepMs); }
    if (lift) await touch('touchEnd');
  };
  const tap = async (x: number, y: number) => { await touch('touchStart', x, y); await touch('touchEnd'); };
  const centre = (sel: string) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  const width = () => evaluate(`document.querySelector('#mobile-page').getBoundingClientRect().width`);
  const title = () => evaluate(`document.querySelector('#book-title')?.textContent`);
  const stageGone = () => waitFor(`!document.querySelector('.phone-turn-stage')`, 4000);
  const sounds = () => evaluate(SOUND_COUNT);
  const clearSounds = () => evaluate(`window.__sounds = []; true`);
  /** Exactly these were heard: lifts, landings, and generated stand-ins. */
  const heard = async (lift: number, land: number, made = 0) => JSON.stringify(await sounds()) === JSON.stringify({ lift, land, made });
  const angle = () => evaluate(`(() => { ${LEAF_JS} return leafAngle(); })()`);

  // ── → turns a leaf ──
  await load(SHORT);
  const fwd = await evaluate(`(async () => { ${LEAF_JS}
    document.querySelector('button[aria-label="Next page"]').click();
    await new Promise((r) => setTimeout(r, 100));
    const at100 = leafAngle();
    await new Promise((r) => setTimeout(r, 600));
    return { at100, stage: Boolean(stage()), h1: h1(), focus: document.activeElement?.getAttribute('aria-label') }; })()`);
  check('→ turns a leaf: 100 ms after the tap it is between −10° and −170°', fwd.at100 !== null && fwd.at100 < -10 && fwd.at100 > -170, fwd);
  check('→ turns a leaf: after 700 ms the stage is gone, the next page shows and → has focus',
    !fwd.stage && fwd.h1 === `Page ${SHORT + 1}` && fwd.focus === 'Next page', fwd);
  check('an arrow turn is heard once: a lift and a landing', await heard(1, 1), await sounds());

  // ── ← swings the previous page in ──
  await clearSounds();
  const back = await evaluate(`(async () => { ${LEAF_JS}
    const seen = [];
    document.querySelector('button[aria-label="Previous page"]').click();
    await new Promise((r) => requestAnimationFrame(r));
    for (let i = 0; i < 120 && stage(); i++) { const a = leafAngle(); if (a !== null) seen.push(Math.round(a)); await new Promise((r) => requestAnimationFrame(r)); }
    return { first: seen[0], last: seen[seen.length - 1], n: seen.length, h1: h1(), focus: document.activeElement?.getAttribute('aria-label') }; })()`);
  check('← swings the previous page in: the leaf starts near −180° and ends at 0', back.first <= -165 && Math.abs(back.last) <= 2 && back.n > 5, back);
  check('← lands on the previous page with focus on ←', back.h1 === `Page ${SHORT}` && back.focus === 'Previous page', back);
  check('and once on the way back too', await heard(1, 1), await sounds());

  // ── Copies are inert ──
  const inert = await evaluate(`(async () => {
    document.querySelector('button[aria-label="Next page"]').click();
    await new Promise((r) => setTimeout(r, 150));
    const s = document.querySelector('.phone-turn-stage'), p = document.querySelector('#mobile-page');
    const copies = [...(s?.querySelectorAll('.phone-page-copy, .phone-turn-paper') ?? [])];
    return { stage: Boolean(s), inert: p.hasAttribute('inert'), focusable: s ? s.querySelectorAll('button, a, [tabindex]').length : -1,
      copies: copies.length, hidden: copies.every((c) => c.closest('[aria-hidden="true"]')),
      ids: ['mobile-page', 'page-number-btn', 'book-switch', 'letter-rail', 'mobile-ribbon', 'page-loading'].filter((id) => s?.querySelector('#' + id)) }; })()`);
  check('copies are inert: #mobile-page is inert and the stage holds nothing focusable', inert.stage && inert.inert && inert.focusable === 0, inert);
  check('every copy is aria-hidden, and none repeats a live id', inert.copies >= 2 && inert.hidden && inert.ids.length === 0, inert);
  await stageGone();
  check('after the turn #mobile-page is no longer inert', await evaluate(`!document.querySelector('#mobile-page').hasAttribute('inert')`));

  // ── The page pill keeps its spaces on the turning copies ("p. 2,441 ▾", never "p.2,441▾") ──
  // Widths are layout widths, so the leaf's rotation doesn't change them.
  const pill = await evaluate(`(async () => {
    const width = (el) => parseFloat(getComputedStyle(el).width);
    const live = {}; live[document.querySelector('#page-number-btn').textContent] = width(document.querySelector('#page-number-btn'));
    document.querySelector('button[aria-label="Next page"]').click();
    await new Promise((r) => setTimeout(r, 150));
    const copies = [...document.querySelectorAll('.phone-turn-stage .page-number-copy')].map((c) => ({ page: c.textContent, w: width(c),
      text: getComputedStyle(c, '::before').content + c.textContent + getComputedStyle(c, '::after').content }));
    for (let i = 0; i < 60 && document.querySelector('.phone-turn-stage'); i++) await new Promise((r) => setTimeout(r, 25));
    live[document.querySelector('#page-number-btn').textContent] = width(document.querySelector('#page-number-btn'));
    return { live, copies };
  })()`);
  check('mid-turn, both copies of the page pill read "p. N ▾" and are as wide as the live pill for their page',
    pill.copies.length === 2 && pill.copies.every((c: any) => c.text === `"p.\u00a0"${c.page}"\u00a0▾"` && Math.abs(c.w - pill.live[c.page]) < 0.5), pill);

  // ── A turn onto a shorter page: the old page doesn't show under the copy (spec §5b, pages of different heights) ──
  // The page after TALL is a line or more shorter: the copy underneath is shorter than the live page it lies over.
  await load(TALL);
  const shorter = await evaluate(`(async () => {
    const live = document.querySelector('#mobile-page');
    document.querySelector('button[aria-label="Next page"]').click();
    await new Promise((r) => setTimeout(r, 150));
    const under = document.querySelector('.phone-turn-under .phone-page-copy');
    const lr = live.getBoundingClientRect(), underBottom = under ? under.getBoundingClientRect().bottom : null;
    const below = underBottom === null ? [] : document.elementsFromPoint(lr.left + lr.width / 2, underBottom + 12).map((e) => e.id || e.className);
    return { underH: under ? under.getBoundingClientRect().height : null, gap: underBottom === null ? null : lr.bottom - underBottom,
      vis: getComputedStyle(live).visibility, inert: live.hasAttribute('inert'), below }; })()`);
  check('turning onto a shorter page: there is a strip below the copy underneath', shorter.underH !== null && shorter.gap > 20, shorter);
  check('turning onto a shorter page: the live old page is hidden (not painted under the stage)', shorter.vis === 'hidden' && shorter.inert, shorter);
  check('turning onto a shorter page: nothing of #mobile-page is at the point just below the copy', !shorter.below.includes('mobile-page'), shorter);
  await stageGone();
  check('after the turn #mobile-page is visible again, on the next page', (await evaluate(`getComputedStyle(document.querySelector('#mobile-page')).visibility === 'visible'`))
    && (await title()) === `Page ${TALL + 1}`, await title());

  // ── A swipe follows the finger; a short slow one falls back ──
  await load(SHORT);
  let w = await width();
  await swipe(300, 400, -80, 0, { lift: false });
  check('a page pulled by a finger is heard lifting, once, before it is let go', await heard(1, 0), await sounds());
  await sleep(60);
  const follow = await angle();
  const want = (-80 / w) * 180;
  check(`a swipe follows the finger: 80 px left is ≈ ${want.toFixed(1)}°`, follow !== null && Math.abs(follow - want) <= 5, { follow, want });
  await evaluate(`window.__buzz = []; navigator.vibrate = (p) => { window.__buzz.push(p); return true; }; true`);
  await touch('touchEnd');
  await stageGone();
  await sleep(100);
  check('a slow 80 px swipe falls back (no page change), and is heard falling back', (await title()) === `Page ${SHORT}` && (await heard(1, 1)), { h1: await title(), sounds: await sounds() });

  await clearSounds();
  await swipe(300, 400, -30, 0, { steps: 6, stepMs: 60 });
  await stageGone();
  await sleep(100);
  check('a short swipe falls back: the page doesn\'t change and there is no sound', (await title()) === `Page ${SHORT}` && (await heard(0, 0)), { h1: await title(), sounds: await sounds() });

  // The turn began to the left; the finger then goes right, past where it started: the page lies flat, so it is silent.
  await touch('touchStart', 200, 400);
  // (The first move is past the few pixels the browser itself ignores.)
  for (const x of [176, 200, 230, 260, 290]) { await touch('touchMove', x, 400); await sleep(30); }
  const flat = await evaluate(`(() => { ${LEAF_JS} return Boolean(stage()) && Math.abs(leafAngle()) < 0.5; })()`);
  await touch('touchEnd');
  await stageGone();
  check('a finger that turns round and pulls the wrong way makes no sound', flat && (await title()) === `Page ${SHORT}` && (await heard(0, 0)), { flat, h1: await title(), sounds: await sounds() });

  // A flick: 40 px in 50 ms. Fired from inside the page (as test-book-fit does): DevTools input arrives too unevenly in a
  // busy headless browser to promise a fast finger. The other swipes use real input events.
  await evaluate(`(async () => {
    const el = document.querySelector('#mobile-page');
    const fire = (type, x) => { const t = new Touch({ identifier: 1, target: el, clientX: x, clientY: 400 });
      el.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [t], targetTouches: type === 'touchend' ? [] : [t], changedTouches: [t] })); };
    fire('touchstart', 300);
    for (const x of [280, 260]) { await new Promise((r) => setTimeout(r, 25)); fire('touchmove', x); }
    fire('touchend', 260);
    return true; })()`);
  await stageGone();
  check('a flick turns the page', (await title()) === `Page ${SHORT + 1}`, await title());
  check('a completed swipe is heard once: a lift and a landing', await heard(1, 1), await sounds());
  check('C7: only the committed swipe ticks, once, for 10 ms (the ones that fell back don\'t)', JSON.stringify(await evaluate('window.__buzz')) === '[10]', await evaluate('window.__buzz'));
  await clearSounds();
  await swipe(100, 400, 200, 0, { steps: 10, stepMs: 25 });
  await stageGone();
  check('a long swipe right turns back, heard once', (await title()) === `Page ${SHORT}` && (await heard(1, 1)), { h1: await title(), sounds: await sounds() });

  // ── A vertical drag scrolls (a short window, so the page can scroll) ──
  await load(SHORT, { size: { width: 412, height: 520, mobile: true } });
  await swipe(200, 400, -8, -60, { steps: 6, stepMs: 30, lift: false });
  const vert = await evaluate(`({ stage: Boolean(document.querySelector('.phone-turn-stage')), y: scrollY })`);
  await touch('touchEnd');
  await sleep(300);
  check('a vertical drag scrolls: no stage, and scrollY moves', !vert.stage && vert.y > 10 && (await title()) === `Page ${SHORT}`, vert);

  // ── The first and last page resist ──
  for (const [page, dx, label] of [[1, 200, 'first'], [LAST, -200, 'last']] as const) {
    await load(page);
    w = await width();
    const normal = (Math.abs(dx) / w) * 180;
    await touch('touchStart', dx > 0 ? 100 : 320, 400);
    let most = 0;
    for (let i = 1; i <= 10; i++) { await touch('touchMove', (dx > 0 ? 100 : 320) + (dx * i) / 10, 400); await sleep(25); most = Math.max(most, Math.abs((await angle()) ?? 0)); }
    await touch('touchEnd');
    await stageGone();
    check(`the ${label} page resists: it lifts, never past 0.25 × the normal angle (${most.toFixed(1)}° of ${normal.toFixed(1)}°)`,
      most > 3 && most <= normal * 0.25 + 0.5, { most, normal });
    check(`the ${label} page falls back and stays (no sound)`, (await title()) === `Page ${page}` && (await heard(0, 0)), { h1: await title(), sounds: await sounds() });
  }

  // ── Instant ──
  await load(SHORT, { speed: 'instant' });
  const instant = await evaluate(`(async () => { let staged = false; const mo = new MutationObserver(() => { if (document.querySelector('.phone-turn-stage, .phone-turn-fade')) staged = true; });
    mo.observe(document.body, { childList: true, subtree: true });
    const t0 = performance.now(); document.querySelector('button[aria-label="Next page"]').click();
    let ms = null; for (let i = 0; i < 100; i++) { if (document.querySelector('#book-title').textContent === 'Page ${SHORT + 1}') { ms = performance.now() - t0; break; } await new Promise((r) => setTimeout(r, 10)); }
    mo.disconnect(); return { staged, ms }; })()`);
  check('Instant: never a stage, and the page changes at once', !instant.staged && instant.ms !== null && instant.ms < 300, instant);
  check('Instant: the turn is still heard once', await heard(1, 1), await sounds());

  // ── Reduced motion: a 120 ms cross-fade ──
  await reduceMotion(true);
  await load(SHORT);
  const fade = await evaluate(`(async () => { let leaf = false, added = null, removed = null, opacities = [];
    const mo = new MutationObserver(() => { const f = document.querySelector('.phone-turn-fade'); if (document.querySelector('.phone-turn-leaf')) leaf = true;
      if (f && added === null) added = performance.now(); if (!f && added !== null && removed === null) removed = performance.now(); });
    mo.observe(document.body, { childList: true, subtree: true });
    document.querySelector('button[aria-label="Next page"]').click();
    for (let i = 0; i < 40; i++) { const f = document.querySelector('.phone-turn-fade'); if (f) opacities.push(+getComputedStyle(f).opacity); await new Promise((r) => setTimeout(r, 10)); }
    mo.disconnect();
    const f = document.querySelector('.phone-turn-fade');
    return { leaf, ms: added !== null && removed !== null ? removed - added : null, fell: opacities.length > 1 && opacities[opacities.length - 1] < opacities[0], h1: document.querySelector('#book-title').textContent }; })()`);
  check('reduced motion: no leaf, a fading copy for ≤ 150 ms, and the page changes', !fade.leaf && fade.ms !== null && fade.ms <= 150 && fade.h1 === `Page ${SHORT + 1}`, fade);
  check('reduced motion: the copy fades out', fade.fell, fade);
  check('reduced motion: heard once', await heard(1, 1), await sounds());
  await reduceMotion(false);

  // ── Motion Off, chosen by the reader (C4): the same cross-fade, with no device setting ──
  await load(SHORT, { motion: 'off' });
  const off = await evaluate(`(async () => { let leaf = false, fade = false;
    const mo = new MutationObserver(() => { if (document.querySelector('.phone-turn-leaf')) leaf = true; if (document.querySelector('.phone-turn-fade')) fade = true; });
    mo.observe(document.body, { childList: true, subtree: true });
    document.querySelector('button[aria-label="Next page"]').click();
    await new Promise((r) => setTimeout(r, 300));
    mo.disconnect(); return { leaf, fade, attr: document.documentElement.dataset.motion, h1: document.querySelector('#book-title').textContent }; })()`);
  check('Motion Off: no leaf, the reduced cross-fade instead, and the page changes', off.attr === 'off' && !off.leaf && off.fade && off.h1 === `Page ${SHORT + 1}`, off);

  // ── Jumps don't turn: Go to page, the A–Z rail and a search result ──
  await load(SHORT);
  await evaluate(`window.__staged = false; window.__mo = new MutationObserver(() => { if (document.querySelector('.phone-turn-stage, .phone-turn-fade')) window.__staged = true; });
    window.__mo.observe(document.body, { childList: true, subtree: true }); true`);
  await evaluate(`document.querySelector('#page-number-btn').click(); true`);
  await waitFor(`Boolean(document.querySelector('#goto-page-input'))`);
  await evaluate(`(() => { const i = document.querySelector('#goto-page-input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, '${SHORT + 1}');
    i.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#goto-go-btn').click(); return true; })()`);
  const wentTo = await waitFor(`document.querySelector('#book-title').textContent === 'Page ${SHORT + 1}' && !document.querySelector('#goto-sheet')`, 5000);
  await sleep(300);
  const rail = await evaluate(`(() => { const r = document.querySelector('#letter-rail').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + (4 + 0.5) * r.height / 26 }; })()`);
  await tap(rail.x, rail.y); // E
  const railed = await waitFor(`document.querySelector('#book-title').textContent !== 'Page ${SHORT + 1}'`, 5000);
  await sleep(300);
  await evaluate(`(() => { const input = document.querySelector('#lookup-input'); input.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(WORD)});
    input.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await waitFor(`Boolean(document.querySelector('#lookup-panel[data-state="open"] [role="option"]'))`, 8000);
  await evaluate(`document.querySelector('#lookup-panel[data-state="open"] [role="option"]').click(); true`);
  const searched = await waitFor(`document.querySelector('#book-title').textContent === 'Page ${SHORT}'`, 8000);
  await sleep(400);
  check('jumps don\'t turn: Go to page, the A–Z rail and a search result never mount a stage',
    wentTo && railed && searched && !(await evaluate(`window.__mo.disconnect(); window.__staged`)), { wentTo, railed, searched });

  // ── Pages of different heights: SHORT → TALL → SHORT ──
  const hShort = base.phone['412x915'][SHORT].page.h, hTall = base.phone['412x915'][TALL].page.h;
  await load(SHORT);
  for (const [label, to] of [['Next page', TALL], ['Previous page', SHORT]] as const) {
    const r = await evaluate(`(async () => { ${LEAF_JS}
      document.querySelector('button[aria-label="${label}"]').click();
      let least = Infinity;
      await new Promise((r) => requestAnimationFrame(r));
      for (let i = 0; i < 120 && stage(); i++) { least = Math.min(least, document.querySelector('.phone-turn').getBoundingClientRect().height); await new Promise((r) => requestAnimationFrame(r)); }
      await new Promise((r) => setTimeout(r, 100));
      return { least, after: document.querySelector('#mobile-page').getBoundingClientRect().height, wrap: document.querySelector('.phone-turn').getBoundingClientRect().height, h1: h1() }; })()`);
    const want = to === TALL ? hTall : hShort;
    check(`heights, ${label}: during the turn the wrapper is ≥ the taller page (${Math.max(hShort, hTall)})`, r.least >= Math.max(hShort, hTall) - 0.5, r);
    check(`heights, ${label}: after it, #mobile-page is page ${to}'s baseline height (${want})`, r.h1 === `Page ${to}` && Math.abs(r.after - want) <= 0.5 && Math.abs(r.wrap - want) <= 0.5, r);
  }

  // ── The lamp during a turn, and the switch on the leaf ──
  await load(SHORT, { lighting: 'evening' });
  const lamp = await evaluate(`(async () => {
    const spot = document.querySelector('#book-spot'); let n = 0; const mo = new MutationObserver((l) => { n += l.length; });
    document.querySelector('button[aria-label="Next page"]').click();
    if (spot) mo.observe(spot, { attributes: true });
    // Stop counting as the stage goes (the light may redraw for the new page once the turn is over).
    const end = new MutationObserver(() => { if (!document.querySelector('.phone-turn-stage')) { mo.disconnect(); end.disconnect(); } });
    await new Promise((r) => requestAnimationFrame(r));
    end.observe(document.body, { childList: true, subtree: true });
    await new Promise((r) => setTimeout(r, 120));
    const leaf = document.querySelector('.phone-turn-leaf'), under = document.querySelector('.phone-turn-under');
    const out = { spot: Boolean(spot), leafLight: leaf?.querySelectorAll('.book-light').length, underLight: under?.querySelectorAll('.book-light').length,
      art: leaf?.querySelectorAll('.book-switch-art').length, live: leaf?.querySelectorAll('#book-switch, button').length,
      dup: (() => { const ids = [...document.querySelectorAll('[id]')].map((e) => e.id); return ids.filter((id, i) => ids.indexOf(id) !== i); })(),
      filters: document.querySelectorAll('#book-spot-filter').length, lit: [...(under?.querySelectorAll('.book-light [filter]') ?? [])].map((r) => r.getAttribute('filter')) };
    for (let i = 0; i < 100 && document.querySelector('.phone-turn-stage'); i++) await new Promise((r) => setTimeout(r, 20));
    mo.disconnect(); return { ...out, mutations: n }; })()`);
  check('the lamp during a turn: #book-spot is not touched while the stage shows', lamp.spot && lamp.mutations === 0, lamp);
  check('the lamp during a turn: the leaf holds no .book-light, the page beneath holds one', lamp.leafLight === 0 && lamp.underLight === 1, lamp);
  check('the switch rides on the leaf: PushSwitchArt, and no #book-switch', lamp.art === 1 && lamp.live === 0, lamp);
  check('Evening, mid-turn: no id repeated; the page beneath uses the one live filter', lamp.dup.length === 0 && lamp.filters === 1
    && lamp.lit.length === 1 && lamp.lit[0] === 'url(#book-spot-filter)', lamp);

  // ── Review focus 5: taps and touches during a turn (at Realistic, and at Slow) ──
  for (const speed of ['realistic', 'slow']) {
    await load(SHORT, { speed });
    const next = await centre('button[aria-label="Next page"]');
    await tap(next.x, next.y);
    await sleep(80);
    await tap(next.x, next.y);
    await sleep(80);
    await tap(next.x, next.y);
    await waitFor(`document.querySelector('#book-title').textContent === 'Page ${SHORT + 2}' && !document.querySelector('.phone-turn-stage')`, 4000);
    await sleep(900);
    const three = await evaluate(`({ h1: document.querySelector('#book-title').textContent, focus: document.activeElement?.getAttribute('aria-label'), stage: Boolean(document.querySelector('.phone-turn-stage')) })`);
    check(`${speed}: three fast taps on → end exactly 2 pages on, with focus on →`, three.h1 === `Page ${SHORT + 2}` && three.focus === 'Next page' && !three.stage, three);
    check(`${speed}: two turns, each heard once`, await heard(2, 2), await sounds());
  }

  await load(SHORT);
  await evaluate(`document.querySelector('button[aria-label="Next page"]').click(); true`);
  await sleep(100);
  await swipe(320, 300, -220, 0, { steps: 6, stepMs: 20 });
  await stageGone();
  await sleep(600);
  check('a touch that starts mid-turn changes nothing (one page on)', (await title()) === `Page ${SHORT + 1}` && !(await evaluate(`Boolean(document.querySelector('.phone-turn-stage'))`)), await title());

  // The tap must reach the page while the stage is up: in a starved headless browser a queued tap can arrive after the
  // turn has ended (it then lands on the new page, as on a phone). Such a run says nothing, so it is tried again (3 at most).
  for (const speed of ['realistic', 'slow']) {
    let g: any = null, goto = false, tries = 0;
    for (; tries < 3; tries++) {
      await load(SHORT, { speed });
      const pill = await centre('#page-number-btn');
      goto = await evaluate(`(async () => { window.__t = { gone: null, sheet: null, downOnStage: null }; const mo = new MutationObserver(() => {
          if (window.__t.gone === null && window.__t.started && !document.querySelector('.phone-turn-stage')) window.__t.gone = performance.now();
          if (window.__t.sheet === null && document.querySelector('#goto-sheet')) window.__t.sheet = performance.now(); });
        mo.observe(document.body, { childList: true, subtree: true });
        document.addEventListener('pointerdown', (e) => { if (window.__t.downOnStage === null) window.__t.downOnStage = Boolean(e.target.closest('.phone-turn-stage')); }, true);
        document.querySelector('button[aria-label="Next page"]').click(); await new Promise((r) => requestAnimationFrame(r));
        window.__t.started = Boolean(document.querySelector('.phone-turn-stage')); return true; })()`);
      await sleep(100);
      await tap(pill.x, pill.y);
      await waitFor(`Boolean(document.querySelector('#goto-sheet'))`, 3000);
      g = await evaluate(`window.__t`);
      if (g.downOnStage) break;
    }
    check(`${speed}: tapping the pill mid-turn opens Go to only after the stage is gone`, goto && g.started && g.downOnStage && g.gone !== null && g.sheet !== null && g.sheet >= g.gone, { ...g, tries });
    check(`${speed}: and the page turned once`, (await title()) === `Page ${SHORT + 1}`, await title());
    await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true`);
  }

  // ── Past halfway and back: no turn; the page is heard lifting and falling back ──
  await load(SHORT);
  w = await width();
  await touch('touchStart', 350, 400);
  for (let i = 1; i <= 10; i++) { await touch('touchMove', 350 - 0.6 * w * i / 10, 400); await sleep(25); }
  const past = await angle();
  for (let i = 1; i <= 10; i++) { await touch('touchMove', 350 - 0.6 * w + 0.5 * w * i / 10, 400); await sleep(25); }
  await sleep(150);
  await touch('touchEnd');
  await stageGone();
  await sleep(200);
  check('dragged past halfway, back to 10 %, let go: no page change, one lift and one landing', (past ?? 0) < -90 && (await title()) === `Page ${SHORT}` && (await heard(1, 1)),
    { past, h1: await title(), sounds: await sounds() });

  // ── A swipe is the first touch of all ──
  await load(SHORT, { touched: false });
  await evaluate(`window.__contexts = 0; window.AudioContext = class extends AudioContext { constructor(...a) { super(...a); window.__contexts++; } }; true`);
  await swipe(330, 400, -200, 0, { steps: 10, stepMs: 25, lift: false });
  const pulled = { angle: await angle(), contexts: await evaluate('window.__contexts') };
  check('the first touch is a swipe: no audio context is made while the finger is down', (pulled.angle ?? 0) < -45 && pulled.contexts === 0, pulled);
  await touch('touchEnd');
  await stageGone();
  check('and the turn is heard once when it lets go', (await title()) === `Page ${SHORT + 1}` && (await evaluate('window.__contexts')) === 1 && (await heard(0, 0, 1)),
    { h1: await title(), contexts: await evaluate('window.__contexts'), sounds: await sounds() });

  // ── The recordings can't be had (a poor connection): today's sound, once per page turned ──
  await send('Network.setBlockedURLs', { urls: ['*/sounds/*'] });
  await load(SHORT, { recordings: false });
  await swipe(300, 400, -80, 0);
  await stageGone();
  check('no recordings: a swipe that falls back is silent', (await title()) === `Page ${SHORT}` && (await heard(0, 0)), { h1: await title(), sounds: await sounds() });
  await swipe(330, 400, -200, 0, { steps: 10, stepMs: 25 });
  await stageGone();
  check('no recordings: a finished swipe plays the generated sound once', (await title()) === `Page ${SHORT + 1}` && (await heard(0, 0, 1)), { h1: await title(), sounds: await sounds() });
  await clearSounds();
  await evaluate(`document.querySelector('button[aria-label="Next page"]').click(); true`);
  await sleep(150);
  await stageGone();
  check('no recordings: so does an arrow', (await title()) === `Page ${SHORT + 2}` && (await heard(0, 0, 1)), { h1: await title(), sounds: await sounds() });
  await send('Network.setBlockedURLs', { urls: [] });

  // ── Each frame draws the stage directly: no React render and no change to the live page per frame ──
  await load(SHORT);
  const quiet = await evaluate(`(async () => {
    const page = document.querySelector('#mobile-page'); let muts = 0;
    const mo = new MutationObserver((l) => { muts += l.filter((m) => m.attributeName !== 'inert').length; });
    document.querySelector('button[aria-label="Next page"]').click();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    mo.observe(page, { attributes: true, childList: true, subtree: true, characterData: true });
    const c0 = window.__commits; let frames = 0; const t0 = performance.now();
    const ids = [...document.querySelectorAll('[id]')].map((e) => e.id); const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
    while (performance.now() - t0 < 300) { await new Promise((r) => requestAnimationFrame(r)); frames++; }
    mo.disconnect();
    return { commits: window.__commits - c0, frames, muts, hooked: window.__commits > 0, dup }; })()`);
  check(`a turn doesn't re-render per frame (${quiet.commits} commits over ${quiet.frames} frames, ${quiet.muts} changes in #mobile-page)`,
    quiet.hooked && quiet.frames >= 5 && quiet.commits <= 3 && quiet.muts === 0, quiet);
  check('no id is repeated in the document mid-turn', quiet.dup.length === 0, quiet.dup);
  await stageGone();

  // ── A swipe leaves focus alone; the inert page's loading status is said from outside it ──
  await load(SHORT);
  await evaluate(`document.querySelector('#mobile-ribbon').focus(); true`);
  await swipe(300, 400, -220, 0, { steps: 8, stepMs: 25 });
  await stageGone();
  await sleep(200);
  const focus = await evaluate(`({ id: document.activeElement?.id, inPage: Boolean(document.activeElement?.closest('#mobile-page')), h1: document.querySelector('#book-title').textContent })`);
  check('a swipe turn puts focus back where it was in the page (not on body)', focus.inPage && focus.id === 'mobile-ribbon' && focus.h1 === `Page ${SHORT + 1}`, focus);

  await load(SHORT, { slow: true });
  const waiting = await evaluate(`(async () => { document.querySelector('button[aria-label="Next page"]').click();
    await new Promise((r) => setTimeout(r, 1100));
    const s = document.querySelector('#phone-turn-status');
    return { stage: Boolean(document.querySelector('.phone-turn-stage')), inert: document.querySelector('#mobile-page').hasAttribute('inert'),
      said: s?.textContent ?? null, role: s?.getAttribute('role'), outside: s ? !s.closest('[inert], [aria-hidden="true"]') : false }; })()`);
  check('while the leaf waits on a slow page, "Loading page …" is a status outside the inert page', waiting.stage && waiting.inert && waiting.outside
    && waiting.role === 'status' && waiting.said?.startsWith(`Loading page ${SHORT + 1}`), waiting);
  check('and the page arrives', await waitFor(`document.querySelector('#book-title').textContent === 'Page ${SHORT + 1}' && !document.querySelector('.phone-turn-stage')`, 9000));
  check('the status empties once it has', await evaluate(`document.querySelector('#phone-turn-status').textContent === ''`));

  // ── Neighbours are cached: an arrow turn requests no page ──
  await load(SHORT);
  const cached = await evaluate(`(async () => { window.__pageFetches = [];
    document.querySelector('button[aria-label="Next page"]').click();
    await new Promise((r) => setTimeout(r, 60));
    const under = document.querySelector('.phone-turn-under');
    const real = Boolean(under?.querySelector('.entry-text')) && !under?.querySelector('.ink-lines');
    for (let i = 0; i < 100 && document.querySelector('.phone-turn-stage'); i++) await new Promise((r) => setTimeout(r, 20));
    return { real, asked: window.__pageFetches.filter((u) => u.includes('/api/page/${SHORT + 1}?')) }; })()`);
  check('neighbours are cached: the next page lies underneath, and the turn makes no /api/page request for it', cached.real && cached.asked.length === 0, cached);
  await sleep(600);
  const ahead = await evaluate(`(async () => { window.__pageFetches = []; document.querySelector('button[aria-label="Previous page"]').click();
    for (let i = 0; i < 100 && document.querySelector('.phone-turn-stage'); i++) await new Promise((r) => setTimeout(r, 20));
    return window.__pageFetches.filter((u) => u.includes('/api/page/${SHORT}?')); })()`);
  check('neighbours are cached: back again, no request for the previous page either', ahead.length === 0, ahead);

  // ── Speeds: Slow and Brisk turn the leaf too, in proportion ──
  for (const [speed, ms] of [['slow', Math.round(500 * 1400 / 1050)], ['brisk', Math.round(500 * 650 / 1050)]] as const) {
    await load(SHORT, { speed });
    const took = await evaluate(`(async () => { const t0 = performance.now(); document.querySelector('button[aria-label="Next page"]').click();
      let leaf = false; await new Promise((r) => setTimeout(r, 30)); leaf = Boolean(document.querySelector('.phone-turn-leaf'));
      while (document.querySelector('.phone-turn-stage') && performance.now() - t0 < 4000) await new Promise((r) => setTimeout(r, 10));
      return { leaf, ms: performance.now() - t0 }; })()`);
    check(`${speed}: the leaf turns in about ${ms} ms`, took.leaf && took.ms >= ms - 20 && took.ms <= ms + 250, took);
  }

  // ── A mid-turn frame for the report (Evening, the finger held about a third of the way) ──
  if (process.env.TURN_SHOT) {
    await load(SHORT, { lighting: 'evening' });
    await swipe(330, 380, -130, 0, { steps: 8, stepMs: 30, lift: false });
    await sleep(150);
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(process.env.TURN_SHOT, Buffer.from(shot.data, 'base64'));
    await touch('touchCancel');
    console.log(`Saved ${process.env.TURN_SHOT}`);
  }

  // ── A second finger during a drag drops it: the turn settles, nothing stays inert ──
  // Last of the touch checks: after a two-finger touch, headless Edge drops the first touch on the next page loaded.
  await load(SHORT);
  await touch('touchStart', 300, 400);
  for (let i = 1; i <= 4; i++) { await touch('touchMove', 300 - 15 * i, 400); await sleep(30); }
  const dragging = await evaluate(`Boolean(document.querySelector('.phone-turn-stage'))`);
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 240, y: 400, id: 0 }, { x: 150, y: 500, id: 1 }] });
  await sleep(40);
  await touch('touchEnd');
  await sleep(900);
  const settled = await evaluate(`({ stage: Boolean(document.querySelector('.phone-turn-stage')), inert: document.querySelector('#mobile-page').hasAttribute('inert'), h1: document.querySelector('#book-title').textContent })`);
  check('a second finger during a drag: the turn falls back, no stage, nothing inert', dragging && !settled.stage && !settled.inert && settled.h1 === `Page ${SHORT}`, { dragging, ...settled });
  await swipe(300, 400, -200, 0, { steps: 8, stepMs: 25 });
  await stageGone();
  check('and the next swipe still turns', (await title()) === `Page ${SHORT + 1}`, await title());

  // ── The page at rest is unchanged: the baseline rects and the entry styles ──
  const RECT_JS = `const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: +r.left.toFixed(2), y: +(r.top + scrollY).toFixed(2), w: +r.width.toFixed(2), h: +r.height.toFixed(2) }; };`;
  const diffs: string[] = [];
  const cmp = (path: string, a: any, b: any) => {
    if (a && typeof a === 'object') { for (const k of new Set([...Object.keys(a), ...Object.keys(b ?? {})])) cmp(`${path}.${k}`, a[k], b?.[k]); return; }
    if (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) > 0.5 : a !== b) diffs.push(`${path}: ${a} → ${b}`);
  };
  for (const size of [P360, P412]) {
    for (const page of [TALL, SHORT]) {
      await load(page, { size });
      const now = await evaluate(`(() => { ${RECT_JS} return { page: rect(document.querySelector('#mobile-page')),
        prev: rect(document.querySelector('button[aria-label="Previous page"]')), pill: rect(document.querySelector('#page-number-btn')),
        next: rect(document.querySelector('button[aria-label="Next page"]')) }; })()`);
      cmp(`${size.width}x${size.height}.${page}`, base.phone[`${size.width}x${size.height}`][page], now);
    }
  }
  for (const lighting of ['day', 'evening']) {
    await load(TALL, { lighting });
    const now = await evaluate(`[...document.querySelectorAll('.entry-text')].filter((e) => !e.closest('[aria-hidden="true"]')).slice(0, 3).map((e) => { const s = getComputedStyle(e);
      return Object.fromEntries(['font', 'lineHeight', 'textAlign', 'margin', 'padding', 'color'].map((k) => [k, s[k]])); })`);
    cmp(`styles.${lighting}`, base.styles.phone[lighting], now);
  }
  check('page unchanged at rest: the baseline rects (within 0.5 px) and the .entry-text styles match', diffs.length === 0, diffs.slice(0, 10));
  check('page unchanged at rest: .phone-turn wraps #mobile-page at its own size', await evaluate(`(() => { const w = document.querySelector('.phone-turn')?.getBoundingClientRect(), p = document.querySelector('#mobile-page').getBoundingClientRect();
    return Boolean(w) && document.querySelector('#mobile-page').parentElement.classList.contains('phone-turn') && Math.abs(w.height - p.height) < 0.5 && Math.abs(w.width - p.width) < 0.5 && w.top === p.top; })()`));

  // ── The lite tier (C5): a slow turn drops the extras for the rest of the session ──
  // (Each load above starts a fresh session: the harness empties session storage.)
  const tier = () => evaluate(`({ attr: document.documentElement.dataset.motionTier ?? null, stored: sessionStorage.getItem('panna_motion_lite') })`);
  await setSize({ width: 1440, height: 900, mobile: false });
  await open(`/page/${TALL}`, { panna_tours: QUIET_TOURS, panna_settings: settings('day'), panna_desk: { noted: true } });
  await waitFor(`document.readyState === 'complete' && document.querySelectorAll('#book-spread-container .entry-text').length > 0`, 20000);
  await sleep(1000);
  const LEAF = `document.querySelector('#book-spread-container [style*="rotateY"]')`;
  // A desktop flip whose frames each take about 33 ms (a loop burns 30 ms of each frame while the leaf turns): steady, like
  // a weak phone on a 60 Hz screen, and slow against the screen's own interval, measured while nothing turned.
  const slowFlip = async () => {
    await evaluate(`(() => { const t0 = performance.now();
      const spin = () => { if (performance.now() - t0 > 8000) return; if (${LEAF}) { const t = performance.now(); while (performance.now() - t < 30); } requestAnimationFrame(spin); };
      requestAnimationFrame(spin); document.querySelector('button[aria-label="Next spread"]').click(); return true; })()`);
    await waitFor(`Boolean(${LEAF})`, 10000);
    await waitFor(`!${LEAF}`, 20000);
    await sleep(500);
  };
  // One slow turn is only counted: it takes two to set the tier.
  await slowFlip();
  const once = await tier();
  check('lite: one slow turn only counts; the session is not on the lite tier yet', once.attr === null && once.stored === null, once);
  await slowFlip();
  const slowed = await tier();
  check('lite: a second desktop flip with slow frames puts the session on the lite tier', slowed.attr === 'lite' && slowed.stored === '1', slowed);
  // A client render (after a failed hydration) builds <html> again without what the head script set: the next time the
  // motion level is applied, the tier comes back from the session's flag.
  const restored = await evaluate(`(async () => { const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    document.documentElement.removeAttribute('data-motion-tier');
    document.querySelector('#menu-btn').click(); await wait(400);
    document.querySelector('#motion-calm').click(); await wait(100);
    const tier = document.documentElement.dataset.motionTier ?? null;
    document.querySelector('#motion-full').click(); await wait(100);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await wait(400);
    return { tier, menu: Boolean(document.querySelector('#reading-menu')) }; })()`);
  check('lite: a tier lost from <html> comes back from the session flag when the motion level is next applied', restored.tier === 'lite' && !restored.menu, restored);
  // On the lite tier a phone turn has no cast shadow, and Evening's light is A (no grain): also after a reload (head script)
  // in the same session, at phone size.
  await setSize(P412);
  await evaluate(`localStorage.setItem('panna_settings', ${JSON.stringify(JSON.stringify(settings('evening')))}); true`);
  // Every light B the page mounts, from the first moment of the load (hydration included).
  const watchB = (await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__lightB = 0; new MutationObserver((records) => {
    for (const r of records) for (const n of r.addedNodes) if (n.nodeType === 1 && (n.matches('.book-light--b, #book-spot-filter') || n.querySelector('.book-light--b, #book-spot-filter'))) window.__lightB++; })
    .observe(document, { childList: true, subtree: true });` })).identifier;
  await go(`/page/${SHORT}`);
  await waitFor(`document.readyState === 'complete' && document.querySelectorAll('#mobile-page .entry-text').length > 0`, 20000);
  await sleep(1500);
  await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: watchB });
  check('lite: reloaded, the lamp never mounts light B, not even for a moment while the page hydrates', (await evaluate('window.__lightB')) === 0, await evaluate('window.__lightB'));
  const lite = await evaluate(`(async () => { document.querySelector('button[aria-label="Next page"]').click();
    await new Promise((r) => setTimeout(r, 150));
    const cast = document.querySelector('.phone-turn-cast');
    const out = { tier: document.documentElement.dataset.motionTier, cast: Boolean(cast), display: cast && getComputedStyle(cast).display,
      a: document.querySelectorAll('.book-light--a').length, b: document.querySelectorAll('.book-light--b, #book-spot-filter').length };
    for (let i = 0; i < 100 && document.querySelector('.phone-turn-stage'); i++) await new Promise((r) => setTimeout(r, 20));
    return out; })()`);
  check('lite: after a reload the tier holds; the phone turn draws no cast shadow', lite.tier === 'lite' && lite.cast && lite.display === 'none', lite);
  check('lite: the lamp drops its grain (light A, no spotlight filter)', lite.a > 0 && lite.b === 0, lite);
  // Two phone turns whose frames run slow (a steady 33 ms each, on a 60 Hz screen) set it too.
  await load(SHORT);
  check('lite: a new session starts without it', (await tier()).attr === null, await tier());
  const busyTurn = `(async () => { const t0 = performance.now();
    const spin = () => { if (performance.now() - t0 > 4000) return; if (document.querySelector('.phone-turn-stage')) { const t = performance.now(); while (performance.now() - t < 30); }
      requestAnimationFrame(spin); };
    requestAnimationFrame(spin);
    document.querySelector('button[aria-label="Next page"]').click();
    await new Promise((r) => setTimeout(r, 100));
    for (let i = 0; i < 200 && document.querySelector('.phone-turn-stage'); i++) await new Promise((r) => setTimeout(r, 20));
    await new Promise((r) => setTimeout(r, 400));
    return { tier: document.documentElement.dataset.motionTier ?? null, h1: document.querySelector('#book-title').textContent }; })()`;
  const busy1 = await evaluate(busyTurn);
  check('lite: one slow phone turn only counts', busy1.tier === null, busy1);
  const busy = await evaluate(busyTurn);
  check('lite: a phone turn whose frames run slow sets it too', busy.tier === 'lite' && busy.h1 === `Page ${SHORT + 2}`, busy);
});
