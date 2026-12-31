'use client';

import React, { useState, useEffect, useLayoutEffect, useMemo, useCallback, useRef } from 'react';
import { BookSpread } from '@/components/book/BookSpread';
import { ScaledSpread } from '@/components/book/ScaledSpread';
import { MobilePage } from '@/components/book/MobilePage';
import { GoToSheet } from '@/components/book/GoToSheet';
import { markedPages } from '@/lib/letters';
import { HOME_TITLE, wordTitle } from '@/lib/search-text';
import { LookupBar, type LookupFill } from '@/components/search/LookupBar';
import { WordDetailDrawer } from '@/components/modals/WordDetailDrawer';
import { SavedScreen, type SavedPageKind, type SavedTab, type SavedWord } from '@/components/saved/SavedScreen';
import { ReviewScreen } from '@/components/review/ReviewScreen';
import { TodayScreen } from '@/components/today/TodayScreen';
import { answer, comesBackLabel, daysUntil, dueWords, loadRecords, loadReviewDays, newRecord, nextDue, saveRecords, saveReviewDays, SECONDS_PER_CARD, statusOf, streak, withReviewDay, type ReviewRecords } from '@/lib/review';
import type { Section } from '@/components/shell/AppChrome';
import { ANCHORS_KEY, anchorWords, emptyAnchors, noteAnchor, pageAnchor, relocateMarks, type MarkAnchors } from '@/lib/marks';
import { CreditsModal } from '@/components/modals/CreditsModal';
import { CoverCinematic } from '@/components/book/CoverCinematic';
import { BookLamp, useBookLightVersion } from '@/components/book/lamp/BookLamp';
import { BookLampArt } from '@/components/book/lamp/BookLampArt';
import { useLampSwitch } from '@/components/desk/useLampSwitch';
import { AppHeader, BottomNav, navStep } from '@/components/shell/AppChrome';
import { useDuelVisible } from '@/components/today/DuelCard';
import { ReadingMenu } from '@/components/shell/ReadingMenu';
import { BackupManager, lastBackupLabel, type BackupHandle } from '@/components/shell/BackupManager';
import { LAST_BACKUP_KEY, isMarginNote, isSavedWord, keepValid } from '@/lib/backup';
import { BookMeta, BookPage, DictionaryEntry, FirstWord, MarginNote, RelatedWord } from '@/lib/types';
import { soundEngine } from '@/lib/audio';
import { applyMotionChoice, LONG_JUMP_PAGES, MOTION_SCALE, motionLevel, overlaysShown, readMotionLevel, runTransition, transitionRunning, transitionSettled, useOsReducedMotion, useReducedMotion, viewTransitionsWork, visibleElement, watchTurn, isLite, type MotionLevel } from '@/lib/motion';
import { clampGoal, readGoal, todaysWords } from '@/lib/today-words';
import { applyLight, readLighting, resolveLight, storedSettings, type Light, type Lighting } from '@/lib/lighting';
import type { PageTurnSpeed } from '@/components/shell/ReadingMenu';
import { TourLayers } from '@/components/tour/TourLayer';
import { ToursSheet } from '@/components/tour/ToursSheet';
import { useTours } from '@/components/tour/useTours';
import { unseenTours } from '@/lib/tours';
import { bestStreak, calendar, progressOf } from '@/lib/progress';
import { useOffline } from '@/components/shell/useOffline';
import { REPORTS_ENABLED, flushQueue } from '@/lib/report';
import { LearnScreen } from '@/components/learn/LearnScreen';
import { NEW_WORDS_PER_DAY, nextStep } from '@/lib/learn';
import type { LearnAction } from '@/lib/learn-content';
import { iosShortcutLink } from '@/lib/ios-shortcut';
import { readLaunch } from '@/lib/launch';
import { browserBlocksCounting, markReady, pageview, setUsageCounts, startAnalytics, syncBookplate, track, usageCountsChosen } from '@/lib/analytics';
import { inFirstSession, isFirstVisit, VISITED_KEY } from '@/lib/first-visit';
import { useFirstLook } from '@/components/shell/useFirstLook';
import { OfferDock, sendOfferToMenu } from '@/components/shell/OfferDock';
import { bookplateOfferDone, endBookplateOffer, loadBookplate, storeBookplate, unshareBookplate, type Bookplate } from '@/lib/bookplate';
import { BookplateOffer, BookplateSheet } from '@/components/bookplate/Bookplate';
import { InstallOffer } from '@/components/shell/InstallOffer';
import { leaveForDuel } from '@/lib/duel-entry';
import { nextOffer, noteInstallOffer, readInstallOffer, type Offer } from '@/lib/offers';
import { cleanShared, cutText, tokenize } from '@/lib/sentence';
import { SentenceSheet } from '@/components/share/SentenceSheet';
import { loadHistory, markNudged, mergeHistory, recentWords, recordLookup, removeWord, saveHistory, clearHistory, shouldNudge, touchWord, type HistoryWord, type LookupSource, type LookupWord } from '@/lib/history';

// Pages kept in memory. The prefetch window (current spread ± 1 spread = 6 pages) is refreshed on every page
// change, so the pages on screen are never the least recently used.
const MAX_CACHED_PAGES = 20;
// How long a page may take before the book shows ink lines (a cached or quick page shows none).
const PAGE_WAIT_MS = 180;

// Left pages are even; page 1 is a right-hand page facing the endpaper.
const spreadLeftOf = (p: number): number => (p % 2 === 0 ? p : p - 1);

export interface DictionaryAppProps {
  initialMeta: BookMeta;
  /** Server-rendered pages of the initial spread. */
  initialPages: BookPage[];
  initialPage: number;
  /** Entry to open in the word drawer (deep link /word/[headword]). */
  initialEntry?: DictionaryEntry | null;
  /** The front page (/) opens on Today; links to pages and words open the book. */
  initialSection?: Section;
}

export default function DictionaryApp({ initialMeta, initialPages, initialPage, initialEntry = null, initialSection = 'book' }: DictionaryAppProps) {
  const meta = initialMeta;
  const [currentPage, setCurrentPage] = useState<number>(initialPage);
  const [highlightedWord, setHighlightedWord] = useState<string>(initialEntry?.headword || '');
  // The word a search (or an address) turned the book to: the Book page's light goes to it once it is on the page.
  const [jumpWord, setJumpWord] = useState<string | null>(null);
  const [isMobile, setIsMobile] = useState<boolean>(false);
  const [isBookOpen, setIsBookOpen] = useState<boolean>(true);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  // Desk lighting: the reader's choice. The mode itself lives on <html data-light>, set before first paint by the
  // head script (src/lib/lighting.ts) and kept up to date by the effect further down.
  const [lighting, setLighting] = useState<Lighting>('auto');
  const [speedMode, setSpeedMode] = useState<PageTurnSpeed>('realistic');
  // Motion: Full, Calm or Off (src/lib/motion-level.ts). Applied to <html data-motion> before first paint by the head
  // script, and by the effect further down once settings are read; the device's "reduce motion" setting forces Off.
  const [motionChoice, setMotionChoice] = useState<MotionLevel>('full');
  const osReducedMotion = useOsReducedMotion();
  // Today's words: how many a day (in panna_settings, so the backup carries it).
  const [dailyGoal, setDailyGoal] = useState<number>(NEW_WORDS_PER_DAY);
  const reducedMotion = useReducedMotion();
  // Turn pages without the 3D flip: phones (no flip engine), the "Instant" speed, or a reduce-motion setting.
  const instantTurns = isMobile || speedMode === 'instant' || reducedMotion;

  // Reading settings survive a reload. settingsLoaded is state, not a ref, so it flips in the same render as the
  // loaded values: saving can never run with the defaults first and overwrite what was stored.
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('panna_settings') || '{}');
      setLighting(readLighting(saved)); // old { evening: true } reads as Evening
      if (['slow', 'realistic', 'brisk', 'instant'].includes(saved.speed)) setSpeedMode(saved.speed);
      setMotionChoice(readMotionLevel(saved));
      if (typeof saved.sounds === 'boolean') { setIsMuted(!saved.sounds); soundEngine.setMuted(!saved.sounds); }
      setDailyGoal(readGoal(saved));
    } catch {}
    setSettingsLoaded(true);
  }, []);
  useEffect(() => {
    if (!settingsLoaded) return;
    try {
      // Nothing to remember until the reader changes something: a browser that has never been set up must not
      // look as if it chose the defaults (a restored backup's settings would otherwise lose to them).
      const untouched = lighting === 'auto' && speedMode === 'realistic' && !isMuted && dailyGoal === NEW_WORDS_PER_DAY && motionChoice === 'full';
      if (untouched && localStorage.getItem('panna_settings') === null) return;
      // Keys this effect doesn't own (the Usage counts choice) are kept as they are.
      // dailyGoal and motion are ours: each is left out at its default, so an old value must not survive from `others`.
      const stored = JSON.parse(localStorage.getItem('panna_settings') || '{}');
      const others = stored && typeof stored === 'object' && !Array.isArray(stored) ? { ...stored } : {};
      delete others.dailyGoal;
      delete others.motion;
      const ours = storedSettings(lighting, {
        speed: speedMode, sounds: !isMuted, ...(dailyGoal === NEW_WORDS_PER_DAY ? {} : { dailyGoal }),
        ...(motionChoice === 'full' ? {} : { motion: motionChoice }) });
      localStorage.setItem('panna_settings', JSON.stringify({ ...ours, ...others, ...ours })); // ours first, and ours win
    } catch {}
  }, [settingsLoaded, lighting, speedMode, isMuted, dailyGoal, motionChoice]);
  // Every --dur-* motion token (globals.css) keeps pace with the Page-turn speed. The head script set both of these
  // before first paint; they follow the menu from the moment settings are read (never the defaults before that).
  useEffect(() => {
    if (settingsLoaded) document.documentElement.style.setProperty('--motion-scale', String(MOTION_SCALE[speedMode]));
  }, [settingsLoaded, speedMode]);
  useEffect(() => {
    if (settingsLoaded) applyMotionChoice(motionChoice);
  }, [settingsLoaded, motionChoice]);

  // Usage counts (src/lib/analytics.ts): started here, before the launch effect below gives the address back, so the
  // launch kind is still readable. The switch shows off, and can't be turned on, while the browser asks not to be tracked.
  const [usageCounts, setUsageCountsState] = useState(true);
  const [countingBlocked, setCountingBlocked] = useState(false);
  useEffect(() => {
    startAnalytics();
    setUsageCountsState(usageCountsChosen());
    // A browser that asks not to be tracked can't share the bookplate name: a tick stored before is taken off, so the
    // box and the menu chip show what is true, and the name isn't sent if the browser later stops asking.
    const blocked = browserBlocksCounting();
    setCountingBlocked(blocked);
    if (blocked) { unshareBookplate(); setBookplate(loadBookplate()); }
  }, []);
  // The bookplate (src/lib/bookplate.ts): read after the first render, like the other settings. Switching Usage counts
  // off unticks its "Share my name" too, so the plate is read again after the switch.
  const [bookplate, setBookplate] = useState<Bookplate | null>(null);
  const [bookplateLoaded, setBookplateLoaded] = useState(false);
  const [showBookplate, setShowBookplate] = useState(false);
  // The control that opened the sheet (the offer's button, or the ⋯ button behind the menu's chip) gets focus back.
  const bookplateOpenerRef = useRef<string>('menu-btn');
  const openBookplate = (opener: string) => { bookplateOpenerRef.current = opener; setShowBookplate(true); };
  useEffect(() => { setBookplate(loadBookplate()); setBookplateLoaded(true); }, []);
  const changeUsageCounts = (on: boolean) => { setUsageCounts(on); setUsageCountsState(on); setBookplate(loadBookplate()); };
  const saveBookplate = (plate: Bookplate) => {
    storeBookplate(plate);
    setBookplate(loadBookplate());
    setShowBookplate(false);
    syncBookplate();
  };
  const removeBookplate = () => {
    storeBookplate(null);
    setBookplate(null);
    setShowBookplate(false);
    syncBookplate();
  };

  // Dog-Eared Pages & Handwritten Pencil Marginalia State
  const [dogEaredPages, setDogEaredPages] = useState<number[]>([]);
  const [marginNotes, setMarginNotes] = useState<MarginNote[]>([]);
  // Anchor words for the marks above; null until loaded (and, after a rebuild, relocated).
  const [markAnchors, setMarkAnchors] = useState<MarkAnchors | null>(null);

  // Word Detail Drawer & Bookmarks State
  const [activeWordEntry, setActiveWordEntry] = useState<DictionaryEntry | null>(initialEntry);
  const [showWordDrawer, setShowWordDrawer] = useState<boolean>(Boolean(initialEntry));
  // Which screen is showing. The book stays mounted (hidden) under Saved and Review, so its place and state survive.
  const [section, setSection] = useState<Section>(initialSection);
  // T3: moving between places. The state changes that switch the screen are made together inside a View Transition
  // (motion.css: a 160 ms cross-fade; on phones the screen also slides 16 px the way the bottom bar moves, but not at
  // Calm), or at once: under Off, without View Transitions, with a sheet over the page (the sheet is what the reader
  // sees), during a guided tour (its dimmed layer covers everything, and its spotlight's glide is the movement), or after
  // a Back the browser animated itself. Until the change is made, the screen moved to is pendingSectionRef.
  const sectionRef = useRef(section);
  sectionRef.current = section;
  const pendingSectionRef = useRef<Section | null>(null);
  // A jump asked for in the search box, the Go to panel or by a letter while a turn or a page load is under way
  // (turnToPage would ignore it): kept here and made once the book is idle again (jumpTo), so it is neither lost nor
  // turned twice.
  const queuedJumpRef = useRef<{ page: number; word?: string } | null>(null);
  // Counts the reader's choices of a place, so one that asks the server first (a recent word) gives way to a newer one.
  const choiceRef = useRef(0);
  // A newer choice, Back, or another screen: a jump still waiting is no longer wanted.
  const dropJump = () => { queuedJumpRef.current = null; choiceRef.current += 1; };
  const scrollTopOnPopRef = useRef<number | null>(null); // Back from Saved or Review: where the list was scrolled
  const moveTo = (next: Section, update: () => void, instant = false) => {
    if (next !== 'book') dropJump(); // the book doesn't turn behind the reader's back
    const from = pendingSectionRef.current ?? sectionRef.current;
    const level = motionLevel();
    if (instant || next === from || level === 'off' || overlaysShown() > 0 || document.getElementById('tour-layer')) { update(); return; }
    // No slide at Calm, nor on the lite tier (a slow device): a cross-fade only.
    const step = level === 'full' && !isLite() ? navStep(from, next) : 0;
    pendingSectionRef.current = next;
    runTransition('place', () => { pendingSectionRef.current = null; update(); },
      { marks: step ? { 'data-vt-slide': step > 0 ? 'right' : 'left' } : {} });
  };
  const showPlay = useDuelVisible();
  // D1: Play tapped on Today carries the DUEL tiles over into the Duel (src/lib/duel-entry.ts); from anywhere else, or with
  // a sheet up or a switch under way, Play is a plain link.
  const playFromToday = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (section !== 'today' || overlaysShown() > 0 || transitionRunning()) return;
    leaveForDuel(event.nativeEvent, visibleElement('#today-duel .today-duel-tiles'));
  };
  // The home screen (Today or Book) that Saved, Review and the study guide return to. The guide opened at /learn
  // sits over Today, as the front page would.
  const [homeSection, setHomeSection] = useState<Section>(initialSection === 'book' ? 'book' : 'today');
  // The screen the study guide was opened from, so its back control returns there (Saved and Review included).
  const [learnFrom, setLearnFrom] = useState<Section | null>(null);
  // Last page read, for "Continue reading" on Today. null until known.
  const [lastReadPage, setLastReadPage] = useState<number | null>(null);
  const [reviewDays, setReviewDays] = useState<string[]>([]);
  // Bumped each time Review opens, so every visit starts a fresh round.
  const [reviewRound, setReviewRound] = useState(0);
  const [reviewRecords, setReviewRecords] = useState<ReviewRecords>({});
  // True while the history entry for an open Saved/Review screen is one this visit pushed, so Back can pop it.
  const sectionEntryRef = useRef(false);
  // Re-reads "now" every minute so the due count changes at midnight without a reload.
  const [clock, setClock] = useState(0);
  useEffect(() => {
    setReviewRecords(loadRecords());
    setReviewDays(loadReviewDays());
    try { const last = Number(localStorage.getItem('panna_last_page')); if (Number.isInteger(last) && last >= 1) setLastReadPage(last); } catch {}
    // Browsers keep history state across reloads: a reload while Saved or Review was open must not leave a stale
    // entry that "Back to the book" would step onto.
    if (window.history.state?.panna) {
      const { panna, ...rest } = window.history.state;
      window.history.replaceState(rest, '', window.location.pathname + window.location.search); // a launch reads the query
    }
    const timer = setInterval(() => setClock(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const [showCreditsModal, setShowCreditsModal] = useState<boolean>(false);
  const [showMenu, setShowMenu] = useState<boolean>(false);
  // The Go to panel, opened from the page number.
  const [goToOpen, setGoToOpen] = useState<boolean>(false);
  const backupRef = useRef<BackupHandle>(null);
  const [lastBackupAt, setLastBackupAt] = useState<number | null>(null);
  useEffect(() => {
    try { const at = Number(localStorage.getItem(LAST_BACKUP_KEY)); if (at) setLastBackupAt(at); } catch {}
  }, []);
  const [bookmarkedPages, setBookmarkedPages] = useState<number[]>([]);
  const [bookmarkedWords, setBookmarkedWords] = useState<SavedWord[]>([]);
  // Saved words are read from this device after the first render: until then the guide's next step is unknown.
  const [savedLoaded, setSavedLoaded] = useState(false);

  // ── Page cache & prefetching ────────────────────────────────────────────
  // Pages arrive from /api/page/[n]; the map is LRU-ordered (oldest first) and cacheVersion re-renders on arrival.
  const pageCacheRef = useRef<Map<number, BookPage>>(new Map(initialPages.map(p => [p.page_number, p])));
  const inflightRef = useRef<Map<number, Promise<BookPage | null>>>(new Map());
  const [cacheVersion, setCacheVersion] = useState(0);

  const fetchPage = useCallback((n: number): Promise<BookPage | null> => {
    if (!Number.isInteger(n) || n < 1 || n > meta.total_pages) return Promise.resolve(null);
    const cache = pageCacheRef.current;
    const cached = cache.get(n);
    if (cached) {
      cache.delete(n);
      cache.set(n, cached);
      return Promise.resolve(cached);
    }
    const inflight = inflightRef.current.get(n);
    if (inflight) return inflight;
    const request = fetch(`/api/page/${n}?v=${meta.data_version}`)
      .then(res => (res.ok ? (res.json() as Promise<BookPage>) : null))
      .then(page => {
        if (page) {
          cache.set(n, page);
          while (cache.size > MAX_CACHED_PAGES) cache.delete(cache.keys().next().value as number);
          setCacheVersion(v => v + 1);
        }
        return page;
      })
      .catch(err => {
        console.warn(`Could not load page ${n}:`, err);
        return null;
      })
      .finally(() => inflightRef.current.delete(n));
    inflightRef.current.set(n, request);
    return request;
  }, [meta.total_pages, meta.data_version]);

  const getCachedPage = useCallback(
    (n: number): BookPage | null => pageCacheRef.current.get(n) ?? null,
    // cacheVersion is the signal that the (mutable) cache changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cacheVersion]
  );

  const flipDuration = useMemo(() => {
    switch (speedMode) {
      case 'instant': return 0;
      case 'brisk': return 650;
      case 'slow': return 1400;
      case 'realistic':
      default: return 1050;
    }
  }, [speedMode]);

  // 3D Flip & Riffle Animation Orchestration State
  const [isFlipping, setIsFlipping] = useState<boolean>(false);
  const [targetPage, setTargetPage] = useState<number>(initialPage);
  const [flipDirection, setFlipDirection] = useState<'forward' | 'backward'>('forward');
  const [isRiffle, setIsRiffle] = useState<boolean>(false);
  const [jumpDistance, setJumpDistance] = useState<number>(1);
  const [riffleInfo, setRiffleInfo] = useState<{ from: number; to: number; pages: number } | null>(null);
  // True while a navigation waits for its target pages to load (blocks a second navigation meanwhile).
  const loadingTargetRef = useRef<boolean>(false);
  // The page being waited for, once the wait is long enough to notice (the book shows ink lines meanwhile).
  const [loadingPage, setLoadingPage] = useState<number | null>(null);

  // Detect mobile screen
  useEffect(() => {
    const checkMobile = () => {
      setIsMobile(window.innerWidth < 1024);
    };
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  // Words the Duel saved while this page stayed open: in another tab, or kept in the browser's back-forward cache.
  useEffect(() => {
    const reload = (e: Event) => {
      if (e instanceof StorageEvent ? e.key !== null && e.key !== 'panna_saved_words' : !(e as PageTransitionEvent).persisted) return;
      try { setBookmarkedWords(keepValid<SavedWord>(JSON.parse(localStorage.getItem('panna_saved_words') ?? '[]'), isSavedWord)); } catch { /* left as it is */ }
    };
    window.addEventListener('storage', reload);
    window.addEventListener('pageshow', reload);
    return () => { window.removeEventListener('storage', reload); window.removeEventListener('pageshow', reload); };
  }, []);

  // Load saved bookmarks, dog-ears, and marginalia from localStorage. Marks made under an older build of the book
  // are first moved to the pages their anchor words are on now (src/lib/marks.ts).
  useEffect(() => {
    let live = true;
    const read = <T,>(key: string, fallback: T): T => {
      try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback; } catch { return fallback; }
    };
    const savedWords = keepValid<SavedWord>(read<unknown>('panna_saved_words', []), isSavedWord);
    if (savedWords.length) setBookmarkedWords(savedWords);
    setSavedLoaded(true);
    const marks = {
      ribbons: keepValid<number>(read<unknown>('panna_bookmarks', []), Number.isInteger),
      dogEars: keepValid<number>(read<unknown>('panna_dog_ears', []), Number.isInteger),
      notes: keepValid<MarginNote>(read<unknown>('panna_marginalia', []), isMarginNote),
    };
    const raw = read<MarkAnchors | null>(ANCHORS_KEY, null);
    const stored = Array.isArray(raw) ? null : raw; // an older restore could leave an empty list here
    const apply = (m: typeof marks, anchors: MarkAnchors) => {
      if (!live) return;
      setBookmarkedPages(m.ribbons);
      setDogEaredPages(m.dogEars);
      setMarginNotes(m.notes);
      setMarkAnchors(anchors);
    };
    if (stored && stored.data_version !== meta.data_version) {
      const words = anchorWords(stored, marks.notes);
      fetch(`/api/locate?${words.map((w) => `w=${encodeURIComponent(w)}`).join('&')}`)
        .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
        .then(({ pages }: { pages: Record<string, number> }) => {
          const moved = relocateMarks(marks, stored, pages, meta.total_pages, meta.data_version);
          try {
            localStorage.setItem('panna_bookmarks', JSON.stringify(moved.ribbons));
            localStorage.setItem('panna_dog_ears', JSON.stringify(moved.dogEars));
            localStorage.setItem('panna_marginalia', JSON.stringify(moved.notes));
            localStorage.setItem(ANCHORS_KEY, JSON.stringify(moved.anchors));
          } catch {}
          apply({ ribbons: moved.ribbons, dogEars: moved.dogEars, notes: moved.notes }, moved.anchors);
        })
        // Offline or failed: show the marks where they were and try again next time (the stored anchors are kept).
        .catch(() => apply(marks, { ...stored, data_version: '' }));
    } else {
      // Same build, or marks from before anchors existed: page numbers are taken as current.
      apply(marks, stored ?? emptyAnchors(meta.data_version));
    }
    return () => { live = false; };
  // meta is fixed for the life of the page
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Give every mark an anchor word (new marks, and marks made before anchors existed), loading pages as needed, and
  // drop anchors of removed marks. Skipped while anchors are being relocated, or after a failed relocation.
  useEffect(() => {
    if (!markAnchors || markAnchors.data_version !== meta.data_version) return;
    const next: MarkAnchors = { data_version: meta.data_version, ribbons: {}, dogEars: {} };
    const fill = (pages: number[], from: Record<number, string>, to: Record<number, string>) => {
      for (const page of pages) {
        const anchor = from[page] ?? pageAnchor(getCachedPage(page));
        if (anchor) to[page] = anchor;
        else fetchPage(page); // arrives later and re-runs this effect
      }
    };
    fill(bookmarkedPages, markAnchors.ribbons, next.ribbons);
    fill(dogEaredPages, markAnchors.dogEars, next.dogEars);
    if (JSON.stringify(next) !== JSON.stringify(markAnchors)) {
      setMarkAnchors(next);
      try { localStorage.setItem(ANCHORS_KEY, JSON.stringify(next)); } catch {}
    }
    const unanchored = marginNotes.filter((n) => !n.anchor);
    if (unanchored.length) {
      let changed = false;
      const notes = marginNotes.map((n) => {
        if (n.anchor) return n;
        const anchor = noteAnchor(getCachedPage(n.page_number), n.top_pct);
        if (!anchor) { fetchPage(n.page_number); return n; }
        changed = true;
        return { ...n, anchor };
      });
      if (changed) {
        setMarginNotes(notes);
        try { localStorage.setItem('panna_marginalia', JSON.stringify(notes)); } catch {}
      }
    }
  }, [markAnchors, bookmarkedPages, dogEaredPages, marginNotes, getCachedPage, fetchPage, meta.data_version]);

  // Compute active left and right page for current spread
  const leftPageNum = spreadLeftOf(currentPage);
  const rightPageNum = leftPageNum + 1;
  // "Pages 16–17", or "Page 1" where the spread's other side is before the first page or after the last.
  const spreadPages = [leftPageNum, rightPageNum].filter(p => p >= 1 && p <= meta.total_pages);
  const spreadLabel = spreadPages.length === 2
    ? `Pages ${spreadPages[0].toLocaleString('en-IN')}–${spreadPages[1].toLocaleString('en-IN')}`
    : `Page ${(spreadPages[0] ?? currentPage).toLocaleString('en-IN')}`;

  // Prefetch the neighbouring spreads (currentPage ± 2 pages) so the next flip is already in memory.
  useEffect(() => {
    for (let p = leftPageNum - 2; p <= rightPageNum + 2; p++) fetchPage(p);
  }, [leftPageNum, rightPageNum, fetchPage]);

  const leftPage = useMemo(() => getCachedPage(leftPageNum), [getCachedPage, leftPageNum]);
  const rightPage = useMemo(() => getCachedPage(rightPageNum), [getCachedPage, rightPageNum]);

  // Compute target left and right page during flip animation
  const targetLeftNum = spreadLeftOf(targetPage);
  const targetRightNum = targetLeftNum + 1;

  const targetLeftPage = useMemo(() => getCachedPage(targetLeftNum), [getCachedPage, targetLeftNum]);
  const targetRightPage = useMemo(() => getCachedPage(targetRightNum), [getCachedPage, targetRightNum]);

  const singleMobilePage = useMemo<BookPage | null>(() => {
    return getCachedPage(currentPage) || leftPage || rightPage;
  }, [getCachedPage, currentPage, leftPage, rightPage]);

  // Determine active letter based on first headword of spread
  const activeLetter = useMemo<string>(() => {
    const word = leftPage?.first_headword || rightPage?.first_headword || 'A';
    return word[0].toUpperCase();
  }, [leftPage, rightPage]);

  // Check if current spread has a ribbon bookmark
  const isSpreadBookmarked = useMemo(() => {
    return bookmarkedPages.includes(leftPageNum);
  }, [bookmarkedPages, leftPageNum]);

  // Trigger 3D Page Turn / Multi-Page Riffle with URL sync. The target pages are loaded before the flip
  // starts, so the leaf never lands on a blank page.
  // `quiet`: the phone's leaf turn played the page-turn sound already, at its midpoint.
  const turnToPage = useCallback(async (newTarget: number, wordToHighlight?: string, opts?: { quiet?: boolean }) => {
    if (isFlipping || loadingTargetRef.current) return;

    const clampedTarget = Math.max(1, Math.min(meta.total_pages, newTarget));
    // Client-side URL history update without full page reload
    const showInAddress = () => {
      const url = wordToHighlight
        ? `/word/${encodeURIComponent(wordToHighlight)}`
        : `/page/${clampedTarget}`;
      if (window.location.pathname !== url) {
        window.history.pushState(null, '', url);
      }
    };
    if (clampedTarget === currentPage) {
      if (wordToHighlight) { setHighlightedWord(wordToHighlight); setJumpWord(wordToHighlight); }
      showInAddress(); // e.g. a search from Today for a word on the page the book is already open at
      return;
    }

    loadingTargetRef.current = true;
    // A page already cached arrives at once; only a wait the reader would notice shows the ink lines.
    const slow = window.setTimeout(() => setLoadingPage(clampedTarget), PAGE_WAIT_MS);
    try {
      const targetLeft = spreadLeftOf(clampedTarget);
      await Promise.all(isMobile ? [fetchPage(clampedTarget)] : [fetchPage(targetLeft), fetchPage(targetLeft + 1)]);
      window.clearTimeout(slow);
      // The book is still being moved to (T3): an instant page change goes in with it; a turn waits until it is there.
      await transitionSettled('place', instantTurns ? 'update' : 'finish');
    } finally {
      window.clearTimeout(slow);
      setLoadingPage(null);
      loadingTargetRef.current = false;
    }

    const dist = Math.abs(clampedTarget - currentPage);
    const direction = clampedTarget > currentPage ? 'forward' : 'backward';
    // Mobile has no CSS-3D flip engine (BookSpread is unmounted there), so a
    // "flip" would never report completion and isFlipping would latch forever.
    const riffleMode = !instantTurns && dist > LONG_JUMP_PAGES;

    if (wordToHighlight !== undefined) {
      setHighlightedWord(wordToHighlight);
      setJumpWord(wordToHighlight || null);
    }

    setTargetPage(clampedTarget);
    setFlipDirection(direction);
    setJumpDistance(dist);

    if (riffleMode) {
      setIsRiffle(true);
      setRiffleInfo({
        from: currentPage,
        to: clampedTarget,
        pages: dist,
      });
    } else {
      setIsRiffle(false);
      setRiffleInfo(null);
    }

    showInAddress();

    if (instantTurns) {
      // Nothing to animate: apply the page change immediately, and never latch
      // isFlipping (desktop parity for the paper sound is kept here instead of
      // in the flip midpoint callback).
      if (!opts?.quiet) soundEngine.playPageTurn();
      setCurrentPage(clampedTarget);
      setIsFlipping(false);
      return;
    }

    setIsFlipping(true);
  }, [currentPage, isFlipping, isMobile, instantTurns, meta.total_pages, fetchPage]);

  // Looks a headword up on the server (its page changes whenever the book is rebuilt).
  const fetchWord = useCallback(async (headword: string): Promise<{ entry: DictionaryEntry; pageNumber: number } | null> => {
    try {
      const res = await fetch(`/api/word/${encodeURIComponent(headword)}`);
      if (!res.ok) return null;
      const data = await res.json();
      return data.entry ? { entry: data.entry, pageNumber: data.pageNumber } : null;
    } catch {
      return null;
    }
  }, []);

  // Lookup history: every word whose meaning the reader was shown, recorded where each route acts. Opening a word from
  // Saved or History, a tour, Back, or the card's back link are not lookups.
  const [history, setHistory] = useState<HistoryWord[]>([]);
  useEffect(() => { setHistory(loadHistory()); }, []);
  const searchRecents = useMemo(() => recentWords(history), [history]);
  // The most recent card open, and whether it was a lookup that counts (read by the repeat-lookup nudge).
  const lastLookupRef = useRef<{ normalized: string; counted: boolean } | null>(null);
  // How the next word card opens, for its page view (a type only): a word tapped in the book, voice search, a /word/
  // link, Today's word, or anything else (Saved, History, a share, a tour…). Read and reset as the card opens.
  const cardFromRef = useRef<'tap' | 'search' | 'link' | 'today' | 'other'>(initialEntry ? 'link' : 'other');
  const recordShown = useCallback((word: LookupWord, source: LookupSource, via: string = source) => {
    // Counted by how it was looked up, never which word.
    track('word_looked_up', { via, found: true });
    // Read the stored list, not state: another tab (or a restored backup) may have changed it.
    const next = saveHistory(recordLookup(loadHistory(), word, source, Date.now()));
    lastLookupRef.current = { normalized: word.normalized, counted: true };
    setHistory(next);
  }, []);
  const recordEntry = useCallback((entry: DictionaryEntry, source: LookupSource, page?: number | null) => {
    recordShown({ normalized: entry.normalized, headword: entry.headword, meaning_hi: entry.meaning_hi, page: page ?? entry.page_number ?? null }, source);
  }, [recordShown]);
  // A card opened without counting as a lookup.
  const notALookup = (entry: DictionaryEntry) => { lastLookupRef.current = { normalized: entry.normalized, counted: false }; };
  // A /word/ link: the server-provided entry, once on mount.
  useEffect(() => {
    if (initialEntry) recordEntry(initialEntry, 'other');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The repeat-lookup nudge, decided once each time the card shows a word: only when that showing was a lookup that
  // counted (the 3rd in 30 days of an unsaved word, never nudged before). It is marked nudged as it shows. Placed after
  // the /word/ link's recording above, so a link's own lookup is seen.
  const [nudge, setNudge] = useState<{ for: string; times: number; span: 'week' | 'month' } | null>(null);
  const nudgeDecidedRef = useRef<DictionaryEntry | null>(null);
  useEffect(() => {
    if (!savedLoaded) return; // whether the word is saved isn't known yet
    const entry = showWordDrawer ? activeWordEntry : null;
    if (entry === nudgeDecidedRef.current) return;
    nudgeDecidedRef.current = entry;
    const last = lastLookupRef.current;
    if (!entry || !last?.counted || last.normalized !== entry.normalized) { setNudge(null); return; }
    const list = loadHistory();
    const saved = bookmarkedWords.some((w) => w.normalized === entry.normalized);
    const due = shouldNudge(list.find((w) => w.normalized === entry.normalized), saved, Date.now());
    setNudge(due ? { for: entry.normalized, ...due } : null);
    if (due) setHistory(saveHistory(markNudged(list, entry.normalized)));
  // Decided when the word shown changes, not when saved words do (saving hides it in the card instead).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showWordDrawer, activeWordEntry, savedLoaded]);
  // "First looked up 26 Oct": only for a word with history from an earlier day.
  const firstLookedUp = useMemo(() => {
    if (!activeWordEntry) return null;
    const first = history.find((w) => w.normalized === activeWordEntry.normalized)?.first_at;
    const d = new Date();
    return first !== undefined && first < new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() ? first : null;
  }, [history, activeWordEntry]);
  // Today's line: words with a lookup since midnight, and how many of them are not saved.
  const lookedUpToday = useMemo(() => {
    const d = new Date();
    const midnight = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const today = history.filter((w) => w.lookups.some((t) => t >= midnight));
    return { total: today.length, unsaved: today.filter((w) => !bookmarkedWords.some((b) => b.normalized === w.normalized)).length };
  }, [history, bookmarkedWords]);

  const handleFlipComplete = useCallback(() => {
    setCurrentPage(targetPage);
    setIsFlipping(false);
    setRiffleInfo(null);
  }, [targetPage]);

  // Watchdog: if the leaf never reports completion (backgrounded tab with no
  // rAF frames, cancelled animation, engine unmounted), apply the pending page
  // anyway so navigation can never freeze.
  useEffect(() => {
    if (!isFlipping) return;
    const timer = setTimeout(() => {
      setCurrentPage(targetPage);
      setIsFlipping(false);
      setIsRiffle(false);
      setRiffleInfo(null);
    }, Math.max(flipDuration + 900, 2500));
    return () => clearTimeout(timer);
  }, [isFlipping, targetPage, flipDuration]);

  // Desk lighting over time. A pick from the menu applies at once. Auto re-checks the clock every minute and when the
  // app is shown again; a change it makes fades in over 2 s (html.light-fading, globals.css), but never mid-turn (it
  // waits for the page to land: isFlipping on desktop, a page load on either) and never under reduced motion.
  const [clockTick, setClockTick] = useState(0);
  const manualPickRef = useRef(false);
  const fadeTimerRef = useRef<number | null>(null);
  // The light on <html> now, for the desk lamp (which shows what is applied, not the stored preference).
  const [appliedLight, setAppliedLight] = useState<Light>('day');
  useEffect(() => { // the head script already set it before first paint
    const set = document.documentElement.getAttribute('data-light');
    if (set === 'day' || set === 'evening') setAppliedLight(set);
  }, []);
  // A switch of the desk lamp fades the tokens in 0.7 s (html.light-fading--quick), quicker than the clock's fade.
  const quickPickRef = useRef(false);
  const pickLighting = useCallback((next: Lighting, opts?: { quick?: boolean }) => {
    if (next === lighting) return; // re-picking the current option must not leave a stale "manual" flag behind
    manualPickRef.current = true;
    quickPickRef.current = Boolean(opts?.quick);
    setLighting(next);
  }, [lighting]);
  // The lamp on the Book page: its switch (the desktop lamp and the phone's push-switch both use it; one note, shared
  // with Today through the `noted` flag) and the light it draws. It is mounted only while the open book shows.
  const bookSw = useLampSwitch({ light: appliedLight, onSetLight: (next) => pickLighting(next, { quick: true }) });
  const [bookLightVersion, bookLightSlow] = useBookLightVersion(reducedMotion, section);
  const bookLampOn = section === 'book' && isBookOpen;
  const lampVersion = bookLampOn ? bookLightVersion : null;
  // The pool goes to the open word's first line (or, with no sheet, to the word a search just turned the book to) while its
  // entry is on the visible page(s). A related word opened from the sheet that isn't on them leaves the pool where it is
  // (the last word stays); closing the sheet, or clicking another entry, clears it (back to rest).
  const bookFocusRef = useRef<string | null>(null);
  {
    const onPage = (norm: string) => [leftPage, rightPage, singleMobilePage].some(p => p && [...p.column1, ...p.column2].some(e => e.normalized === norm));
    if (showWordDrawer && activeWordEntry) { if (onPage(activeWordEntry.normalized)) bookFocusRef.current = activeWordEntry.headword; }
    else if (jumpWord && highlightedWord === jumpWord) { if (onPage(jumpWord.toLowerCase().trim())) bookFocusRef.current = jumpWord; }
    else bookFocusRef.current = null;
  }
  const bookFocus = bookFocusRef.current;
  useEffect(() => {
    const tick = () => setClockTick((n) => n + 1);
    const onVisible = () => { if (document.visibilityState === 'visible') tick(); };
    const timer = window.setInterval(tick, 60_000);
    document.addEventListener('visibilitychange', onVisible);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, []);
  useEffect(() => {
    if (!settingsLoaded) return;
    const manual = manualPickRef.current, quick = quickPickRef.current;
    manualPickRef.current = false;
    quickPickRef.current = false;
    const html = document.documentElement;
    const endFade = () => {
      if (fadeTimerRef.current !== null) { window.clearTimeout(fadeTimerRef.current); fadeTimerRef.current = null; }
      html.classList.remove('light-fading', 'light-fading--quick');
    };
    const want = resolveLight(lighting, new Date());
    if (html.getAttribute('data-light') === want) { setAppliedLight(want); return; }
    if (!manual && (isFlipping || loadingPage !== null)) return; // runs again when the turn lands
    endFade();
    if ((!manual || quick) && !reducedMotion) {
      html.classList.add('light-fading');
      if (quick) html.classList.add('light-fading--quick');
      fadeTimerRef.current = window.setTimeout(endFade, quick ? 700 : 2100);
    }
    applyLight(want);
    setAppliedLight(want);
  }, [settingsLoaded, lighting, clockTick, isFlipping, loadingPage, reducedMotion]);
  useEffect(() => () => {
    if (fadeTimerRef.current !== null) window.clearTimeout(fadeTimerRef.current);
    document.documentElement.classList.remove('light-fading', 'light-fading--quick');
  }, []);

  // Today's words for the daily goal: re-read with the minute clock and when the app is shown again, so midnight
  // empties it without a reload.
  const todaysWordsNow = useMemo(() => todaysWords(bookmarkedWords, reviewRecords, Date.now()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bookmarkedWords, reviewRecords, clock, clockTick]);

  // Popstate listener for browser Back/Forward buttons
  useEffect(() => {
    const handlePopState = async (e: PopStateEvent) => {
      dropJump();
      // Back while the book is still turning (or loading a page) waits for it, then turns back: the address already says so.
      const busy = isFlipping || loadingTargetRef.current;
      const shown = window.history.state?.panna;
      const path = window.location.pathname;
      const isSection = shown === 'saved' || shown === 'review' || shown === 'today' || shown === 'learn';
      sectionEntryRef.current = isSection;
      // The front page with no screen recorded is Today; /learn is the study guide.
      const next: Section = isSection ? shown : path === '/' ? 'today' : path === '/learn' ? 'learn' : 'book';
      // A Back the browser animated itself (a swipe) has already moved: no second transition.
      const animated = (e as PopStateEvent & { hasUAVisualTransition?: boolean }).hasUAVisualTransition === true;
      const scrolled = scrollTopOnPopRef.current;
      scrollTopOnPopRef.current = null;
      // A /word/ target opens the card over the page once it is fetched: no place transition under it.
      moveTo(next, () => {
        if (scrolled !== null) window.scrollTo(0, 0);
        setSection(next);
        if (next === 'learn') setLearnFrom(null);
        if (next === 'book' || next === 'today') setHomeSection(next);
      }, animated || path.startsWith('/word/'));
      // The browser has put the entry's own scroll back by the first frame, which would show the old screen at its top:
      // hold the list where it was until the switch is made (the update takes it to the top).
      if (scrolled !== null && pendingSectionRef.current) requestAnimationFrame(() => { if (pendingSectionRef.current) window.scrollTo(0, scrolled); });
      if (path.startsWith('/page/')) {
        const pNum = parseInt(path.replace('/page/', ''), 10);
        setShowWordDrawer(false);
        if (!isNaN(pNum) && (busy || pNum !== currentPage)) {
          jumpToRef.current(pNum);
        }
      } else if (path.startsWith('/word/')) {
        const rawWord = path.replace('/word/', '');
        const w = (() => { try { return decodeURIComponent(rawWord); } catch { return rawWord; } })().trim();
        const found = await fetchWord(w);
        if (found) {
          notALookup(found.entry);
          cardFromRef.current = 'link';
          setActiveWordEntry(found.entry);
          setShowWordDrawer(true);
          setHighlightedWord(found.entry.headword);
          if (busy || found.pageNumber !== currentPage) {
            jumpToRef.current(found.pageNumber, w);
          }
        }
      } else if (path === '/') {
        // The front page is Today (set above); the book stays where the reader left it.
        setShowWordDrawer(false);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [currentPage, turnToPage, fetchWord]);

  // The search box is on every screen: what it finds is shown in the book.
  const showBookForSearch = () => {
    if (section !== 'book') showBookForNavigation();
  };

  // Turns to a page now, or as soon as the turn or the page load under way is done.
  const jumpTo = (page: number, word?: string) => {
    dropJump();
    if (isFlipping || loadingTargetRef.current) { queuedJumpRef.current = { page, word }; return; }
    turnToPage(page, word);
  };
  const jumpToRef = useRef(jumpTo); // for after an await: the book may have begun or ended a turn meanwhile
  jumpToRef.current = jumpTo;
  // turnToPage changes with currentPage and isFlipping, so this runs when a flip completes (handleFlipComplete or
  // the watchdog) and when a load ends with an instant turn.
  useEffect(() => {
    const jump = queuedJumpRef.current;
    if (jump === null || isFlipping || loadingTargetRef.current) return;
    queuedJumpRef.current = null;
    turnToPage(jump.page, jump.word);
  }, [turnToPage, isFlipping]);

  // Search selection handler: a result picked in the search box.
  const handleSelectWord = (headword: string, destPage: number, meaning_hi?: string, match?: string) => {
    const via = match === 'hindi' || match === 'hinglish' ? 'hindi' : 'search';
    recordShown({ normalized: headword.toLowerCase().trim(), headword, meaning_hi, page: destPage }, 'search', via);
    showBookForSearch();
    jumpTo(destPage, headword);
  };

  // A search-box recent word. Its page may be from an older build of the book: look it up again.
  const handleSelectSavedWord = async (headword: string, savedPage: number) => {
    showBookForSearch();
    dropJump();
    const choice = choiceRef.current;
    const found = await fetchWord(headword);
    if (choiceRef.current !== choice) return; // something else was chosen meanwhile
    if (found) recordShown({ normalized: found.entry.normalized, headword: found.entry.headword, meaning_hi: found.entry.meaning_hi, page: found.pageNumber }, 'search', 'other'); // a recent: counted apart from searches
    jumpToRef.current(found ? found.pageNumber : savedPage, found ? found.entry.headword : headword);
  };

  // A page or a letter chosen in the Go to panel, on the phone's letter rail, on the book's tabs, or as "Browse C" for a
  // word that isn't in the book.
  const goToPageFromPanel = (page: number) => {
    setHighlightedWord('');
    jumpTo(page);
  };
  const goToMarks = useMemo(
    () => markedPages({ ribbons: bookmarkedPages, dogEars: dogEaredPages, notes: marginNotes }, currentPage),
    [bookmarkedPages, dogEaredPages, marginNotes, currentPage],
  );

  // W6: the card's headword glides in from the word the reader tapped (a View Transition, 320 ms; motion.css): on the
  // page, Today's word, a Saved word or a History row. The name goes on that one element only while the glide starts.
  // Not under Off; elsewhere, or when another card's title still has the name, the card just opens.
  const glideFrom = (selector: string, headword: string, test: (el: HTMLElement) => boolean = () => true, tapped?: HTMLElement | null) =>
    motionLevel() === 'off' || !viewTransitionsWork() ? null
      : tapped?.isConnected && tapped.textContent?.trim() === headword && tapped.getClientRects().length > 0 ? tapped // exactly the tapped row
      : visibleElement(selector, (el) => el.textContent?.trim() === headword && test(el));
  // `also`: more state that changes with it (inside the glide, so the source is pictured where it was tapped).
  const openCard = (entry: DictionaryEntry, source: HTMLElement | null, also?: () => void) => {
    const open = () => { also?.(); setActiveWordEntry(entry); setShowWordDrawer(true); };
    const title = document.getElementById('word-sheet-title');
    const taken = title !== null && getComputedStyle(title).getPropertyValue('view-transition-name') !== 'none';
    if (source && !taken && motionLevel() !== 'off') runTransition('glide', open, { from: [[source, 'word-headword']] });
    else open();
  };

  // Entry click handler -> opens Word Detail Drawer & syncs URL
  const handleEntryClick = (headword: string) => {
    setHighlightedWord(headword);
    setJumpWord(null);
    const norm = headword.toLowerCase().trim();
    const visible = [leftPage, rightPage, singleMobilePage].flatMap(p => (p ? [...p.column1, ...p.column2] : []));
    const found = visible.find(e => e.normalized === norm);
    if (found) {
      tours.markTipSeen('book');
      const page = [leftPage, rightPage, singleMobilePage].find(p => p && [...p.column1, ...p.column2].includes(found));
      recordEntry(found, 'book', page?.page_number ?? found.page_number ?? null);
      cardFromRef.current = 'tap';
      // The desktop flip layer keeps hidden copies of turned pages: only the entry on screen, and clickable, is the source.
      openCard(found, glideFrom('.entry-headword', found.headword,
        (el) => (el.closest('.entry-text') as HTMLElement | null)?.style.cursor === 'pointer'));
      if (typeof window !== 'undefined') {
        const url = `/word/${encodeURIComponent(found.headword)}`;
        if (window.location.pathname !== url) {
          window.history.pushState(null, '', url);
        }
      }
    }
  };

  const handleCloseWordDrawer = () => {
    setShowWordDrawer(false);
    if (typeof window !== 'undefined') {
      // Only a sheet opened from the book changes the address (to /word/…); give the page address back. Sheets opened
      // over Today, Saved or Review leave the address alone.
      if (window.location.pathname.startsWith('/word/')) {
        window.history.pushState(null, '', `/page/${currentPage}`);
      }
    }
  };

  // Bookmark toggles
  const handleToggleSpreadBookmark = () => {
    soundEngine.playPageTurn();
    setBookmarkedPages(prev => {
      const exists = prev.includes(leftPageNum);
      const updated = exists ? prev.filter(p => p !== leftPageNum) : [...prev, leftPageNum].sort((a,b)=>a-b);
      try { localStorage.setItem('panna_bookmarks', JSON.stringify(updated)); } catch(e){}
      return updated;
    });
  };

  const handleToggleWordBookmark = (entry: DictionaryEntry) => {
    // The very first save gets a one-time tip saying when the word comes back.
    if (bookmarkedWords.length === 0) tours.offerTip('first-save', true);
    track(bookmarkedWords.some(w => w.normalized === entry.normalized) ? 'word_unsaved' : 'word_saved');
    setBookmarkedWords(prev => {
      const exists = prev.some(w => w.normalized === entry.normalized);
      const updated = exists
        ? prev.filter(w => w.normalized !== entry.normalized)
        : [...prev, { ...entry, saved_at: Date.now() }];
      try { localStorage.setItem('panna_saved_words', JSON.stringify(updated)); } catch(e){}
      return updated;
    });
  };

  // Dog-ear corner fold toggle handler
  const handleToggleDogEar = useCallback((pageNum: number) => {
    soundEngine.playPageTurn();
    setDogEaredPages(prev => {
      const exists = prev.includes(pageNum);
      const updated = exists ? prev.filter(p => p !== pageNum) : [...prev, pageNum].sort((a, b) => a - b);
      try { localStorage.setItem('panna_dog_ears', JSON.stringify(updated)); } catch(e){}
      return updated;
    });
  }, []);

  // Handwritten margin note add & delete handlers
  const handleAddMarginNote = useCallback((
    pageNum: number,
    text: string,
    color: 'blue' | 'graphite' | 'crimson',
    topPct: number
  ) => {
    soundEngine.playPaperSlide();
    const newNote: MarginNote = {
      id: `note_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      page_number: pageNum,
      text,
      color,
      created_at: Date.now(),
      top_pct: topPct,
      anchor: noteAnchor(pageCacheRef.current.get(pageNum) ?? null, topPct),
    };
    setMarginNotes(prev => {
      const updated = [...prev, newNote];
      try { localStorage.setItem('panna_marginalia', JSON.stringify(updated)); } catch(e){}
      return updated;
    });
  }, []);

  const handleDeleteMarginNote = useCallback((noteId: string) => {
    soundEngine.playPaperSlide();
    setMarginNotes(prev => {
      const updated = prev.filter(n => n.id !== noteId);
      try { localStorage.setItem('panna_marginalia', JSON.stringify(updated)); } catch(e){}
      return updated;
    });
  }, []);

  // Random Explore action
  const handleRandomExplore = async () => {
    if (isFlipping) return;
    const candidatePages: number[] = [];
    for (let p = 1; p <= meta.total_pages; p++) {
      if (p !== leftPageNum && p !== rightPageNum) candidatePages.push(p);
    }
    if (candidatePages.length === 0) return;
    const randomPage = candidatePages[Math.floor(Math.random() * candidatePages.length)];
    const randomPageObj = await fetchPage(randomPage);
    turnToPage(randomPage, randomPageObj?.first_headword || '');
  };

  // ── Screens and history ─────────────────────────────────────────────────
  // Today and Book are the two home screens; Saved and Review open over whichever one the reader came from, with one
  // history entry, so the phone's Back button (or ✕ / Done) returns there. Moving from Book to Today also adds an
  // entry, so Back returns to the book.
  const isHome = (s: Section) => s === 'book' || s === 'today';
  const stripSection = () => {
    const { panna, ...rest } = window.history.state ?? {}; // keep Next.js's own router state
    return rest;
  };
  const goTo = (target: Section, instant = false) => {
    // A move still on its way in (T3) counts as made, so two quick taps act as they would one after the other.
    const pending = pendingSectionRef.current;
    const from = pending ?? section;
    const home = pending && isHome(pending) ? pending : homeSection;
    if (target === from) return;
    setShowMenu(false);
    // What shows `target`, made in one go (moveTo: inside the T3 transition); `asHome` becomes the home screen as well.
    const show = (asHome?: Section) => moveTo(target, () => {
      window.scrollTo(0, 0);
      if (target === 'review') setReviewRound(n => n + 1);
      // The study guide returns to where it was opened from; a tour started from the guide passing through other
      // screens does not count.
      if (target === 'learn' && !tours.active) setLearnFrom(from);
      if (asHome) setHomeSection(asHome);
      setSection(target);
    }, instant);
    // Back to the screen this one opened over: the popstate handler shows it.
    // (The list goes back to the top when the popstate's update runs, so the fade's old picture still shows it scrolled.)
    const back = () => { scrollTopOnPopRef.current = window.scrollY; window.history.back(); };
    // The guide opened at its own address (/learn): leaving it takes the address of the screen shown, and spends no
    // Back step on the guide. Saved and Review open over Today, with their own entry, as from the front page.
    if (from === 'learn' && window.location.pathname === '/learn') {
      window.history.replaceState(stripSection(), '', target === 'book' ? `/page/${currentPage}` : '/');
      sectionEntryRef.current = false;
      if (!isHome(target)) {
        window.history.pushState({ panna: target }, '', '/');
        sectionEntryRef.current = true;
        show();
      } else show(target);
      return;
    }
    if (!isHome(target)) {
      if (isHome(from)) {
        window.history.pushState({ panna: target }, '', window.location.pathname);
        sectionEntryRef.current = true;
      } else {
        window.history.replaceState({ ...window.history.state, panna: target }, '', window.location.pathname);
      }
      show();
      return;
    }
    // Closing Saved or Review back to the screen it opened over: undo its history entry.
    if (!isHome(from) && target === home && sectionEntryRef.current && window.history.state?.panna) {
      back();
      return;
    }
    // Leaving Saved, Review or the guide (with its own entry) for the other home screen: that entry becomes the
    // home screen's, so no dead copy of the screen it opened over is left behind (a tour started from the guide over
    // the book passes through Today this way).
    if (!isHome(from) && sectionEntryRef.current && window.history.state?.panna) {
      if (target === 'today') {
        window.history.replaceState({ ...stripSection(), panna: 'today' }, '', '/');
        sectionEntryRef.current = true; // Today over the book: Back returns to it
      } else {
        window.history.replaceState(stripSection(), '', `/page/${currentPage}`);
        sectionEntryRef.current = false;
      }
      show(target);
      return;
    }
    if (!isHome(from)) {
      window.history.replaceState(stripSection(), '', window.location.pathname);
      sectionEntryRef.current = false;
    }
    if (target === 'today') {
      window.history.pushState({ ...stripSection(), panna: 'today' }, '', '/');
      sectionEntryRef.current = true;
    } else if (home === 'today' && from === 'today' && sectionEntryRef.current && window.history.state?.panna === 'today') {
      back(); // Today was opened from the book: Back returns to it
      return;
    } else if (window.location.pathname === '/') {
      window.history.pushState({}, '', `/page/${currentPage}`);
    }
    show(target);
  };
  // A first visit (src/lib/first-visit.ts) is a first look: a word card, open, with the search box lit above it. On the
  // front page (marked by the head script before first paint, and Today kept unpainted by CSS) the book takes Today's
  // place, open at the day's word, in place of "/" (no history entry is added, so Back leaves rather than finding a
  // Today). Before the first effects run, so the front page's Today is never counted as seen.
  const openFirstWord = (first: FirstWord): boolean => {
    const entry = first.pages?.flatMap(p => [...p.column1, ...p.column2]).find(e => e.normalized === first.word);
    if (!entry) return false;
    for (const page of first.pages) pageCacheRef.current.set(page.page_number, page);
    setCacheVersion(v => v + 1);
    setCurrentPage(first.pageNumber);
    setTargetPage(first.pageNumber);
    setHighlightedWord(entry.headword);
    window.history.replaceState(stripSection(), '', `/page/${first.pageNumber}`);
    notALookup(entry); // the reader hasn't asked for it
    setActiveWordEntry(entry);
    setShowWordDrawer(true);
    return true;
  };
  const firstLook = useFirstLook(showWordDrawer, openFirstWord, handleCloseWordDrawer);
  const firstVisitRef = useRef(false);
  useLayoutEffect(() => {
    const html = document.documentElement;
    try {
      if (isFirstVisit((key) => localStorage.getItem(key), window.location.search)) localStorage.setItem(VISITED_KEY, String(Date.now()));
    } catch {}
    if (initialEntry && html.hasAttribute('data-first-look')) { firstLook.onLink(initialEntry.normalized); return; }
    if (html.getAttribute('data-first-visit') !== '1') return;
    html.removeAttribute('data-first-visit');
    if (initialSection !== 'today') return;
    firstVisitRef.current = true;
    window.history.replaceState(stripSection(), '', `/page/${currentPage}`);
    sectionEntryRef.current = false;
    setHomeSection('book');
    setSection('book');
    firstLook.onFrontPage();
  // once, on mount
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Leave Saved / Review / Today for the book because the caller is about to turn to a page (which adds its own
  // history entry): no Back step is spent on the screen being left.
  // `top`: the book opens at the top of the window (as the tabs do), scrolled with the change itself.
  const showBookForNavigation = (opts?: { top?: boolean }) => {
    if (window.history.state?.panna) window.history.replaceState(stripSection(), '', window.location.pathname);
    sectionEntryRef.current = false;
    moveTo('book', () => {
      if (opts?.top) window.scrollTo(0, 0);
      setHomeSection('book');
      setSection('book');
    });
  };
  // Guided tours and one-time tips (src/components/tour). A tour step sets up its own scene through these.
  const offline = useOffline(meta, initialPages.map(p => p.page_number));
  // Text to put in the search box (voice search, launches). Reset once the box has it, so the same text can be put in again.
  const [lookupFill, setLookupFill] = useState<LookupFill>();
  // The "Speak a word" shortcut: voice search opens with its mic ready to tap.
  const [voiceReady, setVoiceReady] = useState(false);
  // Shared only a link, or nothing: a note under the search box, until the next key or tap, another section, or 8 s.
  const [shareNote, setShareNote] = useState<string | null>(null);
  useEffect(() => {
    if (!shareNote) return;
    const hide = () => setShareNote(null);
    const timer = setTimeout(hide, 8000);
    document.addEventListener('keydown', hide, true);
    document.addEventListener('pointerdown', hide, true);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('keydown', hide, true);
      document.removeEventListener('pointerdown', hide, true);
    };
  }, [shareNote]);
  const noteSectionRef = useRef(section);
  useEffect(() => {
    if (noteSectionRef.current === section) return;
    noteSectionRef.current = section;
    setShareNote(null);
  }, [section]);
  // Shared text of more than one word: the sentence sheet shows it until closed.
  const [shareText, setShareText] = useState<string | null>(null);
  // Problem reports written offline are sent once the connection is back (and on the next visit).
  useEffect(() => { if (REPORTS_ENABLED && offline.online) flushQueue(); }, [offline.online]);
  const tours = useTours({
    section,
    goTo,
    setMenu: setShowMenu,
    openWord: (entry) => {
      if (entry) { notALookup(entry); setActiveWordEntry(entry); setShowWordDrawer(true); } else setShowWordDrawer(false);
    },
    findVisibleEntry: (headword) => {
      const norm = headword.toLowerCase().trim();
      return [leftPage, rightPage, singleMobilePage].flatMap(p => (p ? [...p.column1, ...p.column2] : [])).find(e => e.normalized === norm) ?? null;
    },
    fetchWord,
    currentWord: showWordDrawer ? activeWordEntry : null,
    phone: isMobile,
    reducedMotion: reducedMotion || speedMode === 'instant',
  });
  const { offerTip } = tours;
  // Page views: one per screen opened (and per word card opened), never per page turn. A tour walking through screens
  // is not the reader opening them.
  // A first visit's front page was the book from the start: its Today, swapped out before paint, is not a view (once:
  // a Today opened later in the visit is).
  useEffect(() => {
    if (firstVisitRef.current && section === 'today') { firstVisitRef.current = false; return; }
    if (!tours.active) pageview(section);
  }, [section]); // eslint-disable-line react-hooks/exhaustive-deps
  const cardOpen = showWordDrawer && activeWordEntry !== null;
  useEffect(() => {
    if (!cardOpen) { cardFromRef.current = 'other'; return; } // set while the card was already open: not this open's
    const from = firstLook.look?.kind === 'today' ? 'first' : cardFromRef.current;
    cardFromRef.current = 'other';
    if (!tours.active) pageview('word', { from });
  }, [cardOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  // page_ready, once per page load: the first screen is drawn and answers taps (hydrated, settings and saved words read,
  // and on the book its page in hand). Counted after the next paint; a tab opened in the background, which doesn't
  // paint, counts at once.
  const firstScreenReady = settingsLoaded && savedLoaded && (section !== 'book' || Boolean(isMobile ? singleMobilePage : leftPage || rightPage));
  useEffect(() => {
    if (!firstScreenReady) return;
    const screen = cardOpen ? 'word' : section;
    if (document.visibilityState === 'hidden') { markReady(screen); return; }
    let timer = 0;
    const frame = requestAnimationFrame(() => { timer = window.setTimeout(() => markReady(screen), 0); });
    return () => { cancelAnimationFrame(frame); window.clearTimeout(timer); };
  }, [firstScreenReady]); // eslint-disable-line react-hooks/exhaustive-deps
  // One-time tips, the first time each thing is used (never during a tour; the layer waits for its target).
  // The book's waits for a newcomer's first word, and while the reader is in the search box; the card's isn't for the
  // first card, whose note says what to do next.
  const { look, waiting } = firstLook;
  useEffect(() => {
    if (section !== 'book' || showWordDrawer || showMenu || !isBookOpen || waiting) return;
    const box = document.getElementById('lookup-input');
    let timer = 0;
    const soon = () => {
      timer = window.setTimeout(() => {
        if (box && document.activeElement === box) box.addEventListener('blur', soon, { once: true });
        else offerTip('book');
      }, 900);
    };
    soon();
    return () => { window.clearTimeout(timer); box?.removeEventListener('blur', soon); };
  }, [section, showWordDrawer, showMenu, isBookOpen, offerTip, waiting]);
  useEffect(() => {
    if (!showWordDrawer || look) return;
    const timer = setTimeout(() => offerTip('word-card'), 500);
    return () => clearTimeout(timer);
  }, [showWordDrawer, offerTip, look]);
  useEffect(() => {
    if (section === 'review') offerTip('review');
  }, [section, offerTip]);
  // "?" opens Guided tours (desktop keyboards), unless typing or something is already open.
  const openToursSheet = tours.openSheet;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '?' || e.ctrlKey || e.metaKey || e.altKey || tours.active || document.querySelector('[role="dialog"]')) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return;
      e.preventDefault();
      openToursSheet();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openToursSheet, tours.active]);

  const handleReviewAnswer = useCallback((key: string, correct: boolean) => {
    setReviewRecords(prev => {
      const now = Date.now();
      const next = { ...prev, [key]: answer(prev[key] ?? newRecord(now), correct, now) };
      saveRecords(next);
      return next;
    });
    setReviewDays(prev => {
      const next = withReviewDay(prev, Date.now());
      if (next !== prev) saveReviewDays(next);
      return next;
    });
  }, []);
  const dueCount = useMemo(
    () => dueWords(bookmarkedWords.map(w => w.normalized), reviewRecords, Date.now(), Infinity).length,
    // clock: recount as time passes
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bookmarkedWords, reviewRecords, clock],
  );
  // ── Study guide ("How to learn with Panna") ──
  // Opening it is remembered (Today then shows a small link instead of its card); wait for the saved state to load,
  // so this does not write over it.
  const { loaded: toursLoaded, markGuideOpened } = tours;
  // ── The offer dock (src/lib/offers.ts): the bookplate after the first lookup, then installing after the second (in the
  // first session, nothing until the third); one at a time, over any screen but Review and the study guide. ──
  const lookupCount = useMemo(() => history.reduce((n, w) => n + w.lookups.length, 0), [history]);
  // Bumped when an offer is answered, so the next one is worked out from storage again.
  const [offersAnswered, setOffersAnswered] = useState(0);
  const installPlatform: 'prompt' | 'ios' = offline.install ? 'prompt' : 'ios';
  const offer = useMemo<Offer | null>(() => {
    if (!savedLoaded || !toursLoaded || !bookplateLoaded) return null;
    let visited: string | null = null;
    try { visited = localStorage.getItem(VISITED_KEY); } catch {}
    return nextOffer({
      firstSession: inFirstSession(visited, Date.now()), lookups: lookupCount, plate: Boolean(bookplate), bookplateDone: bookplateOfferDone(),
      install: { possible: Boolean(offline.install) || offline.installHint === 'ios', ...readInstallOffer() }, now: Date.now(),
    });
  // offersAnswered: storage changed
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedLoaded, toursLoaded, bookplateLoaded, lookupCount, bookplate, offline.install, offline.installHint, offersAnswered]);
  const dockHidden = tours.active || tours.sheetOpen || showWordDrawer || showMenu || showBookplate || showCreditsModal || goToOpen
    || shareText !== null || section === 'review' || section === 'learn'
    || (section === 'today' && tours.showWelcome); // Today's own welcome card is up: one card at a time
  // Each card is counted once per open, when it first shows.
  const offersShownRef = useRef(new Set<Offer>());
  useEffect(() => {
    if (dockHidden || !offer || offersShownRef.current.has(offer)) return;
    offersShownRef.current.add(offer);
    if (offer === 'bookplate') track('bookplate_offer', { action: 'shown' });
    else track('install_offer', { action: 'shown', platform: installPlatform });
  }, [offer, dockHidden, installPlatform]);
  useEffect(() => {
    if (section === 'learn' && toursLoaded) markGuideOpened();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section, toursLoaded]);
  // Opened from another screen: move focus to its heading, as Saved and Review do (not on a fresh load of /learn).
  const shownSectionRef = useRef(section);
  useEffect(() => {
    if (section === 'learn' && shownSectionRef.current !== 'learn') document.getElementById('learn-title')?.focus();
    shownSectionRef.current = section;
  }, [section]);
  // A guide button that opens the ⋯ menu at one row. The menu focuses itself as it opens (its effect runs first),
  // then this moves focus to the row; a row this browser does not show leaves the menu as it normally opens.
  const [menuFocus, setMenuFocus] = useState<string | null>(null);
  useEffect(() => {
    if (!showMenu || !menuFocus) return;
    document.getElementById(menuFocus)?.focus();
    setMenuFocus(null);
  }, [showMenu, menuFocus]);
  const openMenuAt = (id: string) => { setMenuFocus(id); setShowMenu(true); };
  // The iPhone Shortcut's link, found after mount (it depends on the browser); '' hides its rows.
  const [iosShortcut, setIosShortcut] = useState('');
  useEffect(() => { setIosShortcut(iosShortcutLink(navigator.userAgent)); }, []);
  // On a fresh open the book is still at the front page's page 1, so it turns to the reader's place, as "Open book" does.
  const openBook = () => {
    if (lastReadPage && lastReadPage !== currentPage) {
      showBookForNavigation({ top: true });
      setHighlightedWord('');
      turnToPage(lastReadPage);
    } else goTo('book');
    if (!isBookOpen) setIsBookOpen(true);
  };
  const handleLearnAction = (action: LearnAction) => {
    switch (action) {
      case 'review': goTo('review'); break;
      case 'book': openBook(); break;
      case 'continue':
        // As Today's "Continue reading"; with no page read yet, the book where it is.
        if (lastReadPage) { showBookForNavigation(); setHighlightedWord(''); turnToPage(lastReadPage); } else goTo('book');
        if (!isBookOpen) setIsBookOpen(true);
        break;
      case 'tour-word': tours.startTour('word'); break;
      case 'tour-review': tours.startTour('review'); break;
      case 'offline-save': openMenuAt('offline-save-btn'); break;
      case 'backup': openMenuAt('backup-btn'); break;
      // iOS Safari has no install prompt: its row is a hint (Share → Add to Home Screen), focused the same way.
      case 'install': openMenuAt(offline.install ? 'install-btn' : 'install-hint'); break;
      case 'tours': tours.openSheet(); break;
      case 'ios-shortcut': if (iosShortcut) window.location.href = iosShortcut; break;
    }
  };
  // Back returns to the screen the guide was opened from, even after a tour started there passed through the other
  // home screen; opened at /learn (or reached by the browser's Back), the home screen under it.
  const learnBack: Section = learnFrom && learnFrom !== 'learn' ? learnFrom : homeSection;
  const backLabels: Record<Section, string> = {
    today: 'Back to Today', book: 'Back to the book', saved: 'Back to Saved', review: 'Back to Review', learn: 'Back',
  };

  // "In review · comes back in 3 days" under Save in the word sheet.
  const reviewNoteFor = (entry: DictionaryEntry | null): string | null => {
    if (!entry || !bookmarkedWords.some(w => w.normalized === entry.normalized)) return null;
    const record = reviewRecords[entry.normalized];
    if (!record || record.due_at <= Date.now()) return 'In review · due now';
    return `In review · ${statusOf(record) === 'mastered' ? 'mastered · ' : ''}comes back ${comesBackLabel(daysUntil(record, Date.now()))}`;
  };
  const persistList = <T,>(key: string, list: T[]) => { try { localStorage.setItem(key, JSON.stringify(list)); } catch {} return list; };
  const savedPageSetters: Record<SavedPageKind, [React.Dispatch<React.SetStateAction<number[]>>, string]> = {
    'ribbon': [setBookmarkedPages, 'panna_bookmarks'],
    'dog-ear': [setDogEaredPages, 'panna_dog_ears'],
  };
  // A similar or opposite word takes over the open sheet; the book stays where it is. Opened from the book, the address
  // follows the sheet without adding a Back step. The tapped chip is gone, so focus goes to the sheet (which reads out
  // the new word) at its top.
  // Words passed through by tapping similar/opposite chips, so the sheet can step back. `at` is the word the trail
  // leads to: if the sheet shows any other word (opened from search, the book, a tour…), the trail no longer applies.
  const [wordTrail, setWordTrail] = useState<{ back: DictionaryEntry[]; at: string }>({ back: [], at: '' });
  const showInSheet = (entry: DictionaryEntry) => {
    setActiveWordEntry(entry);
    if (window.location.pathname.startsWith('/word/')) {
      window.history.replaceState(window.history.state, '', `/word/${encodeURIComponent(entry.headword)}`);
    }
    requestAnimationFrame(() => {
      const sheet = document.getElementById('word-sheet');
      sheet?.scrollTo({ top: 0 });
      sheet?.focus();
    });
  };
  const handleOpenRelated = async (word: RelatedWord) => {
    const from = activeWordEntry;
    const found = await fetchWord(word.headword);
    if (!found) return;
    firstLook.related();
    recordEntry(found.entry, 'other', found.pageNumber);
    if (from) {
      const back = wordTrail.at === from.normalized ? wordTrail.back : [];
      setWordTrail({ back: [...back, from].slice(-50), at: found.entry.normalized });
    }
    showInSheet(found.entry);
  };
  const trailBack = activeWordEntry && wordTrail.at === activeWordEntry.normalized ? wordTrail.back : [];
  const handleWordBack = () => {
    const prev = trailBack[trailBack.length - 1];
    if (!prev) return;
    setWordTrail({ back: trailBack.slice(0, -1), at: prev.normalized });
    notALookup(prev);
    showInSheet(prev);
  };
  useEffect(() => { if (!showWordDrawer) setWordTrail({ back: [], at: '' }); }, [showWordDrawer]);

  // Opened by voice: what was heard, shown at the top of the sheet. `at` is the word it was opened at (or an alternate
  // picked from it); any other word in the sheet (the book, search, a chip…) drops it, and so does closing the sheet.
  const [heard, setHeard] = useState<{ text: string; alternates: string[]; at: string } | null>(null);
  useEffect(() => {
    if (heard && (!showWordDrawer || activeWordEntry?.normalized !== heard.at)) setHeard(null);
  }, [heard, showWordDrawer, activeWordEntry]);
  // Only the newest voice or share look-up may act, and only if no word was opened while it was being looked up (a slow
  // answer must not replace what the reader has moved on to).
  const lookupRef = useRef(0);
  const wordOpensRef = useRef(0);
  useEffect(() => { if (showWordDrawer && activeWordEntry) wordOpensRef.current++; }, [showWordDrawer, activeWordEntry]);
  const startLookup = () => {
    const id = ++lookupRef.current;
    const opens = wordOpensRef.current;
    return () => id === lookupRef.current && opens === wordOpensRef.current;
  };
  // One English word heard. A book word opens its card (path A) with up to 2 other book words it could have been: the
  // recogniser's other guesses that are book words, then the closest spellings. Otherwise it goes into the box (path B).
  // The card opens at once; the other words join its strip when they arrive.
  const handleVoiceWord = async (word: string, alternates: string[]): Promise<boolean> => {
    const current = startLookup();
    const id = lookupRef.current;
    const found = await fetchWord(word);
    if (!current()) return false;
    if (!found) { track('word_looked_up', { via: 'voice', found: false }); setLookupFill({ text: word }); return false; }
    const at = found.entry.normalized;
    recordEntry(found.entry, 'voice', found.pageNumber);
    cardFromRef.current = 'search';
    setHeard({ text: word, alternates: [], at });
    setActiveWordEntry(found.entry);
    setShowWordDrawer(true);
    void fillHeardAlternates(word, alternates, at, () => id === lookupRef.current);
    return true;
  };
  // Only while no newer voice or share look-up has started and the sheet still shows this heard word.
  const fillHeardAlternates = async (word: string, alternates: string[], at: string, current: () => boolean) => {
    const [guesses, near] = await Promise.all([
      Promise.all(alternates.slice(0, 2).map((a) => fetchWord(a))),
      fetch(`/api/search?q=${encodeURIComponent(word)}&near=1`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { results?: Array<{ headword: string; normalized: string }> } | null) => data?.results ?? [])
        .catch(() => []),
    ]);
    if (!current()) return;
    const seen = new Set([at]);
    const picks: string[] = [];
    for (const w of [...guesses.flatMap((g) => (g ? [g.entry] : [])), ...near]) {
      if (seen.has(w.normalized)) continue;
      seen.add(w.normalized);
      picks.push(w.headword);
    }
    if (!picks.length) return;
    setHeard((h) => (h && h.text === word && h.at === at && !h.alternates.length ? { ...h, alternates: picks.slice(0, 2) } : h));
  };
  const handlePickHeard = async (headword: string) => {
    const found = await fetchWord(headword);
    if (!found) return;
    recordEntry(found.entry, 'voice', found.pageNumber);
    setHeard((h) => (h ? { ...h, at: found.entry.normalized } : h));
    showInSheet(found.entry);
  };
  const heardShown = heard && activeWordEntry && heard.at === activeWordEntry.normalized ? heard : null;

  // Not a lookup: browsing Saved (or History) must not inflate counts.
  const openWordCard = async (headword: string, fallback: DictionaryEntry | null, tapped?: HTMLElement | null) => {
    const found = await fetchWord(headword); // the stored copy may be from an older build of the book
    const entry = found ? found.entry : fallback;
    if (!entry) return;
    notALookup(entry);
    openCard(entry, glideFrom('#saved-screen .saved-hw:not(.history-hw)', headword, undefined, tapped)); // the row as shown
  };
  const handleOpenSavedWord = (word: SavedWord, tapped?: HTMLElement | null) => openWordCard(word.headword, word, tapped);
  // A row in History: not a lookup, but once its card opens the row moves to the top. Resolves false when the word
  // could not be loaded (offline, and its page isn't saved): the list is left as it was.
  const openFromHistory = async (word: HistoryWord, tapped?: HTMLElement | null) => {
    const found = await fetchWord(word.headword);
    if (!found) return false;
    notALookup(found.entry);
    // The row moves to the top with the card's opening, so the glide starts where it was tapped.
    openCard(found.entry, glideFrom('#saved-screen .history-hw', word.headword, undefined, tapped),
      () => setHistory(saveHistory(touchWord(loadHistory(), word.normalized, Date.now()))));
    return true;
  };
  // The ☆ on a History row: the same save as the card's button. A saved word is always a full entry (Review asks
  // for its definition), so this resolves false, saving nothing, when the entry can't be loaded.
  const toggleSaveHistory = async (word: HistoryWord) => {
    const saved = bookmarkedWords.find((w) => w.normalized === word.normalized);
    if (saved) { handleToggleWordBookmark(saved); return true; }
    const found = await fetchWord(word.headword);
    if (!found || found.entry.normalized !== word.normalized) return false;
    handleToggleWordBookmark(found.entry);
    return true;
  };
  // Which tab Saved opens on; the request number lets "History ›" switch tabs while Saved is already open.
  const [savedTab, setSavedTab] = useState<{ tab: SavedTab; n: number }>({ tab: 'words', n: 0 });
  useEffect(() => { if (section !== 'saved') setSavedTab((t) => (t.tab === 'words' ? t : { tab: 'words', n: t.n })); }, [section]);
  const openSaved = (tab: SavedTab) => {
    setSavedTab((t) => ({ tab, n: t.n + 1 }));
    goTo('saved');
  };

  // A page the service worker sent back here (below). State, so the turn runs once isMobile is known: a turn that thinks
  // it's on a desktop waits for a flip that a phone never draws.
  const [missingPage, setMissingPage] = useState<number | null>(null);
  useEffect(() => {
    if (missingPage === null) return;
    setMissingPage(null);
    fetchPage(missingPage).then((found) => {
      if (found) { showBookForNavigation(); setHighlightedWord(''); turnToPage(missingPage); }
      else setShareNote(`Page ${missingPage.toLocaleString('en-IN')} isn’t saved on this device. Connect to open it.`);
    });
  // Once, when the launch sets it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missingPage]);

  // Opened from the share sheet or an icon shortcut (src/app/manifest.ts): act on it once, and give the address back.
  useEffect(() => {
    const launch = readLaunch(window.location.search);
    if (!launch) return;
    window.history.replaceState(window.history.state, '', window.location.pathname);
    if (launch.kind === 'voice') setVoiceReady(true);
    else if (launch.kind === 'open') goTo(launch.section, true); // at start-up: no transition
    else if (launch.kind === 'missing') {
      // Offline, at an address the service worker has no copy of. The book's pages may still be saved.
      const page = /^\/page\/(\d+)$/.exec(launch.path);
      const word = /^\/word\/(.+)$/.exec(launch.path);
      if (page) setMissingPage(Number(page[1]));
      else if (word) {
        const name = (() => { try { return decodeURIComponent(word[1]); } catch { return word[1]; } })();
        fetchWord(name).then((found) => {
          if (found) { recordEntry(found.entry, 'other', found.pageNumber); cardFromRef.current = 'link'; setActiveWordEntry(found.entry); setShowWordDrawer(true); }
          else setShareNote('That word isn’t saved on this device. Connect to look it up.');
        });
      } else setShareNote('That page isn’t saved on this device. Connect to open it.');
    } else {
      const shared = cleanShared(launch);
      if (shared.kind === 'link') { setLookupFill({ text: '' }); setShareNote('Share a word or sentence, not a link'); }
      else if (shared.kind === 'empty') setShareNote('Share a word or sentence');
      else {
        const words = tokenize(shared.text).filter((t) => t.key);
        if (words.length === 1) {
          const [only] = words;
          const current = startLookup();
          fetchWord(only.key!).then((found) => {
            if (!current()) return;
            if (found) { recordEntry(found.entry, 'share', found.pageNumber); setActiveWordEntry(found.entry); setShowWordDrawer(true); }
            else { track('word_looked_up', { via: 'share', found: false }); setLookupFill({ text: only.text, show: 'closest' }); } // not a book word: its closest matches, as for voice
          });
        } else if (words.length > 1) {
          setShareText(cutText(launch.text ?? '')); // as shared: /api/sentence cleans it and says if it was cut
        } else {
          setLookupFill({ text: shared.text, show: 'list' }); // no English word (Hindi, say): search for it
        }
      }
    }
  // Once, on the launch address.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const savedCount = bookmarkedPages.length + dogEaredPages.length + marginNotes.length + bookmarkedWords.length;

  const canPrev = leftPageNum > 1;
  const canNext = rightPageNum < meta.total_pages;

  const handlePrevSpread = useCallback(() => {
    if (isFlipping || leftPageNum <= 1) return;
    turnToPage(Math.max(1, leftPageNum - 2));
  }, [isFlipping, leftPageNum, turnToPage]);

  const handleNextSpread = useCallback(() => {
    if (isFlipping || rightPageNum >= meta.total_pages) return;
    turnToPage(rightPageNum + 1);
  }, [isFlipping, rightPageNum, meta.total_pages, turnToPage]);

  // ── Mobile single-page stepping ─────────────────────────────────────────
  // The mobile view shows one page, so it steps one page at a time (92 → 93 → 94).
  const handleMobilePrev = useCallback((opts?: { quiet?: boolean }) => {
    if (currentPage > 1) turnToPage(currentPage - 1, undefined, opts);
  }, [currentPage, turnToPage]);

  const handleMobileNext = useCallback((opts?: { quiet?: boolean }) => {
    if (currentPage < meta.total_pages) turnToPage(currentPage + 1, undefined, opts);
  }, [currentPage, meta.total_pages, turnToPage]);

  // The phone's leaf turns onto the pages either side, which the prefetch above (the spread ± 2 pages) already loads.
  const prevMobilePage = useMemo(() => getCachedPage(currentPage - 1), [getCachedPage, currentPage]);
  const nextMobilePage = useMemo(() => getCachedPage(currentPage + 1), [getCachedPage, currentPage]);
  // A one-page step on a phone: a leaf turning from the spine; Instant changes the page at once, reduced motion cross-fades.
  const mobileTurn = speedMode === 'instant' ? 'instant' : reducedMotion ? 'fade' : 'leaf';
  // About 0.5 s at Realistic, and in proportion at Slow and Brisk.
  const mobileTurnMs = Math.round((500 * flipDuration) / 1050);
  const [phoneTurning, setPhoneTurning] = useState(false);
  // C5: each desktop flip, riffle and phone turn is timed; one that runs slow puts the session on the lite tier.
  const turning = isFlipping || phoneTurning;
  useEffect(() => (turning ? watchTurn() : undefined), [turning]);
  const isPageBookmarked = useCallback((n: number) => bookmarkedPages.includes(spreadLeftOf(n)), [bookmarkedPages]);

  const canPrevMobile = currentPage > 1;
  const canNextMobile = currentPage < meta.total_pages;

  // Remember the page being read, for "Continue reading" on Today. The front page loads the book at page 1, which the
  // reader didn't choose: until the book has moved, it must not replace the place saved on an earlier visit.
  const bookPlacedRef = useRef(initialSection === 'book');
  useEffect(() => {
    if (section !== 'book') return;
    if (currentPage !== initialPage) bookPlacedRef.current = true;
    if (!bookPlacedRef.current && lastReadPage !== null) return;
    setLastReadPage(currentPage);
    try { localStorage.setItem('panna_last_page', String(currentPage)); } catch {}
  }, [section, currentPage, initialPage, lastReadPage]);

  // "tomorrow (4 words)" for Today when nothing is due.
  const nextReviewLabel = useMemo(() => {
    const now = Date.now();
    const next = nextDue(bookmarkedWords.map(w => w.normalized), reviewRecords, now);
    if (!next) return null;
    const label = comesBackLabel(daysUntil({ box: 0, due_at: next.at, right: 0, wrong: 0 }, now));
    return `${label} (${next.count} word${next.count === 1 ? '' : 's'})`;
  // clock: recount as time passes
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookmarkedWords, reviewRecords, clock]);

  // The word whose own page this is, while its card is the one shown: its name is the page's <h1>.
  const onPageWord = initialEntry !== null && activeWordEntry?.normalized === initialEntry.normalized;
  const BookTitle = onPageWord && showWordDrawer ? 'h2' : 'h1';

  // The tab title follows what is on screen, in the same format the server uses for each URL.
  useEffect(() => {
    const brand = 'पन्ना (Panna)';
    let title: string | null = null;
    if (section === 'today') title = HOME_TITLE;
    else if (section === 'saved') title = `Saved — ${brand}`;
    else if (section === 'review') title = `Review — ${brand}`;
    else if (section === 'learn') title = `How to learn with Panna — ${brand}`;
    else if (showWordDrawer && activeWordEntry) title = wordTitle(activeWordEntry);
    else {
      const pages = (isMobile ? [singleMobilePage] : [leftPage, rightPage]).filter((p): p is BookPage => p !== null);
      if (pages.length) {
        const label = pages.length === 2 ? `Pages ${pages[0].page_number}–${pages[1].page_number}` : `Page ${pages[0].page_number}`;
        title = `${label} (${pages[0].guide_left} to ${pages[pages.length - 1].guide_right}) — ${brand}`;
      }
    }
    if (title) document.title = title;
  }, [section, showWordDrawer, activeWordEntry, isMobile, singleMobilePage, leftPage, rightPage]);

  // Keyboard navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      // A control already used the key (e.g. arrows in a segmented control), or a dialog is in front of the book.
      if (e.defaultPrevented || document.querySelector('[role="dialog"]') || section !== 'book') return;
      if (isFlipping) return;

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handlePrevSpread();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleNextSpread();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isFlipping, handlePrevSpread, handleNextSpread, section]);

  return (
    <main
      className="app-main"
      data-book-lamp={bookLampOn ? '' : undefined}
      style={{
        minHeight: '100vh',
        width: '100vw',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        padding: '24px 16px 40px',
        position: 'relative',
        boxSizing: 'border-box',
        background: 'radial-gradient(ellipse at 50% var(--desk-glow-y), var(--desk-center) 0%, var(--desk-edge) var(--desk-reach))',
      }}
    >
      <AppHeader
        showPlay={showPlay}
        onPlay={playFromToday}
        search={
          <LookupBar
            onSelectWord={handleSelectWord}
            onSelectRecent={handleSelectSavedWord}
            recent={searchRecents}
            onOpenHistory={() => openSaved('history')}
            onBrowseLetter={(letter) => { const page = meta.thumb_index[letter]; if (page) { showBookForSearch(); goToPageFromPanel(page); } }}
            totalEntries={meta.total_entries}
            online={offline.online}
            fill={lookupFill}
            onQueryChange={lookupFill === undefined ? undefined : () => setLookupFill(undefined)}
            onVoiceWord={handleVoiceWord}
            voiceReady={voiceReady}
            onVoiceReadyDone={() => setVoiceReady(false)}
            onUse={firstLook.searchInstead}
          />
        }
        savedCount={savedCount}
        savedReady={savedLoaded && markAnchors !== null}
        onOpenSaved={() => goTo(section === 'saved' ? homeSection : 'saved')}
        onOpenReview={() => goTo(section === 'review' ? homeSection : 'review')}
        onOpenBook={openBook}
        onOpenToday={() => goTo('today')}
        section={section}
        dueCount={dueCount}
        onOpenMenu={() => setShowMenu(true)}
        menuOpen={showMenu}
      />

      {shareNote && <p className="app-share-note" id="share-note" role="status">{shareNote}</p>}

      {!offline.online && (
        <p className="app-offline" id="offline-notice" role="status">
          You’re offline. {offline.savedCurrent ? 'The whole book is saved on this device.' : 'Pages you’ve opened still work.'}
          <span lang="hi" className="app-offline-hi"> आप ऑफ़लाइन हैं।</span>
        </p>
      )}

      <div style={{ display: section === 'book' ? 'contents' : 'none' }}>
        {/* On a word's own page the word is the main heading, not the pages it is printed on. */}
        <BookTitle className="ui-visually-hidden" id="book-title">
          {isMobile ? `Page ${currentPage}` : `Pages ${leftPageNum}–${rightPageNum}`}
        </BookTitle>
        {/* Dynamic Riffle indicator banner (Matching Flip.dc.html) */}
        {riffleInfo && (
          <div
            className="guide-word"
            style={{
              background: 'var(--parch)',
              border: '1px solid var(--sepia)',
              borderRadius: '20px',
              padding: '4px 22px',
              height: '36px',
              lineHeight: '36px',
              whiteSpace: 'nowrap',
              boxShadow: '0 4px 12px rgba(0,0,0,.4)',
              animation: 'pulse 0.4s infinite alternate',
              zIndex: 50,
            }}
          >
            Page {riffleInfo.from} → {riffleInfo.to} · riffling through {riffleInfo.pages} pages
          </div>
        )}

      {bookLampOn && (
        <BookLamp phone={isMobile} light={appliedLight} sw={bookSw} onUseAuto={() => pickLighting('auto', { quick: true })}
          version={bookLightVersion} onSlow={bookLightSlow} reduced={reducedMotion}
          focusEntry={bookFocus} turning={isFlipping || loadingPage !== null || phoneTurning}
          frameKey={isMobile ? (singleMobilePage ? 'page' : 'missing') : 'spread'} />
      )}

      {/* Main Reading Canvas */}
      {!isBookOpen ? (
        /* VINTAGE HARDCOVER PRESENTATION WITH 3D OPENING CINEMATIC */
        <CoverCinematic
          reducedMotion={reducedMotion}
          isOpen={isBookOpen}
          onOpen={() => setIsBookOpen(true)}
        />
      ) : isMobile ? (
        /* Mobile single-page layout */
        <MobilePage
          page={singleMobilePage}
          loadingPage={loadingPage}
          lampVersion={lampVersion}
          light={appliedLight}
          onToggleLamp={bookSw.toggle}
          highlightedWord={highlightedWord}
          isBookmarked={isSpreadBookmarked}
          onToggleBookmark={handleToggleSpreadBookmark}
          onSelectWord={handleEntryClick}
          onPrevPage={handleMobilePrev}
          onNextPage={handleMobileNext}
          prevPage={prevMobilePage}
          nextPage={nextMobilePage}
          isPageBookmarked={isPageBookmarked}
          canPrev={canPrevMobile}
          canNext={canNextMobile}
          turn={firstLook.look ? 'instant' : mobileTurn} // under a newcomer's first card the book is at its word already: no jump from page 1
          turnMs={mobileTurnMs}
          onTurning={setPhoneTurning}
          onOpenGoTo={() => setGoToOpen(true)}
          thumbIndex={meta.thumb_index}
          // Through the Go to queue, as the panel's letters: a jump made while a page loads is made after it.
          onSelectLetter={(_letter, page) => goToPageFromPanel(page)}
        />
      ) : (
        /* Desktop Two-Page Spread with 3D Engine & Hybrid Overlay */
        <ScaledSpread>
          <BookSpread
            leftPage={leftPage}
            rightPage={rightPage}
            targetLeftPage={targetLeftPage}
            targetRightPage={targetRightPage}
            loadingPage={loadingPage}
            lampVersion={lampVersion}
            highlightedWord={highlightedWord}
            activeLetter={activeLetter}
            thumbMap={meta.thumb_index}
            isFlipping={isFlipping}
            flipDirection={flipDirection}
            isRiffle={isRiffle}
            jumpDistance={jumpDistance}
            flipDuration={flipDuration}
            canPrev={canPrev}
            canNext={canNext}
            isBookmarked={isSpreadBookmarked}
            dogEaredPages={dogEaredPages}
            marginNotes={marginNotes}
            onToggleBookmark={handleToggleSpreadBookmark}
            onToggleDogEar={handleToggleDogEar}
            onAddMarginNote={handleAddMarginNote}
            onDeleteMarginNote={handleDeleteMarginNote}
            onFlipComplete={handleFlipComplete}
            onInteractiveDragEnd={(completed) => {
              if (completed) handleNextSpread();
            }}
            onSelectWord={handleEntryClick}
            onSelectLetter={(_letter, page) => goToPageFromPanel(page)}
            onPrevPage={handlePrevSpread}
            onNextPage={handleNextSpread}
          />
          {/* The desk lamp leaning in from the top-left, drawn in the spread's units (only while the Book page shows). */}
          {section === 'book' && <BookLampArt light={appliedLight} onToggle={bookSw.toggle} />}
        </ScaledSpread>
      )}
      {isBookOpen && !isMobile && (
        <button type="button" id="page-number-btn" className="page-number-btn page-number-btn--desk" aria-haspopup="dialog"
          aria-label={`${spreadLabel} of ${meta.total_pages.toLocaleString('en-IN')}. Go to another page`}
          onClick={() => setGoToOpen(true)}>
          {spreadLabel} of {meta.total_pages.toLocaleString('en-IN')} ▾
        </button>
      )}
      </div>

      {section === 'saved' && (
        <SavedScreen
          words={bookmarkedWords}
          ribbonPages={bookmarkedPages}
          dogEaredPages={dogEaredPages}
          notes={marginNotes}
          loadPage={fetchPage}
          onOpenWord={handleOpenSavedWord}
          onGoToPage={(page) => { showBookForNavigation(); setHighlightedWord(''); turnToPage(page); }}
          onRemoveWord={(w) => setBookmarkedWords(prev => persistList('panna_saved_words', prev.filter(x => x.normalized !== w.normalized)))}
          onRestoreWord={(w) => setBookmarkedWords(prev => prev.some(x => x.normalized === w.normalized) ? prev : persistList('panna_saved_words', [...prev, w]))}
          onRemovePage={(kind, page) => { const [set, key] = savedPageSetters[kind]; set(prev => persistList(key, prev.filter(p => p !== page))); }}
          onRestorePage={(kind, page) => { const [set, key] = savedPageSetters[kind]; set(prev => prev.includes(page) ? prev : persistList(key, [...prev, page].sort((a, b) => a - b))); }}
          onDeleteNote={(note) => handleDeleteMarginNote(note.id)}
          onRestoreNote={(note) => setMarginNotes(prev => prev.some(n => n.id === note.id) ? prev : persistList('panna_marginalia', [...prev, note]))}
          onBackToBook={() => goTo(homeSection)}
          backLabel={homeSection === 'today' ? 'Back to Today' : 'Back to the book'}
          statusFor={(key) => statusOf(reviewRecords[key])}
          progress={progressOf(bookmarkedWords.map(w => w.normalized), reviewRecords)}
          dueCount={dueCount}
          onReview={() => goTo('review')}
          onHowItWorks={() => tours.startTour('review')}
          onOpenGuide={() => goTo('learn')}
          history={history}
          isSaved={(key) => bookmarkedWords.some((w) => w.normalized === key)}
          onOpenHistoryWord={openFromHistory}
          onToggleSaveHistory={toggleSaveHistory}
          onRemoveHistory={(key) => setHistory(saveHistory(removeWord(loadHistory(), key)))}
          onRestoreHistory={(list) => setHistory(saveHistory(mergeHistory(loadHistory(), list)))}
          onClearHistory={() => setHistory(clearHistory())}
          onLookUp={(text) => setLookupFill({ text, show: 'list' })}
          initialTab={savedTab.tab}
          tabRequest={savedTab.n}
        />
      )}

      {section === 'today' && (
        <TodayScreen
          dueCount={dueCount}
          savedWords={bookmarkedWords.length}
          nextReview={nextReviewLabel}
          streak={streak(reviewDays, Date.now())}
          progress={progressOf(bookmarkedWords.map(w => w.normalized), reviewRecords)}
          calendar={calendar(reviewDays, Date.now())}
          bestStreak={bestStreak(reviewDays)}
          lastPage={lastReadPage}
          loadPage={fetchPage}
          isSaved={(key) => bookmarkedWords.some(w => w.normalized === key)}
          onStartReview={() => goTo('review')}
          onContinueReading={(page) => { showBookForNavigation(); setHighlightedWord(''); turnToPage(page); }}
          onOpenWord={(entry) => { recordEntry(entry, 'other'); cardFromRef.current = 'today'; openCard(entry, glideFrom('#today-word .today-word', entry.headword)); }}
          onToggleSave={handleToggleWordBookmark}
          showWelcome={tours.showWelcome}
          onTakeTour={() => tours.startTour('start')}
          onDismissWelcome={tours.dismissWelcome}
          guideOpened={tours.loaded ? tours.guideOpened : null}
          onOpenGuide={() => goTo('learn')}
          lookedUpToday={lookedUpToday}
          onOpenHistory={() => openSaved('history')}
          light={appliedLight}
          onSetLight={(next) => pickLighting(next, { quick: true })}
          onUseAuto={() => pickLighting('auto', { quick: true })}
          todaysWords={todaysWordsNow}
          dailyGoal={dailyGoal}
          onSetGoal={(g) => setDailyGoal(clampGoal(g))}
          bookplate={bookplate}
        />
      )}

      {section === 'review' && (
        <ReviewScreen
          key={reviewRound}
          saved={bookmarkedWords}
          records={reviewRecords}
          onAnswer={handleReviewAnswer}
          onClose={() => goTo(homeSection)}
          onOpenSaved={() => goTo('saved')}
          onHowItWorks={() => tours.startTour('review')}
          onOpenGuide={() => goTo('learn')}
        />
      )}

      {section === 'learn' && (
        <LearnScreen
          step={savedLoaded ? nextStep({ saved: bookmarkedWords, dueCount, lastBackupAt, now: Date.now() }) : null}
          // A tip whose ⋯ menu row this browser does not show keeps its text, without a button.
          canDo={(a) => (a === 'install' ? Boolean(offline.install) || offline.installHint === 'ios' : a === 'offline-save' ? offline.available : a === 'ios-shortcut' ? Boolean(iosShortcut) : true)}
          dueMinutes={Math.max(1, Math.round((dueCount * SECONDS_PER_CARD) / 60))}
          onAction={handleLearnAction}
          onBack={() => goTo(learnBack)}
          backLabel={backLabels[learnBack]}
        />
      )}

      {/* Word Detail Inspection Drawer */}
      <WordDetailDrawer
        entry={activeWordEntry}
        pageNumber={activeWordEntry?.page_number ?? currentPage}
        isOpen={showWordDrawer}
        onClose={handleCloseWordDrawer}
        onOpenRelated={handleOpenRelated}
        backTo={trailBack.length ? trailBack[trailBack.length - 1].headword : null}
        onBack={handleWordBack}
        onTourCard={() => { if (activeWordEntry) tours.startTour('word', activeWordEntry); }}
        onSelectWord={(word, destPage) => {
          if (section !== 'book') showBookForNavigation();
          if (destPage) turnToPage(destPage, word);
          else turnToPage(currentPage, word);
        }}
        isBookmarked={activeWordEntry ? bookmarkedWords.some(w => w.normalized === activeWordEntry.normalized) : false}
        onToggleBookmark={handleToggleWordBookmark}
        reviewNote={reviewNoteFor(activeWordEntry)}
        nudge={nudge && activeWordEntry?.normalized === nudge.for ? { times: nudge.times, span: nudge.span } : null}
        firstLookedUp={firstLookedUp}
        dataVersion={meta.data_version}
        heard={heardShown}
        onPickHeard={handlePickHeard}
        firstLook={firstLook.look}
        onSearchInstead={() => { firstLook.searchInstead?.(); document.getElementById('lookup-input')?.focus(); }}
        onGone={firstLook.gone}
        isPageWord={onPageWord}
      />

      <SentenceSheet
        open={shareText !== null}
        text={shareText}
        onClose={() => setShareText(null)}
        isSaved={(entry) => bookmarkedWords.some(w => w.normalized === entry.normalized)}
        onToggleSave={handleToggleWordBookmark}
        onShowWord={(entry) => recordEntry(entry, 'share')}
        onOpenCard={(entry) => {
          // One sheet at a time: this one closes, then the word sheet opens as it does from Saved.
          recordEntry(entry, 'share');
          setShareText(null);
          setActiveWordEntry(entry);
          setShowWordDrawer(true);
        }}
        onSearch={(word) => { setShareText(null); setLookupFill({ text: word, show: 'list' }); }}
      />

      <CreditsModal isOpen={showCreditsModal} onClose={() => setShowCreditsModal(false)} />

      <GoToSheet
        open={goToOpen}
        onClose={() => setGoToOpen(false)}
        currentPage={currentPage}
        totalPages={meta.total_pages}
        thumbIndex={meta.thumb_index}
        marks={goToMarks}
        onGoToPage={goToPageFromPanel}
        onGoToLetter={(_letter, page) => goToPageFromPanel(page)}
      />

      <ReadingMenu
        open={showMenu}
        onClose={() => setShowMenu(false)}
        lighting={lighting}
        onLightingChange={pickLighting}
        speed={speedMode}
        reducedMotion={reducedMotion}
        onSpeedChange={setSpeedMode}
        motion={motionChoice}
        motionForced={osReducedMotion}
        onMotionChange={(level) => { applyMotionChoice(level); setMotionChoice(level); }} // the level is applied before the pill is placed
        soundsOn={!isMuted}
        onSoundsChange={(on) => { setIsMuted(!on); soundEngine.setMuted(!on); }}
        busy={isFlipping}
        onRandomPage={handleRandomExplore}
        bookOpen={isBookOpen}
        onToggleBook={() => setIsBookOpen(prev => !prev)}
        onOpenCredits={() => setShowCreditsModal(true)}
        onBackup={() => backupRef.current?.backup()}
        onRestore={() => backupRef.current?.restore()}
        onOpenTours={tours.openSheet}
        onOpenGuide={() => goTo('learn')}
        toursUnseen={unseenTours(tours.state)}
        offline={{ available: offline.available, status: offline.status, saving: offline.saving, onSave: offline.save }}
        onInstall={offline.install}
        installHint={offline.installHint}
        iosShortcut={iosShortcut}
        backupLabel={lastBackupLabel(lastBackupAt)}
        usageCounts={usageCounts && !countingBlocked}
        usageCountsBlocked={countingBlocked}
        onUsageCountsChange={changeUsageCounts}
        bookplate={bookplate}
        onOpenBookplate={() => openBookplate('menu-btn')}
      />

      <OfferDock offer={offer} hidden={dockHidden}>
        {offer === 'bookplate' && (
          <BookplateOffer
            onWrite={() => { track('bookplate_offer', { action: 'write' }); openBookplate('bookplate-write'); }}
            onNotNow={() => { track('bookplate_offer', { action: 'dismiss' }); sendOfferToMenu('today-bookplate'); endBookplateOffer(); setOffersAnswered((n) => n + 1); }} />
        )}
        {offer === 'install' && (
          <InstallOffer platform={installPlatform}
            onInstall={async () => {
              // The browser's own dialog decides: accepted is installed; cancelled counts as a Not now.
              const outcome = await (offline.install?.() ?? Promise.resolve(null)).catch(() => null);
              const accepted = outcome === 'accepted';
              track('install_offer', { action: accepted ? 'install' : 'cancel', platform: installPlatform });
              if (!accepted) sendOfferToMenu('install-offer');
              noteInstallOffer(accepted ? 'installed' : 'dismissed', Date.now());
              setOffersAnswered((n) => n + 1);
            }}
            onDismiss={() => { track('install_offer', { action: 'dismiss', platform: installPlatform }); sendOfferToMenu('install-offer'); noteInstallOffer('dismissed', Date.now()); setOffersAnswered((n) => n + 1); }} />
        )}
      </OfferDock>

      <BookplateSheet
        open={showBookplate}
        plate={bookplate}
        canShare={usageCounts && !countingBlocked}
        onSave={saveBookplate}
        onRemove={removeBookplate}
        onClose={() => setShowBookplate(false)}
        returnFocusTo={() => document.getElementById(bookplateOpenerRef.current) ?? document.getElementById('menu-btn')}
      />

      <ToursSheet
        open={tours.sheetOpen}
        state={tours.state}
        onClose={tours.closeSheet}
        onStart={(id) => tours.startTour(id)}
        onTipsAgain={tours.tipsAgain}
        onTipsOff={tours.tipsOff}
        onOpenGuide={() => goTo('learn')}
      />
      <TourLayers layer={tours.layer} />

      <BackupManager ref={backupRef} dataVersion={meta.data_version} totalPages={meta.total_pages} onBackedUp={setLastBackupAt} />

      <BottomNav
        active={section}
        savedCount={savedCount}
        savedReady={savedLoaded && markAnchors !== null}
        dueCount={dueCount}
        onBook={openBook}
        onSaved={() => goTo('saved')}
        onToday={() => goTo('today')}
        onReview={() => goTo('review')}
        showPlay={showPlay}
        onPlay={playFromToday}
      />
    </main>
  );
}
