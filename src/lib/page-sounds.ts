// The recorded page turns (public/sounds): where each part is in the file, and which part plays when. Pure;
// src/lib/audio.ts plays them.

/** A part of the file, in seconds. */
export interface Part { at: number; dur: number }
/** One real page turn: the page lifting, and landing. `peak`: how far into the lift it is loudest. */
export interface Take { lift: Part & { peak: number }; land: Part }

/** One file, all parts. Kept for a year by browsers: a changed file needs a new number in its name. */
export const PAGE_SOUNDS_SRC = '/sounds/page-turns.v1.mp3';

const take = (at: number, dur: number, peak: number, landAt: number, landDur: number): Take =>
  ({ lift: { at, dur, peak }, land: { at: landAt, dur: landDur } });

export const TAKES: readonly Take[] = [
  take(0.150, 0.400, 0.24, 0.700, 0.188),
  take(1.038, 0.275, 0.13, 1.463, 0.210),
  take(1.823, 0.440, 0.25, 2.413, 0.220),
  take(2.783, 0.460, 0.27, 3.393, 0.185),
  take(3.728, 0.245, 0.13, 4.123, 0.235),
  take(4.508, 0.420, 0.27, 5.078, 0.315),
  take(5.543, 0.170, 0.10, 5.863, 0.200),
  take(6.213, 0.250, 0.15, 6.613, 0.210),
];

/** 1: a page turned on, right to left. −1: turned back. */
export type TurnDir = 1 | -1;
/** One part to play: `at` seconds from now, at this volume (1: the usual), speed (its pitch) and place (−1 left … 1 right).
 *  `skip`: joined this far in (seconds of the part). */
export interface Hit { part: Part; at: number; vol: number; rate: number; pan: number; skip?: number }
/** A die: 0 … 1, as Math.random. */
type Rnd = () => number;

// A page moves fastest, and is loudest, at 45% of its turn; it touches down at 93%.
const LOUDEST = 0.45;
const LANDS = 0.93;
/** No sound starts sooner than this (seconds): it is booked a moment ahead, so it is never cut into. */
export const SOON = 0.01;
/** How far to the side a page is heard. */
export const SIDE = 0.25;
// Short takes, for the flicks of a long jump: 2, 5, 7 and 8. Its landing is take 1's.
const FLICKS = [1, 4, 6, 7];

/** `x`, up to `by` (a share of it) more or less. */
export const vary = (x: number, by: number, rnd: Rnd): number => x * (1 + (rnd() * 2 - 1) * by);

/** One of `list`, never `last`. */
function pick(list: readonly number[], last: number | null, rnd: Rnd): number {
  const rest = list.filter((k) => k !== last);
  return rest[Math.min(rest.length - 1, Math.floor(rnd() * rest.length))];
}

/** The next turn's take (0–7), never the one before. */
export function nextTake(last: number | null, rnd: Rnd): number {
  return pick(TAKES.map((_, k) => k), last, rnd);
}

/** A page turn of `ms`: the lift, then the landing, from one real turn, so at one pitch and one volume. A short turn has
 *  no time for all of a slow lift: that one is joined partway in, so it still peaks as the page moves, apart from the landing. */
export function turnHits(k: number, ms: number, dir: TurnDir, rnd: Rnd): Hit[] {
  const { lift, land } = TAKES[k], t = ms / 1000;
  const rate = vary(1, 0.05, rnd), vol = vary(1, 0.12, rnd), at = t * LOUDEST - lift.peak / rate;
  return [
    { part: lift, at: Math.max(SOON, at), skip: Math.max(0, SOON - at) * rate, vol, rate, pan: SIDE * dir },
    { part: land, at: t * LANDS, vol, rate, pan: -SIDE * dir },
  ];
}

/** A long jump of `ms`: eight quick flicks, a little louder and further apart each time, then one landing. */
export function riffleHits(ms: number, dir: TurnDir, rnd: Rnd): Hit[] {
  const t = ms / 1000, first = 0.02;
  const gaps = Array.from({ length: 7 }, (_, i) => vary(0.085 + 0.008 * i, 0.25, rnd));
  const scale = (t * 0.6 - first) / gaps.reduce((a, b) => a + b, 0);
  let at = first, last: number | null = null;
  const hits: Hit[] = Array.from({ length: 8 }, (_, i) => {
    if (i) at += gaps[i - 1] * scale;
    last = pick(FLICKS, last, rnd);
    return { part: TAKES[last].lift, at, vol: vary(0.45 + 0.05 * i, 0.15, rnd), rate: vary(1.18, 0.08, rnd), pan: SIDE * dir };
  });
  return [...hits, { part: TAKES[0].land, at: t * 0.95, vol: 1, rate: 1, pan: -SIDE * dir }];
}
