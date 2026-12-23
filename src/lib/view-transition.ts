'use client';

import { useState } from 'react';
import { flushSync } from 'react-dom';

// View Transitions: moving between places (T3, kind 'place') and the headword gliding into the word card (W6, 'glide').
// One runs at a time, and nothing is left behind: <html data-vt="kind"> (and any extra marks) says which is running, for
// motion.css, and the elements it names carry their names only while it runs. Browsers without View Transitions, and a
// hidden tab, just make the change.

export type TransitionKind = 'place' | 'glide';

export interface TransitionOptions {
  /** Elements named for the old picture only, as [element, view-transition-name]: the glide's source headword. Taken
   *  off again before the new picture is taken (so the card's own title can carry the same name), and whenever the
   *  transition ends early. */
  from?: Array<[HTMLElement, string]>;
  /** Extra attributes on <html> while it runs (data-vt-slide). */
  marks?: Record<string, string>;
}

interface Running {
  kind: TransitionKind;
  vt: ViewTransition;
  /** Makes its change, once (the browser calls it too, even for a transition cut short). Not flushed by itself. */
  run: () => void;
  /** Takes its names and marks off, once. */
  clean: () => void;
}

let running: Running | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

/** Whether this browser has View Transitions (Chromium, Safari 18). */
export function viewTransitionsWork(): boolean {
  return typeof document !== 'undefined' && typeof document.startViewTransition === 'function';
}

/** A transition of `kind` (any kind, without one) is running: started and not yet finished. */
export function transitionRunning(kind?: TransitionKind): boolean {
  return running !== null && (kind === undefined || running.kind === kind);
}

/** Calls `listener` whenever a transition starts or ends; returns the unsubscribe. */
export function subscribeTransitions(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Calls `done` once no transition of `kind` is running (at once, synchronously, when none is). Returns a cancel. */
export function whenTransitionDone(done: () => void, kind?: TransitionKind): () => void {
  if (!transitionRunning(kind)) { done(); return () => {}; }
  const stop = subscribeTransitions(() => { if (!transitionRunning(kind)) { stop(); done(); } });
  return stop;
}

/** Resolves once the running transition of `kind` has made its change ('update'), or has finished ('finish'); at once
 *  when none is running. */
export function transitionSettled(kind: TransitionKind, phase: 'update' | 'finish'): Promise<void> {
  const r = running;
  if (!r || r.kind !== kind) return Promise.resolve();
  if (phase === 'update') return r.vt.updateCallbackDone.catch(() => undefined);
  return new Promise((resolve) => { whenTransitionDone(resolve, kind); });
}

/** True for a component that mounted while a transition of `kind` was running: it arrived inside it (Today's desk then
 *  drops its own fade-in, which the switch's cross-fade already plays). Fixed for the component's life. */
export function useArrivedDuring(kind: TransitionKind): boolean {
  const [arrived] = useState(() => transitionRunning(kind));
  return arrived;
}

/**
 * Makes the change `update` (React state; committed at once with flushSync) inside a View Transition of `kind`. One at a
 * time: a transition still running is cut short first (its names and marks taken off at once, its change made before
 * this one's), so two never name the same element or overlap. Without View Transitions, or with the tab hidden,
 * `update` runs at once and null is returned.
 */
export function runTransition(kind: TransitionKind, update: () => void, { from = [], marks = {} }: TransitionOptions = {}): ViewTransition | null {
  if (!viewTransitionsWork() || document.visibilityState !== 'visible') { update(); return null; }
  const before = running;
  if (before) { before.vt.skipTransition(); before.clean(); }
  const html = document.documentElement;
  let cleaned = false;
  const unname = () => from.forEach(([el]) => el.style.removeProperty('view-transition-name'));
  const clean = () => {
    if (cleaned) return;
    cleaned = true;
    unname();
    html.removeAttribute('data-vt');
    Object.keys(marks).forEach((name) => html.removeAttribute(name));
  };
  let applied = false;
  const run = () => {
    if (applied) return;
    applied = true;
    unname();
    before?.run();
    update();
  };
  html.setAttribute('data-vt', kind);
  Object.entries(marks).forEach(([name, value]) => html.setAttribute(name, value));
  from.forEach(([el, name]) => el.style.setProperty('view-transition-name', name));
  let vt: ViewTransition;
  try {
    vt = document.startViewTransition(() => flushSync(run));
  } catch {
    clean();
    flushSync(run);
    return null;
  }
  const me: Running = { kind, vt, run, clean };
  running = me;
  // Cut short (another one started, a duplicate name, the tab hidden) only rejects `ready`: that is not an error here.
  vt.ready.catch(() => undefined);
  vt.updateCallbackDone.catch(() => undefined);
  vt.finished.catch(() => undefined).then(() => {
    clean();
    if (running === me) { running = null; changed(); }
  });
  changed();
  return vt;
}
