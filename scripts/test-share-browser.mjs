// Share a word: the word card's Share button, the link it shares or copies, and opening a shared (tagged) link.
// The Duel's "Share your score" is checked in test-duel-end-browser.mts; the link builders and the utm read-back in
// test-analytics.ts; the word_shared event and the tags reaching PostHog in test-analytics-browser.mjs.
// Usage: node scripts/test-share-browser.mjs   (needs the app running on localhost:3000, or PANNA_BASE)
import Database from 'better-sqlite3';
import { DESKTOP, PHONE, run } from './duel/browser-harness.mjs';

const CAMEL = new Database('data/dictionary.db', { readonly: true })
  .prepare("SELECT headword, meaning_hi FROM entries WHERE normalized = 'camel'").get();
const TAGS = '?utm_source=share&utm_medium=reader&utm_campaign=word';
// The link names the canonical headword ("Camel"), the address the word page itself shows.
const LINK = `/word/${encodeURIComponent(CAMEL.headword)}${TAGS}`;
const READER = { panna_tours: { welcomeDone: true, tipsOff: true } };

// Stand-ins for the clipboard and the share sheet, recording what they were given. __shareMode 'cancel' closes the
// sheet (AbortError), 'fail' refuses it for another reason.
const STUBS = `(() => { window.__copied = null; window.__shared = null; window.__shareMode = 'ok';
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { window.__copied = t; } } });
  Object.defineProperty(navigator, 'share', { configurable: true, value: async (d) => {
    if (window.__shareMode === 'cancel') throw new DOMException('Share canceled', 'AbortError');
    if (window.__shareMode === 'fail') throw new DOMException('Not allowed', 'NotAllowedError');
    window.__shared = d; } });
  Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
  return true; })()`;

await run('Share a word', async (t) => {
  const { check, waitFor, evaluate, open, click, text, setSize, send, axe } = t;
  const cardOpen = () => waitFor(`document.querySelector('#word-sheet-title')?.textContent === ${JSON.stringify(CAMEL.headword)}
    && Boolean(document.querySelector('#share-word-btn')) && Object.keys(document.querySelector('#share-word-btn')).some((k) => k.startsWith('__reactProps$'))`, 20000);
  const touch = (on) => send('Emulation.setTouchEmulationEnabled', { enabled: on, maxTouchPoints: on ? 5 : 1 });

  // ── Opening a shared link ──
  await setSize(DESKTOP);
  await open(`/word/camel${TAGS}`, READER);
  check('a tagged /word/ link opens the word card', await cardOpen(), await text('#word-sheet-title'));
  check('…the tags are no share-sheet launch: no share note', !(await evaluate(`Boolean(document.querySelector('#share-note'))`)));
  await open(`/word/camel${TAGS}`, {});
  check('a first-time reader arriving on a word link sees the word card', await cardOpen());
  check('…and the first-visit swap to the book stays off (it is for the front page only)', !(await evaluate(`document.documentElement.hasAttribute('data-first-visit')`)));
  // A newcomer's first look (test-first-visit-browser.mjs has the rest of it): the shared word is where they start.
  const firstLook = () => evaluate(`({ lit: document.documentElement.hasAttribute('data-first-look'), note: document.querySelector('#word-first-note').getClientRects().length > 0, label: Boolean(document.querySelector('#word-first-label')), utm: location.search })`);
  const newcomer = await firstLook();
  check('…the search box is lit above the page, and the card says where to type another word', newcomer.lit && newcomer.note, newcomer);
  check('…but doesn\'t call the shared word today\'s', !newcomer.label, newcomer);
  await open(`/word/camel?utm_source=share`, READER);
  check('/word/camel?utm_source=share opens the word too', await cardOpen());
  const reader = await firstLook();
  check('…and for someone who has used Panna before, the card is as it was: no note, no lit box', !reader.lit && !reader.note && !reader.label, reader);

  // ── The button ──
  const btn = await evaluate(`(() => { const b = document.querySelector('#share-word-btn'); const r = b.getBoundingClientRect();
    return { tag: b.tagName, type: b.type, name: b.getAttribute('aria-label'), text: b.textContent.trim(), h: r.height, w: r.width,
      row: b.parentElement === document.querySelector('#save-word-btn').parentElement }; })()`);
  check('Share is a real button beside Save word', btn.tag === 'BUTTON' && btn.type === 'button' && btn.row, btn);
  check('…named "Share “camel”" (it starts with its visible label)', btn.name === `Share “${CAMEL.headword}”` && btn.text === 'Share', btn);
  check('…at least 44 px tall and wide', btn.h >= 44 && btn.w >= 44, btn);
  // Focus as from the keyboard (a key pressed first), as Tab would bring it.
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16 });
  await evaluate(`document.querySelector('#share-word-btn').focus(); true`);
  check('…with a visible focus ring', await evaluate(`(() => { const s = getComputedStyle(document.querySelector('#share-word-btn')); return document.activeElement.id === 'share-word-btn' && s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2; })()`),
    await evaluate(`getComputedStyle(document.querySelector('#share-word-btn')).outline`));
  check('the notice is a status region, empty before a share', await evaluate(`(() => { const n = document.querySelector('#word-share-note'); return n?.getAttribute('role') === 'status' && n.textContent === ''; })()`));

  // ── A computer: the tagged link is copied ──
  await evaluate(STUBS);
  await click('#share-word-btn');
  const expected = await evaluate(`location.origin + '/word/' + encodeURIComponent(${JSON.stringify(CAMEL.headword)}) + ${JSON.stringify(TAGS)}`);
  check('desktop: the tagged word link is copied', await waitFor(`window.__copied === ${JSON.stringify(expected)}`, 3000), await evaluate('window.__copied'));
  check('desktop: no share sheet on a computer', (await evaluate('window.__shared')) === null);
  check('desktop: "Link copied" is said in the status region', await waitFor(`document.querySelector('#word-share-note').textContent === 'Link copied'`, 2000));
  await axe('word card after a copy, Day');
  check('the notice clears after a few seconds', await waitFor(`document.querySelector('#word-share-note').textContent === ''`, 6000));

  // ── A phone: the share sheet ──
  await setSize(PHONE);
  await touch(true);
  await open(`/word/camel`, READER);
  await cardOpen();
  check('phone: the page sees a coarse pointer', await evaluate(`matchMedia('(pointer: coarse)').matches`));
  await evaluate(STUBS);
  await click('#share-word-btn');
  check('phone: the share sheet gets the tagged link', await waitFor(`window.__shared?.url === location.origin + '${LINK}'`, 3000), await evaluate('window.__shared'));
  const shared = await evaluate('window.__shared');
  check('phone: …with "<word> — <Hindi>" as its text', shared?.text === `${CAMEL.headword} — ${CAMEL.meaning_hi}`, shared);
  check('phone: …and a title', shared?.title === `${CAMEL.headword} · Panna`, shared);
  check('phone: nothing copied and no notice (the sheet speaks for itself)', (await evaluate('window.__copied')) === null && (await text('#word-share-note')) === '');
  await evaluate(`window.__shared = null; window.__shareMode = 'cancel'; true`);
  await click('#share-word-btn');
  await new Promise((r) => setTimeout(r, 600));
  check('phone: a closed sheet copies nothing and says nothing', (await evaluate('window.__copied')) === null && (await text('#word-share-note')) === '');
  await evaluate(`window.__shareMode = 'fail'; true`);
  await click('#share-word-btn');
  check('phone: a refused sheet falls back to copying the link', await waitFor(`window.__copied === location.origin + '${LINK}' && document.querySelector('#word-share-note').textContent === 'Link copied'`, 3000));
  await touch(false);

  // ── A 360 px phone: Save and Share on one row, inside the card ──
  await setSize({ width: 360, height: 740, mobile: true });
  await open(`/word/camel`, READER);
  await cardOpen();
  const row = await evaluate(`(() => { const s = document.querySelector('#save-word-btn').getBoundingClientRect(), b = document.querySelector('#share-word-btn').getBoundingClientRect(),
    r = document.querySelector('#share-word-btn').parentElement.getBoundingClientRect();
    return { sameRow: s.top === b.top, inside: b.right <= r.right + 0.5 && r.right <= innerWidth, noScroll: document.documentElement.scrollWidth <= innerWidth, h: b.height }; })()`);
  check('360 px: Save and Share share one row, inside the card, no sideways scroll', row.sameRow && row.inside && row.noScroll && row.h >= 44, row);

  // ── The clipboard refused too (a denied permission, no old-style copy): the reader is told ──
  await evaluate(`(() => { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new DOMException('Denied', 'NotAllowedError'); } } });
    document.execCommand = () => false; return true; })()`);
  await click('#share-word-btn');
  check('a refused clipboard says the link couldn’t be copied', await waitFor(`document.querySelector('#word-share-note').textContent === 'Couldn’t share or copy the link'`, 3000),
    await text('#word-share-note'));
});
