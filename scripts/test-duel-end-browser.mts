// The end screens in a real browser: the last move of a real game, then what the screen shows and does.
// Usage: npx tsx scripts/test-duel-end-browser.mts   (needs the app running on localhost:3000)
import { readFileSync } from 'node:fs';
import { apply, botTurn, emptyCells, newGame, RULES_ID, type Action, type GameState, type Puzzle } from '../src/duel/engine';
import { fixture, istDay, PHONE, run } from './duel/browser-harness.mjs';

const P0 = JSON.parse(readFileSync('data/duel/puzzles/p0000.json', 'utf8')) as Puzzle;
const PRACTICE = JSON.parse(readFileSync('data/duel/puzzles/p0001.json', 'utf8')) as Puzzle;
const TODAY = istDay(), YESTERDAY = istDay(-1), TWO_AGO = istDay(-2);

function placements(p: Puzzle, s: GameState) {
  const used = new Set<number>(), place: { cell: number; rackSlot: number }[] = [];
  s.racks.you.forEach((l, rackSlot) => {
    if (l === null) return;
    const cell = emptyCells(p, s).find(c => p.solution[c] === l && !used.has(c));
    if (cell !== undefined) { used.add(cell); place.push({ cell, rackSlot }); }
  });
  return place;
}
const after = (p: Puzzle, s: GameState, a: Action) => {
  let n = apply(p, s, a).state;
  while (!n.over && n.turn === 'quill') n = botTurn(p, n).state;
  return n;
};

/** A real game up to just before its last move: `mode` plays every right tile, or passes throughout. */
function almost(p: Puzzle, mode: 'win' | 'loss', wanted: (s: GameState) => boolean) {
  for (let seed = 1; seed < 400; seed++) {
    let s = newGame(p, seed);
    for (let i = 0; i < 200; i++) {
      // Quill can't fill what's held in your rack, so a losing game plays its last tiles once he has run out.
      const place = mode === 'win' || s.racks.quill.every(l => l === null) ? placements(p, s) : [];
      const a: Action = place.length ? { t: 'submit', place } : { t: 'pass' };
      const n = after(p, s, a);
      if (n.over) {
        if (!wanted(n)) break;
        return { seed, save: { puzzleId: p.id, puzzleVersion: p.version, rules: RULES_ID, seed, log: s.log, startedAt: '2026-01-01T00:00:00Z', score: s.scores, over: false }, last: a, final: n };
      }
      s = n;
    }
  }
  throw new Error(`no ${mode} game found`);
}

const WIN = almost(P0, 'win', s => s.scores.you > s.scores.quill);
const LOSS = almost(P0, 'loss', s => s.scores.you < s.scores.quill);
const PRACTICE_LOSS = almost(PRACTICE, 'loss', s => s.scores.you < s.scores.quill);
const finished = (g: typeof WIN) => ({ ...g.save, log: g.final.log, score: g.final.scores, over: true });

await run("Duel end screens", async (t: any) => {
  const { check, waitFor, evaluate, open, click, text, exists, setSize, setSchedule, reduceMotion, axe, send } = t;
  const gameKey = (d: string) => `panna_duel_game:${d}`;
  const url = (d: string, g: typeof WIN) => `/play/game/${d}?seed=${g.seed}`;
  const atEnd = () => waitFor(`Boolean(document.querySelector('.duel-end'))`, 30000);
  /** Plays the saved game's last move through the page and waits for the end screen. */
  const lastMove = async (g: typeof WIN) => {
    await waitFor(`Boolean(window.__duel && document.querySelector('.duel-board [data-cell]'))`, 20000);
    if (g.last.t === 'submit') {
      for (const pl of g.last.place) {
        await evaluate(`document.querySelector('[data-rack="${pl.rackSlot}"] .duel-tile').click(); true`);
        await waitFor(`window.__duel.snapshot().lifted === ${pl.rackSlot}`, 2000);
        await evaluate(`document.querySelector('.duel-board [data-cell="${pl.cell}"]').click(); true`);
        await waitFor(`window.__duel.snapshot().pending.some((x) => x.cell === ${pl.cell})`, 3000);
      }
      await click('[data-act="submit"]');
    } else await click('[data-act="submit"]');
    return atEnd();
  };

  setSchedule(fixture([TWO_AGO, YESTERDAY, TODAY]));
  await setSize(PHONE);
  await reduceMotion(true);

  // A win, live.
  await open(url(TODAY, WIN), { [gameKey(TODAY)]: WIN.save });
  check('win: the end screen comes after the last move', await lastMove(WIN));
  check('win: the title', (await text('#duel-end-title')) === 'You win!');
  check('win: the line', (await text('.end-hero p')).includes('Professor Quill tips his hat.'));
  check('win: the score', (await text('.end-score')).replace(/\s+/g, ' ').includes(`${WIN.final.scores.you} to ${WIN.final.scores.quill}`), await text('.end-score'));
  check('win: the day is starred', (await text('[data-stat="day"]')).includes('Today won'));
  check('win: the rewards show', (await text('[data-rewards]')).includes('+1 Hint') && (await text('[data-rewards]')).includes('+1 Word'), await text('[data-rewards]'));
  check('win: the balance grew', JSON.parse((await evaluate(`localStorage.getItem('panna_duel_help')`))).earned.word === 1);
  check('win: Next names the open day', (await text('[data-end="next"]')).includes(`${Number(YESTERDAY.slice(8))} `) && (await text('[data-end="next"]')).includes('not yet won'), await text('[data-end="next"]'));

  // The word list
  check('words: a row shows the sense it was clued from, Hindi and English', await evaluate(`(() => {
    const s = ${JSON.stringify(P0.slots.map(x => ({ a: x.answer, hi: x.sense.hi, en: x.sense.en })))};
    const row = [...document.querySelectorAll('.wl-row')][0], x = s.find((y) => y.a === row.dataset.word);
    return row.querySelector('.wl-hi').textContent === x.hi && row.querySelector('.wl-en').textContent === x.en;
  })()`));
  const shown = await evaluate(`document.querySelectorAll('.wl-row').length`), allRows = P0.slots.length;
  const hasMore = await exists('.wl-more');
  if (hasMore) {
    await click('.wl-more');
    check('words: Show all shows them all', await waitFor(`document.querySelectorAll('.wl-row').length === ${allRows}`), shown);
  } else check('words: all rows when few', shown === allRows, shown);
  check('words: a row opens the word page', (await evaluate(`document.querySelector('.wl-row[data-word="NIGHT"] a').getAttribute('href')`)) === '/word/night');
  await click('.wl-row[data-word="NIGHT"] .wl-star');
  check('words: ☆ saves to the review deck', await waitFor(`JSON.parse(localStorage.getItem('panna_saved_words') || '[]').some((w) => w.normalized === 'night')`));
  check('words: and says so', await waitFor(`document.querySelector('.page-toast')?.textContent === 'Saved to your review deck'`));
  await click('.wl-row[data-word="NIGHT"] .wl-star');
  check('words: tapping again removes it', await waitFor(`!JSON.parse(localStorage.getItem('panna_saved_words') || '[]').some((w) => w.normalized === 'night')`));
  await click('.wl-addall');
  const known = ['INDULGE', 'NIGHT', 'ROUTE', 'NOTION'];
  check('words: Add all saves them', await waitFor(`(() => { const s = JSON.parse(localStorage.getItem('panna_saved_words') || '[]').map((w) => w.normalized); return ${JSON.stringify(known.map(w => w.toLowerCase()))}.every((w) => s.includes(w)); })()`, 20000));
  const count = await evaluate(`JSON.parse(localStorage.getItem('panna_saved_words')).length`);
  await click('.wl-addall');
  await t.waitFor(`document.querySelector('.page-toast')`, 3000);
  await new Promise(r => setTimeout(r, 800));
  check('words: Add all again adds no duplicates', (await evaluate(`(() => { const s = JSON.parse(localStorage.getItem('panna_saved_words')).map((w) => w.normalized); return new Set(s).size === s.length && s.length; })()`)) >= count);
  await axe('win, Day');

  // Next goes on from the first frame.
  await click('[data-end="next"]');
  check('Next opens the open day', await waitFor(`location.pathname === '/play/game/${YESTERDAY}'`, 10000));
  // A reload on the finished game shows it at once, with no rewards to claim again.
  await open(url(TODAY, WIN), { [gameKey(TODAY)]: finished(WIN), panna_duel_results: [{ date: TODAY, puzzle: 'p0000.v1', you: WIN.final.scores.you, quill: WIN.final.scores.quill, at: 'x' }] });
  check('reload: the end screen shows', await atEnd());
  check('reload: no arrival to sit through', !(await evaluate(`document.querySelector('.duel-end').classList.contains('arriving')`)));
  check('reload: no rewards again', !(await exists('[data-rewards]')));

  // Share your score: the score only (no word of the puzzle), with a tagged link to /play.
  const SHARE_STUBS = `(() => { window.__copied = null; window.__shared = null;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { window.__copied = t; } } });
    Object.defineProperty(navigator, 'share', { configurable: true, value: async (d) => { window.__shared = d; } });
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
    return true; })()`;
  const duelLink = `location.origin + '/play?utm_source=share&utm_medium=reader&utm_campaign=duel'`;
  const shareBox = await evaluate(`(() => { const b = document.querySelector('[data-end="share"]'); if (!b) return null; const r = b.getBoundingClientRect(); return { tag: b.tagName, text: b.textContent.trim(), h: r.height }; })()`);
  check('share: a daily game offers Share your score, a 44 px button', shareBox?.tag === 'BUTTON' && shareBox.text === 'Share your score' && shareBox.h >= 44, shareBox);
  await evaluate(SHARE_STUBS);
  await click('[data-end="share"]');
  check('share: a computer copies the tagged /play link', await waitFor(`window.__copied === ${duelLink}`, 3000), await evaluate('window.__copied'));
  check('share: and says Link copied, in a status region', await waitFor(`document.querySelector('.page-toast')?.textContent === 'Link copied' && document.querySelector('.page-toast').parentElement.getAttribute('role') === 'status'`, 2000));
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await evaluate(SHARE_STUBS);
  await click('[data-end="share"]');
  check('share: a phone uses the share sheet, with the tagged /play link', await waitFor(`window.__shared?.url === ${duelLink}`, 3000), await evaluate('window.__shared'));
  const sharedText: string = (await evaluate('window.__shared?.text')) ?? '';
  check('share: the text is today\'s result and the score', sharedText === `I played today’s Panna Duel and beat Professor Quill: ${WIN.final.scores.you} to ${WIN.final.scores.quill}.`, sharedText);
  // Whole words only: two-letter answers (TO, BE) turn up inside ordinary words, and "to" is the score's own.
  const sharedWords = sharedText.toUpperCase().split(/[^A-Z]+/).filter(w => w && w !== 'TO');
  check('share: no answer of the puzzle in it', P0.slots.every(x => !sharedWords.includes(x.answer)), sharedText);
  await send('Emulation.setTouchEmulationEnabled', { enabled: false, maxTouchPoints: 1 });

  // A day whose lost game is still saved: every way onto it deals afresh, rather than reopening that end screen.
  const dealtAfresh = () => waitFor(`location.pathname === '/play/game/${YESTERDAY}' && !location.search.includes('fresh') && Boolean(window.__duel) && window.__duel.snapshot().state.log.length === 0 && !document.querySelector('.duel-end')`, 20000);
  const wonToday = { panna_duel_results: [{ date: TODAY, puzzle: 'p0000.v1', you: 50, quill: 40, at: 'x' }] };
  await open(url(TODAY, WIN), { [gameKey(TODAY)]: finished(WIN), [gameKey(YESTERDAY)]: finished(LOSS), ...wonToday });
  await atEnd();
  await waitFor(`document.querySelector('[data-end="next"]')?.textContent.includes('not yet won')`);
  await click('[data-end="next"]');
  check('Next: a lost day deals afresh', await dealtAfresh(), await evaluate('location.href'));
  await open(`/play?seed=${WIN.seed}`, { [gameKey(YESTERDAY)]: finished(LOSS), ...wonToday });
  await waitFor(`Boolean(document.querySelector('#duel-hero-btn'))`, 20000);
  await click('#duel-hero-btn');
  check('hero: a lost day deals afresh', await dealtAfresh(), await evaluate('location.href'));
  await open(`/play?seed=${WIN.seed}`, { [gameKey(YESTERDAY)]: { ...LOSS.save, progress: 0.3 }, ...wonToday });
  await waitFor(`Boolean(document.querySelector('#duel-hero-btn'))`, 20000);
  check('hero: a day under way isn\'t dealt afresh', (await evaluate(`document.querySelector('#duel-hero-btn').getAttribute('href')`)) === `/play/game/${YESTERDAY}`);

  // The coached first game never draws over a finished game.
  await open(`/play/game/${TODAY}`, { [gameKey(TODAY)]: finished(LOSS) });
  await atEnd();
  check('coach: not over an end screen', !(await exists('#duel-coach')));
  await click('[data-end="replay"]');
  check('coach: it waits for the new game', await waitFor(`Boolean(document.querySelector('#duel-coach')) && !document.querySelector('.duel-end')`));
  await open(`/play/game/${TODAY}?guide=1`, { [gameKey(TODAY)]: finished(LOSS), panna_duel_guide: { coach: true, tips: [] } });
  check('coach: a replay of the guide deals a fresh game', await waitFor(`Boolean(document.querySelector('#duel-coach')) && !document.querySelector('.duel-end')`, 20000));

  // A loss, live.
  await open(url(TODAY, LOSS), { [gameKey(TODAY)]: LOSS.save });
  check('loss: the end screen', await lastMove(LOSS));
  check('loss: the title and line', (await text('#duel-end-title')) === 'So close' && (await text('.end-hero p')).includes('Replay to earn today’s star.'), await text('.end-hero p'));
  check('loss: the star is still open', (await text('[data-stat="day"]')).includes('star still open'));
  check('loss: no rewards', !(await exists('[data-rewards]')));
  await axe('loss, Day');
  await click('[data-end="replay"]');
  check('loss: Replay starts a fresh game of the same puzzle', await waitFor(`!document.querySelector('.duel-end') && !window.__duel.snapshot().state.over && window.__duel.snapshot().state.log.length === 0`));

  // Practice (Review Focus 4)
  setSchedule(fixture([]));
  await open(url(TODAY, PRACTICE_LOSS), { [gameKey(TODAY)]: PRACTICE_LOSS.save });
  check('practice: the end screen', await lastMove(PRACTICE_LOSS));
  check('practice: no star promised', !(await text('.end-hero')).includes('star'));
  check('practice: no day or streak cards', !(await exists('.end-stats')));
  check('practice: nothing to share', !(await exists('[data-end="share"]')));
  check('practice: records nothing', !(await evaluate(`localStorage.getItem('panna_duel_results')`)));
  setSchedule(fixture([TWO_AGO, YESTERDAY, TODAY]));

  // Motion on: a tap skips the arrival.
  await reduceMotion(false);
  await open(url(TODAY, LOSS), { [gameKey(TODAY)]: LOSS.save });
  await lastMove(LOSS);
  check('arrival: plays', await evaluate(`document.querySelector('.duel-end').classList.contains('arriving')`));
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 200, y: 200, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 200, y: 200, button: 'left', clickCount: 1 });
  check('arrival: a tap skips it', await waitFor(`!document.querySelector('.duel-end').classList.contains('arriving')`, 800));
  await t.light('evening');
  await reduceMotion(true);
  await axe('loss, Evening');

  // ── How it arrives ──
  await reduceMotion(false);
  const heard = () => evaluate(`window.__duelSounds ?? []`);
  const animated = (sel: string) => evaluate(`(document.querySelector(${JSON.stringify(sel)})?.getAnimations({ subtree: true }) ?? []).length > 0`);
  await setSize(PHONE);
  setSchedule(fixture([TWO_AGO, YESTERDAY, TODAY]));
  await open(url(TODAY, WIN), { [gameKey(TODAY)]: WIN.save });
  await waitFor(`Boolean(window.__duel)`, 20000);
  await evaluate(`(() => { window.__lowest = Infinity; requestAnimationFrame(function look() { const b = document.querySelector('.end-score b'); if (b) window.__lowest = Math.min(window.__lowest, Number(b.textContent)); requestAnimationFrame(look); }); return true; })()`);
  await lastMove(WIN);
  await atEnd();
  const final = { you: WIN.final.scores.you, quill: WIN.final.scores.quill };
  check('arrival: the seal has art', await exists('.end-seal svg.seal-art'));
  check('arrival: the score starts low and counts up', (await waitFor(`window.__lowest < ${final.you}`, 1000)), await evaluate(`window.__lowest`));
  check('arrival: and ends exact', await waitFor(`document.querySelector('.end-score b').textContent === '${final.you}' && document.querySelector('.end-score b.q').textContent === '${final.quill}'`, 3000));
  check('win: the thud, then the chime', await waitFor(`(window.__duelSounds ?? []).filter((s) => s === 'thud' || s === 'chime').join() === 'thud,chime'`, 1500), await heard());
  await evaluate(`window.__duelSounds.length = 0; true`);
  await open(url(TODAY, WIN), { [gameKey(TODAY)]: finished(WIN) });
  await atEnd();
  check('reopened: the final score at once', (await evaluate(`document.querySelector('.end-score b').textContent`)) === String(final.you));
  await new Promise(r => setTimeout(r, 500));
  check('reopened: no sound and no animation', !(await heard()).includes('thud') && !(await animated('.end-seal')), await heard());

  await open(url(TODAY, LOSS), { [gameKey(TODAY)]: LOSS.save });
  await lastMove(LOSS);
  await atEnd();
  await new Promise(r => setTimeout(r, 500));
  const lost = await heard();
  check('loss: no thud and no chime', !lost.includes('thud') && !lost.includes('chime'), lost);
  check('loss: no confetti', (await evaluate(`document.querySelectorAll('.confetto').length`)) === 0);
  check('loss: a pencilled ring', await exists('.seal-art circle[stroke-dasharray]'));

  await open(url(TODAY, WIN), { [gameKey(TODAY)]: WIN.save });
  await lastMove(WIN);
  await atEnd();
  await evaluate(`document.querySelector('.duel-end').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); true`);
  check('a tap skips to the final numbers', await waitFor(`document.querySelector('.end-score b').textContent === '${final.you}' && !document.querySelector('.duel-end.arriving')`, 300));

  await reduceMotion(true);
  await open(url(TODAY, WIN), { [gameKey(TODAY)]: WIN.save });
  await lastMove(WIN);
  await atEnd();
  check('reduced motion: the final numbers at once', (await evaluate(`document.querySelector('.end-score b').textContent`)) === String(final.you));
  check('reduced motion: sound stays', await waitFor(`(window.__duelSounds ?? []).includes('chime')`, 1000), await heard());

  // A game finished on Sunday and sent on Monday: the card shows that game's points, not this week's empty total.
  t.setApi(async (req: Request) => {
    const path = new URL(req.url).pathname;
    if (path.endsWith('/players')) return Response.json({ name: 'Wise Comma' });
    if (path.endsWith('/games')) return Response.json({ status: 'ok', week: '2000-01-03', weekTotal: 999, rank: 1 });
    return Response.json({ week: '2000-01-03', points: 0, rank: null });
  });
  await open(url(TODAY, WIN), { [gameKey(TODAY)]: WIN.save });
  await lastMove(WIN);
  check('counted for last week: says so', await waitFor(`document.querySelector('[data-stat="week"]')?.innerText.includes('counted for last week')`, 8000), await text('[data-stat="week"]'));
  check('and shows the game\'s own points', (await text('[data-stat="week"] b')) === final.you.toLocaleString('en-IN'), await text('[data-stat="week"]'));
  t.setApi(null);
  await reduceMotion(false);
});
