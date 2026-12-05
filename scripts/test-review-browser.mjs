// Review (quiz): due count, questions, right/wrong answers and their schedule, practice rounds, statuses on
// saved words, at desktop and phone sizes.
// Usage: node scripts/test-review-browser.mjs   (needs the app running on localhost:3000)
import { spawn, spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
// The page Camel is on: tests open it to tap a known entry (page numbers change when the book grows).
const CAMEL_PAGE = new Database('data/dictionary.db', { readonly: true })
  .prepare("SELECT page_number FROM entries WHERE normalized = 'camel'").get().page_number;

// Skip the fill-in-the-blank checks only when the build has no examples table or Ceremony has no exact example;
// any other database error is a real failure.
const CEREMONY = (() => {
  try {
    return new Database('data/dictionary.db', { readonly: true }).prepare(`SELECT e.en, e.hi, e.blank_start, e.blank_len FROM examples e
      JOIN entries n ON n.id = e.entry_id WHERE n.normalized = 'ceremony' AND e.exact = 1`).get();
  } catch (e) { if (/no such table: examples/.test(e.message)) return undefined; throw e; }
})();
const AXE = fs.readFileSync(path.join(process.cwd(), 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');

// A stand-in for speechSynthesis, so the speaker tests do not need a voice on the machine. Like Chrome, stopping
// an utterance reports an error for it a moment later.
const FAKE_SYNTH = `(() => {
  const s = { spoken: [], current: null, getVoices: () => [{ lang: 'en-IN', name: 'Fake English' }, { lang: 'hi-IN', name: 'Fake Hindi' }], addEventListener() {}, removeEventListener() {},
    cancel() { const u = s.current; s.current = null; if (u) setTimeout(() => u.onerror && u.onerror({ error: 'canceled' }), 0); },
    speak(u) { s.spoken.push(u.text); s.current = u; if (!window.__noStart) setTimeout(() => u.onstart && u.onstart({}), 0); } };
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  Object.defineProperty(window, 'speechSynthesis', { value: s, configurable: true });
})();`;
const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9327 + Number(process.env.PANNA_CDP_OFFSET || 0);
const BASE = process.env.PANNA_BASE || 'http://localhost:3000';
const USER_DATA = path.join(process.cwd(), 'scratch', `panna-review-edge-${process.pid}-${Date.now()}`);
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

    const DAY = 24 * 60 * 60 * 1000;
    const seed = (headwords, records = null) => evaluate(`(async () => {
      const word = async (h) => (await (await fetch('/api/word/' + h)).json()).entry;
      const words = [];
      for (const h of ${JSON.stringify(headwords)}) words.push({ ...(await word(h)), saved_at: Date.now() - 60000 });
      localStorage.setItem('panna_saved_words', JSON.stringify(words));
      ['panna_bookmarks', 'panna_dog_ears', 'panna_marginalia'].forEach((k) => localStorage.removeItem(k));
      ${records ? `localStorage.setItem('panna_review', ${JSON.stringify(JSON.stringify(records))});` : `localStorage.removeItem('panna_review');`}
      return true;
    })()`);
    const screen = () => evaluate(`(() => {
      const s = document.querySelector('#review-screen');
      if (!s) return null;
      return {
        title: document.querySelector('#review-title')?.textContent,
        prompt: document.querySelector('.review-prompt')?.textContent,
        word: document.querySelector('.review-word, .review-hi-prompt, .review-def-prompt')?.textContent,
        options: [...s.querySelectorAll('.review-option')].map((o) => o.textContent.slice(1)),
        feedback: document.querySelector('.review-feedback')?.innerText ?? null,
        text: s.innerText,
      };
    })()`);
    const waitForCard = async () => { for (let i = 0; i < 40; i++) { if (await evaluate(`Boolean(document.querySelector('.review-option, #review-done, .review-empty'))`)) return; await sleep(100); } };
    // Index of the right option, worked out from the saved words (the page never reveals it before answering).
    const rightIndex = () => evaluate(`(() => {
      const prompt = document.querySelector('.review-word, .review-hi-prompt, .review-def-prompt').textContent;
      const w = JSON.parse(localStorage.getItem('panna_saved_words')).find((x) => x.headword === prompt || x.meaning_hi === prompt || '“' + x.definition_en + '”' === prompt);
      return [...document.querySelectorAll('.review-option')].findIndex((o) => [w.meaning_hi, w.headword].includes(o.textContent.slice(1)));
    })()`);
    const records = () => evaluate(`JSON.parse(localStorage.getItem('panna_review') || '{}')`);

    for (const [sizeName, size] of [['desktop', { width: 1440, height: 900, mobile: false }], ['phone', { width: 390, height: 844, mobile: true }]]) {
      const reviewBtn = sizeName === 'phone' ? '#nav-review-btn' : '#open-review-btn';
      check(`${sizeName}: app hydrates`, await open(`/page/${CAMEL_PAGE}`, size));
      await seed([]);
      await open(`/page/${CAMEL_PAGE}`, size);
      await evaluate(`document.querySelector('${reviewBtn}').click(); true`);
      await waitForCard();
      check(`${sizeName}: with nothing saved, Review explains how words get there`, (await screen())?.text.includes('Nothing to review yet'));
      await evaluate(`document.querySelector('#close-review-btn').click(); true`);
      await sleep(400);

      await seed(['Camel', 'Ceremony', 'Abandon']);
      await open(`/page/${CAMEL_PAGE}`, size);
      const badge = await evaluate(`document.querySelector('${reviewBtn} .ui-badge')?.textContent`);
      // The button's name is its text: "Review", the badge, and hidden "words due".
      check(`${sizeName}: Review shows 3 words due`, badge === '3' && await evaluate(`document.querySelector('${reviewBtn}').textContent.replace(/\\s+/g, ' ').trim() === 'Review 3 words due'`), badge);

      await evaluate(`document.querySelector('${reviewBtn}').click(); true`);
      await waitForCard();
      let s = await screen();
      check(`${sizeName}: a round of 3 starts with an English → Hindi question`, s?.title === 'Review · 1 of 3' && s.prompt === 'What does this mean?', s);
      check(`${sizeName}: four distinct options`, s?.options.length === 4 && new Set(s.options).size === 4, s?.options);
      check(`${sizeName}: Review is current and the book is hidden`, await evaluate(`document.querySelector('${reviewBtn}').getAttribute(${JSON.stringify(sizeName === 'phone' ? 'aria-current' : 'aria-pressed')}) === ${JSON.stringify(sizeName === 'phone' ? 'page' : 'true')}`) && !(await visible('.entry-text')));
      if (sizeName === 'phone') {
        const heights = await evaluate(`[...document.querySelectorAll('.review-option')].map((o) => o.getBoundingClientRect().height)`);
        check('phone: answer buttons are at least 44px tall', heights.every((h) => h >= 44), heights);
        check('phone: nothing overflows sideways', await evaluate(`document.documentElement.scrollWidth <= innerWidth`));
      }

      // N4: the speaker shows three arcs while the word is spoken, and a second press stops it.
      const speaker = `document.querySelector('.review-meta .ui-iconbtn')`;
      const speakerState = () => evaluate(`(() => { const b = ${speaker}; return { arcs: document.querySelectorAll('.review-meta .spk-arc').length, label: b.getAttribute('aria-label'),
        disabled: b.disabled, spoken: window.speechSynthesis.spoken.length, live: Boolean(window.speechSynthesis.current) }; })()`);
      let sp = await speakerState();
      check(`${sizeName}: the speaker shows no arcs while quiet`, sp.arcs === 0 && sp.label.startsWith('Say ') && !sp.disabled, sp);
      await evaluate(`${speaker}.click(); true`);
      await sleep(150);
      sp = await speakerState();
      const pulse = await evaluate(`(() => { const a = [...document.querySelectorAll('.review-meta .spk-arc')].map((e) => { const c = getComputedStyle(e); return c.animationName + ' ' + c.animationDuration + ' ' + c.animationDelay; }); return a; })()`);
      check(`${sizeName}: while speaking, three arcs pulse (900 ms loop, 140 ms apart), the button stays enabled and says it is speaking`,
        sp.arcs === 3 && !sp.disabled && sp.live && /^Say .* aloud$/.test(sp.label) && pulse.join('|') === 'spk-pulse 0.9s 0s|spk-pulse 0.9s 0.14s|spk-pulse 0.9s 0.28s', { sp, pulse });
      await evaluate(`${speaker}.click(); true`);
      await sleep(100);
      sp = await speakerState();
      check(`${sizeName}: a second press stops the audio and the arcs go`, sp.arcs === 0 && !sp.live && sp.label.startsWith('Say ') && sp.spoken === 1, sp);
      await evaluate(`${speaker}.click(); true`);
      await sleep(100);
      await evaluate(`window.speechSynthesis.current.onend({}); true`);
      await sleep(50);
      sp = await speakerState();
      check(`${sizeName}: the arcs go when the audio ends by itself`, sp.arcs === 0 && sp.spoken === 2 && sp.label.startsWith('Say '), sp);
      await evaluate(`${speaker}.click(); true`);
      await sleep(100);
      const arcsStill = await evaluate(`(() => { const h = document.documentElement, was = h.getAttribute('data-motion'), out = {};
        for (const m of ['calm', 'off']) { h.setAttribute('data-motion', m); out[m] = [...document.querySelectorAll('.review-meta .spk-arc')].map((e) => getComputedStyle(e).animationName + '/' + getComputedStyle(e).opacity).join(); }
        if (was === null) h.removeAttribute('data-motion'); else h.setAttribute('data-motion', was); return out; })()`);
      check(`${sizeName}: Calm and Off show the arcs still`, arcsStill.calm === 'none/1,none/1,none/1' && arcsStill.off === 'none/1,none/1,none/1', arcsStill);
      await evaluate(`${speaker}.click(); true`); // stop again
      await sleep(100);

      // First card: answer right with a number key. Every vibration the page asks for is noted (C7).
      const first = s.word;
      await evaluate(`window.__buzz = []; navigator.vibrate = (p) => { window.__buzz.push(p); return true; }; true`);
      await key(String((await rightIndex()) + 1), `Digit${(await rightIndex()) + 1}`, String((await rightIndex()) + 1));
      await sleep(250);
      s = await screen();
      let r = await records();
      const firstKey = first.toLowerCase();
      check(`${sizeName}: number keys answer, and a right answer says when it comes back`, s?.feedback?.startsWith('Right!') && s.feedback.includes('Comes back tomorrow'), s?.feedback);
      check(`${sizeName}: the answer is saved (box 1, due tomorrow)`, r[firstKey]?.box === 1 && r[firstKey].right === 1 && r[firstKey].due_at > Date.now() && r[firstKey].due_at <= Date.now() + 2 * DAY, r[firstKey]);
      check(`${sizeName}: focus moves to "Next word"`, await evaluate(`document.activeElement?.id === 'review-next-btn'`));
      check(`${sizeName}: a right answer gives one 12 ms tick`, JSON.stringify(await evaluate('window.__buzz')) === '[12]', await evaluate('window.__buzz'));
      check(`${sizeName}: answered from the keyboard, "Next word" shows its focus ring`, await evaluate(`(() => { const b = document.activeElement;
        return b?.id === 'review-next-btn' && b.matches(':focus-visible') && getComputedStyle(b).outlineStyle === 'solid'; })()`));
      await sleep(400);
      const motion = await evaluate(`(() => {
        const path = document.querySelector('.review-option--right .review-key .review-tick path');
        return { tick: Boolean(path), drawn: path ? getComputedStyle(path).strokeDashoffset : null,
          ink: path ? getComputedStyle(path).animationName : null,
          card: getComputedStyle(document.querySelector('.review-card--turn')).animationName,
          answer: getComputedStyle(document.querySelector('.review-feedback')).animationName };
      })()`);
      check(`${sizeName}: a right answer gets an ink tick that draws itself`, motion.tick && motion.ink === 'review-ink' && parseFloat(motion.drawn) === 0, motion);
      check(`${sizeName}: the card turns in and the answer folds down`, motion.card === 'review-turn' && motion.answer === 'review-unfold', motion);
      if (sizeName === 'phone') {
        const nextBox = await evaluate(`(() => { const b = document.querySelector('#review-next-btn'); b.scrollIntoView({ block: 'nearest' }); const r = b.getBoundingClientRect(); return { bottom: r.bottom, bar: document.querySelector('.app-bottomnav').getBoundingClientRect().top }; })()`);
        check('phone: "Next word" can be scrolled clear of the bottom bar', nextBox.bottom <= nextBox.bar, nextBox);
      }
      await key('Enter', 'Enter', '\r');
      await sleep(250);

      // Second card: answer wrong.
      s = await screen();
      const second = s.word;
      const wrong = ((await rightIndex()) + 1) % 4;
      // Answered with a real pointer tap: no focus ring may show anywhere afterwards (only keyboard users get one).
      const at = await evaluate(`(() => { const o = document.querySelectorAll('.review-option')[${wrong}]; o.scrollIntoView({ block: 'center' });
        const r = o.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2; return { x, y, hit: o.contains(document.elementFromPoint(x, y)) }; })()`);
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y });
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: at.x, y: at.y, button: 'left', buttons: 1, clickCount: 1 });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: at.x, y: at.y, button: 'left', buttons: 0, clickCount: 1 });
      await sleep(250);
      const rings = await evaluate(`({ focused: document.activeElement?.id, visible: [...document.querySelectorAll(':focus-visible')].map((e) => e.id || e.className),
        outlined: [...document.querySelectorAll('#review-screen *')].filter((e) => getComputedStyle(e).outlineStyle !== 'none').map((e) => e.id || e.className) })`);
      check(`${sizeName}: after a tap on an answer, focus is on "Next word" but no focus ring shows`,
        at.hit && rings.focused === 'review-next-btn' && rings.visible.length === 0 && rings.outlined.length === 0, { at, rings });
      s = await screen();
      r = await records();
      check(`${sizeName}: a wrong answer shows the right meaning and adds the word to the end of the round`,
        s?.feedback?.startsWith('Not quite.') && s.feedback.includes('end of this round') && s.title === 'Review · 2 of 4', s);
      check(`${sizeName}: the wrong answer is saved`, r[second.toLowerCase()]?.wrong === 1 && r[second.toLowerCase()].box === 1);
      check(`${sizeName}: a wrong answer gives no tick`, JSON.stringify(await evaluate('window.__buzz')) === '[12]', await evaluate('window.__buzz'));
      check(`${sizeName}: the right option is marked`, await evaluate(`Boolean(document.querySelector('.review-option--right')) && Boolean(document.querySelector('.review-option--wrong'))`));
      check(`${sizeName}: a wrong pick gets plain ✓ and ✗ marks, no ink tick`, await evaluate(`!document.querySelector('.review-tick') && document.querySelector('.review-option--right .review-key').textContent === '✓' && document.querySelector('.review-option--wrong .review-key').textContent === '✗'`));

      // R2: the missed word's note, silent to screen readers, and gone after about 1.6 s.
      const plus = await evaluate(`(() => { const n = document.querySelector('.review-plus'); const hid = n?.closest('[aria-hidden="true"]');
        return { text: n?.textContent, hid: Boolean(hid), live: Boolean(n?.closest('[aria-live], [role="status"]')), anim: n && getComputedStyle(n).animationName, inTop: Boolean(n?.closest('.review-top')) }; })()`);
      check(`${sizeName}: a missed word shows "+1 comes back" beside the counter, hidden from screen readers (the feedback says it)`, plus.text === '+1 comes back' && plus.hid && !plus.live && plus.inTop && plus.anim === 'review-plus', plus);
      const noteBox = await evaluate(`(() => { const a = document.querySelector('.review-plus').getBoundingClientRect(), b = document.querySelector('#review-title').getBoundingClientRect(); return { aLeft: a.left, bRight: b.right, off: a.right > innerWidth }; })()`);
      check(`${sizeName}: the note does not cover the counter or leave the screen`, noteBox.aLeft >= noteBox.bRight && !noteBox.off, noteBox);
      if (sizeName === 'phone') {
        // The narrowest phone, with a two-digit counter ("Review · 12 of 20"): the note still clears it.
        await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 740, deviceScaleFactor: 1, mobile: true });
        await sleep(150);
        const narrow = await evaluate(`(() => { const t = document.querySelector('#review-title'), n = document.querySelector('.review-plus');
          if (!n) return { gone: true };
          const c = t.cloneNode(false); c.removeAttribute('id'); c.textContent = 'Review · 12 of 20'; t.after(c); t.style.display = 'none';
          const rg = document.createRange(); rg.selectNodeContents(c); const tr = rg.getBoundingClientRect(), nr = n.getBoundingClientRect();
          c.remove(); t.style.display = ''; return { textRight: tr.right, noteLeft: nr.left, noteRight: nr.right, w: innerWidth }; })()`);
        check(`phone 360: the note clears a two-digit counter and stays on screen`, narrow.gone || (narrow.noteLeft >= narrow.textRight && narrow.noteRight <= narrow.w), narrow);
        await send('Emulation.setDeviceMetricsOverride', { width: size.width, height: size.height, deviceScaleFactor: 1, mobile: size.mobile });
      }
      await sleep(1700);
      check(`${sizeName}: the note is gone after its time`, await evaluate(`!document.querySelector('.review-plus')`));

      // Finish the round with right answers. The count is watched as it changes (N5).
      await evaluate(`window.__counts = []; new MutationObserver(() => { const c = document.querySelector('.review-count'); if (c) window.__counts.push(c.textContent); }).observe(document.body, { subtree: true, childList: true, characterData: true }); true`);
      for (let i = 0; i < 4; i++) {
        await evaluate(`document.querySelector('#review-next-btn')?.click(); true`);
        await sleep(250);
        if (await evaluate(`Boolean(document.querySelector('#review-done'))`)) break;
        const idx = await rightIndex();
        await evaluate(`document.querySelectorAll('.review-option')[${idx}].click(); true`);
        await sleep(200);
      }
      const seal = await evaluate(`(() => { const e = document.querySelector('#review-done .review-seal'); const c = e && getComputedStyle(e);
        const btn = document.querySelector('#review-finish-btn').getBoundingClientRect();
        return { seal: Boolean(e), anim: c?.animationName, dur: c?.animationDuration, inCard: Boolean(e?.closest('#review-done')),
          hidden: document.querySelector('.review-seal-wrap')?.getAttribute('aria-hidden'),
          free: document.elementFromPoint(btn.left + btn.width / 2, btn.top + btn.height / 2)?.id === 'review-finish-btn' }; })()`);
      check(`${sizeName}: the finished round gets a seal that stamps in over 380 ms, and the Done button works at once`, seal.seal && seal.anim === 'review-stamp' && seal.dur === '0.38s' && seal.hidden === 'true' && seal.free, seal);
      if (sizeName === 'phone') {
        // The narrowest phone, with a two-digit result ("You got 12 of 20 right first time."): the seal clears the text.
        await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 740, deviceScaleFactor: 1, mobile: true });
        await sleep(200);
        const sealBox = await evaluate(`(() => { const p = [...document.querySelectorAll('#review-done .review-muted')].find((e) => e.textContent.includes('You got'));
          const q = p.cloneNode(false); q.textContent = 'You got 12 of 20 right first time.'; p.after(q); p.style.display = 'none';
          const rg = document.createRange(); rg.selectNodeContents(q); const rects = [...rg.getClientRects()], s = document.querySelector('.review-seal-wrap').getBoundingClientRect();
          const hit = rects.some((r) => r.width > 0 && r.left < s.right && r.right > s.left && r.top < s.bottom && r.bottom > s.top);
          q.remove(); p.style.display = ''; return { hit, seal: [s.left, s.top, s.right, s.bottom], rects: rects.map((r) => [r.left, r.top, r.right, r.bottom]) }; })()`);
        check('phone 360: the seal does not overlap "You got N of M right first time."', !sealBox.hit, sealBox);
        await send('Emulation.setDeviceMetricsOverride', { width: size.width, height: size.height, deviceScaleFactor: 1, mobile: size.mobile });
      }
      await sleep(1200);
      const counts = await evaluate('window.__counts');
      check(`${sizeName}: the number counts up from 0 to 2 and rests there`, counts[0] === '0' && counts.at(-1) === '2' && counts.every((v, i) => i === 0 || +v >= +counts[i - 1]) && await evaluate(`document.querySelector('.review-count').textContent`) === '2', counts);
      const sealModes = await evaluate(`(() => { const h = document.documentElement, was = h.getAttribute('data-motion'), out = {};
        for (const m of ['calm', 'off']) { h.setAttribute('data-motion', m); const e = document.querySelector('.review-seal'); out[m] = getComputedStyle(e).animationName; }
        if (was === null) h.removeAttribute('data-motion'); else h.setAttribute('data-motion', was); return out; })()`);
      check(`${sizeName}: Calm fades the seal in, Off shows it`, sealModes.calm === 'review-seal-fade' && sealModes.off === 'none', sealModes);
      s = await screen();
      check(`${sizeName}: the round ends with a summary`, s?.text.includes('Round complete') && /2\s+2?\s*of 3/.test(s.text) && s.text.includes(`To practise again: ${second}`), s?.text);
      r = await records();
      check(`${sizeName}: the retry did not change the missed word's schedule`, r[second.toLowerCase()].right === 0 && r[second.toLowerCase()].wrong === 1, r[second.toLowerCase()]);
      check(`${sizeName}: nothing is due any more`, await evaluate(`!document.querySelector('${reviewBtn} .ui-badge')`));

      await evaluate(`document.querySelector('#review-finish-btn').click(); true`);
      await sleep(500);
      check(`${sizeName}: "Back to the book" leaves Review`, !(await screen()) && await visible('.entry-text'));

      await evaluate(`document.querySelector('${reviewBtn}').click(); true`);
      await waitForCard();
      s = await screen();
      check(`${sizeName}: with everything done, Review says when the next one is`, s?.text.includes('All caught up') && s.text.includes('tomorrow (3 words)'), s?.text);
      const links = await evaluate(`(() => { const [a, b] = ['#review-how-btn', '#review-learn-link'].map((id) => document.querySelector(id).getBoundingClientRect()); return { gap: b.left - a.right, sameLine: Math.abs(a.top - b.top) < 4 }; })()`);
      check(`${sizeName}: the two guide links don't run together`, !links.sameLine || links.gap >= 12, links);
      const before = JSON.stringify(await records());
      await evaluate(`document.querySelector('#practice-btn').click(); true`);
      await waitForCard();
      // With reduce motion on, the tick is simply there, fully drawn, and nothing turns.
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
      await evaluate(`document.querySelectorAll('.review-option')[${await rightIndex()}].click(); true`);
      await sleep(60);
      const still = await evaluate(`(() => {
        const path = document.querySelector('.review-tick path');
        return { drawn: path ? getComputedStyle(path).strokeDashoffset : null, card: getComputedStyle(document.querySelector('.review-card--turn')).transform };
      })()`);
      check(`${sizeName}: reduce motion: the tick is already drawn and the card is still`, parseFloat(still.drawn) === 0 && ['none', 'matrix(1, 0, 0, 1, 0, 0)'].includes(still.card), still);
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
      await evaluate(`document.querySelector('#review-next-btn')?.click(); true`);
      await sleep(400);
      await evaluate(`document.querySelector('.review-option').click(); true`);
      await sleep(200);
      check(`${sizeName}: practice rounds leave the schedule alone`, (await screen())?.title.startsWith('Practice') && JSON.stringify(await records()) === before);
      await evaluate(`history.back(); true`);
      await sleep(500);
      check(`${sizeName}: the Back button closes Review`, !(await screen()) && await visible('.entry-text'));

      await evaluate(`document.querySelector(${JSON.stringify(sizeName === 'phone' ? '#nav-saved-btn' : '#open-bookmarks-btn')}).click(); true`);
      await sleep(400);
      check(`${sizeName}: Saved shows Learning on reviewed words`, (await evaluate(`[...document.querySelectorAll('#saved-screen .review-status')].map((t) => t.textContent)`)).join() === 'Learning,Learning,Learning');
      await evaluate(`[...document.querySelectorAll('#saved-screen .saved-open')].find((b) => b.textContent.startsWith('Camel')).click(); true`);
      await sleep(700);
      check(`${sizeName}: the word sheet says when a saved word comes back`, await evaluate(`document.querySelector('#word-review-note')?.textContent === 'In review · comes back tomorrow'`));
      await key('Escape');
      await sleep(300);

      // A word due long ago comes first, and a mastered word is labelled.
      await seed(['Camel', 'Ceremony'], {
        camel: { box: 4, due_at: Date.now() + 10 * DAY, right: 4, wrong: 0 },
        ceremony: { box: 2, due_at: Date.now() - 5 * DAY, right: 2, wrong: 0 },
      });
      await open(`/page/${CAMEL_PAGE}`, size);
      await evaluate(`document.querySelector(${JSON.stringify(sizeName === 'phone' ? '#nav-saved-btn' : '#open-bookmarks-btn')}).click(); true`);
      await sleep(400);
      const tags = await evaluate(`[...document.querySelectorAll('#saved-screen .saved-item')].map((i) => i.querySelector('.saved-hw').textContent + ':' + (i.querySelector('.review-status')?.textContent ?? '-'))`);
      check(`${sizeName}: Mastered and Learning tags`, tags.includes('Camel:Mastered') && tags.includes('Ceremony:Learning'), tags);
      check(`${sizeName}: Saved offers to review the due word`, await evaluate(`document.querySelector('#saved-review-btn')?.textContent.includes('Review 1 word now')`));
      await evaluate(`document.querySelector('#saved-review-btn').click(); true`);
      await waitForCard();
      s = await screen();
      check(`${sizeName}: only the overdue word is in the round`, s?.title === 'Review · 1 of 1', s?.title);
      await evaluate(`document.querySelector('#close-review-btn').click(); true`);
      await sleep(400);

      // Regression: browsers keep history state across a reload; closing Review afterwards must still reach the book.
      await evaluate(`document.querySelector('${reviewBtn}').click(); true`);
      await waitForCard();
      await evaluate(`location.reload(); true`);
      await sleep(600);
      for (let i = 0; i < 40 && !(await evaluate(`Boolean(document.querySelector('#lookup-input') && Object.keys(document.querySelector('#lookup-input')).some((k) => k.startsWith('__reactFiber$')))`)); i++) await sleep(150);
      await evaluate(`document.querySelector('${reviewBtn}').click(); true`);
      await waitForCard();
      await evaluate(`document.querySelector('#close-review-btn').click(); true`);
      await sleep(500);
      check(`${sizeName}: after a reload, closing Review still returns to the book`, !(await screen()) && await visible('.entry-text'));
    }

    // ── "Fill in the blank": Ceremony at box 2, placed in the round where the question kind is fill-blank ──
    for (const [sizeName, size] of [['desktop', { width: 1440, height: 900, mobile: false }], ['phone', { width: 390, height: 844, mobile: true }]]) {
      if (!CEREMONY) { console.log(`${sizeName}: skipped: no exact example for Ceremony in this build (fill in the blank)`); continue; }
      const reviewBtn = sizeName === 'phone' ? '#nav-review-btn' : '#open-review-btn';
      await open(`/page/${CAMEL_PAGE}`, size);
      // questionKind picks kinds[(position + headword length) % kinds.length]; fill-blank is the last kind.
      const hasOpposite = await evaluate(`fetch('/api/quiz?w=ceremony').then((r) => r.json()).then((d) => Boolean(d.cards[0].opposite))`);
      const kinds = hasOpposite ? 5 : 4;
      const fillers = ['Camel', 'Abandon', 'Charity', 'Calm'];
      let position = 0;
      while ((position + 'ceremony'.length) % kinds !== kinds - 1) position++;
      const list = [...fillers.slice(0, position), 'Ceremony'];
      const recs = Object.fromEntries(list.map((h, i) => [h.toLowerCase(), h === 'Ceremony'
        ? { box: 2, due_at: Date.now() - DAY, right: 2, wrong: 0 } : { box: 0, due_at: Date.now() - (20 - i) * DAY, right: 0, wrong: 0 }]));
      await seed(list, recs);
      await open(`/page/${CAMEL_PAGE}`, size);
      await evaluate(`document.querySelector('${reviewBtn}').click(); true`);
      await waitForCard();
      for (let i = 0; i < position; i++) {
        await evaluate(`document.querySelector('.review-option').click(); true`);
        await sleep(150);
        await evaluate(`document.querySelector('#review-next-btn').click(); true`);
        await sleep(250);
      }
      let s = await screen();
      const sentence = () => evaluate(`document.querySelector('#review-sentence')?.textContent`);
      check(`${sizeName}: Ceremony at box 2 gets the "Fill in the blank" prompt`, s?.prompt === 'Fill in the blank', s?.prompt);
      // The gap's text is "______" (hidden from screen readers) followed by a visually hidden "blank".
      const blanked = CEREMONY.en.slice(0, CEREMONY.blank_start) + '______blank' + CEREMONY.en.slice(CEREMONY.blank_start + CEREMONY.blank_len);
      check(`${sizeName}: the sentence shows ______ where the word was`, (await sentence()) === blanked, await sentence());
      check(`${sizeName}: screen readers hear "blank", not underscores`, await evaluate(`(() => { const g = document.querySelector('#review-sentence .review-blank'); return g?.querySelector('[aria-hidden="true"]')?.textContent === '______' && g?.querySelector('.ui-visually-hidden')?.textContent === 'blank'; })()`));
      check(`${sizeName}: four distinct options, all lower case like the gap`, s?.options.length === 4 && new Set(s.options).size === 4 && s.options.includes('ceremony') && s.options.every((o) => o === o.toLowerCase()), s?.options);
      check(`${sizeName}: the Hindi translation is shown before answering, marked lang="hi"`, await evaluate(`document.querySelector('#review-sentence-hi')?.getAttribute('lang') === 'hi' && document.querySelector('#review-sentence-hi').textContent === ${JSON.stringify(CEREMONY.hi)}`));
      if (sizeName === 'phone') check('phone: nothing overflows sideways', await evaluate(`document.documentElement.scrollWidth <= innerWidth`));
      const shot = async (name) => {
        if (!process.env.SHOTS) return;
        const res = await send('Page.captureScreenshot', { format: 'png' });
        fs.mkdirSync('scratch/shots', { recursive: true });
        fs.writeFileSync(`scratch/shots/task5-${sizeName}-${name}.png`, Buffer.from(res.data, 'base64'));
      };
      const axe = () => evaluate(`(() => { if (!window.axe) { const s = document.createElement('script'); s.textContent = ${JSON.stringify(AXE)}; document.head.appendChild(s); } return true; })() &&
        axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] }, exclude: [['nextjs-portal']] })
          .then((r) => r.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(' ')) })))`);
      check(`${sizeName}: the question has no axe violations`, JSON.stringify(await axe()) === '[]', await axe());
      await shot('before');
      const rightAt = (await evaluate(`[...document.querySelectorAll('.review-option')].findIndex((o) => o.textContent.slice(1) === 'ceremony')`)) + 1;
      await key(String(rightAt), `Digit${rightAt}`, String(rightAt));
      await sleep(300);
      s = await screen();
      check(`${sizeName}: key ${rightAt} answers, and the answer is right`, s?.feedback?.startsWith('Right!'), s?.feedback);
      check(`${sizeName}: the full English sentence shows after answering, the Hindi stays`, (await sentence()) === CEREMONY.en, await sentence());
      check(`${sizeName}: the Hindi translation shows, marked lang="hi"`, await evaluate(`document.querySelector('#review-sentence-hi')?.getAttribute('lang') === 'hi' && document.querySelector('#review-sentence-hi').textContent === ${JSON.stringify(CEREMONY.hi)}`));
      check(`${sizeName}: the answered card has no axe violations`, JSON.stringify(await axe()) === '[]', await axe());
      await shot('after');
      await evaluate(`document.querySelector('#close-review-btn').click(); true`);
      await sleep(300);
    }
    await evaluate(`['panna_saved_words', 'panna_review'].forEach((k) => localStorage.removeItem(k)); true`);
  } finally {
    if (socket) { try { socket.send(JSON.stringify({ id: 999999, method: 'Browser.close' })); } catch {} socket.close(); }
    if (edge.pid) spawnSync('taskkill', ['/PID', String(edge.pid), '/T', '/F'], { stdio: 'ignore' });
    await sleep(500);
    try { fs.rmSync(USER_DATA, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 }); } catch {}
  }
  console.log(`Review: ${checks - failures}/${checks} checks passed.`);
  if (failures) process.exitCode = 1;
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
