'use client';

import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { readDesk, writeDesk } from '@/lib/desk';
import { EASE, haptic, liveExitMs, motionLevel } from '@/lib/motion';
import { localDate } from '@/lib/review';
import type { TodayWord } from '@/lib/today-words';

// What Today's notebook writes by hand (N1 words, N2 tick). Each moment is remembered in the desk's own storage key
// (src/lib/desk.ts), so a word, a tick or a square is only ever drawn once. Storage that is blocked or broken just
// means the desk shows its end state, as before.

/** How many words the notebook lists (the latest). */
export const NOTEBOOK_SHOWN = 4;
const INK_MS = 500, INK_GAP_MS = 120;
/** The desk scene fades in over 350 ms; ink waits for it, so the two never stack. */
const ARRIVE_MS = 380;

/** A roll of the count from an older number (N1): the old digit goes up and out, the new one comes up under it. */
export interface CountRoll { from: number; delay: number; id: number }

/** Writes in the words that are new since the notebook was last shown. `endMs` (a ref) is when the last one is finished
 *  (from now), for the tick to wait for. */
export function useNotebookInk(list: RefObject<HTMLUListElement | null>, words: TodayWord[], editing: boolean) {
  const [roll, setRoll] = useState<CountRoll | null>(null);
  // When the last word is done, in ms after the last change (a ref: the tick reads it in the same commit).
  const endMs = useRef(0);
  const mountedAt = useRef(0);
  useLayoutEffect(() => {
    const ul = list.current;
    if (editing || !ul) return;
    const now = performance.now();
    if (!mountedAt.current) mountedAt.current = now;
    const date = localDate(Date.now());
    const stored = readDesk().ink;
    const seen = new Set(stored?.date === date ? stored.words : []);
    const before = stored?.date === date ? stored.count : 0;
    const fresh = words.slice(-NOTEBOOK_SHOWN).filter((w) => !seen.has(w.normalized));
    const keys = words.map((w) => w.normalized);
    if (stored?.date !== date || stored.count !== words.length || stored.words.join('\n') !== keys.join('\n')) writeDesk({ ink: { date, words: keys, count: words.length } });
    endMs.current = 0;
    if (motionLevel() === 'off' || (!fresh.length && words.length <= before)) return;
    // Only the notebook's own arrival is waited for, once; later words (saved while it is open) start at once.
    const wait = Math.max(0, ARRIVE_MS - (now - mountedAt.current));
    const each = liveExitMs(INK_MS), gap = liveExitMs(INK_GAP_MS);
    let end = wait;
    fresh.forEach((w, i) => {
      const li = [...ul.children].find((c) => (c as HTMLElement).dataset.key === w.normalized);
      if (!li) return;
      li.animate([{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0)' }],
        { duration: each, delay: wait + i * (each + gap), easing: EASE.ink, fill: 'backwards' });
      end = wait + i * (each + gap) + each;
    });
    endMs.current = end;
    if (words.length > before) setRoll({ from: before, delay: end, id: Date.now() });
  }, [list, words, editing]);
  return { roll, endMs };
}

/** 'idle' not reached; 'pending' reached, not yet known to be new (hidden for that first frame); 'static' drawn;
 *  'play' being drawn now. */
export type TickPhase = 'idle' | 'pending' | 'static' | 'play';

/** The daily goal's tick (N2): drawn once per goal per day, `after` ms from now, with one 12 ms haptic as it starts.
 *  Motion Off: shown at once, no vibration. */
export function useGoalTick(reached: boolean, goal: number, after: () => number) {
  const [phase, setPhase] = useState<TickPhase>(reached ? 'pending' : 'idle');
  const [delay, setDelay] = useState(0);
  useLayoutEffect(() => {
    if (!reached) { setPhase('idle'); return; }
    const date = localDate(Date.now());
    const had = readDesk().ticks;
    const goals = had?.date === date ? had.goals : [];
    if (goals.includes(goal)) { setPhase('static'); return; }
    writeDesk({ ticks: { date, goals: [...goals, goal] } });
    if (motionLevel() === 'off') { setPhase('static'); return; }
    const wait = after() + 100;
    setDelay(wait);
    setPhase('play');
    const t = window.setTimeout(() => haptic(12), wait);
    return () => window.clearTimeout(t);
    // `after` is only read when the goal is first reached.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reached, goal]);
  return { phase, delay };
}
