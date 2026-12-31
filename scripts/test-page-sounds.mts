// The page-turn recordings: the file and its table of parts, which part plays when, and the engine with a stand-in
// AudioContext.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { SoundEngine } from '../src/lib/audio';
import { nextTake, PAGE_SOUNDS_SRC, riffleHits, TAKES, turnHits, type Hit } from '../src/lib/page-sounds';

let failures = 0, total = 0;
function check(label: string, ok: boolean, detail?: unknown) {
  total++;
  if (ok) console.log(`✓ ${label}`);
  else { failures++; console.error(`✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}

// ── The file and its table ──
{
  const file = `public${PAGE_SOUNDS_SRC}`;
  check('the sound file is there and small (80 KB at most)', existsSync(file) && statSync(file).size <= 80_000, existsSync(file) && statSync(file).size);
  check('its sources are noted beside it', readFileSync('public/sounds/SOURCES.txt', 'utf8').includes('CC0'));
  check('eight takes', TAKES.length === 8, TAKES.length);
  const parts = TAKES.flatMap((t) => [t.lift, t.land]);
  const gaps = parts.map((p, i) => p.at - (i ? parts[i - 1].at + parts[i - 1].dur : 0));
  check('0.15 s of silence before every part', gaps.every((g) => Math.abs(g - 0.15) < 0.001), gaps);
  check('each lift is loudest inside itself', TAKES.every((t) => t.lift.peak > 0 && t.lift.peak < t.lift.dur));
}

// ── Which part plays when ──
const mid = () => 0.5; // no variation
const near = (a: number, b: number, by = 0.0015) => Math.abs(a - b) <= by;
{
  // Desktop, phone (Slow, Realistic, Brisk) and a page changed at once.
  for (const ms of [1400, 1050, 650, 667, 500, 310, 400]) {
    const turns = TAKES.map((t, k) => ({ t, hits: turnHits(k, ms, 1, mid) }));
    check(`${ms} ms: a turn is its take's lift, then its landing`, turns.every(({ t, hits }) => hits.length === 2 && hits[0].part === t.lift && hits[1].part === t.land));
    // A short turn has no time for all of a slow lift: that one is joined partway in, so it still peaks as the page moves.
    const loudest = turns.map(({ t, hits }) => hits[0].at + t.lift.peak - (hits[0].skip ?? 0));
    check(`${ms} ms: each take's lift is loudest at 45% of the turn`, loudest.every((at) => near(at, (0.45 * ms) / 1000)), loudest);
    check(`${ms} ms: and starts a moment ahead, never in the past`, turns.every(({ hits }) => hits[0].at >= 0.0099 && (hits[0].skip ?? 0) >= 0), turns.map(({ hits }) => hits[0]));
    check(`${ms} ms: and it lands at 93%`, turns.every(({ hits }) => near(hits[1].at, (0.93 * ms) / 1000)), turns.map(({ hits }) => hits[1].at));
  }
  check('a short turn is over quickly: it lands inside 0.4 s', TAKES.every((_, k) => turnHits(k, 400, 1, mid)[1].at <= 0.4));

  let last: number | null = null;
  const run = Array.from({ length: 500 }, () => (last = nextTake(last, Math.random)));
  check('never the same take twice in a row', run.every((k, i) => i === 0 || k !== run[i - 1]));
  check('and all eight are used', new Set(run).size === 8 && run.every((k) => k >= 0 && k <= 7), [...new Set(run)]);
  check('nor when the dice always fall the same way', nextTake(3, () => 0.45) !== nextTake(nextTake(3, () => 0.45), () => 0.45));

  const extremes: Hit[] = [() => 0, () => 0.9999, Math.random].flatMap((rnd) => TAKES.flatMap((_, k) => turnHits(k, 1050, 1, rnd)));
  check('pitch within 5%, volume within 12%', extremes.every((h) => h.rate >= 0.95 && h.rate <= 1.05 && h.vol >= 0.88 && h.vol <= 1.12));
  check('and they do vary', turnHits(0, 1050, 1, () => 0)[0].rate !== turnHits(0, 1050, 1, () => 0.9)[0].rate);
  const [on, off] = [turnHits(0, 1050, 1, mid), turnHits(0, 1050, -1, mid)];
  check('the sound crosses with the page: right to left going on, left to right going back',
    on[0].pan > 0 && on[1].pan < 0 && off[0].pan === -on[0].pan && off[1].pan === -on[1].pan, { on: on.map((h) => h.pan), off: off.map((h) => h.pan) });

  const r = riffleHits(1307, 1, mid);
  const starts = r.slice(0, 8).map((h) => h.at), gaps = starts.slice(1).map((s, i) => s - starts[i]);
  check('a long jump: eight flicks at uneven gaps, then one landing',
    r.length === 9 && r.slice(0, 8).every((h) => TAKES.some((t) => t.lift === h.part)) && TAKES.some((t) => t.land === r[8].part)
      && new Set(gaps.map((g) => g.toFixed(3))).size > 4 && gaps.every((g) => g > 0.02), gaps);
  check('the last flick by 60% of the jump, the landing at 95%', r[7].at <= 0.6 * 1.307 + 0.01 && near(r[8].at, 0.95 * 1.307), [r[7].at, r[8].at]);
  check('no flick repeats the one before', [mid, () => 0, Math.random].every((rnd) => riffleHits(1007, 1, rnd).slice(0, 8).every((h, i, a) => i === 0 || h.part !== a[i - 1].part)));
}

// ── The engine, with a stand-in AudioContext ──
interface Started { made: boolean; dur: number; when: number; offset?: number; length?: number; rate: number; gain: number; pan: number; fades: boolean; stopped: boolean }
type Node = { to?: Node; [k: string]: unknown };
function stand({ status = 200, decode = async (): Promise<unknown> => ({ duration: 6.973 }) } = {}) {
  const log = { started: [] as Started[], fetched: 0, decoded: 0, made: 0 };
  let clock = 0;
  // A ramp ends at its value: that is the level a part is played at.
  const param = (value = 1) => ({ value, fades: false, setValueAtTime() {}, linearRampToValueAtTime(to: number) { this.value = to; this.fades = true; }, exponentialRampToValueAtTime() {} });
  const node = (extra = {}): Node => { const n: Node = { ...extra, connect(to: Node) { n.to = to; return to; } }; return n; };
  const downstream = (n: Node, key: string, none: number) => { for (let at: Node | undefined = n; at; at = at.to) if (at[key]) return (at[key] as { value: number }).value; return none; };
  const audioContext = () => {
    log.made++;
    return {
      state: 'running', currentTime: 10, sampleRate: 8000, destination: node(), resume: async () => {},
      createGain: () => node({ gain: param() }), createBiquadFilter: () => node({ type: '', frequency: param(), Q: param() }),
      createStereoPanner: () => node({ pan: param(0) }),
      createBuffer: (_c: number, length: number, rate: number) => ({ made: true, duration: length / rate, getChannelData: () => new Float32Array(Math.ceil(length)) }),
      createBufferSource: () => {
        const n = node({ buffer: null, playbackRate: param(), addEventListener() {} });
        let mine: Started | null = null;
        n.start = (when = 0, offset?: number, length?: number) => {
          const b = n.buffer as { made?: boolean; duration: number };
          mine = { made: Boolean(b.made), dur: b.duration, when: when - 10, offset, length, rate: (n.playbackRate as { value: number }).value, gain: downstream(n, 'gain', 1), pan: downstream(n, 'pan', 0), fades: Boolean((n.to?.gain as { fades?: boolean } | undefined)?.fades), stopped: false };
          log.started.push(mine);
        };
        // Generated sounds book their own end as they start; only a stop at once (no time given) silences one.
        n.stop = (when?: number) => { if (mine && when === undefined) mine.stopped = true; };
        return n;
      },
      decodeAudioData: async () => { log.decoded++; return decode(); },
    } as unknown as AudioContext;
  };
  const fetchFn = (async () => { log.fetched++; return new Response(new ArrayBuffer(8), { status }); }) as unknown as typeof fetch;
  const engine = new SoundEngine({ audioContext, fetchFn, rnd: mid, now: () => clock });
  return { engine, log, later: (ms: number) => { clock += ms; }, clear: () => { log.started.length = 0; } };
}
const settle = () => new Promise((r) => setTimeout(r, 5));
const LEVEL = 0.165, TAIL = 0.06;
// Joined at its start or partway in, and always played to its end.
const isPart = (s: Started, p: { at: number; dur: number }) => !s.made && s.offset! >= p.at && s.offset! < p.at + p.dur && near(s.offset! + s.length!, p.at + p.dur + TAIL);
const takeOf = (s: Started) => TAKES.findIndex((t) => isPart(s, t.lift) || isPart(s, t.land));

{
  // A browser's window, for warm(): its events, and nothing else.
  const win = new EventTarget();
  (globalThis as { window?: unknown }).window = win;
  const gesture = () => win.dispatchEvent(Object.assign(new Event('pointerdown'), { pointerType: 'mouse' }));
  const { engine, log, clear } = stand();
  engine.warm();
  await settle();
  check('before a gesture: no audio context and no download', log.made === 0 && log.fetched === 0, log);
  engine.setMuted(true);
  gesture(); engine.playPageTurn({ ms: 1050 }); engine.playCornerLift(); engine.playRiffle({ ms: 1000 });
  const mutedTake = engine.swipeLift(1); engine.swipeLand({ take: null, ms: 300, dir: 1 });
  await settle();
  check('with Page sounds off: a gesture downloads nothing and nothing plays', log.made === 0 && log.fetched === 0 && log.started.length === 0 && mutedTake === null, log);
  engine.setMuted(false);
  gesture();
  await settle();
  check('switched on, the next gesture downloads and decodes the file, without a sound', log.fetched === 1 && log.decoded === 1 && log.started.length === 0, log);
  for (let i = 0; i < 10; i++) engine.playPageTurn({ ms: 1050 });
  await settle();
  check('one download over ten turns', log.fetched === 1 && log.decoded === 1 && log.started.length === 20, { fetched: log.fetched, started: log.started.length });
  clear();
  delete (globalThis as { window?: unknown }).window;
}
{
  // A finger pulling a page is not yet a gesture that may start sound, and making the context then stalls the page under it.
  const { engine, log } = stand();
  const take = engine.swipeLift(1);
  await settle();
  check('a swipe that is the first touch: its pull makes no audio context and downloads nothing', take === null && log.made === 0 && log.fetched === 0, log);
  engine.swipeLand({ take, ms: 300, dir: 1 });
  await settle();
  check('letting go does both, and the turn is heard once', log.made === 1 && log.fetched === 1 && log.started.length === 1 && log.started[0].made, log);
}
{
  const { engine, log, clear } = stand();
  engine.playPageTurn({ ms: 1050 });
  await settle();
  clear();

  engine.playPageTurn({ ms: 1050, dir: 1 });
  const [lift, land] = log.started, k = lift ? takeOf(lift) : -1;
  check('a turn plays one take: its lift, then its landing', log.started.length === 2 && k >= 0 && isPart(lift, TAKES[k].lift) && isPart(land, TAKES[k].land), log.started);
  check('at the level the owner chose', near(lift.gain, LEVEL) && near(land.gain, LEVEL), [lift.gain, land.gain]);
  check('on time: loudest at 45%, down at 93%', near(lift.when + TAKES[k].lift.peak, 0.4725) && near(land.when, 0.9765), [lift.when, land.when]);
  clear();
  engine.playPageTurn();
  check('with no time given it is one short turn, landing inside 0.4 s', log.started.length === 2 && log.started[1].when > 0.3 && log.started[1].when <= 0.4, log.started);
  check('two turns in a row use different takes', takeOf(log.started[0]) !== k, takeOf(log.started[0]));
  clear();
  for (let i = 0; i < 12; i++) engine.playPageTurn({ ms: 310 });
  const quick = log.started.filter((s) => TAKES.some((t) => isPart(s, t.lift)));
  check('a phone turn at Brisk: every lift is loudest at 45%, whichever the take', quick.length === 12 && quick.every((s) => near(s.when + TAKES[takeOf(s)].lift.at + TAKES[takeOf(s)].lift.peak - s.offset!, 0.1395)), quick);
  check('each is joined partway in, so it fades in (no click)', quick.every((s) => s.offset! > TAKES[takeOf(s)].lift.at && s.fades), quick);
  clear();
  engine.playPageTurn({ ms: 1050 });
  check('at an ordinary speed the lift is whole, with no fade', log.started[0].offset === TAKES[takeOf(log.started[0])].lift.at && log.started.every((s) => !s.fades), log.started);
  clear();
  engine.playCornerLift();
  check('the ribbon and a folded corner: one quiet lift, no landing', log.started.length === 1 && TAKES.some((t) => isPart(log.started[0], t.lift)) && near(log.started[0].gain, LEVEL * 0.5), log.started);
  clear();
  engine.playRiffle({ ms: 1307, dir: 1 });
  check('a long jump: eight flicks and a landing', log.started.length === 9 && log.started.every((s) => !s.made), log.started.length);
  clear();

  const take = engine.swipeLift(1);
  check('a swipe lifts now', take !== null && log.started.length === 1 && isPart(log.started[0], TAKES[take].lift) && log.started[0].when <= 0.011, log.started);
  engine.playCornerLift(); // another sound in between doesn't change which turn this is
  clear();
  engine.swipeLand({ take, ms: 300, dir: 1 });
  check('and lands with the same take, just before the page is down', log.started.length === 1 && isPart(log.started[0], TAKES[take!].land) && near(log.started[0].when, 0.27) && near(log.started[0].gain, LEVEL), log.started);
  clear();
  engine.swipeLand({ take, ms: 300, dir: 1, back: true });
  check('a page that falls back lands softly', log.started.length === 1 && isPart(log.started[0], TAKES[take!].land) && near(log.started[0].when, 0.24) && near(log.started[0].gain, LEVEL * 0.35), log.started);
  clear();

  // Review focus 2: switched off while a turn is sounding.
  engine.playPageTurn({ ms: 1050 });
  engine.setMuted(true);
  check('Page sounds switched off mid-turn: what is playing or waiting stops', log.started.length === 2 && log.started.every((s) => s.stopped), log.started);
  clear();
  engine.playPageTurn({ ms: 1050 });
  check('and nothing more plays', log.started.length === 0);
}
// Review focus 1: the file is slow, missing or broken.
for (const [label, options] of [['still downloading', {}], ['missing (404)', { status: 404 }], ['broken', { decode: async () => { throw new Error('bad file'); } }]] as const) {
  const { engine, log, later, clear } = stand(options);
  engine.playCornerLift();
  if (label !== 'still downloading') await settle();
  clear();
  engine.playPageTurn({ ms: 1050 });
  check(`${label}: a turn plays today's generated sound once, at 44% of the turn`, log.started.length === 1 && log.started[0].made && near(log.started[0].dur, 0.35) && near(log.started[0].when, 0.462), log.started);
  clear();
  engine.playPageTurn();
  engine.playCornerLift();
  check(`${label}: an instant turn and a corner play it at once`, log.started.length === 2 && log.started.every((s) => s.made && near(s.dur, 0.35) && s.when === 0), log.started);
  clear();
  engine.playRiffle({ ms: 1307 });
  check(`${label}: a long jump plays today's ticks and one turn`, log.started.filter((s) => near(s.dur, 0.08)).length === 12 && log.started.filter((s) => near(s.dur, 0.35)).length === 1 && log.started.every((s) => s.made), log.started.length);
  clear();
  const take = engine.swipeLift(1);
  check(`${label}: a swipe waits, silent`, take === null && log.started.length === 0, log.started);
  engine.swipeLand({ take, ms: 300, dir: 1, back: true });
  check(`${label}: and a page that falls back stays silent`, log.started.length === 0, log.started);
  engine.swipeLand({ take, ms: 300, dir: 1 });
  check(`${label}: a finished swipe plays it once`, log.started.length === 1 && log.started[0].made && log.started[0].when === 0, log.started);
  if (label === 'still downloading') continue;
  check(`${label}: it isn't asked for again on every turn`, log.fetched === 1, log.fetched);
  later(59_000); engine.playPageTurn(); await settle();
  check(`${label}: nor within a minute`, log.fetched === 1, log.fetched);
  later(2_000); engine.playPageTurn(); await settle();
  check(`${label}: after a minute the next turn asks once more`, log.fetched === 2, log.fetched);
}

console.log(`\n${total - failures}/${total} checks passed.`);
if (failures) process.exit(1);
