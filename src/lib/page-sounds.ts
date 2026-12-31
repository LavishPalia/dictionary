// The recorded page turns (public/sounds): where each part is in the file. Pure; src/lib/audio.ts plays them.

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
