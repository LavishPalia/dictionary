'use client';

import { DUR, EASE, motionLevel, motionScale } from './motion';
import { DUEL_ENTRY_FRESH_MS, DUEL_ENTRY_KEY, DUEL_ENTRY_OPT_IN, DUEL_ENTRY_STYLE } from './duel-entry-pre-paint';

// D1: Play on Today opens the Duel home (/play, a page of its own) through a cross-document View Transition (Chromium,
// Safari 18.2): the DUEL tiles on Today's card glide onto the home's mini board while the page cross-fades under them.
// Calm: the cross-fade only. Off, and browsers without these transitions: a plain navigation, as before.
//
// Only this navigation takes part. Today opts in (a <style>) as Play is tapped and skips any other navigation that leaves
// meanwhile (pageswap); /play's head script (DUEL_ENTRY_PRE_PAINT) opts in only when Today asked, through sessionStorage.
// The Duel draws itself in the browser once its puzzles have loaded, so its first frame is bare: Today's picture is held
// until the home's mini board is drawn (at most HOLD_MS), then the glide and the cross-fade run (motion.css). The Duel's own
// code is not touched: this side looks for its #duel-hero .mini.

/** The tiles' name on Today's side (only Today's picture has them). */
const TILES = 'duel-tiles';
/** The longest Today's picture is held while the Duel draws its home, from the new page's first frame. */
const HOLD_MS = 650;
/** By now the hold's own fade (motion.css, a fallback should the script never let go) has begun: it is left to finish. */
const TOO_LATE_MS = 850;
const MINI = '#duel-hero .mini';
/** The home gave up loading (offline, an error): there will be no board, so nothing is worth waiting for. */
const FAILED = '.duel-load-error';

interface Entry { vt: ViewTransition; level: 'full' | 'calm'; tiles: [number, number] | null; at: number }
declare global { interface Window { __pannaDuelEntry?: Entry | null } }

const isDuelHome = (url: string | undefined): boolean => {
  try { return url !== undefined && /^\/play\/?$/.test(new URL(url, location.href).pathname); } catch { return false; }
};

/** Play was tapped on Today, its click not yet acted on. `tiles`: the DUEL tiles on Today's card, if they are on screen.
 *  The link itself still navigates. */
export function leaveForDuel(event: MouseEvent, tiles: HTMLElement | null): void {
  const level = motionLevel();
  if (level === 'off' || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  if (!('onpagereveal' in window) || document.getElementById(DUEL_ENTRY_STYLE)) return;
  const style = document.createElement('style');
  style.id = DUEL_ENTRY_STYLE;
  style.textContent = DUEL_ENTRY_OPT_IN;
  document.head.appendChild(style);
  const box = level === 'full' ? tiles?.getBoundingClientRect() : undefined;
  if (box) tiles!.style.setProperty('view-transition-name', TILES);
  try {
    sessionStorage.setItem(DUEL_ENTRY_KEY, JSON.stringify({ level, at: Date.now(), tiles: box ? [box.width, box.height] : null }));
  } catch { /* the Duel then has no transition to run */ }
  // Any other navigation that leaves meanwhile has no transition.
  const swap = (e: PageSwapEvent) => { if (e.viewTransition && !isDuelHome(e.activation?.entry.url ?? undefined)) e.viewTransition.skipTransition(); };
  // Back on Today from the back-forward cache: as it was. (A navigation that never happens is undone by the timer.)
  const back = (e: PageTransitionEvent) => { if (e.persisted) clean(); };
  const clean = () => {
    style.remove();
    tiles?.style.removeProperty('view-transition-name');
    removeEventListener('pageswap', swap);
    removeEventListener('pageshow', back);
    window.clearTimeout(timer);
  };
  addEventListener('pageswap', swap);
  addEventListener('pageshow', back);
  const timer = window.setTimeout(clean, DUEL_ENTRY_FRESH_MS);
}

/**
 * On /play: once the Duel home has drawn its mini board (or after HOLD_MS), lets Today's held picture go (at once if the home shows its load error). The page
 * cross-fades, and at Full the tiles glide onto the board, fading as they land. Nothing happens unless the page arrived
 * through Today's transition. Returns a stop for an unmounting caller.
 */
export function landDuelEntry(): () => void {
  const entry = window.__pannaDuelEntry;
  if (entry === undefined && document.getElementById(DUEL_ENTRY_STYLE)) {
    // Opted in but not revealed yet (this ran before the page's first frame): once it is. The head script's listener,
    // added first, has set the entry by then.
    let stop = () => {};
    const revealed = () => { stop = landDuelEntry(); };
    addEventListener('pagereveal', revealed, { once: true });
    return () => { removeEventListener('pagereveal', revealed); stop(); };
  }
  if (!entry) return () => {};
  const html = document.documentElement;
  const board = () => document.querySelector<HTMLElement>(MINI);
  let done = false;
  const go = () => {
    if (done) return;
    done = true;
    stop();
    if (window.__pannaDuelEntry !== entry || performance.now() - entry.at > TOO_LATE_MS) return;
    const mini = board();
    if (entry.level === 'full' && entry.tiles && mini) {
      // The tiles' box, scaled to the board's width and centred on it (the group's transform-origin is its top left).
      const [w, h] = entry.tiles, r = mini.getBoundingClientRect(), s = r.width / w;
      try {
        const glide = html.animate([{ transform: `translate(${r.left + (r.width - w * s) / 2}px, ${r.top + (r.height - h * s) / 2}px) scale(${s})` }],
          { pseudoElement: `::view-transition-group(${TILES})`, duration: DUR.sheet * motionScale(), easing: EASE.ink, fill: 'forwards' });
        const drop = () => glide.cancel();
        entry.vt.finished.then(drop, drop);
      } catch { /* the tiles weren't pictured: the cross-fade alone */ }
    }
    html.removeAttribute('data-vt-hold');
  };
  const watch = new MutationObserver(() => { if (board() || document.querySelector(FAILED)) go(); });
  watch.observe(document.body, { childList: true, subtree: true });
  const timer = window.setTimeout(go, Math.max(0, HOLD_MS - (performance.now() - entry.at)));
  const stop = () => { watch.disconnect(); window.clearTimeout(timer); };
  if (board() || document.querySelector(FAILED)) go();
  return stop;
}
