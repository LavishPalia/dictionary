'use client';

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { deskCanRemember, readDesk, writeDesk } from '@/lib/desk';
import { EASE, liveExitMs, motionLevel } from '@/lib/motion';
import { localDate } from '@/lib/review';
import { useSeen } from '@/lib/useSeen';
import type { CalendarDay, Progress } from '@/lib/progress';

const SEGMENTS = [
  { key: 'mastered', label: 'mastered' },
  { key: 'learning', label: 'learning' },
  { key: 'new', label: 'new' },
] as const;

export const progressText = (p: Progress) =>
  SEGMENTS.map((s) => `${p[s.key]} ${s.label}`).join(', ');

/** Saved words by status: a bar in three parts, and the counts as text (the bar alone says nothing to a screen reader). */
export function ProgressBar({ progress, surface = 'paper', id }: { progress: Progress; surface?: 'paper' | 'desk'; id?: string }) {
  return (
    <div className={`progress progress--${surface}`} id={id}>
      <div className="progress-bar" role="img" aria-label={`Saved words: ${progressText(progress)}`}>
        {SEGMENTS.map((s) => progress[s.key] > 0 && (
          <span key={s.key} className={`progress-seg progress-seg--${s.key}`} style={{ flexGrow: progress[s.key] }} />
        ))}
      </div>
      <ul className="progress-legend" aria-hidden="true">
        {SEGMENTS.map((s) => (
          <li key={s.key}><span className={`progress-dot progress-seg--${s.key}`} /><b>{progress[s.key]}</b> {s.label}</li>
        ))}
      </ul>
    </div>
  );
}

/** Today's square fills with green ink from the bottom (N6), the first time it is seen after the day's first review.
 *  'pending': blank from the first paint until it is seen; 'inking': the fill grows. */
function useSquareInk(on: boolean) {
  const ref = useRef<HTMLSpanElement>(null);
  const [phase, setPhase] = useState<'idle' | 'pending' | 'inking'>('idle');
  const seen = useSeen(ref, 0.6);
  useLayoutEffect(() => {
    if (!on) { setPhase('idle'); return; }
    // Storage that can't remember would replay this on every visit: show the square filled instead.
    if (readDesk().square === localDate(Date.now()) || !deskCanRemember()) return;
    setPhase((p) => (p === 'idle' ? 'pending' : p));
  }, [on]);
  useLayoutEffect(() => {
    if (phase !== 'pending' || !seen) return;
    writeDesk({ square: localDate(Date.now()) });
    setPhase(motionLevel() === 'off' ? 'idle' : 'inking');
  }, [phase, seen]);
  // The fill is a child that exists only while it grows; the square's own colour waits for it.
  useEffect(() => {
    if (phase !== 'inking') return;
    const fill = ref.current?.querySelector('.calendar-fill');
    if (!fill) { setPhase('idle'); return; }
    const a = fill.animate([{ transform: 'scaleY(0)' }, { transform: 'scaleY(1)' }], { duration: liveExitMs(400), easing: EASE.out, fill: 'both' });
    const end = () => setPhase('idle');
    a.onfinish = end; a.oncancel = end;
    return () => { a.onfinish = a.oncancel = null; a.cancel(); };
  }, [phase]);
  return { ref, phase };
}

/** The last 30 days, one mark per day, filled on days with a review; today is outlined. `inkToday`: on Today, today's
 *  square is filled with ink once, the first time it is seen after a review. */
export function ReviewCalendar({ days, id, inkToday = false }: { days: CalendarDay[]; id?: string; inkToday?: boolean }) {
  const last = days[days.length - 1];
  const square = useSquareInk(inkToday && Boolean(last?.today && last.reviewed));
  const count = days.filter((d) => d.reviewed).length;
  const fmt = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  return (
    <div className="calendar" id={id}>
      <div className="calendar-days" role="img" aria-label={`Reviewed on ${count} of the last ${days.length} days${days[days.length - 1]?.reviewed ? ', including today' : ''}`}>
        {days.map((d) => (
          <span key={d.date} ref={d === last ? square.ref : undefined}
            className={`calendar-day${d.reviewed ? ' calendar-day--on' : ''}${d.today ? ' calendar-day--today' : ''}${d === last && square.phase !== 'idle' ? ' calendar-day--inking' : ''}`}
            title={`${fmt(d.date)}${d.reviewed ? ': reviewed' : ''}`}>
            {d === last && square.phase === 'inking' && <i className="calendar-fill" />}
          </span>
        ))}
      </div>
      <div className="calendar-caption" aria-hidden="true">
        <span>{fmt(days[0].date)}</span>
        <span>Reviewed on {count} of the last {days.length} days</span>
        <span>Today</span>
      </div>
    </div>
  );
}
