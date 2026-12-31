// The page-turn sounds in the running app: when the file is downloaded, that its table is right, and what each turn, long
// jump, ribbon, folded corner and cover plays. (Phone turns and swipes: test-phone-turn-browser.mts.)
// Usage: npx tsx scripts/test-page-sounds-browser.mts   (needs the app on :3000)
import { PAGE_SOUNDS_SRC, TAKES } from '../src/lib/page-sounds';
import { run, sleep } from './duel/browser-harness.mjs';
import { SOUND_COUNT, SOUND_PROBE, type Heard } from './sound-probe.mts';

const QUIET_TOURS = { seen: { start: 1, word: 1, review: 1, settings: 1 }, tips: {}, welcomeDone: true, tipsOff: true, listOpened: true };
const PAGE = 1201;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

await run('Page sounds', async (t: any) => {
  const { check, evaluate, waitFor, open, send, setSize, click } = t;
  await send('Page.addScriptToEvaluateOnNewDocument', { source: SOUND_PROBE });
  await setSize({ width: 1440, height: 900, mobile: false });

  const load = async ({ speed = 'realistic', sounds = true, motion = 'full' } = {}) => {
    await open(`/page/${PAGE}`, { panna_tours: QUIET_TOURS, panna_desk: { noted: true }, panna_settings: { speed, sounds, lighting: 'day', ...(motion === 'full' ? {} : { motion }) } }, { panna_visited: '1' });
    await waitFor(`document.readyState === 'complete' && document.querySelectorAll('#book-spread-container .entry-text').length > 0
      && Object.keys(document.querySelector('#lookup-input')).some((k) => k.startsWith('__reactFiber$'))`, 20000);
    await sleep(700);
  };
  /** A real press on an empty corner of the desk: the reader's first tap. */
  const press = async () => {
    for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: 4, y: 4, button: 'left', clickCount: 1 });
  };
  const asked = () => evaluate(`performance.getEntriesByName(location.origin + ${JSON.stringify(PAGE_SOUNDS_SRC)}).length`);
  const ready = async () => { await press(); return waitFor(`window.__soundFileReady`, 8000); };
  const count = () => evaluate(SOUND_COUNT);
  const heard = (): Promise<Heard[]> => evaluate(`window.__sounds`);
  const clear = () => evaluate(`window.__sounds = []; true`);
  const flipping = `Boolean(document.querySelector('[data-book-base][data-flipping]'))`;
  /** Presses something that turns pages, waits for the turn to end, and says when that was (performance.now()). */
  const turn = (selector: string): Promise<number> => evaluate(`(async () => {
    const frame = () => new Promise((r) => requestAnimationFrame(r));
    document.querySelector(${JSON.stringify(selector)}).click();
    for (let i = 0; i < 60 && !${flipping}; i++) await frame();
    for (let i = 0; i < 600 && ${flipping}; i++) await frame();
    return performance.now(); })()`);
  const NEXT = 'button[aria-label="Next spread"]', PREV = 'button[aria-label="Previous spread"]';

  // ── The download ──
  await load();
  check('the file is not downloaded before the first tap', (await asked()) === 0, await asked());
  check('the first tap downloads it, without a sound', (await ready()) && (await asked()) === 1 && same(await count(), { lift: 0, land: 0, made: 0 }), { asked: await asked(), count: await count() });

  // ── The table: each part is where page-sounds.ts says, in this browser's own decoding of the file ──
  const table = await evaluate(`(async () => {
    const TAKES = ${JSON.stringify(TAKES)}, rate = 44100;
    const bytes = await (await fetch(${JSON.stringify(PAGE_SOUNDS_SRC)})).arrayBuffer();
    const b = await new OfflineAudioContext(1, rate, rate).decodeAudioData(bytes), x = b.getChannelData(0);
    const rms = (from, to) => { let s = 0; const a = Math.round(from * rate), z = Math.min(x.length, Math.round(to * rate)); for (let i = a; i < z; i++) s += x[i] * x[i]; return Math.sqrt(s / (z - a)); };
    const peak = (from, to) => { let m = 0; for (let i = Math.round(from * rate); i < to * rate && i < x.length; i++) m = Math.max(m, Math.abs(x[i])); return m; };
    // A lift stays about as loud for a tenth of a second, so what counts is how loud it is where the table says, not the
    // one loudest instant: in dB under the lift's loudest 60 ms.
    const under = (p) => { let best = 0; for (let s = p.at; s + 0.06 <= p.at + p.dur; s += 0.005) best = Math.max(best, rms(s, s + 0.06)); return 20 * Math.log10(best / rms(p.at + p.peak - 0.03, p.at + p.peak + 0.03)); };
    return { duration: b.duration, parts: TAKES.flatMap((t) => [t.lift, t.land]).map((p) => ({ in: peak(p.at, p.at + p.dur), before: rms(p.at - 0.1, p.at - 0.04) })),
      lifts: TAKES.map((t) => under(t.lift)) };
  })()`);
  check('the table is right: every part sounds where it says', table.parts.every((p: any) => p.in > 0.05), table.parts);
  check('the table is right: silence before every part', table.parts.every((p: any) => p.before < 0.003), table.parts);
  check('the table is right: every lift is at its loudest where it says (within 2 dB)', table.lifts.every((db: number) => db <= 2), table.lifts);

  // ── Single turns, at each speed ──
  for (const [speed, ms] of [['realistic', 1050], ['brisk', 650], ['slow', 1400]] as const) {
    if (speed !== 'realistic') { await load({ speed }); await ready(); }
    await clear();
    const down = await turn(NEXT), on = await heard(), land = on.find((s) => s.kind === 'land');
    check(`${speed}: a turn plays one lift and one landing`, same(on.map((s) => s.kind), ['lift', 'land']), on);
    check(`${speed}: the landing is booked at 93% of ${ms} ms`, land !== undefined && Math.abs(land.at - 0.93 * ms / 1000) <= 0.03, land);
    check(`${speed}: so it is heard as the page comes down`, land !== undefined && Math.abs(land.t + land.at * 1000 - down) <= 250, land && { heard: land.t + land.at * 1000, down });
  }
  await load();
  await ready();
  await clear();
  await turn(PREV);
  check('turning back plays them too', same(await count(), { lift: 1, land: 1, made: 0 }), await count());

  // ── A long jump ──
  await clear();
  const down = await turn('[aria-label^="Letter A,"]'), jump = await heard(), last = jump.at(-1);
  check('a jump to letter A: eight flicks, then one landing', same(jump.map((s) => s.kind), [...Array(8).fill('lift'), 'land']), jump.map((s) => s.kind));
  check('and the landing is heard as the last page comes down', last !== undefined && Math.abs(last.t + last.at * 1000 - down) <= 250, last && { heard: last.t + last.at * 1000, down });

  // ── The ribbon, a folded corner, the cover ──
  await clear();
  await click('[aria-label="Mark these pages with the ribbon"]');
  check('the ribbon: one lift', same(await count(), { lift: 1, land: 0, made: 0 }), await count());
  await clear();
  await click('[id^="dog-ear-trigger-"]');
  check('a folded corner: one lift, not two', same(await count(), { lift: 1, land: 0, made: 0 }), await count());
  await click('#menu-btn');
  await sleep(500);
  await click('#cover-toggle-btn');
  await waitFor(`Boolean(document.querySelector('#book-front-cover'))`);
  await sleep(500);
  await clear();
  await click('#book-front-cover');
  const cover = await heard();
  check('the cover: a whole turn, landing as it falls open', same(cover.map((s) => s.kind), ['lift', 'land']) && Math.abs(cover[1].at - 0.8835) <= 0.03, cover);

  // ── Pages that change at once ──
  for (const [label, o] of [['Instant', { speed: 'instant' }], ['Motion Off', { motion: 'off' }]] as const) {
    await load(o);
    await ready();
    await clear();
    await click(NEXT);
    await sleep(300);
    const s = await heard();
    check(`${label}: one short turn, landing inside 0.4 s`, same(s.map((x) => x.kind), ['lift', 'land']) && s[1].at <= 0.4, s);
  }

  // ── Page sounds off ──
  await load({ sounds: false });
  await press();
  await turn(NEXT);
  check('with Page sounds off: no download and no sound', (await asked()) === 0 && (await heard()).length === 0, { asked: await asked(), heard: await heard() });

  // ── The file can't be had (review focus 1) ──
  await send('Network.setBlockedURLs', { urls: ['*/sounds/*'] });
  await load();
  await press();
  for (let i = 0; i < 3; i++) await turn(NEXT);
  check('with the file out of reach, each turn plays today\'s sound once', same(await count(), { lift: 0, land: 0, made: 3 }), await count());
  await clear();
  await click('[id^="dog-ear-trigger-"]');
  check('and so does a folded corner', same(await count(), { lift: 0, land: 0, made: 1 }), await count());
  await send('Network.setBlockedURLs', { urls: [] });
});
