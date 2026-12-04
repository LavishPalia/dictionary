'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, IconButton } from '@/components/ui';
import { DUR, exitMs, isCovered, liveExitMs, motionLevel, starLanding } from '@/lib/motion';
import { BookIcon, CardsIcon, MoreIcon, PlayIcon, StarIcon, SunIcon } from '@/components/ui/icons';

// Top bar. Desktop: wordmark, search, Book, Today, Saved, Review, Play, ⋯. Phones: search and ⋯ only (Saved lives in the bottom bar).
// Which layout shows is decided in CSS at the same 1024px breakpoint the book uses.
export function AppHeader({ search, savedCount, onOpenBook, onOpenToday, onOpenSaved, onOpenReview, section, dueCount, onOpenMenu, menuOpen, showPlay }: {
  search: ReactNode;
  /** The way into Panna Duel (a page of its own at /play), hidden on production until launch. */
  showPlay: boolean;
  onOpenBook: () => void;
  onOpenToday: () => void;
  savedCount: number;
  onOpenSaved: () => void;
  onOpenReview: () => void;
  section: Section;
  dueCount: number;
  onOpenMenu: () => void;
  menuOpen: boolean;
}) {
  return (
    <header className="app-header">
      <div className="app-wordmark app-desktop-only" aria-hidden="true">
        <span className="app-wordmark-hi">पन्ना</span>
        <span className="app-wordmark-en">English → हिंदी</span>
      </div>
      <div className="app-search">{search}</div>
      <Button variant="desk" id="open-book-btn" className="app-desktop-only" onClick={onOpenBook} aria-pressed={section === 'book'}>
        <BookIcon /> Book
      </Button>
      <Button variant="desk" id="open-today-btn" className="app-desktop-only" onClick={onOpenToday} aria-pressed={section === 'today'}>
        <SunIcon /> Today
      </Button>
      <Button variant="desk" id="open-bookmarks-btn" className="app-desktop-only" onClick={onOpenSaved} aria-pressed={section === 'saved'}>
        <SavedLabel count={savedCount} />
      </Button>
      <Button variant="desk" id="open-review-btn" className="app-desktop-only" onClick={onOpenReview} aria-pressed={section === 'review'}>
        <CardsIcon /> Review<DueCount count={dueCount} />
      </Button>
      {showPlay && (
        <a className="ui-btn ui-btn--desk app-desktop-only" id="open-play-btn" href="/play">
          <PlayIcon /> Play
        </a>
      )}
      <IconButton id="menu-btn" aria-label="Reading settings and more" aria-haspopup="dialog" aria-expanded={menuOpen} onClick={onOpenMenu}>
        <MoreIcon />
      </IconButton>
    </header>
  );
}

// The counts next to Saved and Review. The button's name is its visible text plus a few hidden words ("Saved 3 items",
// "Review 2 words due"), so it says what is on screen, as voice control needs.
//
// The Saved count is a badge on the button, so the first save never moves the header (W4). It changes after the star has
// landed, or, when the button is hidden under a word panel, once that closes (W3), and rolls like an odometer (N3): only
// the digits that change move. The star fills with ink the first time there is something saved.
const ROLL_MS = 220;
function SavedLabel({ count }: { count: number }) {
  const [shown, setShown] = useState(count);
  const [roll, setRoll] = useState<{ from: number; to: number } | null>(null);
  const [fill, setFill] = useState(false);
  const shownRef = useRef(count);
  const born = useRef(0);
  useEffect(() => { born.current = performance.now(); }, []);
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const from = shownRef.current;
    if (count === from) return;
    const apply = (animate: boolean) => {
      shownRef.current = count;
      setShown(count);
      setFill(animate && from === 0);
      setRoll(animate && from > 0 && count > from ? { from, to: count } : null);
    };
    // Loading what was saved before, a decrease, another tab, or Off motion: show the end state at once.
    const button = ref.current?.closest<HTMLElement>('button');
    const seen = button && button.getBoundingClientRect().width > 0;
    if (performance.now() - born.current < 800 || count < from || motionLevel() === 'off' || !seen) { apply(false); return; }
    let live = true;
    let timer = 0;
    const tick = async () => {
      const flight = starLanding();
      if (flight) await flight;
      if (!live) return;
      if (button && isCovered(button)) {
        // Hidden under the word panel: wait for it to leave, then for its slide out to finish.
        await new Promise<void>((resolve) => {
          const poll = () => { if (!live) return resolve(); if (isCovered(button)) timer = window.setTimeout(poll, 80); else resolve(); };
          poll();
        });
        if (!live) return;
        await new Promise<void>((resolve) => { timer = window.setTimeout(resolve, liveExitMs(exitMs(DUR.sheet))); });
        if (!live) return;
      }
      apply(true);
    };
    void tick();
    return () => { live = false; window.clearTimeout(timer); };
  }, [count]);

  // The roll is over after its 220 ms; the plain number takes its place.
  useEffect(() => {
    if (!roll) return;
    const t = window.setTimeout(() => setRoll(null), liveExitMs(ROLL_MS) + 80);
    return () => window.clearTimeout(t);
  }, [roll]);
  useEffect(() => {
    if (!fill) return;
    const t = window.setTimeout(() => setFill(false), liveExitMs(250) + 80);
    return () => window.clearTimeout(t);
  }, [fill]);

  const digits = String(shown).split('');
  const was = roll ? String(roll.from).padStart(digits.length, ' ').split('') : [];
  return (
    <>
      <span ref={ref} className="saved-star" data-filled={shown > 0 || undefined} data-fill={fill ? 'in' : undefined} aria-hidden="true">
        <StarIcon />
        <span className="saved-star-fill"><StarIcon /></span>
      </span>
      Saved
      {count > 0 && (
        <>
          {' '}
          {shown > 0 && <span className="app-count" aria-hidden="true" data-new={fill || undefined}>
            {digits.map((d, i) => (roll && was[i] !== d
              ? <span key={`${i}-${d}`} className="odo"><span className="odo-col"><span>{was[i] === ' ' ? ' ' : was[i]}</span><span>{d}</span></span></span>
              : <span key={`${i}-${d}`} className="odo"><span>{d}</span></span>))}
          </span>}
          <span className="ui-visually-hidden"> {count} item{count === 1 ? '' : 's'}</span>
        </>
      )}
    </>
  );
}
function DueCount({ count }: { count: number }) {
  if (count <= 0) return null;
  return <>{' '}<span className="ui-badge">{count > 99 ? '99+' : count}</span><span className="ui-visually-hidden"> word{count === 1 ? '' : 's'} due</span></>;
}

export type Section = 'today' | 'book' | 'saved' | 'review' | 'learn';

export function BottomNav({ active, savedCount, dueCount, onToday, onBook, onSaved, onReview, showPlay }: {
  active: Section;
  showPlay: boolean;
  onToday: () => void;
  savedCount: number;
  dueCount: number;
  onBook: () => void;
  onSaved: () => void;
  onReview: () => void;
}) {
  return (
    <nav className="app-bottomnav" aria-label="Sections">
      <button type="button" id="nav-today-btn" aria-current={active === 'today' ? 'page' : undefined} onClick={onToday}>
        <SunIcon />Today
      </button>
      <button type="button" id="nav-book-btn" aria-current={active === 'book' ? 'page' : undefined} onClick={onBook}>
        <BookIcon />Book
      </button>
      <button type="button" id="nav-saved-btn" aria-current={active === 'saved' ? 'page' : undefined} onClick={onSaved}>
        <SavedLabel count={savedCount} />
      </button>
      <button type="button" id="nav-review-btn" aria-current={active === 'review' ? 'page' : undefined} onClick={onReview}>
        <CardsIcon />Review<DueCount count={dueCount} />
      </button>
      {showPlay && <a id="nav-play-btn" href="/play"><PlayIcon />Play</a>}
    </nav>
  );
}
