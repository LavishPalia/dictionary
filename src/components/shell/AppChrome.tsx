'use client';

import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { Button, IconButton } from '@/components/ui';
import { DUR, isCovered, liveExitMs, motionLevel, starLanding, whenOverlaysGone } from '@/lib/motion';
import { BookIcon, CardsIcon, MoreIcon, PlayIcon, StarIcon, SunIcon } from '@/components/ui/icons';

// Top bar. Desktop: wordmark, search, Book, Today, Saved, Review, Play, ⋯. Phones: search and ⋯ only (Saved lives in the bottom bar).
// Which layout shows is decided in CSS at the same 1024px breakpoint the book uses.
export function AppHeader({ search, savedCount, savedReady, onOpenBook, onOpenToday, onOpenSaved, onOpenReview, section, dueCount, onOpenMenu, menuOpen, showPlay, onPlay }: {
  search: ReactNode;
  /** The way into Panna Duel (a page of its own at /play), hidden on production until launch. */
  showPlay: boolean;
  /** Play is tapped (the link still navigates). */
  onPlay?: (event: MouseEvent<HTMLAnchorElement>) => void;
  onOpenBook: () => void;
  onOpenToday: () => void;
  savedCount: number;
  /** True once the saved words and marks have been read from storage; changes before that are not animated. */
  savedReady: boolean;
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
        <SavedLabel count={savedCount} loaded={savedReady} />
      </Button>
      <Button variant="desk" id="open-review-btn" className="app-desktop-only" onClick={onOpenReview} aria-pressed={section === 'review'}>
        <CardsIcon /> Review<DueCount count={dueCount} />
      </Button>
      {showPlay && (
        <a className="ui-btn ui-btn--desk app-desktop-only" id="open-play-btn" href="/play" onClick={onPlay}>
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
function SavedLabel({ count, loaded }: { count: number; loaded: boolean }) {
  const [shown, setShown] = useState(count);
  const [roll, setRoll] = useState<{ from: number; to: number } | null>(null);
  const [fill, setFill] = useState(false);
  const shownRef = useRef(count);
  // The count the saved words had when loading finished is shown as it is; only later changes animate.
  const settled = useRef(false);
  // A change that came from another tab or the back-forward cache is not one the reader just made.
  const external = useRef(false);
  useEffect(() => {
    let t = 0;
    const mark = (e: Event) => {
      if (e instanceof PageTransitionEvent && !e.persisted) return;
      external.current = true;
      window.clearTimeout(t);
      t = window.setTimeout(() => { external.current = false; }, 1000);
    };
    window.addEventListener('storage', mark);
    window.addEventListener('pageshow', mark);
    return () => { window.clearTimeout(t); window.removeEventListener('storage', mark); window.removeEventListener('pageshow', mark); };
  }, []);
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const from = shownRef.current;
    const first = loaded && !settled.current;
    if (loaded) settled.current = true;
    if (count === from) return;
    const apply = (animate: boolean) => {
      shownRef.current = count;
      setShown(count);
      setFill(animate && from === 0);
      setRoll(animate && from > 0 && count > from ? { from, to: count } : null);
    };
    // Loading what was saved before, a decrease, another tab, or Off motion: show the end state at once.
    const quiet = !loaded || first || external.current;
    external.current = false;
    const button = ref.current?.closest<HTMLElement>('button');
    const seen = button && button.getBoundingClientRect().width > 0;
    if (quiet || count < from || motionLevel() === 'off' || !seen) { apply(false); return; }
    let live = true;
    let cancel = () => {};
    const tick = async () => {
      const flight = starLanding();
      if (flight) await flight;
      if (!live) return;
      if (button && isCovered(button)) {
        // Hidden under a sheet (the word panel): wait until every sheet has gone, slide-out included.
        await new Promise<void>((resolve) => { cancel = whenOverlaysGone(resolve); });
        if (!live) return;
      }
      apply(true);
    };
    void tick();
    return () => { live = false; cancel(); };
  }, [count, loaded]);

  // The roll is over after its --dur-base (220 ms); the plain number takes its place.
  useEffect(() => {
    if (!roll) return;
    const t = window.setTimeout(() => setRoll(null), liveExitMs(DUR.base) + 80);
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

/** Which way the bottom bar moves from one tab to another (T3): 1 to a tab on the right, -1 to the left, 0 when the bar
 *  is not shown (desktop) or either place has no tab (Learn). Read from the bar itself, so it follows the tabs' order. */
export function navStep(from: Section, to: Section): number {
  const a = document.getElementById(`nav-${from}-btn`), b = document.getElementById(`nav-${to}-btn`);
  if (!a || !b || !a.offsetParent || !b.offsetParent) return 0;
  return Math.sign(b.offsetLeft - a.offsetLeft);
}

export function BottomNav({ active, savedCount, savedReady, dueCount, onToday, onBook, onSaved, onReview, showPlay, onPlay }: {
  active: Section;
  showPlay: boolean;
  onPlay?: (event: MouseEvent<HTMLAnchorElement>) => void;
  onToday: () => void;
  savedCount: number;
  savedReady: boolean;
  dueCount: number;
  onBook: () => void;
  onSaved: () => void;
  onReview: () => void;
}) {
  // The brass marker (P2) is one element that slides under the current tab; only its transform moves. The first draw and
  // a resize place it at once.
  const navRef = useRef<HTMLElement>(null);
  const markRef = useRef<HTMLElement>(null);
  const placed = useRef(false);
  const lastKey = useRef('');
  const placeMark = (slide: boolean) => {
    const nav = navRef.current, mark = markRef.current;
    const tab = nav?.querySelector<HTMLElement>('button[aria-current="page"]');
    if (!nav || !mark) return;
    if (!tab || !nav.clientWidth) { mark.style.opacity = '0'; return; }
    const left = tab.offsetLeft + tab.offsetWidth * 0.3;
    const width = tab.offsetWidth * 0.4;
    const now = !placed.current || !slide || mark.style.opacity !== '1'; // hidden (Learn) or first draw: no slide
    const key = `${left}|${width}`;
    if (lastKey.current === key && mark.style.opacity === '1') return;
    lastKey.current = key;
    if (now) mark.style.transition = 'none';
    mark.style.width = `${width}px`;
    mark.style.transform = `translateX(${left}px)`;
    mark.style.opacity = '1';
    nav.dataset.mark = ''; // from here the marker element draws it, not the server-rendered ::before
    if (now) { void mark.offsetWidth; mark.style.transition = ''; }
    placed.current = true;
  };
  const lastActive = useRef(active);
  // Tabs share the width equally, so only a change of tab or of the Play tab moves the marker (no read on every render).
  useLayoutEffect(() => {
    placeMark(lastActive.current !== active);
    lastActive.current = active;
  }, [active, showPlay]);
  const placeRef = useRef(placeMark);
  placeRef.current = placeMark;
  useEffect(() => {
    const nav = navRef.current;
    if (!nav || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(() => placeRef.current(false));
    watch.observe(nav);
    return () => watch.disconnect();
  }, []);
  return (
    <nav ref={navRef} className="app-bottomnav" aria-label="Sections">
      <i ref={markRef} className="app-bottomnav-mark" aria-hidden="true" />
      <button type="button" id="nav-today-btn" aria-current={active === 'today' ? 'page' : undefined} onClick={onToday}>
        <SunIcon />Today
      </button>
      <button type="button" id="nav-book-btn" aria-current={active === 'book' ? 'page' : undefined} onClick={onBook}>
        <BookIcon />Book
      </button>
      <button type="button" id="nav-saved-btn" aria-current={active === 'saved' ? 'page' : undefined} onClick={onSaved}>
        <SavedLabel count={savedCount} loaded={savedReady} />
      </button>
      <button type="button" id="nav-review-btn" aria-current={active === 'review' ? 'page' : undefined} onClick={onReview}>
        <CardsIcon />Review<DueCount count={dueCount} />
      </button>
      {showPlay && <a id="nav-play-btn" href="/play" onClick={onPlay}><PlayIcon />Play</a>}
    </nav>
  );
}
