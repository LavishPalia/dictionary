'use client';

import { useEffect, useRef, useState } from 'react';

// Motion helpers and tokens. Every animation in the app checks the reader's "reduce motion" setting: page turns
// become instant, the cover opens without swinging, and decorative flourishes are skipped.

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
/** --motion-scale for each Page-turn speed: every duration keeps pace with the reader's choice. Instant turns pages at
 *  once but leaves the rest of the motion as it is. */
export const MOTION_SCALE: Record<'slow' | 'realistic' | 'brisk' | 'instant', number> = { slow: 1.3, realistic: 1, brisk: 0.7, instant: 1 };

const QUERY = '(prefers-reduced-motion: reduce)';

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(QUERY).matches;
}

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

/**
 * Keeps something on screen while it leaves (C3). Returns 'open' while `open`, then 'closing' for the length of its
 * exit, then null: unmount it then. Put the result on the element as data-state, where the CSS plays the exit for
 * [data-state='closing'] (with --ease-in, forwards). Reopening during the exit makes it 'open' again at once; an exit
 * time of 0 unmounts at once. `exitTime` is the exit at Normal speed, e.g. exitMs(DUR.sheet); see liveExitMs.
 * Give the element the class motion-fade too: under reduced motion it then fades in and out over FADE_MS (motion.css).
 */
export function usePresence(open: boolean, exitTime: number): Presence {
  const [closing, setClosing] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    setClosing(!open && exitTime > 0);
  }
  useEffect(() => {
    if (!closing) return;
    const timer = window.setTimeout(() => setClosing(false), liveExitMs(exitTime) + EXIT_SLACK_MS);
    return () => window.clearTimeout(timer);
  }, [closing, exitTime]);
  return open ? 'open' : closing ? 'closing' : null;
}

/** What a closing element keeps showing: `value` while `open`, then the last value it had while open (its content
 *  often goes away the moment it closes, e.g. a toast's text or a sheet's sentence). */
export function useLastOpen<T>(value: T, open: boolean): T {
  const last = useRef(value);
  if (open) last.current = value;
  return last.current;
}

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia(QUERY);
    const update = () => setReduced(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return reduced;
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
 * A small star flies from `from` to the Saved button that is on screen (header on desktop, bottom bar on phones),
 * so the reader sees where saved words go. Skipped when motion is reduced or nothing to fly to is visible.
 */
export function flyToSaved(from: HTMLElement): void {
  if (prefersReducedMotion()) return;
  const target = visibleElement('#nav-saved-btn') ?? visibleElement('#open-bookmarks-btn');
  if (!target || typeof document.body.animate !== 'function') return;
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
  star.animate([
    { transform: `translate(${x0}px, ${y0}px) scale(1)`, opacity: 1 },
    { transform: `translate(${(x0 + x1) / 2}px, ${lift}px) scale(1.3)`, opacity: 1, offset: 0.45 },
    { transform: `translate(${x1}px, ${y1}px) scale(0.5)`, opacity: 0.2 },
  ], { duration: 650, easing: 'cubic-bezier(.4, 0, .2, 1)' }).finished
    .catch(() => undefined)
    .then(() => {
      star.remove();
      target.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.18)' }, { transform: 'scale(1)' }], { duration: 300, easing: 'ease-out' });
    });
}
