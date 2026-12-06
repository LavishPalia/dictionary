'use client';

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { deskCanRemember, readDesk, writeDesk } from '@/lib/desk';
import { EASE, haptic, liveExitMs, motionLevel, useArrivedDuring } from '@/lib/motion';
import { localDate } from '@/lib/review';
import type { TodayWord } from '@/lib/today-words';

// What Today's notebook writes by hand (N1 words, N2 tick). Each moment is remembered in the desk's own storage key
// (src/lib/desk.ts), so a word, a tick or a square is only ever drawn once, and only once the reader can see it
// (`seen`, src/lib/useSeen.ts). Storage that is blocked or broken means the desk shows its end state, never a replay.

/** How many words the notebook lists (the latest). */
export const NOTEBOOK_SHOWN = 4;
const INK_MS = 500, INK_GAP_MS = 120;
/** The desk scene fades in over 350 ms (desk.css); ink waits for it, so the two never stack. Brought in by a switch of
 *  screen (T3), the desk has no fade of its own and the notebook is not seen (useSeen) until the switch is over. */
const ARRIVE_MS = 380;

/** A roll of the count from an older number (N1): the old digit goes up and out, the new one comes up under it. */
export interface CountRoll { from: number; delay: number; id: number }

/** Writes in the words that are new since the notebook was last shown. `endMs` (a ref) is when the last one is finished
 *  (from now), for the tick to wait for. */
export function useNotebookInk(list: RefObject<HTMLUListElement | null>, words: TodayWord[], editing: boolean, seen: boolean) {
  const [roll, setRoll] = useState<CountRoll | null>(null);
  // When the last word is done, in ms after the last change (a ref: the tick reads it in the same commit).
  const endMs = useRef(0);
  const mountedAt = useRef(0);
  const switched = useArrivedDuring('place');
  useLayoutEffect(() => {
    const ul = list.current;
    if (editing || !ul || !seen) return;
    const now = performance.now();
    if (!mountedAt.current) mountedAt.current = now;
    const date = localDate(Date.now());
    const stored = readDesk().ink;
    const shown = new Set(stored?.date === date ? stored.words : []);
    const before = stored?.date === date ? stored.count : 0;
    const fresh = words.slice(-NOTEBOOK_SHOWN).filter((w) => !shown.has(w.normalized));
    const keys = words.map((w) => w.normalized);
    const changed = stored?.date !== date || stored.count !== words.length || stored.words.join(',') !== keys.join(',');
    const save = () => writeDesk({ ink: { date, words: keys, count: words.length } });
    endMs.current = 0;
    // The cheap question first: is anything new? Only then is storage probed.
    if ((!fresh.length && words.length <= before) || motionLevel() === 'off' || !deskCanRemember()) { if (changed) save(); return; }
    // Only the notebook's own arrival is waited for, once; later words (saved while it is open) start at once.
    const wait = switched ? 0 : Math.max(0, ARRIVE_MS - (now - mountedAt.current));
    const each = liveExitMs(INK_MS), gap = liveExitMs(INK_GAP_MS);
    let end = wait;
    const anims: Animation[] = [];
    fresh.forEach((w, i) => {
      const li = [...ul.children].find((c) => (c as HTMLElement).dataset.key === w.normalized);
      if (!li) return;
      anims.push(li.animate([{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0)' }],
        { duration: each, delay: wait + i * (each + gap), easing: EASE.ink, fill: 'backwards' }));
      end = wait + i * (each + gap) + each;
    });
    endMs.current = end;
    if (words.length > before) setRoll({ from: before, delay: end, id: Date.now() });
    // Remembered when the writing starts, not at first sight: leaving Today before then loses nothing.
    let started = false;
    const begin = () => { started = true; if (changed) save(); };
    if (wait === 0) { begin(); return; }
    const t = window.setTimeout(begin, wait);
    return () => { if (!started) { window.clearTimeout(t); anims.forEach((x) => x.cancel()); } };
  }, [list, words, editing, seen, switched]);
  // The roll is over after its delay and the 220 ms turn; it must not be there to replay when the notebook is rebuilt.
  useEffect(() => {
    if (!roll) return;
    const t = window.setTimeout(() => setRoll(null), roll.delay + 260);
    return () => window.clearTimeout(t);
  }, [roll]);
  return { roll, endMs };
}

/** 'idle' not reached; 'pending' reached, not yet known to be new (hidden for that first frame); 'static' drawn;
 *  'play' being drawn now. */
export type TickPhase = 'idle' | 'pending' | 'static' | 'play';

/** The daily goal's tick (N2): drawn once per goal per day once seen, `after` ms from then, with one 12 ms haptic as it starts.
 *  Motion Off: shown at once, no vibration. */
export function useGoalTick(reached: boolean, goal: number, after: () => number, seen: boolean) {
  const [phase, setPhase] = useState<TickPhase>(reached ? 'pending' : 'idle');
  const [delay, setDelay] = useState(0);
  useLayoutEffect(() => {
    if (!reached) { setPhase('idle'); return; }
    const date = localDate(Date.now());
    const had = readDesk().ticks;
    const goals = had?.date === date ? had.goals : [];
    if (goals.includes(goal)) { setPhase('static'); return; }
    if (!seen) { setPhase('pending'); return; }
    const remember = () => writeDesk({ ticks: { date, goals: [...goals, goal] } });
    if (motionLevel() === 'off' || !deskCanRemember()) { remember(); setPhase('static'); return; }
    const wait = after() + 100;
    setDelay(wait);
    setPhase('play');
    // Remembered when the drawing starts, so a re-run of this effect (React's dev double run) still draws it.
    const t = window.setTimeout(() => { remember(); haptic(12); }, wait);
    // Once drawn it is static, so rebuilding the notebook (closing the goal editor) does not draw it again.
    const done = window.setTimeout(() => setPhase('static'), wait + 650);
    return () => { window.clearTimeout(t); window.clearTimeout(done); };
    // `after` is only read when the goal is first reached.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reached, goal, seen]);
  return { phase, delay };
}
