// A newcomer's first duel in a real browser: the small board, its guide line by line, and the ways in and out of it.
// Usage: npx tsx scripts/test-duel-first-browser.mts   (needs the app running on localhost:3000)
import { RULES_ID } from '../src/duel/engine';
import { dayMonth } from '../src/duel/platform/web/entry';
import { DESKTOP, fixture, istDay, PHONE, run, sleep } from './duel/browser-harness.mjs';
import { finishedFirst, guideLines } from './duel/first-duel';

const TODAY = istDay(), YESTERDAY = istDay(-1);
const FIRST_PATH = '/play/game/first', FIRST_GAME = 'panna_duel_game:first';
const DONE = { panna_duel_guide: { coach: true, tips: [] } };
/** The squares of STAR (its S is given), and where the next five tiles go: SHIP, PEAR and TIDE between them. */
const STAR: [string, number][] = [['T', 7], ['A', 8], ['R', 9]];
const FIVE: [string, number][] = [['H', 11], ['I', 16], ['P', 21], ['E', 22], ['D', 17]];
const LINES = await guideLines();

await run('The first duel', async (t: any) => {
  const { check, waitFor, evaluate, open, go, click, text, exists, setSize, setSchedule, reduceMotion, axe, send } = t;
  const onGame = (path: string) => waitFor(`location.pathname === ${JSON.stringify(path)} && Boolean(document.querySelector('.duel-board [data-cell]'))`, 20000);
  const hero = () => evaluate(`(() => { const b = document.querySelector('#duel-hero-btn'); return b && { label: b.textContent, href: b.getAttribute('href') }; })()`);
  const atHome = () => waitFor(`location.pathname === '/play' && Boolean(document.querySelector('#duel-hero-btn'))`, 20000);
  const stored = (key: string) => evaluate(`JSON.parse(localStorage.getItem(${JSON.stringify(key)}) ?? 'null')`);
  const line = (k: string, ms = 6000) => waitFor(`document.querySelector('#duel-guide')?.dataset.k === ${JSON.stringify(k)}`, ms);
  /** What the guide says now, with its pictures' names, and everything it lights up. */
  const guide = () => evaluate(`(() => { const c = document.querySelector('#duel-guide'); if (!c) return null; const en = c.querySelector('.coach-en'), hi = c.querySelector('.coach-hi');
    return { k: c.dataset.k, en: en.textContent, hi: hi.textContent, lang: hi.lang, pics: [...en.querySelectorAll('img')].map((i) => i.alt), drawn: [...c.querySelectorAll('img')].every((i) => i.complete && i.naturalWidth > 0),
      cells: [...document.querySelectorAll('.duel-cell.hint')].map((x) => Number(x.dataset.cell)), tile: document.querySelector('.duel-tile.next')?.textContent ?? null, submit: Boolean(document.querySelector('.duel-actions .sub.next')) }; })()`);
  const is = (g: any, want: Record<string, unknown>) => Boolean(g) && Object.entries(want).every(([k, v]) => JSON.stringify(g[k]) === JSON.stringify(v));
  const tile = (letter: string) => evaluate(`(() => { const b = [...document.querySelectorAll('.duel-slot .duel-tile')].find((x) => x.textContent === ${JSON.stringify(letter)}); b?.click(); return Boolean(b); })()`);
  const square = (cell: number) => click(`.duel-board [data-cell="${cell}"]`);
  /** A tile onto a square, by tap, once the board takes taps; done when it lies there. */
  const put = async ([letter, cell]: [string, number]) => {
    await waitFor(`!document.querySelector('.duel-game.busy')`);
    await tile(letter);
    await square(cell);
    return waitFor(`document.querySelector('.duel-board [data-cell="${cell}"] .duel-tile.pend')?.textContent === ${JSON.stringify(letter)}`, 4000);
  };
  const scores = () => evaluate(`[...document.querySelectorAll('.duel-score [data-score]')].map((s) => Number(s.querySelector('b')?.textContent ?? s.textContent.match(/\\d+/)?.[0]))`);
  const box = (sel: string) => evaluate(`(() => { const r = document.querySelector(${JSON.stringify(sel)})?.getBoundingClientRect(); return r && [r.left, r.top, r.width, r.height].map((x) => Math.round(x * 10) / 10); })()`);
  /** Plays the first turn and waits for Professor Quill's answer. */
  const firstTurn = async () => {
    for (const m of STAR) await put(m);
    await click('[data-act="submit"]');
    return line('your-turn', 20000);
  };

  setSchedule(fixture([YESTERDAY, TODAY]));
  await setSize(PHONE);
  await reduceMotion(true);

  // ── The home, for someone new ──
  await open('/play');
  await atHome();
  check('home: someone new is offered the first duel', is(await hero(), { label: 'Play your first duel', href: FIRST_PATH }), await hero());
  const card = await text('#duel-hero');
  check('home: it says what it is, in both languages', card.includes('A two-minute word duel') && card.includes('Take turns with Professor Quill to fill a small crossword.')
    && await evaluate(`/[\\u0900-\\u097F]/.test(document.querySelector('#duel-hero .hi[lang="hi"]')?.textContent ?? '')`), card);
  check('home: the picture is the small board', await waitFor(`document.querySelectorAll('#duel-hero .mini i').length === 25`), await evaluate(`document.querySelectorAll('#duel-hero .mini i').length`));
  await click('#duel-hero-btn');
  check('home: the button opens it', await onGame(FIRST_PATH) && await line('tile'), await evaluate('location.href'));
  check('the screen names it', (await text('.duel-top h1')).startsWith('Your first duel') && (await evaluate('document.title')) === 'Your first duel · Panna Duel', await evaluate('document.title'));
  await click('.duel-top a');
  check('home: only looked at, it is still "Play"', await atHome() && is(await hero(), { label: 'Play your first duel' }), await hero());
  await click('#duel-skip-first');
  check('home: "I know the game" opens today’s duel', await onGame(`/play/game/${TODAY}`), await evaluate('location.href'));
  await click('.duel-top a');
  check('home: …and the first duel isn’t offered again', await atHome() && is(await hero(), { href: `/play/game/${TODAY}` }) && !(await exists('#duel-skip-first')), await hero());

  // ── A link to a day's duel ──
  await open(`/play/game/${YESTERDAY}?utm_source=wa`);
  check('link: someone new is led to the first duel, and the link’s tag stays', await onGame(FIRST_PATH) && (await evaluate('location.search')) === '?utm_source=wa', await evaluate('location.href'));
  await click('#duel-guide-skip');
  check('link: Skip goes on to the day the link was for', await onGame(`/play/game/${YESTERDAY}`) && (await evaluate('location.search')) === '?utm_source=wa', await evaluate('location.href'));
  check('link: …and that is remembered', (await stored('panna_duel_guide'))?.coach === true);
  await click('.duel-top a');
  check('link: Back from there is the home, not the first duel', await atHome(), await evaluate('location.href'));
  const underWay = { puzzleId: 'p0000', puzzleVersion: 1, rules: RULES_ID, seed: 7, log: [{ t: 'pass' }], startedAt: '', score: { you: 0, quill: 4 }, over: false };
  for (const [who, store] of [
    ['someone who finished or skipped it', DONE],
    ['someone with a finished daily', { panna_duel_results: [{ date: YESTERDAY, puzzle: 'p0000.v1', you: 3, quill: 40, at: 'x' }] }],
    ['someone in the middle of that day’s duel', { [`panna_duel_game:${TODAY}`]: underWay }],
    ['someone who closed the page as the first duel ended', { [FIRST_GAME]: finishedFirst('win') }],
  ] as const) {
    await open(`/play/game/${TODAY}`, store);
    check(`link: ${who} gets the day itself`, await onGame(`/play/game/${TODAY}`) && !(await exists('#duel-guide')), await evaluate('location.href'));
  }
  await open(`/play/game/${TODAY}?guide=1`, { ...DONE, [FIRST_GAME]: finishedFirst('win') });
  check('an old link to the guide deals the first duel afresh', await onGame(FIRST_PATH) && await line('tile') && (await evaluate('location.search')) === '' && (await stored(FIRST_GAME)).log.length === 0, await evaluate('location.href'));

  await open(FIRST_PATH, { [FIRST_GAME]: finishedFirst('win') });
  await evaluate(`history.replaceState({ duelMoves: 0, asked: ${JSON.stringify(YESTERDAY)} }, ''); location.reload(); true`);
  check('link: a win in the first duel leads on to the link’s day', await waitFor(`document.querySelector('.end-foot .pri')?.textContent.startsWith(${JSON.stringify(`Play ${dayMonth(YESTERDAY)}`)})`, 20000), await text('.end-foot'));
  await click('[data-end="next"]');
  check('link: …which opens', await onGame(`/play/game/${YESTERDAY}`), await evaluate('location.href'));

  // ── A browser that keeps nothing: cookies blocked, or a full phone ──
  const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: `Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); };` });
  await open(`/play/game/${YESTERDAY}`);
  await onGame(FIRST_PATH);
  await click('#duel-guide-skip');
  check('nothing kept: Skip still goes on to the link’s day', await onGame(`/play/game/${YESTERDAY}`), await evaluate('location.href'));
  await open('/play');
  await atHome();
  await click('#duel-skip-first');
  check('nothing kept: so does "I know the game"', await onGame(`/play/game/${TODAY}`), await evaluate('location.href'));
  await send('Page.removeScriptToEvaluateOnNewDocument', { identifier });

  // ── No puzzle for today: every way out of the first duel opens the latest day ──
  setSchedule(fixture([istDay(-2), YESTERDAY]));
  await open('/play');
  await atHome();
  check('no puzzle today: "I know the game" names the day it opens', (await text('#duel-skip-first')) === `I know the game: play ${dayMonth(YESTERDAY)}`, await text('#duel-skip-first'));
  await click('#duel-skip-first');
  check('no puzzle today: …and opens it', await onGame(`/play/game/${YESTERDAY}`), await evaluate('location.href'));
  await open(FIRST_PATH);
  await line('tile');
  await waitFor(`performance.getEntriesByType('resource').some((e) => e.name.endsWith('/duel/schedule.json') && e.responseEnd > 0)`, 10000);
  await sleep(100);
  await click('#duel-guide-skip');
  check('no puzzle today: Skip opens the same one', await onGame(`/play/game/${YESTERDAY}`), await evaluate('location.href'));
  await open(FIRST_PATH, { [FIRST_GAME]: finishedFirst('win') });
  check('no puzzle today: so does a win', await waitFor(`document.querySelector('.end-foot .pri')?.textContent.startsWith(${JSON.stringify(`Play ${dayMonth(YESTERDAY)}`)})`, 20000), await text('.end-foot'));
  setSchedule(fixture([YESTERDAY, TODAY]));

  // ── A weak connection: Skip answers the tap, whether or not the schedule has come ──
  const slow = await send('Page.addScriptToEvaluateOnNewDocument', { source: `const load = window.fetch; window.fetch = (...a) => (String(a[0]).endsWith('/duel/schedule.json') ? new Promise(() => {}) : load(...a));` });
  await open(FIRST_PATH);
  await line('tile');
  await click('#duel-guide-skip');
  check('weak connection: Skip moves on at once', await waitFor(`location.pathname === '/play/game/${TODAY}'`, 1000), await evaluate('location.href'));
  await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: slow.identifier });

  // ── The guide, line by line ──
  await open(FIRST_PATH);
  await line('tile');
  await sleep(300);
  const board = await box('.duel-board');
  let g = await guide();
  check('guide: the first tile', is(g, { en: 'The clue  says STAR. Drag T to the glowing square.', pics: ['⭐'], drawn: true, lang: 'hi', cells: [7], tile: 'T', submit: false }) && /[ऀ-ॿ]/.test(g.hi), g);
  check('guide: nothing of the daily gets in the way', !(await exists('.coach-tip')) && !(await exists('.duel-actions .n')));
  await tile('I');
  check('guide: another tile picked up', await line('other-tile') && is(g = await guide(), { en: 'That’s I. Pick up T instead.', cells: [7], tile: 'T' }), g);
  await tile('T');
  check('guide: the right one picked up', await line('tap') && is(g = await guide(), { en: 'Now tap the glowing square.', cells: [7] }), g);
  await square(7);
  check('guide: the next letter', await line('next') && is(g = await guide(), { en: 'Good! Now A.', cells: [8], tile: 'A' }), g);
  await put(['R', 8]);
  check('guide: a tile on the wrong square', await line('wrong-square') && is(g = await guide(), { en: 'That square needs A. Tap the R to take it back.', cells: [], tile: null }), g);
  await square(8);
  check('guide: …taken back', await line('next'), await guide());
  await put(['A', 8]);
  check('guide: the last letter', await line('last') && is(g = await guide(), { en: 'Now R, to finish STAR.', cells: [9], tile: 'R' }), g);
  await put(['R', 9]);
  check('guide: Submit', await line('submit') && is(g = await guide(), { en: 'That’s STAR. Press Submit to score it.', cells: [], tile: null, submit: true }), g);
  await axe('guide at Submit, Day');
  await axe('guide at Submit, Evening');
  await click('[data-act="submit"]');
  check('guide: what it scored', await line('scored') && is(g = await guide(), { en: '3 right letters +3 · STAR finished +4 · Now Professor Quill plays', submit: false }), g);
  check('guide: …without repeating what a screen reader is told of the turn', await evaluate(`Boolean(document.querySelector('#duel-guide [role="status"] > [aria-hidden="true"] .coach-en'))`));
  check('guide: your turn again, with two words in reach', await line('your-turn', 20000) && is(g = await guide(), { en: 'Blue letters are his. Your turn! Your tiles can finish  and .', pics: ['🍐', '🚢'], cells: [], tile: null }), g);
  check('the turn scored 7 against his 2', JSON.stringify(await scores()) === '[7,2]', await scores());
  check('the board hasn’t moved', JSON.stringify(await box('.duel-board')) === JSON.stringify(board), [board, await box('.duel-board')]);

  await go(FIRST_PATH);
  check('a reload picks up where it was', await line('your-turn', 20000) && JSON.stringify(await scores()) === '[7,2]', await guide());
  await go('/play');
  await atHome();
  check('home: a first duel under way says Continue, and the score', is(await hero(), { label: 'Continue your first duel', href: FIRST_PATH }) && (await text('#duel-hero')).includes('You lead 7 to 2'), await text('#duel-hero'));
  await click('#duel-hero-btn');
  await line('your-turn', 20000);

  const help = await stored('panna_duel_help');
  await click('[data-act="hint"]');
  check('Hint is free, and the guide speaks of the glow', await line('hint') && (g = await guide()).cells.length >= 5, g);
  await click('[data-act="word"]');
  await waitFor(`Boolean(document.querySelector('.duel-board.wordmode'))`);
  await click('.duel-clue.cand');
  check('Word is free: its sheet names no price', await waitFor(`document.querySelector('[data-ok]')?.textContent === 'Reveal'`, 3000), await text('.duel-sheet'));
  await click('[data-ok]');
  check('…and shows the word', await waitFor(`!document.querySelector('.duel-sheet') && [...document.querySelectorAll('.duel-board [data-cell]')].some((c) => /faint/.test(c.getAttribute('aria-label')))`, 5000));
  check('neither is taken from what is saved for the daily', JSON.stringify(await stored('panna_duel_help')) === JSON.stringify(help), await stored('panna_duel_help'));

  for (const m of FIVE) await put(m);
  check('guide: all five placed', await line('all-five') && is(g = await guide(), { submit: true }), g);
  await click('[data-act="submit"]');
  check('guide: what they scored', await line('scored') && (g = await guide()).en.includes('5 right letters +5') && g.en.includes('all five +5'), g);
  check('it ends in a win', await waitFor(`document.querySelector('#duel-end-title')?.textContent === 'You win!'`, 30000));
  check('…29 to 21', (await evaluate(`document.querySelector('.end-score').getAttribute('aria-label')`)) === 'You 29, Professor Quill 21', await text('.end-score'));
  check('a win leads on to today’s duel', (await text('.end-foot .pri')).startsWith('Play today’s duel') && !(await exists('.end-stats')) && !(await exists('[data-end="share"]')), await text('.end-foot'));
  check('it wins no star and sends nothing', (await stored('panna_duel_results')) === null && !(await stored('panna_duel_outbox'))?.length, [await stored('panna_duel_results'), await stored('panna_duel_outbox')]);
  check('it is behind them now', (await stored('panna_duel_guide'))?.coach === true);
  await axe('its end screen, Day');
  await click('[data-end="next"]');
  check('…which opens', await onGame(`/play/game/${TODAY}`), await evaluate('location.href'));
  check('there, one tip about its clues', await waitFor(`document.querySelector('.coach-tip')?.dataset.tip === 'clues'`, 5000), await text('.coach-tip'));
  await axe('the daily with its tip, Day');
  await click('.coach-tip button');
  await go(`/play/game/${TODAY}`);
  await onGame(`/play/game/${TODAY}`);
  check('…and only once', !(await exists('.coach-tip')));

  // ── Off the path ──
  await open(FIRST_PATH);
  await line('tile');
  await put(['T', 7]);
  await put(['H', 16]);
  await click('[data-act="submit"]');
  check('guide: a wrong tile’s cost', await line('scored') && (g = await guide()).en.includes('1 right letter +1') && g.en.includes('1 wrong −1'), g);
  check('guide: …and what to do about it', await line('wrong', 20000) && is(g = await guide(), { en: 'A wrong tile costs 1 point and comes back. Hint shows where your tiles go.' }), g);
  await open(FIRST_PATH);
  await line('tile');
  await click('[data-act="submit"]');
  check('guide: after a pass', await line('stuck', 20000) && is(g = await guide(), { en: 'Every tile you hold fits somewhere. Hint shows where.' }), g);

  // ── Lost, and played again ──
  await open(FIRST_PATH, { [FIRST_GAME]: finishedFirst('loss') });
  check('a loss offers another go first', await waitFor(`document.querySelector('.end-foot .pri')?.textContent.startsWith('Play again')`, 20000) && (await text('.end-foot2')).includes('Today’s duel'), await text('.end-foot'));
  await click('.end-foot .pri');
  check('…the same board with fresh tiles, and no guide this time', await waitFor(`!document.querySelector('.duel-end') && document.querySelectorAll('.duel-slot .duel-tile').length === 5`) && !(await exists('#duel-guide')) && (await stored(FIRST_GAME)).log.length === 0);
  const mine = { ...DONE, [`panna_duel_game:${TODAY}`]: underWay, [FIRST_GAME]: finishedFirst('win') };
  for (const [where, page, link] of [['How to play', '/play/how', '#how-guide'], ['Settings', '/play/settings', '#set-first']]) {
    await open(page, mine);
    await waitFor(`Boolean(document.querySelector('${link}'))`, 20000);
    await click(link);
    check(`${where} deals it afresh, with its guide`, await onGame(FIRST_PATH) && await line('tile') && (await stored(FIRST_GAME)).log.length === 0, await evaluate('location.href'));
    check(`${where}: today’s game is left alone`, JSON.stringify(await stored(`panna_duel_game:${TODAY}`)) === JSON.stringify(underWay));
  }
  await click('#duel-guide-skip');
  check('Skip then goes to today', await onGame(`/play/game/${TODAY}`), await evaluate('location.href'));

  // ── The first move, shown, and made with a finger ──
  await reduceMotion(false);
  await open(FIRST_PATH);
  await line('tile');
  check('hand: a tile shows the way', await waitFor(`Boolean(document.querySelector('.duel-guidehand'))`, 3000) && await evaluate(`(() => { const h = document.querySelector('.duel-guidehand'); return h.getAttribute('aria-hidden') === 'true' && getComputedStyle(h).pointerEvents === 'none'; })()`));
  /** How near the hand comes to the tile and to its square, over one glide and a half. */
  const glide = () => evaluate(`new Promise((done) => {
    const mid = (e) => { const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const from = mid(document.querySelector('.duel-tile.next')), to = mid(document.querySelector('.duel-board [data-cell="7"]')), t0 = performance.now(), near = { from: 999, to: 999 };
    const frame = () => { const h = document.querySelector('.duel-guidehand'); if (h && Number(getComputedStyle(h).opacity) > 0.3) { near.from = Math.min(near.from, far(mid(h), from)); near.to = Math.min(near.to, far(mid(h), to)); }
      if (performance.now() - t0 < 4500) requestAnimationFrame(frame); else done(near); };
    frame(); })`);
  let near = await glide();
  check('hand: …from the tile to its square', near.from < 12 && near.to < 4, near);
  await setSize({ ...PHONE, height: PHONE.height - 120 });
  await sleep(300);
  near = await glide();
  check('hand: …still, once the window is shorter (a phone’s address bar)', near.from < 12 && near.to < 4, near);
  const [from, to] = [await box('.duel-tile.next'), await box('.duel-board [data-cell="7"]')].map(([x, y, w, h]: number[]) => ({ x: x + w / 2, y: y + h / 2 }));
  // On touch the tile rides 30 px above the finger.
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
  for (let i = 1; i <= 16; i++) {
    await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + (to.x - from.x) * i / 16, y: from.y + (to.y + 30 - from.y) * i / 16 }] });
    await sleep(16);
  }
  check('hand: it stops as soon as a tile is touched', !(await exists('.duel-guidehand')));
  await sleep(100); // the square under the finger is worked out once a frame
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  check('a tile dragged with a finger: the guide moves on', await line('next'), await guide());
  await setSize(PHONE);
  await reduceMotion(true);
  await open(FIRST_PATH);
  await line('tile');
  await sleep(300);
  check('hand: not with reduced motion', !(await exists('.duel-guidehand')));

  // ── Every size: the card, and every line it can say ──
  for (const [name, size] of [['320 wide', { width: 320, height: 568, mobile: true }], ['360 wide', { width: 360, height: 640, mobile: true }], ['phone', PHONE], ['desktop', DESKTOP]] as const) {
    await setSize(size);
    await open(FIRST_PATH);
    await line('tile');
    await sleep(400);
    const before = await box('.duel-board');
    const fit = await evaluate(`(() => {
      const card = document.querySelector('#duel-guide'), copy = card.cloneNode(true), en = copy.querySelector('.coach-en'), hi = copy.querySelector('.coach-hi');
      copy.id = 'measure'; copy.style.cssText = 'position: fixed; margin: 0; width: ' + card.offsetWidth + 'px'; card.parentElement.appendChild(copy);
      const drawn = (s) => s.replace(/\\p{Extended_Pictographic}/gu, (x) => '<img src="/duel/pics/' + x.codePointAt(0).toString(16) + '.svg" alt="">');
      const tall = ${JSON.stringify(LINES.map(l => [l.en, l.hi]))}.map(([a, b]) => { en.innerHTML = drawn(a); hi.innerHTML = drawn(b); return [Math.ceil(en.parentElement.getBoundingClientRect().height), a]; }).sort((a, b) => b[0] - a[0]);
      copy.remove();
      const r = (s) => document.querySelector(s).getBoundingClientRect(), c = r('#duel-guide');
      return { room: card.clientHeight, tallest: tall[0], lines: tall.length, clear: ['.duel-score', '.duel-board', '.duel-rackbar', '.duel-actions'].filter((s) => { const o = r(s); return c.left < o.right && o.left < c.right && c.top < o.bottom && o.top < c.bottom; }),
        wide: document.documentElement.scrollWidth <= innerWidth + 1, skip: r('#duel-guide-skip').height };
    })()`);
    check(`${name}: all ${LINES.length} lines fit the card`, fit.lines === LINES.length && fit.tallest[0] <= fit.room - 6, fit);
    check(`${name}: the card covers nothing, and Skip is easy to press`, fit.clear.length === 0 && fit.wide && fit.skip >= 44, fit);
    await firstTurn();
    check(`${name}: the board stays put`, JSON.stringify(await box('.duel-board')) === JSON.stringify(before), [before, await box('.duel-board')]);
    await open(`/play/game/${TODAY}`, DONE);
    await waitFor(`Boolean(document.querySelector('.coach-tip')) && Boolean(document.querySelector('.duel-board [data-cell]'))`, 20000);
    await sleep(400);
    const under = await evaluate(`(() => { const t = document.querySelector('.coach-tip').getBoundingClientRect(); return ['.duel-board', '.duel-rackbar', '.duel-actions', '.duel-cluelist'].filter((s) => { const o = document.querySelector(s)?.getBoundingClientRect(); return o && t.left < o.right && o.left < t.right && t.top < o.bottom && o.top < t.bottom; }); })()`);
    check(`${name}: the first daily’s tip covers nothing the game is played with`, under.length === 0, [under, await box('.coach-tip'), await box('.duel-board')]);
  }

  // ── Typed, on the desktop ──
  await open(FIRST_PATH);
  check('desktop: STAR is picked for typing', await waitFor(`Boolean(document.querySelector('.duel-cluelist [data-clue="a:1:1"].cur'))`, 20000));
  const key = async (k: string, code: string, vk: number, typed?: string) => {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, text: typed, windowsVirtualKeyCode: vk });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code });
  };
  for (const [i, [l, cell]] of STAR.entries()) {
    await key(l.toLowerCase(), `Key${l}`, l.charCodeAt(0), l.toLowerCase());
    if (!await waitFor(`Boolean(document.querySelector('.duel-board [data-cell="${cell}"] .duel-tile.pend'))`, 3000)) check(`typing: letter ${i + 1}`, false, await guide());
  }
  check('desktop: the letters can simply be typed', await line('submit'), await guide());
  await key('Enter', 'Enter', 13, '\r');
  check('desktop: and Enter submits', await line('scored'), await guide());
});
