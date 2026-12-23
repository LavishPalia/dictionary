// Word sheet (redesign step 4): side panel on desktop, bottom sheet on phones.
// Usage: node scripts/test-word-browser.mjs   (needs the app running on localhost:3000)
import { spawn, spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
// The page Camel is on: tests open it to tap a known entry (page numbers change when the book grows).
const CAMEL_PAGE = new Database('data/dictionary.db', { readonly: true })
  .prepare("SELECT page_number FROM entries WHERE normalized = 'camel'").get().page_number;

// Example sentences: present only when the build has them (before generation there are none).
const book = new Database('data/dictionary.db', { readonly: true });
// Skip only when the build has no examples table; any other database error is a real failure.
const rowOf = (sql, ...args) => { try { return book.prepare(sql).get(...args); } catch (e) { if (/no such table: examples/.test(e.message)) return undefined; throw e; } };
const CEREMONY = rowOf('SELECT e.en, e.hi, e.exact, n.reviewed FROM examples e JOIN entries n ON n.id = e.entry_id WHERE n.normalized = ?', 'ceremony');
const INEXACT = rowOf('SELECT n.headword, e.en FROM examples e JOIN entries n ON n.id = e.entry_id WHERE e.exact = 0 LIMIT 1');
const UNREVIEWED = rowOf('SELECT n.headword, e.en FROM examples e JOIN entries n ON n.id = e.entry_id WHERE n.reviewed = 0 LIMIT 1');
const NO_EXAMPLE = rowOf('SELECT headword FROM entries WHERE id NOT IN (SELECT entry_id FROM examples) LIMIT 1')?.headword ?? 'About';

// A stand-in for speechSynthesis, so the speaker tests do not need a voice on the machine. Like Chrome, stopping
// an utterance reports an error for it a moment later.
const FAKE_SYNTH = `(() => {
  const s = { spoken: [], current: null, getVoices: () => [{ lang: 'en-IN', name: 'Fake English' }, { lang: 'hi-IN', name: 'Fake Hindi' }], addEventListener() {}, removeEventListener() {},
    cancel() { const u = s.current; s.current = null; if (u) setTimeout(() => u.onerror && u.onerror({ error: 'canceled' }), 0); },
    speak(u) { s.spoken.push(u.text); s.current = u; if (!window.__noStart) setTimeout(() => u.onstart && u.onstart({}), 0); } };
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  Object.defineProperty(window, 'speechSynthesis', { value: s, configurable: true });
})();`;
// View Transitions started from now on (W6): for each, what <html> said and what was named (and whether it was on screen)
// as it started, and what is still named once it is over.
const VT_WATCH = `(() => { if (window.__vtLog) { window.__vtLog.length = 0; return true; } window.__vtLog = [];
  const orig = document.startViewTransition?.bind(document); if (!orig) return false;
  const named = () => [...document.querySelectorAll('body *')].flatMap((e) => { const n = getComputedStyle(e).viewTransitionName;
    return n && n !== 'none' ? [{ name: n, id: e.id, cls: typeof e.className === 'string' ? e.className : '', text: e.textContent.trim(), shown: e.getBoundingClientRect().width > 0 }] : []; });
  document.startViewTransition = (cb) => {
    const html = document.documentElement, rec = { kind: html.dataset.vt ?? null, named: named() };
    window.__vtLog.push(rec);
    const t = orig(cb);
    t.ready.catch((e) => { rec.error = String(e?.message ?? e); });
    t.finished.then(() => setTimeout(() => { rec.after = { kind: html.dataset.vt ?? null, named: named() }; }, 50));
    return t; };
  return true; })()`;
const VT_LOG = `(async () => { const t0 = performance.now();
  while (performance.now() - t0 < 3000 && !(window.__vtLog.length && window.__vtLog.every((r) => r.after || r.error))) await new Promise((r) => setTimeout(r, 20));
  return window.__vtLog; })()`;
const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9319 + Number(process.env.PANNA_CDP_OFFSET || 0);
const BASE = process.env.PANNA_BASE || 'http://localhost:3000';
const USER_DATA = path.join(process.cwd(), 'scratch', `panna-word-edge-${process.pid}-${Date.now()}`);
let checks = 0;
let failures = 0;
function check(label, ok, detail) {
  checks++;
  if (ok) console.log(`✓ ${label}`);
  else { failures++; console.error(`✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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
    await send('Page.addScriptToEvaluateOnNewDocument', { source: FAKE_SYNTH });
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

    const sheet = () => evaluate(`(() => {
      const d = document.querySelector('#word-sheet');
      if (!d) return null;
      const r = d.getBoundingClientRect();
      const name = document.getElementById(d.getAttribute('aria-labelledby'))?.textContent;
      const speak = ['en', 'hi'].map((l) => { const b = document.querySelector('#speak-' + l + '-btn'); return b && { disabled: b.disabled, title: b.title }; });
      return { name, role: d.getAttribute('role'), text: d.innerText, left: r.left, right: r.right, top: r.top, bottom: Math.round(r.bottom), width: r.width, height: Math.round(r.height),
        focusInside: d.contains(document.activeElement), speak, scrim: Boolean(document.querySelector('#word-drawer-backdrop')) };
    })()`);

    for (const [sizeName, size] of [['desktop', { width: 1440, height: 900, mobile: false }], ['phone', { width: 390, height: 844, mobile: true }]]) {
      check(`${sizeName}: deep link /word/About hydrates`, await open('/word/About', size));
      await sleep(600);
      let s = await sheet();
      check(`${sizeName}: word sheet is a dialog named after the word`, s?.role === 'dialog' && s.name === 'About' && s.scrim, s && { role: s.role, name: s.name });
      check(`${sizeName}: focus moves into the sheet`, s?.focusInside === true);
      check(`${sizeName}: part of speech in plain English`, s?.text.includes('preposition or adverb'), s?.text);
      check(`${sizeName}: machine-written entry says it is not yet checked`, s?.text.includes('not yet checked by a reviewer'));
      check(`${sizeName}: speak buttons are enabled, or disabled with a reason`,
        s?.speak.every((b) => b && (!b.disabled || /No (Hindi|English) voice|cannot speak/.test(b.title))), s?.speak);
      // N4: three arcs pulse on the speaker being heard; a second press stops it; the other language takes over.
      const spk = (l) => evaluate(`(() => { const b = document.querySelector('#speak-${l}-btn'); return { arcs: b.querySelectorAll('.spk-arc').length, disabled: b.disabled, label: b.getAttribute('aria-label'),
        anim: b.querySelector('.spk-arc') ? getComputedStyle(b.querySelector('.spk-arc')).animationName : null, live: Boolean(window.speechSynthesis.current), pressed: b.getAttribute('aria-pressed') === 'true', spoken: window.speechSynthesis.spoken.join('|') }; })()`);
      let e = await spk('en');
      check(`${sizeName}: the speakers show no arcs while quiet`, e.arcs === 0 && !e.disabled && e.label === 'English: say the English word aloud', e);
      await evaluate(`document.querySelector('#speak-en-btn').click(); true`);
      await sleep(120);
      e = await spk('en');
      let h = await spk('hi');
      check(`${sizeName}: while English speaks, its speaker pulses three arcs and stays enabled; the Hindi one is still pressable`,
        e.arcs === 3 && e.anim === 'spk-pulse' && !e.disabled && e.pressed && e.label === 'English: say the English word aloud' && h.arcs === 0 && !h.disabled && e.spoken === 'About', { e, h });
      await evaluate(`document.querySelector('#speak-hi-btn').click(); true`);
      await sleep(120);
      e = await spk('en'); h = await spk('hi');
      check(`${sizeName}: pressing the other speaker hands the arcs over to it`, e.arcs === 0 && h.arcs === 3 && h.live && /^हिंदी: say /.test(h.label) && h.pressed, { e, h });
      await evaluate(`document.querySelector('#speak-hi-btn').click(); true`);
      await sleep(120);
      h = await spk('hi');
      check(`${sizeName}: a second press stops the audio and the arcs`, h.arcs === 0 && !h.live && h.label.startsWith('हिंदी: say'), h);
      await evaluate(`document.querySelector('#speak-en-btn').click(); true`);
      await sleep(100);
      await evaluate(`window.speechSynthesis.current.onend({}); true`);
      await sleep(60);
      e = await spk('en');
      check(`${sizeName}: the arcs go when the word ends`, e.arcs === 0 && e.label === 'English: say the English word aloud', e);
      // An utterance that never starts (some phones) does not leave the speaker "speaking".
      await evaluate(`window.__noStart = true; document.querySelector('#speak-en-btn').click(); true`);
      await sleep(300);
      check(`${sizeName}: while waiting for a start it shows speaking`, (await spk('en')).arcs === 3);
      await sleep(5200);
      e = await spk('en');
      check(`${sizeName}: nothing starting within 5 s clears the speaking state`, e.arcs === 0 && !e.pressed, e);
      await evaluate(`window.__noStart = false; true`);
      if (sizeName === 'desktop') {
        check('desktop: sheet is a full-height side panel on the right', s && s.right === size.width && s.top === 0 && s.height === size.height && s.width <= 460, s);
      } else {
        check('phone: sheet is a full-width bottom sheet', s && s.left === 0 && s.right === size.width && s.bottom === size.height && s.top > 0, s);
      }

      await evaluate(`localStorage.removeItem('panna_saved_words'); true`);
      await evaluate(`document.querySelector('#save-word-btn').click(); true`);
      await sleep(200);
      const saved = await evaluate(`({ pressed: document.querySelector('#save-word-btn').getAttribute('aria-pressed'), text: document.querySelector('#save-word-btn').textContent, stored: localStorage.getItem('panna_saved_words') || '' })`);
      check(`${sizeName}: Save word toggles to Saved and is stored`, saved.pressed === 'true' && saved.text.includes('Saved') && saved.stored.includes('"About"'), saved);
      await evaluate(`document.querySelector('#save-word-btn').click(); true`);
      await sleep(200);
      check(`${sizeName}: Save word toggles back`, await evaluate(`document.querySelector('#save-word-btn').getAttribute('aria-pressed') === 'false'`));

      // Closing the sheet mid-speech ends the audio and leaves nothing marked as speaking.
      await evaluate(`document.querySelector('#speak-en-btn').click(); true`);
      await sleep(100);
      check(`${sizeName}: English is speaking before the sheet closes`, await evaluate(`Boolean(window.speechSynthesis.current)`));
      await key('Escape');
      await sleep(400);
      check(`${sizeName}: closing the sheet mid-speech stops the audio`, await evaluate(`!window.speechSynthesis.current`));
      await open('/word/About', size);
      await sleep(600);
      check(`${sizeName}: reopening the sheet shows quiet speakers`, await evaluate(`(() => { const b = document.querySelector('#speak-en-btn'); return Boolean(b) && b.getAttribute('aria-pressed') === 'false' && !b.querySelector('.spk-arc'); })()`));
      await key('Escape');
      await sleep(900);
      check(`${sizeName}: Escape closes the sheet and the URL returns to the page`,
        !(await sheet()) && await evaluate(`location.pathname.startsWith('/page/')`), await evaluate('location.pathname'));

      check(`${sizeName}: page 16 loads`, await open(`/page/${CAMEL_PAGE}`, size));
      // The desktop spread also renders non-interactive copies of pages for the page-turn animation.
      await evaluate(VT_WATCH);
      await evaluate(`[...document.querySelectorAll('.entry-text')].find((p) => p.textContent.startsWith('Camel') && p.style.cursor === 'pointer').click(); true`);
      const glides = await evaluate(VT_LOG);
      await sleep(200);
      s = await sheet();
      check(`${sizeName}: tapping an entry opens its sheet`, s?.name === 'Camel' && await evaluate(`location.pathname === '/word/Camel'`), s?.name);
      const g = glides.filter((r) => r.kind === 'glide');
      check(`${sizeName}: W6: the headword glides from the page: only the tapped entry's headword (on screen, not a hidden copy) is named as it starts, only the card's title after`,
        g.length === 1 && !g[0].error && g[0].named.length === 1 && g[0].named[0].name === 'word-headword' && g[0].named[0].cls.includes('entry-headword')
          && g[0].named[0].text === 'Camel' && g[0].named[0].shown && g[0].after?.kind === null && g[0].after.named.length === 1 && g[0].after.named[0].id === 'word-sheet-title', glides);
      check(`${sizeName}: reviewed entry has no "not yet checked by a reviewer" note`, s && !s.text.includes('not yet checked by a reviewer'));
      check(`${sizeName}: Hindi meaning is shown large`, await evaluate(`parseFloat(getComputedStyle(document.querySelector('.word-hi')).fontSize) >= 28`));
      await evaluate(`document.querySelector('#see-on-page-btn').click(); true`);
      await sleep(800);
      check(`${sizeName}: "See on page" closes the sheet and marks the word on the page`,
        !(await sheet()) && await evaluate(`[...document.querySelectorAll('.pencil-underlined')].some((e) => e.textContent.trim() === 'Camel')`));
      check(`${sizeName}: nothing overflows sideways`, await evaluate(`document.documentElement.scrollWidth <= innerWidth`));
      check(`${sizeName}: no view-transition errors in the console`, vtErrors.length === 0, vtErrors);

      // ── The example sentence ──
      const exampleCard = () => evaluate(`(() => {
        const ex = document.querySelector('#word-example');
        if (!ex) return null;
        const hi = ex.querySelector('.word-example-hi');
        const r = document.querySelector('#word-sheet').getBoundingClientRect();
        return { text: ex.querySelector('p').textContent, bold: [...ex.querySelectorAll('p:first-child b')].map((b) => b.textContent), hi: hi && { text: hi.textContent, lang: hi.getAttribute('lang') },
          hiLangs: [...ex.querySelectorAll('*')].filter((n) => /[\u0900-\u097F]/.test(n.textContent) && n.children.length === 0).every((n) => n.closest('[lang="hi"]')),
          fits: ex.scrollWidth <= ex.clientWidth + 1 && ex.getBoundingClientRect().right <= r.right + 1 };
      })()`);
      await open(`/word/${NO_EXAMPLE}`, size);
      await sleep(600);
      check(`${sizeName}: a word with no example shows no example section`, await evaluate(`Boolean(document.querySelector('#word-sheet')) && !document.querySelector('#word-example') && !document.querySelector('.word-example-hi')`), NO_EXAMPLE);
      if (!CEREMONY) console.log(`${sizeName}: skipped: no example in this build (ceremony)`);
      else {
        await open('/word/Ceremony', size);
        await sleep(600);
        const ex = await exampleCard();
        check(`${sizeName}: Ceremony shows its example sentence`, ex?.text === CEREMONY.en, ex);
        check(`${sizeName}: the headword in the sentence is bold`, CEREMONY.exact ? ex?.bold.length === 1 && ex.bold[0].toLowerCase() === 'ceremony' : ex?.bold.length === 0, ex?.bold);
        check(`${sizeName}: the Hindi translation sits below it, marked as Hindi`, ex?.hi?.text === CEREMONY.hi && ex.hi.lang === 'hi' && ex.hiLangs, ex?.hi);
        check(`${sizeName}: the example fits inside the card`, ex?.fits === true, ex);
        check(`${sizeName}: the example comes after the meaning`, await evaluate(`Boolean(document.querySelector('.word-def').compareDocumentPosition(document.querySelector('#word-example')) & Node.DOCUMENT_POSITION_FOLLOWING)`));
      }
      if (!CEREMONY) console.log(`${sizeName}: skipped: no example in this build (provenance note)`);
      else {
        const note = (word) => evaluate(`({ example: document.querySelector('#word-example-note')?.textContent ?? null, card: document.querySelector('#word-sheet').innerText.includes('Machine-written · not yet checked by a reviewer'), count: (document.querySelector('#word-sheet').innerText.match(/not yet checked/g) || []).length })`);
        await open('/word/Ceremony', size);
        await sleep(600);
        const r = await note();
        check(`${sizeName}: a reviewed entry labels its example as machine-written`, CEREMONY.reviewed === 1 ? r.example === 'Example machine-written · not yet checked' && !r.card : r.example === null, r);
        if (!UNREVIEWED) console.log(`${sizeName}: skipped: no unreviewed entry with an example in this build`);
        else {
          await open(`/word/${UNREVIEWED.headword}`, size);
          await sleep(600);
          const u = await note();
          check(`${sizeName}: an unreviewed entry is labelled once, by the card's own note`, u.example === null && u.card && u.count === 1, u);
        }
      }
      if (!INEXACT) console.log(`${sizeName}: skipped: no inexact example in this build`);
      else {
        await open(`/word/${INEXACT.headword}`, size);
        await sleep(600);
        const ex = await exampleCard();
        check(`${sizeName}: an inexact example shows the plain sentence, no bold`, ex?.text === INEXACT.en && ex.bold.length === 0, ex);
      }
    }
    // The narrowest phone: nothing overflows with the example open.
    {
      await open('/word/Ceremony', { width: 320, height: 640, mobile: true });
      await sleep(600);
      if (!CEREMONY) console.log('320px: skipped: no example in this build (ceremony)');
      else check('320px: the word card with an example does not overflow', await evaluate(`document.documentElement.scrollWidth <= innerWidth && document.querySelector('#word-sheet').scrollWidth <= document.querySelector('#word-sheet').clientWidth + 1`),
        await evaluate(`({ doc: document.documentElement.scrollWidth, w: innerWidth, sheet: [document.querySelector('#word-sheet').scrollWidth, document.querySelector('#word-sheet').clientWidth] })`));
    }
  } finally {
    if (socket) { try { socket.send(JSON.stringify({ id: 999999, method: 'Browser.close' })); } catch {} socket.close(); }
    if (edge.pid) spawnSync('taskkill', ['/PID', String(edge.pid), '/T', '/F'], { stdio: 'ignore' });
    await sleep(500);
    try { fs.rmSync(USER_DATA, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 }); } catch {}
  }
  console.log(`Word sheet: ${checks - failures}/${checks} checks passed.`);
  if (failures) process.exitCode = 1;
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
