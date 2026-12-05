'use client';

import { forwardRef, useRef, type CSSProperties } from 'react';
import { useSeen } from '@/lib/useSeen';
import { useGoalTick } from './useDeskInk';

const MAX_MARKS = 10;

// The phone's goal: "Today's words · 3 of 10" with tally marks (at most 10, scaled to the goal). A tap opens the
// editor as a card under the strip.
export const GoalChip = forwardRef<HTMLButtonElement, { count: number; goal: number; open: boolean; onToggle: () => void }>(
  function GoalChip({ count, goal, open, onToggle }, ref) {
    const marks = Math.min(goal, MAX_MARKS);
    // The goal met: the fifth stroke strikes through the four (N2). The phone has no notebook page, so no tick.
    const tally = useRef<HTMLSpanElement>(null);
    const struck = useGoalTick(count >= goal, goal, () => 250, useSeen(tally));
    const lit = Math.min(marks, Math.floor((Math.min(count, goal) / goal) * marks));
    return (
      <button type="button" ref={ref} className="desk-goal-chip" id="desk-goal-chip" aria-expanded={open} aria-controls="desk-goal-editor"
        onClick={onToggle}>
        <span>
          <span className="desk-goal-chip-label">Today’s words</span>
          <span className="desk-goal-chip-count">{count}<small> of {goal}</small></span>
          <span className="ui-visually-hidden">, change the goal</span>
        </span>
        <span ref={tally} className={`desk-goal-tally${struck.phase !== 'idle' ? ' desk-goal-tally--struck' : ''}`} data-phase={struck.phase}
          style={{ '--tick-delay': `${struck.delay}ms`, '--strike-w': `${(marks % 5 || 5) * 6 + 1}px` } as CSSProperties} aria-hidden="true">
          {Array.from({ length: marks }, (_, i) => <i key={i} className={`${i < lit ? 'on' : ''}${i % 5 === 4 ? ' five' : ''}`} />)}
        </span>
      </button>
    );
  });
