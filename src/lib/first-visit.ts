// A first visit: someone opening Panna with nothing of Panna's on this device. They get a first look: a word card, open
// over the book, with the search box bright above it. On the front page (which is Today for everyone else) it is the day's
// hand-picked word (word-of-day.ts); on a shared link (/word/…) it is the word the link is for. Existing readers always
// have one of the reader keys below, so they are never treated as first-timers, even without the visited marker.
import type { FirstWord } from './types';

/** Written on the first visit: its time, so the next open of the front page shows Today. (Until December 2026 it was only
 *  '1', which reads as long ago.) */
export const VISITED_KEY = 'panna_visited';
/** What any reader who has used Panna on this device already has stored. */
export const READER_KEYS = ['panna_tours', 'panna_saved_words', 'panna_history', 'panna_recent_searches', 'panna_last_page', 'panna_settings'] as const;

/** The query parameters of a launch (src/lib/launch.ts): a share, voice or shortcut launch has its own flow. Any other
 * query (utm_source, fbclid from a shared link…) is still a first visit. */
export const LAUNCH_PARAMS = ['share_text', 'share_title', 'share_url', 'voice', 'open', 'missing'] as const;
/** Search engines and page testers render with empty storage: for them the front page stays Today. */
export const CRAWLER = /bot|crawler|spider|slurp|lighthouse/i;

const isLaunch = (search: string) => { const p = new URLSearchParams(search); return LAUNCH_PARAMS.some((k) => p.has(k)); };

/** A first visit: not a launch, and nothing stored. Blocked storage is never a first visit: Today shows, as before. */
export function isFirstVisit(get: (key: string) => string | null, search: string): boolean {
  if (isLaunch(search)) return false;
  try {
    if (get(VISITED_KEY) !== null) return false;
    return READER_KEYS.every((k) => {
      const v = get(k);
      return v === null || (k === 'panna_saved_words' && v === '[]');
    });
  } catch {
    return false;
  }
}

/** How long a first visit counts as the first session: nothing is offered until its third lookup (offers.ts). */
export const FIRST_SESSION = 4 * 60 * 60 * 1000;

/** Whether the first visit (what VISITED_KEY holds) was just now. A clock set back since then doesn't count. */
export function inFirstSession(visited: string | null, now: number): boolean {
  const at = Number(visited);
  return at > 0 && now >= at && now - at < FIRST_SESSION;
}

/** What the head script (first-visit-pre-paint.ts) asked for on a first visit to the front page: the day's word. `value`
 *  is there once it has been answered: null if it couldn't be had. */
export interface FirstWordAsk { promise: Promise<FirstWord | null>; value?: FirstWord | null }
declare global { interface Window { __pannaFirstWord?: FirstWordAsk } }
