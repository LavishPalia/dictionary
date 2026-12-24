'use client';

import { Button, Sheet } from '@/components/ui';
import { ChevronIcon } from '@/components/ui/icons';
import { TOURS, tourById, type TourId, type ToursState } from '@/lib/tours';

// ⋯ → Guided tours: every tour, with a tick once seen, and the switch for one-time tips.
export function ToursSheet({ open, state, onClose, onStart, onTipsAgain, onTipsOff, onOpenGuide }: {
  open: boolean;
  state: ToursState;
  onClose: () => void;
  onStart: (id: TourId) => void;
  onTipsAgain: () => void;
  onTipsOff: () => void;
  onOpenGuide: () => void;
}) {
  const anyTipShown = Object.keys(state.tips).length > 0;
  return (
    <Sheet open={open} onClose={onClose} title="Guided tours" id="tours-sheet" returnFocusTo={() => document.getElementById('menu-btn')}>
      <ul className="tours-list">
        {TOURS.map((tour) => (
          <li key={tour.id}>
            <button type="button" className="tours-item" id={`tour-start-${tour.id}`} onClick={() => onStart(tour.id)}>
              <span className="tours-item-text">
                <span className="tours-item-title">{tour.title}</span>
                <span className="tours-item-sub">{tour.en} · {tourById(tour.id).steps.length} steps</span>
                <span className="tours-item-hi" lang="hi">{tour.hi}</span>
              </span>
              {state.seen[tour.id] && <span className="tours-seen">✓ Seen</span>}
              <ChevronIcon />
            </button>
          </li>
        ))}
        <li>
          <a className="tours-item" id="tour-start-duel" href="/play/game/first?fresh=1">
            <span className="tours-item-text">
              <span className="tours-item-title">Panna Duel</span>
              <span className="tours-item-sub">Your first duel: a small board, with a guide · 2 minutes</span>
              <span className="tours-item-hi" lang="hi">पहला खेल: छोटा बोर्ड, कदम-कदम पर मदद।</span>
            </span>
            <ChevronIcon />
          </a>
        </li>
      </ul>
      <div className="tours-foot">
        <span className="tours-note">
          {state.tipsOff ? 'Tips are off.' : 'Short tips appear the first time you use something.'}
        </span>
        {state.tipsOff || anyTipShown
          ? <Button size="small" id="tips-again-btn" onClick={onTipsAgain}>Show tips again</Button>
          : <Button size="small" id="tips-off-sheet-btn" onClick={onTipsOff}>Turn off tips</Button>}
      </div>
      <button type="button" className="lookup-link tour-howlink" id="tours-learn-link" onClick={() => { onClose(); onOpenGuide(); }}>How to learn with Panna ›</button>
    </Sheet>
  );
}
