// Search box and results panel (redesign step 3), at desktop and phone sizes.
// Usage: node scripts/test-search-browser.mjs   (needs the app running on localhost:3000)
import { spawn, spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
// The page Camel is on: tests open it to tap a known entry (page numbers change when the book grows).
const CAMEL_PAGE = new Database('data/dictionary.db', { readonly: true })
  .prepare("SELECT page_number FROM entries WHERE normalized = 'camel'").get().page_number;

const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9317 + Number(process.env.PANNA_CDP_OFFSET || 0);
const BASE = process.env.PANNA_BASE || 'http://localhost:3000';
const USER_DATA = path.join(process.cwd(), 'scratch', `panna-search-edge-${process.pid}-${Date.now()}`);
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

    const type = async (text) => {
      await evaluate(`(() => { const input = document.querySelector('#lookup-input'); input.focus(); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(input, ${JSON.stringify(text)}); input.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      for (let i = 0; i < 20; i++) {
        await sleep(150);
        // aria-expanded says the list is for this text: until its answer is in, the last one's rows stay on show.
        const ready = await evaluate(`(() => { const p = document.querySelector('#lookup-panel[data-state="open"]'); return document.querySelector('#lookup-input').getAttribute('aria-expanded') === 'true' && Boolean(p && (p.querySelector('[role="option"]') || p.querySelector('.noentry'))); })()`);
        if (ready) break;
      }
      await sleep(150);
    };
    const panel = () => evaluate(`(() => {
      const p = document.querySelector('#lookup-panel');
      if (!p) return null;
      const r = p.getBoundingClientRect();
      return {
        groups: [...p.querySelectorAll('.lookup-group')].map((g) => g.textContent),
        options: [...p.querySelectorAll('[role="option"]')].map((o) => o.querySelector('.lookup-hw, .lookup-recent-word')?.textContent),
        marks: [...p.querySelectorAll('mark')].map((m) => m.textContent),
        text: p.innerText, left: r.left, right: r.right, bottom: r.bottom,
      };
    })()`);

    for (const [sizeName, size] of [['desktop', { width: 1440, height: 900, mobile: false }], ['phone', { width: 390, height: 844, mobile: true }]]) {
      check(`${sizeName}: app hydrates`, await open(`/page/${CAMEL_PAGE}`, size));
      await evaluate(`localStorage.removeItem('panna_recent_searches'); localStorage.setItem('panna_history', '[]'); true`);

      await type('छोड़');
      let p = await panel();
      check(`${sizeName}: Hindi search is grouped under "from Hindi meanings"`, p?.groups[0]?.includes('from Hindi meanings'), p?.groups);
      check(`${sizeName}: Hindi match is highlighted`, p?.marks.length > 0 && p.marks.every((m) => m.startsWith('छोड़')), p?.marks);

      await type('ऊंट');
      p = await panel();
      check(`${sizeName}: variant spelling ऊंट finds Camel and highlights the printed ऊँट`, p?.options[0] === 'Camel' && p.marks[0] === 'ऊँट', p);

      await type('chhod');
      p = await panel();
      check(`${sizeName}: Hinglish "chhod" is grouped as Hindi in English letters`, p?.groups.some((g) => g.includes('Hindi in English letters')), p?.groups);
      check(`${sizeName}: Hinglish "chhod" finds Leave and Quit and highlights छोड़ना`,
        ['leave', 'Quit'].every((w) => p?.options.includes(w)) && p.marks.includes('छोड़ना'), p);
      await type('kitab');
      await evaluate(`(() => { document.querySelector('#lookup-panel[data-state="open"] [role="option"]').click(); return true; })()`);
      await sleep(1500);
      check(`${sizeName}: choosing a Hinglish result opens the word`, await evaluate(`location.pathname === '/word/Book'`), await evaluate('location.pathname'));

      await type('mammal');
      p = await panel();
      check(`${sizeName}: definition matches are labelled and show the definition`, p?.groups.includes('Found in English definitions') && p.text.includes('long-necked mammal'), p?.groups);

      await type('ceremo');
      p = await panel();
      check(`${sizeName}: English prefix lists Ceremony under "English words"`, p?.groups[0] === 'English words' && p.options.includes('Ceremony'), p);
      check(`${sizeName}: results panel stays inside the screen`, p && p.left >= 0 && p.right <= size.width && p.bottom <= size.height, p && { left: p.left, right: p.right, bottom: p.bottom });
      const combobox = await evaluate(`(() => { const i = document.querySelector('#lookup-input'); return { role: i.getAttribute('role'), expanded: i.getAttribute('aria-expanded'), controls: Boolean(document.getElementById(i.getAttribute('aria-controls'))) }; })()`);
      check(`${sizeName}: search box is an expanded combobox wired to its list`, combobox.role === 'combobox' && combobox.expanded === 'true' && combobox.controls, combobox);

      await key('ArrowDown');
      const activeText = await evaluate(`(() => { const id = document.querySelector('#lookup-input').getAttribute('aria-activedescendant'); return id && document.getElementById(id)?.getAttribute('aria-selected') === 'true' ? document.getElementById(id).querySelector('.lookup-hw').textContent : null; })()`);
      check(`${sizeName}: arrow keys move the highlighted result`, typeof activeText === 'string' && activeText.length > 0, activeText);
      await key('Enter', 'Enter', '\r');
      await sleep(2000);
      check(`${sizeName}: Enter opens the chosen word`, await evaluate(`location.pathname === '/word/' + encodeURIComponent(${JSON.stringify(activeText)})`), await evaluate('location.pathname'));
      // On a phone the keyboard would stay up, covering the word just chosen. On a desktop the box stays ready for the next word.
      const inBox = await evaluate(`document.activeElement?.id === 'lookup-input'`);
      check(`${sizeName}: choosing a word ${sizeName === 'phone' ? 'closes the keyboard' : 'keeps the search box focused'}`, inBox === (sizeName !== 'phone'), await evaluate('document.activeElement?.id'));
      check(`${sizeName}: the word is remembered in lookup history`, await evaluate(`JSON.parse(localStorage.getItem('panna_history') || '[]')[0]?.headword === ${JSON.stringify(activeText)}`));

      await evaluate(`document.querySelector('.lookup-clear').click(); true`);
      await sleep(300);
      p = await panel();
      check(`${sizeName}: clearing the box shows recent searches`, p?.groups[0]?.startsWith('Recent') && p.options[0] === activeText, p);
      await key('Escape');
      await sleep(200);
      check(`${sizeName}: Escape closes the panel`, !(await panel()));

      // From another place (Saved), a result moves to the book (T3) and turns it to the word; it opens no card, so
      // nothing glides (W6), and no view-transition-name or transition mark is left behind.
      await evaluate(`document.querySelector(${JSON.stringify(sizeName === 'phone' ? '#nav-saved-btn' : '#open-bookmarks-btn')}).click(); true`);
      await sleep(500);
      await evaluate(`(() => { window.__vts = []; const orig = document.startViewTransition.bind(document);
        document.startViewTransition = (cb) => { window.__vts.push(document.documentElement.dataset.vt); return orig(cb); }; return true; })()`);
      await type('camel');
      await evaluate(`[...document.querySelectorAll('#lookup-panel[data-state="open"] [role="option"]')].find((o) => o.querySelector('.lookup-hw')?.textContent === 'Camel').click(); true`);
      await sleep(sizeName === 'phone' ? 800 : 2200); // the desktop turn starts once the book is there
      const landed = await evaluate(`({ path: location.pathname, saved: Boolean(document.querySelector('#saved-screen')), card: Boolean(document.querySelector('#word-sheet')), vts: window.__vts,
        marks: ['data-vt', 'data-vt-slide'].filter((a) => document.documentElement.hasAttribute(a)),
        named: [...document.querySelectorAll('body *')].filter((e) => getComputedStyle(e).viewTransitionName !== 'none').map((e) => e.id || e.className),
        onPage: [...document.querySelectorAll('.entry-headword')].some((el) => el.textContent.trim() === 'Camel' && el.getBoundingClientRect().width > 0) })`);
      check(`${sizeName}: a result chosen on Saved moves to the book (one place transition) and turns it to the word, opening no card`,
        landed.path === '/word/Camel' && !landed.saved && !landed.card && landed.onPage && landed.vts.join() === 'place', landed);
      check(`${sizeName}: after it, no view-transition-name or transition mark is left behind`, landed.marks.length === 0 && landed.named.length === 0, landed);
      check(`${sizeName}: no view-transition errors in the console`, vtErrors.length === 0, vtErrors);

      await type('ceremonis');
      p = await panel();
      check(`${sizeName}: typo shows "No entry" with Ceremony suggested and its Hindi meaning`,
        p?.text.includes('No entry for “ceremonis”') && p.options[0] === 'Ceremony' && p.text.includes('समारोह'), p?.text);
      check(`${sizeName}: suggestion says which form it matched`, p?.text.includes('from ceremonies'), p?.text);
      await evaluate(`[...document.querySelectorAll('#lookup-panel[data-state="open"] button')].find((b) => b.textContent.startsWith('Browse C')).click(); true`);
      await sleep(2000);
      const browsed = await evaluate(`(async () => { const meta = await (await fetch('/api/meta')).json(); return { path: location.pathname, expected: '/page/' + meta.thumb_index.C }; })()`);
      check(`${sizeName}: "Browse C" turns to the first page of C`, browsed.path === browsed.expected, browsed);

      await type('zzzzqx');
      p = await panel();
      check(`${sizeName}: unknown word explains coverage and offers another way`, p?.text.includes('Try another spelling') && p.text.includes('common words') && p.options.length === 0, p?.text);

      // A slow connection: the next results take 1.5 s. The old rows hold still (no fade out and back in), but only for
      // 300 ms are they there to be chosen; then they dim and a press on one does nothing (nor reaches the book below).
      await type('cam');
      await evaluate(`(() => { const f = window.__realFetch = window.__realFetch || window.fetch;
        window.__answered = 0;
        window.fetch = (u, ...a) => String(u).includes('/api/search') ? new Promise((r) => setTimeout(r, 1500)).then(() => f(u, ...a)).then((res) => { window.__answered++; return res; }) : f(u, ...a); return true; })()`);
      const slow = await evaluate(`(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms)), input = document.querySelector('#lookup-input');
        window.__look = () => { const p = document.querySelector('#lookup-panel'), o = p?.querySelector('.lookup-option');
          return { state: p?.dataset.state ?? null, stale: p?.hasAttribute('data-stale') ?? false, events: o ? getComputedStyle(o).pointerEvents : null,
            opacity: o ? +getComputedStyle(o.closest('#lookup-panel > *')).opacity : null }; };
        window.__from = location.pathname;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'came'); input.dispatchEvent(new Event('input', { bubbles: true }));
        const t0 = performance.now();
        await wait(200); const early = window.__look();
        while (!document.querySelector('#lookup-panel[data-stale]') && performance.now() - t0 < 1200) await wait(20);
        const staleAt = Math.round(performance.now() - t0);
        // The dimming is a 150 ms fade: waited for by frames (Evening's lamp makes headless frames slow on desktop).
        for (let i = 0; i < 60 && window.__look().opacity === 1; i++) await new Promise((r) => requestAnimationFrame(r));
        const late = { ...window.__look(), staleAt };
        const o = document.querySelector('#lookup-panel .lookup-option').getBoundingClientRect();
        return { early, late, x: o.left + o.width / 2, y: o.top + o.height / 2 };
      })()`);
      // A real press on the first (dimmed) row.
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: slow.x, y: slow.y });
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: slow.x, y: slow.y, button: 'left', buttons: 1, clickCount: 1 });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: slow.x, y: slow.y, button: 'left', buttons: 0, clickCount: 1 });
      await sleep(300);
      Object.assign(slow, await evaluate(`(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const pressed = { path: location.pathname === window.__from, card: Boolean(document.querySelector('#word-sheet')), focus: document.activeElement?.id === 'lookup-input' };
        for (let i = 0; i < 40 && document.querySelector('#lookup-panel[data-stale]'); i++) await wait(100);
        await wait(200);
        return { pressed, after: window.__look(), answered: window.__answered };
      })()`));
      check(`${sizeName}: slow results: for the first 300 ms the old rows hold still and can be chosen`, slow.early.state === 'open' && !slow.early.stale && slow.early.events === 'auto' && slow.early.opacity === 1, slow);
      check(`${sizeName}: slow results: after 300 ms the panel still holds still, its rows dimmed and out of reach`,
        slow.late.state === 'open' && slow.late.stale && slow.late.staleAt >= 280 && slow.late.staleAt < 700 && slow.late.events === 'none' && slow.late.opacity < 1, slow);
      check(`${sizeName}: slow results: a press on a dimmed row does nothing (no word opens, the page stays) and the box keeps focus`,
        slow.pressed.path && !slow.pressed.card && slow.pressed.focus, slow.pressed);
      check(`${sizeName}: slow results: when they arrive, the rows are live again`, slow.after.state === 'open' && !slow.after.stale && slow.after.events === 'auto' && slow.after.opacity === 1 && slow.answered === 1, slow);
      // From here on, requests to `path` wait until the test lets them in, so nothing depends on how fast the machine is.
      const hold = (path) => evaluate(`(() => { const f = window.__realFetch; let open; const gate = new Promise((r) => { open = r; });
        window.__letIn = () => { window.fetch = f; open(); }; window.__answered = 0;
        window.fetch = (u, ...a) => String(u).includes(${JSON.stringify(path)}) ? gate.then(() => f(u, ...a)).then((res) => { window.__answered++; return res; }) : f(u, ...a); return true; })()`);
      const letIn = () => evaluate(`window.__letIn(); true`);
      const until = async (expression, ms = 8000) => { for (let t = 0; t < ms; t += 100) { if (await evaluate(expression)) return true; await sleep(100); } return false; };
      const setBox = (text) => evaluate(`(() => { const input = document.querySelector('#lookup-input'); input.focus();
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(text)}); input.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);

      // Enter before the answer is in (a quick typist, or a phone far from the server) isn't lost: the word typed opens when
      // the answer comes. Typing on, Escape, a press elsewhere or Back takes it back; and when the top result isn't the word
      // itself, the list shows instead.
      const enterEarly = async (text, { then = async () => {}, write = setBox, press = () => key('Enter', 'Enter', '\r') } = {}) => {
        await hold('/api/search');
        const from = await evaluate('location.pathname');
        await write(text);
        await sleep(80);
        await press();
        await sleep(80);
        const waiting = await evaluate(`({ stays: location.pathname === ${JSON.stringify(from)}, answered: window.__answered })`);
        await then();
        await sleep(250); // the search goes out 150 ms after the last letter
        await letIn();
        await until(`window.__answered > 0`);
        await sleep(500);
        return { from, waiting, path: await evaluate('location.pathname'), open: await evaluate(`Boolean(document.querySelector('#lookup-panel[data-state="open"]'))`),
          options: ((await panel())?.options ?? []).slice(0, 3), inBox: await evaluate(`document.activeElement?.id === 'lookup-input'`) };
      };
      const turned = () => until(`!document.querySelector('[data-flipping]')`);
      const quick = await enterEarly('ceremony');
      check(`${sizeName}: Enter before the answer is in waits for it, then opens the word`,
        quick.waiting.stays && quick.waiting.answered === 0 && quick.path === '/word/Ceremony' && !quick.open, quick);
      check(`${sizeName}: …and then the keyboard ${sizeName === 'phone' ? 'closes' : 'stays with the search box'}, as for any choice`, quick.inBox === (sizeName !== 'phone'), quick);
      await turned();
      const aForm = await enterEarly('harbour');
      check(`${sizeName}: …a form of a word too`, aForm.path === '/word/Harbor' && !aForm.open, aForm);
      await turned();
      // Phone keyboards send their search key while the last word is still being composed.
      await evaluate(`window.__enter = null; document.querySelector('#lookup-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') window.__enter = { isComposing: e.isComposing, keyCode: e.keyCode }; }, { once: true }); true`);
      const composed = await enterEarly('orchard', {
        write: async (text) => { await setBox(''); await send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length }); },
        press: async () => {
          await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
          await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
        },
      });
      check(`${sizeName}: …and with the word still being composed, as on a phone's keyboard`, composed.path === '/word/orchard', { ...composed, enter: await evaluate('window.__enter') });
      await turned();
      const inPart = await enterEarly('uber');
      check(`${sizeName}: a word that isn't in the book, only part of others (uber, puberty), opens nothing: the list shows`,
        inPart.path === inPart.from && inPart.open && inPart.options[0] === 'puberty', inPart);
      const unknown = await enterEarly('ceremonis');
      check(`${sizeName}: nor does a misspelt one: its suggestions show`, unknown.path === unknown.from && unknown.open && unknown.options[0] === 'Ceremony', unknown);
      const typedOn = await enterEarly('camel', { then: () => setBox('came') });
      check(`${sizeName}: typing on takes that Enter back: the list shows, nothing opens`, typedOn.path === typedOn.from && typedOn.open && typedOn.options.length > 0, typedOn);
      const escaped = await enterEarly('camel', { then: () => key('Escape') });
      check(`${sizeName}: so does Escape`, escaped.path === escaped.from, escaped);
      const elsewhere = await enterEarly('camels', { then: () => evaluate(`document.querySelector('.entry-text').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); true`) });
      check(`${sizeName}: so does a press elsewhere`, elsewhere.path === elsewhere.from, elsewhere);
      // A Hindi keyboard's own Enter (keyCode 229) only finishes the word: it chooses nothing, waiting or not.
      const finishes = { type: 'rawKeyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 229 };
      const finished = await enterEarly('camel', { press: () => send('Input.dispatchKeyEvent', finishes) });
      await send('Input.dispatchKeyEvent', finishes);
      await sleep(300);
      check(`${sizeName}: the Enter that finishes a composed word chooses nothing`, finished.path === finished.from && finished.open && (await evaluate('location.pathname')) === finished.from, finished);
      // A server error is answered like no connection, instead of leaving the last query's rows standing.
      await evaluate(`(() => { const f = window.__realFetch;
        window.fetch = (u, ...a) => String(u).includes('/api/search') ? Promise.resolve(new Response('oops', { status: 500 })) : f(u, ...a); return true; })()`);
      await type('cameo');
      p = await panel();
      check(`${sizeName}: a search the server fails shows the "can't reach" card, not the old rows`, Boolean(await evaluate(`Boolean(document.querySelector('#lookup-panel #lookup-offline'))`)) && p?.options.length === 0, p?.text);
      await evaluate(`window.fetch = window.__realFetch; true`);

      // A second word chosen while the book is busy with the first (its page loading, or the leaf turning) isn't lost: the
      // book goes on to it. The newest choice wins, and Back counts as one.
      const rowOf = (headword) => `[...document.querySelectorAll('#lookup-panel[data-state="open"]:not([data-stale]) .lookup-option')].find((o) => o.querySelector('.lookup-hw, .lookup-recent-word')?.textContent === ${JSON.stringify(headword)})`;
      const choose = async (text, headword) => {
        await setBox(text);
        await until(`Boolean(${rowOf(headword)})`);
        return evaluate(`(() => { const at = location.pathname; ${rowOf(headword)}?.click(); return at; })()`);
      };
      const shows = (headword) => `[...document.querySelectorAll('.entry-headword')].some((el) => el.textContent.trim() === ${JSON.stringify(headword)} && el.getBoundingClientRect().width > 0)`;
      const settled = async (path) => {
        await until(`location.pathname === ${JSON.stringify(path)} && !document.querySelector('[data-flipping]')`);
        await sleep(400); // and it stays there
        await turned();
        return evaluate('location.pathname');
      };
      check(`${sizeName}: app hydrates (two words in a row)`, await open(`/page/${CAMEL_PAGE}`, size));
      await evaluate(`localStorage.setItem('panna_history', '[]'); window.__realFetch = window.fetch; true`);
      await hold('/api/page/');
      const at1 = await choose('garden', 'Garden');
      const at2 = await choose('plunder', 'plunder');
      await letIn();
      const second = { at1, at2, end: await settled('/word/plunder'), shown: await evaluate(shows('plunder')) };
      check(`${sizeName}: a second word chosen while the first one's page is loading is gone on to`,
        at2 === `/page/${CAMEL_PAGE}` && second.end === '/word/plunder' && second.shown, second);
      await hold('/api/page/');
      await choose('window', 'window');
      await choose('', 'Garden');
      await sleep(600); // a recent word is looked up again first
      await letIn();
      const third = { end: await settled('/word/Garden'), shown: await evaluate(shows('Garden')) };
      check(`${sizeName}: so is a recent word`, third.end === '/word/Garden' && third.shown, third);
      await hold('/api/word/');
      await choose('', 'plunder');
      await choose('drought', 'drought');
      await settled('/word/drought');
      await letIn();
      await sleep(600);
      const late = { end: await settled('/word/drought'), shown: await evaluate(shows('drought')) };
      check(`${sizeName}: a recent word whose answer comes after a newer choice doesn't take the book back`, late.end === '/word/drought' && late.shown, late);
      if (sizeName === 'desktop') {
        // Both in one go in the page, the moment the leaf is seen turning.
        const whileTurning = (then) => evaluate(`(async () => {
          document.querySelector('[aria-label="Next spread"]').click();
          for (let i = 0; i < 400 && !document.querySelector('[data-flipping]'); i++) await new Promise((r) => setTimeout(r, 10));
          const turning = Boolean(document.querySelector('[data-flipping]')); ${then}; return turning; })()`);
        await setBox('quarrel');
        await until(`Boolean(${rowOf('quarrel')})`);
        const turning = await whileTurning(`${rowOf('quarrel')}.click()`);
        const last = { turning, end: await settled('/word/quarrel'), shown: await evaluate(shows('quarrel')) };
        check('desktop: …and a word chosen while the leaf is turning', turning && last.end === '/word/quarrel' && last.shown, last);
        check('desktop: app hydrates (Back during a turn)', await open(`/page/${CAMEL_PAGE}`, size));
        const turningBack = await whileTurning('history.back()');
        const back = { turning: turningBack, end: await settled(`/page/${CAMEL_PAGE}`), shown: await evaluate(shows('Camel')) };
        check('desktop: Back while the leaf is turning turns back once it is done', turningBack && back.end === `/page/${CAMEL_PAGE}` && back.shown, back);
      }
    }
  } finally {
    if (socket) { try { socket.send(JSON.stringify({ id: 999999, method: 'Browser.close' })); } catch {} socket.close(); }
    if (edge.pid) spawnSync('taskkill', ['/PID', String(edge.pid), '/T', '/F'], { stdio: 'ignore' });
    await sleep(500);
    try { fs.rmSync(USER_DATA, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 }); } catch {}
  }
  console.log(`Search: ${checks - failures}/${checks} checks passed.`);
  if (failures) process.exitCode = 1;
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
