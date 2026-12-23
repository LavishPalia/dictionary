'use client';

import { useRef, type ReactNode } from 'react';
import { Button, Card } from '@/components/ui';
import type { Offer } from '@/lib/offers';
import { DUR, EASE, exitMs, flyTo, isCovered, motionLevel, motionScale, useLastOpen, usePresence, visibleElement } from '@/lib/motion';

// The offer dock: one small card over whatever screen is showing (src/lib/offers.ts picks which), bottom right on
// desktop, above the bottom bar on phones. It never covers the word card, a sheet or a tour: the app hides it then.
// It slides away with the card it showed (offers.css).
export function OfferDock({ offer, hidden, children }: { offer: Offer | null; hidden: boolean; children: ReactNode }) {
  const open = !hidden && offer !== null;
  const dock = useRef<HTMLDivElement>(null);
  const presence = usePresence(open, exitMs(DUR.base), { ref: dock });
  const shown = useLastOpen(children, open);
  if (!presence) return null;
  return (
    <div ref={dock} className="offer-dock motion-fade" id="offer-dock" role="region" aria-label="Suggestion" data-state={presence} inert={presence === 'closing'}>
      {shown}
    </div>
  );
}

/**
 * N10: an offer put off with "Not now" shrinks and flies into the ⋯ button, where it can be found later, and ⋯ bumps once.
 * Call it before the offer is answered. Decoration, so only at Full motion; otherwise (and with ⋯ out of sight) the card
 * leaves with the dock's own exit. The card itself is hidden at once: a copy flies, and the dock goes (or shows the next
 * offer) as it would have.
 */
export function sendOfferToMenu(id: string): void {
  const card = document.getElementById(id);
  const menu = visibleElement('#menu-btn');
  if (!card || !menu || motionLevel() !== 'full' || typeof card.animate !== 'function' || isCovered(menu)) return;
  const k = motionScale();
  const from = card.getBoundingClientRect();
  const ghost = card.cloneNode(true) as HTMLElement;
  [ghost, ...Array.from(ghost.querySelectorAll('[id]'))].forEach((el) => el.removeAttribute('id'));
  ghost.inert = true;
  ghost.classList.add('motion-flying-card');
  ghost.style.width = `${from.width}px`;
  card.style.visibility = 'hidden';
  void flyTo(from, menu, ghost, { ms: 280 * k, lift: 24, scale: [0.58, 0.06], opacity: [0.73, 0.4], bump: { scale: 1.22, ms: 200 * k, easing: EASE.out, at: 0.4 } })
    // Still there after the flight (the answer couldn't be stored, so the same offer stays): it shows again.
    .then(() => { if (card.isConnected) card.style.removeProperty('visibility'); });
}

/** A first visit's card over the book: what to do with it. */
export function FirstVisitHint({ onTour, onDismiss }: { onTour: () => void; onDismiss: () => void }) {
  return (
    <Card className="today-card offer-card" id="first-visit-hint" aria-labelledby="first-visit-title">
      <span className="ui-label">New to Panna?</span>
      <p className="today-big" id="first-visit-title">Tap any word for its Hindi meaning</p>
      <p className="tour-hi" lang="hi">किसी भी शब्द को छुएँ — उसका हिंदी अर्थ दिखेगा।</p>
      <p className="today-muted">☆ saves it, and Panna quizzes you on it later.</p>
      <div className="today-actions">
        <Button variant="primary" id="first-visit-tour" onClick={onTour}>Take the 1-minute tour</Button>
        <Button id="first-visit-ok" onClick={onDismiss}>Got it</Button>
      </div>
    </Card>
  );
}
