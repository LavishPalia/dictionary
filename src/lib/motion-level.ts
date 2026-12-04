// The motion switches (spec C4, C5, C7): the Motion level, the lite tier and haptics. Plain functions with no React, so
// the server layout can import the pre-paint script from here. src/lib/motion.ts re-exports all of it with the hooks:
// import from '@/lib/motion'.
//
// Two attributes on <html> that every animation respects:
//   data-motion="full | calm | off"  The reader's Motion choice (the ⋯ menu). The OS "reduce motion" setting always
//     makes it off. Off is the reduced-motion behaviour everywhere; Calm keeps the motion that explains a change (page
//     turns, sheets, fades) and drops decoration (the flying star, shakes, pulsing loops, the riffle's ghost leaves).
//     CSS, Off:            :where([data-motion='off']) .thing { … }
//     CSS, Calm (and Off): :where([data-motion='calm'], [data-motion='off']) .thing { … }
//     CSS, motion on:      :where(html:not([data-motion='off'])) .thing { … }   (was @media (prefers-reduced-motion: no-preference))
//     JS: motionLevel(), prefersReducedMotion() (Off); hooks useMotionLevel(), useReducedMotion() in motion.ts.
//     Under Off <html> also has the class motion-off, for motion.css's one global cut only.
//   data-motion-tier="lite"  Set for the rest of the session once a page turn runs slow (watchTurn): paint-heavy extras go.
//     CSS: :where([data-motion-tier='lite']) .thing { … }   JS: isLite(); hook useLite() in motion.ts.
import { readSettings, SETTINGS_KEY as DUEL_SETTINGS_KEY } from '@/duel/settings';

export type MotionLevel = 'full' | 'calm' | 'off';

/** --motion-scale for each Page-turn speed: every duration keeps pace with the reader's choice. Instant turns pages at
 *  once but leaves the rest of the motion as it is. */
export const MOTION_SCALE: Record<'slow' | 'realistic' | 'brisk' | 'instant', number> = { slow: 1.3, realistic: 1, brisk: 0.7, instant: 1 };

const SETTINGS_KEY = 'panna_settings';
const LITE_KEY = 'panna_motion_lite';
/** On <html> only while the level is Off, next to data-motion="off": motion.css keys its one global cut to it, so that
 *  rule costs nothing at Full and Calm. Other rules use the attribute. */
const OFF_CLASS = 'motion-off';
const QUERY = '(prefers-reduced-motion: reduce)';

/** The reader's Motion choice from a parsed panna_settings value (stored as `motion` only when not Full). */
export function readMotionLevel(settings: unknown): MotionLevel {
  const motion = settings && typeof settings === 'object' ? (settings as { motion?: unknown }).motion : undefined;
  return motion === 'calm' || motion === 'off' ? motion : 'full';
}

// The device's setting, as one query kept for the page's life (every hook reads it on each render).
let media: MediaQueryList | null = null;
function osQuery(): MediaQueryList | null {
  if (!media && typeof window !== 'undefined' && typeof window.matchMedia === 'function') media = window.matchMedia(QUERY);
  return media;
}

/** The device's own "reduce motion" setting. */
export function osReducesMotion(): boolean {
  return osQuery()?.matches ?? false;
}

/** The motion level now: Off whenever the device asks for less motion, else the reader's choice on <html data-motion>. */
export function motionLevel(): MotionLevel {
  if (typeof document === 'undefined') return 'full';
  if (osReducesMotion()) return 'off';
  const level = document.documentElement.getAttribute('data-motion');
  return level === 'calm' || level === 'off' ? level : 'full';
}

/** Motion is Off (the reader's choice or the device's setting): turns are instant or fade, nothing decorative moves. */
export function prefersReducedMotion(): boolean {
  return motionLevel() === 'off';
}

/** On the lite tier: a turn ran slow this session, so paint-heavy extras are left out. */
export function isLite(): boolean {
  return typeof document !== 'undefined' && document.documentElement.getAttribute('data-motion-tier') === 'lite';
}

// ── Keeping <html> up to date, and telling the hooks ──
const listeners = new Set<() => void>();
let chosen: MotionLevel | null = null;
let watched: MediaQueryList | null = null;

function liteFlagged(): boolean {
  try { return Boolean(sessionStorage.getItem(LITE_KEY)); } catch { return false; }
}

function storedChoice(): MotionLevel {
  try { return readMotionLevel(JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null')); } catch { return 'full'; }
}

function sync(): void {
  const level = osReducesMotion() ? 'off' : (chosen ?? storedChoice());
  const html = document.documentElement;
  html.setAttribute('data-motion', level);
  html.classList.toggle(OFF_CLASS, level === 'off');
  // A client render after a failed hydration builds <html> again without what the head script set: the tier comes back
  // from the session's flag.
  if (liteFlagged()) html.setAttribute('data-motion-tier', 'lite');
  listeners.forEach((listener) => listener());
}

// The device's setting can change while the app is open: <html> follows it. The query watched is one of its own: reading
// .matches (as every render does) settles a query's state, and then no change event follows on that one.
function watchOs(): void {
  if (watched || typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
  watched = window.matchMedia(QUERY);
  watched.addEventListener('change', sync);
}

/** The reader picked a Motion level (or settings were read): <html data-motion> shows it, unless the device forces Off. */
export function applyMotionChoice(choice: MotionLevel): void {
  chosen = choice;
  watchOs();
  sync();
}

/** Calls `listener` whenever the level or the tier may have changed; returns the unsubscribe. */
export function subscribeMotion(listener: () => void): () => void {
  watchOs();
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

// ── The lite tier (C5) ──
/** Frame-to-frame times while something plays: the Duel's FrameMonitor (src/duel/ui/fx/tier.ts), copied so the
 *  dictionary doesn't reach into the Duel's internals. */
class FrameMonitor {
  private deltas: number[] = [];
  private raf = 0;
  private last = 0;

  start() {
    this.deltas = [];
    this.last = 0;
    const step = (now: number) => {
      if (this.last) this.deltas.push(now - this.last);
      this.last = now;
      this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }

  stop(): number[] {
    cancelAnimationFrame(this.raf);
    return this.deltas;
  }
}

/** The Duel's rule for one turn, judged against the screen's own pace: a frame is slow only when it is over 20 ms AND over
 *  1.5 times the turn's usual frame time, so a 50 Hz screen (20 ms frames) or a 30 Hz one (power saver) isn't slow just
 *  for being what it is. More than 8% slow frames is a slow turn; fewer than 4 frames are too few to judge. */
export function turnRanSlow(deltas: number[]): boolean {
  if (deltas.length < 4) return false;
  const sorted = [...deltas].sort((x, y) => x - y);
  // The pace is the median, but no slower than 30 Hz: frames that steadily crawl past that are slow, not the screen's rate.
  const pace = Math.min(sorted[sorted.length >> 1], 34);
  return deltas.filter((d) => d > 20 && d > pace * 1.5).length / deltas.length > 0.08;
}

/** Frames in the turn's first 100 ms are left out: font swaps, prefetch and layers drawing for the first time. */
const WARM_UP_MS = 100;
/** Slow turns it takes to put the session on the lite tier. */
const SLOW_TURNS = 2;
const SLOW_COUNT_KEY = 'panna_motion_slow';

/** Puts the rest of this session (this tab, reloads included) on the lite tier. */
export function goLite(): void {
  try { sessionStorage.setItem(LITE_KEY, '1'); } catch { /* still lite until the page goes */ }
  document.documentElement.setAttribute('data-motion-tier', 'lite');
  listeners.forEach((listener) => listener());
}

/** A turn ran slow: counted in the session; the second one puts it on the lite tier. */
function noteSlowTurn(): void {
  let count = 1;
  try {
    count = (Number(sessionStorage.getItem(SLOW_COUNT_KEY)) || 0) + 1;
    sessionStorage.setItem(SLOW_COUNT_KEY, String(count));
  } catch { /* no storage: this page counts for itself */ count = ++slowTurnsHere; }
  if (count >= SLOW_TURNS) goLite();
}
let slowTurnsHere = 0;

/**
 * Measures one page turn (a desktop flip, a riffle or a phone turn) from now: call what it returns as the turn ends. A
 * session whose turns run slow twice goes on the lite tier. Left out: the first 100 ms, the first and last frames (the
 * leaves mounting, the new page arriving), and the whole turn if the tab was hidden at any point (it draws no frames).
 */
export function watchTurn(): () => void {
  if (typeof requestAnimationFrame !== 'function' || isLite()) return () => {};
  const monitor = new FrameMonitor();
  let hidden = document.visibilityState !== 'visible';
  const onVisibility = () => { if (document.visibilityState !== 'visible') hidden = true; };
  document.addEventListener('visibilitychange', onVisibility);
  monitor.start();
  return () => {
    const frames = monitor.stop();
    document.removeEventListener('visibilitychange', onVisibility);
    if (hidden || document.visibilityState !== 'visible') return;
    let at = 0;
    const kept = frames.filter((d) => (at += d) > WARM_UP_MS);
    if (turnRanSlow(kept.slice(0, -1))) noteSlowTurn();
  };
}

// ── Haptics (C7) ──
/**
 * A light tick (8–12 ms) on Android; iPhones ignore vibration. Only where the browser can vibrate, while the Duel's
 * Vibration switch is on (it is the one switch for both), and never when motion is Off.
 */
export function haptic(ms: number): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function' || motionLevel() === 'off') return;
  let on = true;
  try { on = readSettings(JSON.parse(localStorage.getItem(DUEL_SETTINGS_KEY) || 'null')).vibration; } catch { /* default: on */ }
  if (!on) return;
  try { navigator.vibrate(ms); } catch { /* not allowed yet (no tap on the page): no tick */ }
}

/**
 * Sets <html data-motion> (and the motion-off class, data-motion-tier, and the Page-turn speed's --motion-scale) before
 * first paint, by the rules above, as a self-contained ES5 script for the document head. Storage blocked or settings
 * broken: Full, scale 1.
 */
export const MOTION_PRE_PAINT = `(function(){
var d=document.documentElement,s=null,c='full',r=false,k=1,m=${JSON.stringify(MOTION_SCALE)};
try{s=JSON.parse(localStorage.getItem(${JSON.stringify(SETTINGS_KEY)})||'null');}catch(e){}
if(s&&typeof s==='object'){if(s.motion==='calm'||s.motion==='off')c=s.motion;if(typeof s.speed==='string'&&m.hasOwnProperty(s.speed))k=m[s.speed];}
try{r=window.matchMedia(${JSON.stringify(QUERY)}).matches;}catch(e){}
try{d.setAttribute('data-motion',r?'off':c);if(r||c==='off')d.classList.add(${JSON.stringify(OFF_CLASS)});d.style.setProperty('--motion-scale',String(k));
if(sessionStorage.getItem(${JSON.stringify(LITE_KEY)}))d.setAttribute('data-motion-tier','lite');}catch(e){}
})();`;
