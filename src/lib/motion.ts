'use client';

import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { isLite, motionLevel, osReducesMotion, prefersReducedMotion, subscribeMotion, type MotionLevel } from './motion-level';

// Motion helpers and tokens. Every animation in the app checks the motion level (motion-level.ts): under Off (the
// reader's choice, or the device's "reduce motion" setting) page turns become instant, the cover opens without swinging
// and what comes and goes fades; under Calm decorative flourishes are skipped.
export {
  applyMotionChoice, goLite, haptic, isLite, MOTION_PRE_PAINT, MOTION_SCALE, motionLevel, osReducesMotion, prefersReducedMotion,
  readMotionLevel, subscribeMotion, turnRanSlow, watchTurn, type MotionLevel,
} from './motion-level';
export {
  runTransition, subscribeTransitions, transitionRunning, transitionSettled, useArrivedDuring, viewTransitionsWork,
  whenTransitionDone, type TransitionKind, type TransitionOptions,
} from './view-transition';

/**
 * The motion tokens, mirroring the --dur-* and --ease-* custom properties in globals.css. New motion uses these, never
 * new numbers. Durations are in ms at Normal speed; in CSS they are multiplied by --motion-scale.
 */
export const DUR = { press: 90, quick: 150, base: 220, sheet: 260, calm: 700 } as const;
/** When motion is reduced, whatever comes and goes (sheets, panels, toasts, tips) fades over this instead of moving
 *  (--dur-fade; not scaled by the Page-turn speed). */
export const FADE_MS = 120;
export const EASE = {
  out: 'cubic-bezier(.2, .8, .2, 1)', // anything arriving
  in: 'cubic-bezier(.4, 0, 1, 1)', // anything leaving
  ink: 'cubic-bezier(.3, .7, .3, 1)', // ink, folds, the headword glide
  stamp: 'cubic-bezier(.3, 1.6, .5, 1)', // stamps and springs
} as const;
/** An exit takes 70% of its entrance (a sheet: 260 ms in, 182 ms out). */
export const exitMs = (ms: number): number => Math.round(ms * 0.7);
/** How long an exit of `ms` (at Normal speed) takes right now: scaled by the Page-turn speed (--motion-scale on <html>),
 *  or the plain fade when motion is reduced. 0 stays 0. */
export function liveExitMs(ms: number): number {
  if (ms <= 0) return 0;
  if (prefersReducedMotion()) return FADE_MS;
  const scale = typeof document === 'undefined' ? 1 : parseFloat(document.documentElement.style.getPropertyValue('--motion-scale'));
  return ms * (scale > 0 ? scale : 1);
}

// A CSS animation starts on the frame after the change that starts it; this waits for that frame, so an exit is never
// cut short. The element has already finished leaving by then, so the extra time is never seen.
const EXIT_SLACK_MS = 34;

export type Presence = 'open' | 'closing' | null;

export interface PresenceOptions {
  /** The element that carries data-state. Given, the exit ends as soon as everything in it has finished playing
   *  (animationend), with the exit time as the cap; without it, on the timer. */
  ref?: RefObject<HTMLElement | null>;
  /** It covers the page while on screen or leaving (a sheet): it is counted in the overlay store (overlaysShown), and
   *  what waits for the page to show again (the Saved count) waits for it. */
  covers?: boolean;
}

/**
 * Keeps something on screen while it leaves (C3). Returns 'open' while `open`, then 'closing' for the length of its
 * exit, then null: unmount it then. Put the result on the element as data-state, where the CSS plays the exit for
 * [data-state='closing'] (with --ease-in, forwards). Reopening during the exit makes it 'open' again at once; an exit
 * time of 0 unmounts at once. `exitTime` is the exit at Normal speed, e.g. exitMs(DUR.sheet); see liveExitMs.
 * Give the element the class motion-fade too: under reduced motion it then fades in and out over FADE_MS (motion.css).
 * Pass `ref` (the same element) so the exit ends when its animations do; see PresenceOptions.
 */
export function usePresence(open: boolean, exitTime: number, { ref, covers = false }: PresenceOptions = {}): Presence {
  const [closing, setClosing] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    setClosing(!open && exitTime > 0);
  }
  useEffect(() => {
    if (!closing) return;
    const end = () => setClosing(false);
    const timer = window.setTimeout(end, liveExitMs(exitTime) + EXIT_SLACK_MS);
    const el = ref?.current;
    if (!el) return () => window.clearTimeout(timer);
    // Over once no CSS animation in it still plays (a loop never ends, and transitions send no animationend: the timer
    // covers those). getAnimations() brings styles up to date first, so an exit that has not drawn its first frame yet
    // is already counted.
    const onEnd = () => {
      const playing = el.getAnimations({ subtree: true }).some((a) => 'animationName' in a && a.playState === 'running'
        && a.effect?.getComputedTiming().iterations !== Infinity);
      if (!playing) end();
    };
    el.addEventListener('animationend', onEnd);
    return () => { window.clearTimeout(timer); el.removeEventListener('animationend', onEnd); };
  }, [closing, exitTime, ref]);
  const shown = open || closing;
  useEffect(() => (covers && shown ? holdOverlay() : undefined), [covers, shown]);
  return open ? 'open' : closing ? 'closing' : null;
}

// ── The overlay store: what covers the page (sheets) while on screen or leaving ──
let overlays = 0;
const overlayListeners = new Set<() => void>();
function holdOverlay(): () => void {
  overlays++;
  overlayListeners.forEach((listener) => listener());
  return () => { overlays--; overlayListeners.forEach((listener) => listener()); };
}

/** How many page-covering overlays (usePresence with `covers`: sheets) are on screen or on their way out. */
export function overlaysShown(): number {
  return overlays;
}

/** Calls `listener` whenever an overlay comes or goes; returns the unsubscribe. */
export function subscribeOverlays(listener: () => void): () => void {
  overlayListeners.add(listener);
  return () => { overlayListeners.delete(listener); };
}

/**
 * Calls `done` once no page-covering overlay is on screen or leaving. With none counted (something else covers the
 * page), it calls `done` after `capMs` instead of waiting on the screen. Returns a cancel.
 */
export function whenOverlaysGone(done: () => void, capMs = 1000): () => void {
  let timer = 0;
  const finish = () => { stop(); window.clearTimeout(timer); done(); };
  const stop = subscribeOverlays(() => { if (overlays === 0) finish(); });
  if (overlays === 0) timer = window.setTimeout(finish, capMs);
  return () => { stop(); window.clearTimeout(timer); };
}

/** What a closing element keeps showing: `value` while `open`, then the last value it had while open (its content
 *  often goes away the moment it closes, e.g. a toast's text or a sheet's sentence). */
export function useLastOpen<T>(value: T, open: boolean): T {
  const last = useRef(value);
  if (open) last.current = value;
  return last.current;
}

/** The motion level, kept up to date (Full while the server renders and until hydration). */
export function useMotionLevel(): MotionLevel {
  return useSyncExternalStore(subscribeMotion, motionLevel, () => 'full');
}

/** Motion is Off: the reader chose it, or the device asks for less motion. */
export function useReducedMotion(): boolean {
  return useMotionLevel() === 'off';
}

/** The device itself asks for less motion (so the reader can't choose more). */
export function useOsReducedMotion(): boolean {
  return useSyncExternalStore(subscribeMotion, osReducesMotion, () => false);
}

/** On the lite tier (a turn ran slow this session). */
export function useLite(): boolean {
  return useSyncExternalStore(subscribeMotion, isLite, () => false);
}

/** The first element matching `selector` that is actually on screen (the desktop book also renders hidden copies). */
export function visibleElement(selector: string, test: (el: HTMLElement) => boolean = () => true): HTMLElement | null {
  for (const el of Array.from(document.querySelectorAll<HTMLElement>(selector))) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && getComputedStyle(el).visibility !== 'hidden' && test(el)) return el;
  }
  return null;
}

/**
 * Something other than the dimming scrim sits over `el`'s centre (on desktop the 460 px word panel hides the header's
 * Saved button), so nothing done to `el` can be seen.
 */
export function isCovered(el: HTMLElement): boolean {
  const r = el.getBoundingClientRect();
  if (r.width === 0 || r.height === 0) return true;
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  if (!hit || el.contains(hit)) return false;
  return !hit.classList.contains('ui-scrim'); // the scrim only dims what is under it
}

// The flight in progress, if any: the Saved count waits for the star to land before it ticks (N3).
let landing: Promise<void> | null = null;
/** Resolves when the star flying to Saved lands; null when none is in flight. */
export function starLanding(): Promise<void> | null {
  return landing;
}

/**
 * A small star flies from `from` to the Saved button that is on screen (header on desktop, bottom bar on phones),
 * so the reader sees where saved words go. Decoration: only at Full motion, and only when there is somewhere to fly to
 * and the button is not hidden under a panel (then the count ticks when the panel closes instead).
 */
export function flyToSaved(from: HTMLElement): void {
  if (motionLevel() !== 'full') return;
  const target = visibleElement('#nav-saved-btn') ?? visibleElement('#open-bookmarks-btn');
  if (!target || typeof document.body.animate !== 'function' || isCovered(target)) return;
  const a = from.getBoundingClientRect();
  const b = target.getBoundingClientRect();
  const star = document.createElement('div');
  star.className = 'motion-flying-star';
  star.setAttribute('aria-hidden', 'true');
  star.textContent = '★';
  document.body.appendChild(star);
  const [x0, y0] = [a.left + a.width / 2 - 12, a.top + a.height / 2 - 12];
  const [x1, y1] = [b.left + b.width / 2 - 12, b.top + b.height / 2 - 12];
  const lift = Math.min(y0, y1) - 60;
  const flight = star.animate([
    { transform: `translate(${x0}px, ${y0}px) scale(1)`, opacity: 1 },
    { transform: `translate(${(x0 + x1) / 2}px, ${lift}px) scale(1.3)`, opacity: 1, offset: 0.45 },
    { transform: `translate(${x1}px, ${y1}px) scale(0.5)`, opacity: 0.2 },
  ], { duration: 650, easing: 'cubic-bezier(.4, 0, .2, 1)' }).finished.catch(() => undefined);
  const mine: Promise<void> = flight.then(() => {
    star.remove();
    target.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.18)' }, { transform: 'scale(1)' }], { duration: 300, easing: 'ease-out' });
  });
  landing = mine;
  void mine.then(() => { if (landing === mine) landing = null; });
}
