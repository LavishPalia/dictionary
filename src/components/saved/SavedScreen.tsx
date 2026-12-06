'use client';

import React, { useEffect, useRef, useState } from 'react';
import type { BookPage, DictionaryEntry, MarginNote } from '@/lib/types';
import type { ReviewStatus } from '@/lib/review';
import { ProgressBar } from '@/components/progress/Progress';
import { STATUS_LABEL, type Progress } from '@/lib/progress';
import { Button, IconButton, Segmented } from '@/components/ui';
import { BookIcon, CloseIcon, SearchIcon, StarIcon } from '@/components/ui/icons';
import { sourceLabel, type HistoryWord } from '@/lib/history';
import { searchSaved, SAVED_SEARCH_FROM, type SavedMark } from '@/lib/saved-search';
import { DUR, EASE, exitMs, liveExitMs, prefersReducedMotion, useLastOpen, usePresence } from '@/lib/motion';

/** A saved word; saved_at is missing for words saved before it was recorded. */
export type SavedWord = DictionaryEntry & { saved_at?: number };

export type SavedPageKind = 'ribbon' | 'dog-ear';

interface SavedScreenProps {
  words: SavedWord[];
  ribbonPages: number[];
  dogEaredPages: number[];
  notes: MarginNote[];
  loadPage: (page: number) => Promise<BookPage | null>;
  /** `source`: the headword element of the tapped row (the card's title glides from it). */
  onOpenWord: (word: SavedWord, source?: HTMLElement | null) => void;
  onGoToPage: (page: number) => void;
  onRemoveWord: (word: SavedWord) => void;
  onRestoreWord: (word: SavedWord) => void;
  onRemovePage: (kind: SavedPageKind, page: number) => void;
  onRestorePage: (kind: SavedPageKind, page: number) => void;
  onDeleteNote: (note: MarginNote) => void;
  onRestoreNote: (note: MarginNote) => void;
  onBackToBook: () => void;
  /** "Back to the book" or "Back to Today": wherever Saved was opened from. */
  backLabel: string;
  statusFor: (normalized: string) => ReviewStatus;
  progress: Progress;
  dueCount: number;
  onReview: () => void;
  /** Starts the Saving and Review tour. */
  onHowItWorks: () => void;
  /** Opens the study guide. */
  onOpenGuide: () => void;
  /** Every word looked up, newest first. */
  history: HistoryWord[];
  isSaved: (normalized: string) => boolean;
  /** Opens the word card (not a lookup; the row moves to the top). */
  onOpenHistoryWord: (word: HistoryWord, source?: HTMLElement | null) => Promise<boolean>;
  /** Saves or unsaves the word, as the card's Save button does. */
  onToggleSaveHistory: (word: HistoryWord) => Promise<boolean>;
  onRemoveHistory: (normalized: string) => void;
  /** Puts words back (Undo), merged into the current history. */
  onRestoreHistory: (list: HistoryWord[]) => void;
  onClearHistory: () => void;
  /** "Look it up in the book ›": puts the text in the main search box. */
  onLookUp: (text: string) => void;
  /** The tab Saved opens on; a new `tabRequest` switches to it while Saved is already open. */
  initialTab?: SavedTab;
  tabRequest?: number;
}

export type SavedTab = 'words' | 'pages' | 'notes' | 'history';
type Tab = SavedTab;

const DAY = 24 * 60 * 60 * 1000;

// "Today", "Yesterday", "This week" or "Earlier", by calendar day in the reader's time zone.
function whenGroup(savedAt: number | undefined, now: Date): string {
  if (!savedAt) return 'Earlier';
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (savedAt >= startOfToday) return 'Today';
  if (savedAt >= startOfToday - DAY) return 'Yesterday';
  if (savedAt >= startOfToday - 6 * DAY) return 'This week';
  return 'Earlier';
}
const GROUP_ORDER = ['Today', 'Yesterday', 'This week', 'Earlier'];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// "4:52 pm" for a lookup today, "26 Oct" for an older one.
function lookupTime(at: number, now: Date): string {
  const d = new Date(at);
  if (whenGroup(at, now) === 'Today') {
    const h = d.getHours();
    return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
  }
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

const HISTORY_EMPTY = 'Words you look up appear here, so you can come back to them, and save the ones worth learning.';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// The text with the matched part marked, when the mark is in this field.
function Marked({ text, mark, field }: { text: string; mark?: SavedMark; field: SavedMark['field'] }) {
  if (!mark || mark.field !== field) return <>{text}</>;
  const end = mark.start + mark.length;
  return <>{text.slice(0, mark.start)}<mark className="saved-mark">{text.slice(mark.start, end)}</mark>{text.slice(end)}</>;
}

// "Calm – Candle" for a page (or "Calm – Centre" for a two-page spread), once the pages have loaded.
function PageWords({ page, through = page, loadPage }: { page: number; through?: number; loadPage: SavedScreenProps['loadPage'] }) {
  const [label, setLabel] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    Promise.all([loadPage(page), through === page ? null : loadPage(through)]).then(([first, last]) => {
      const end = last ?? first;
      if (live && first && end) setLabel(`${first.first_headword} – ${end.last_headword}`);
    });
    return () => { live = false; };
  }, [page, through, loadPage]);
  return <span className="saved-sub">{label ?? ' '}</span>;
}

// A row folds shut (SV2) or unfolds: its own box collapses once, over 200 ms (220 ms back). Folding the one row is cheap
// and short, and the rows below simply follow it, so there is no per-row FLIP. Off: the row fades over 120 ms and the
// gap then closes at once. Resolves when it is over.
function foldRow(el: HTMLElement, open: boolean): Promise<void> {
  const fade = prefersReducedMotion();
  const ms = liveExitMs(open ? DUR.base : 200);
  // The row's min-height and padding hold its box open, so they collapse with its height.
  const style = getComputedStyle(el);
  const full = { height: `${el.offsetHeight}px`, minHeight: style.minHeight, paddingTop: style.paddingTop, paddingBottom: style.paddingBottom, borderBottomWidth: style.borderBottomWidth, opacity: 1 };
  const shut = { height: '0px', minHeight: '0px', paddingTop: '0px', paddingBottom: '0px', borderBottomWidth: '0px', opacity: 0 };
  const from = fade ? { opacity: open ? 0 : 1 } : open ? shut : full;
  const to = fade ? { opacity: open ? 1 : 0 } : open ? full : shut;
  el.style.overflow = 'hidden';
  const animation = el.animate([from, to], { duration: ms, easing: open ? EASE.out : EASE.ink, fill: open ? 'none' : 'forwards' });
  const done = () => { if (open) el.style.overflow = ''; };
  return animation.finished.then(done, done);
}

export function SavedScreen(props: SavedScreenProps) {
  const { words, ribbonPages, dogEaredPages, notes } = props;
  const [tab, setTab] = useState<Tab>(props.initialTab ?? 'words');
  // Asked for a tab while already open (e.g. "History ›" in the search box over Saved).
  const lastRequest = useRef(props.tabRequest);
  useEffect(() => {
    if (props.tabRequest === lastRequest.current) return;
    lastRequest.current = props.tabRequest;
    setTab(props.initialTab ?? 'words');
  }, [props.tabRequest, props.initialTab]);
  const [historyFilter, setHistoryFilter] = useState<'all' | 'unsaved'>('all');
  const [editing, setEditing] = useState(false);
  // Leave Edit mode on another tab, or when there is nothing left to edit.
  useEffect(() => { setEditing(false); setQuery(''); }, [tab]);
  useEffect(() => { if (props.history.length === 0) setEditing(false); }, [props.history.length]);
  // Stars waiting for their word to load: further taps do nothing until it has (the ref sees taps in the same tick).
  const pendingRef = useRef(new Set<string>());
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  // Words by review status: all, or only new / learning / mastered.
  const [filter, setFilter] = useState<'all' | ReviewStatus>('all');
  // Find a saved word (the Words tab, once there are enough to need it).
  const [query, setQuery] = useState('');
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // The message slides out with its text, after it has gone from state.
  const toastRef = useRef<HTMLDivElement>(null);
  const toastPresence = usePresence(toast !== null, exitMs(DUR.base), { ref: toastRef });
  const shownToast = useLastOpen(toast, toast !== null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  // Move focus to the screen's heading so keyboard and screen-reader users start here.
  useEffect(() => { headingRef.current?.focus(); }, []);
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  // The undo message; without `undo` it is a plain notice.
  const removed = (text: string, undo?: () => void) => {
    clearTimeout(toastTimer.current);
    setToast({ text, undo });
    toastTimer.current = setTimeout(() => setToast(null), 6000);
  };

  const toggleStar = async (w: HistoryWord) => {
    if (pendingRef.current.has(w.normalized)) return;
    pendingRef.current.add(w.normalized);
    setPending(new Set(pendingRef.current));
    try {
      if (!(await props.onToggleSaveHistory(w))) removed(`Connect to the internet to save ${w.headword}`);
    } finally {
      pendingRef.current.delete(w.normalized);
      setPending(new Set(pendingRef.current));
    }
  };
  const openRow = async (w: HistoryWord, source?: HTMLElement | null) => {
    if (!(await props.onOpenHistoryWord(w, source))) removed(`Connect to the internet to open ${w.headword}`);
  };

  const pages = [
    ...ribbonPages.map((page) => ({ kind: 'ribbon' as const, page })),
    ...dogEaredPages.map((page) => ({ kind: 'dog-ear' as const, page })),
  ].sort((a, b) => a.page - b.page || a.kind.localeCompare(b.kind));

  const now = new Date();
  const groups = GROUP_ORDER
    .map((name) => ({
      name,
      items: words
        .filter((w) => whenGroup(w.saved_at, now) === name && (filter === 'all' || props.statusFor(w.normalized) === filter))
        .sort((a, b) => (b.saved_at ?? 0) - (a.saved_at ?? 0) || a.headword.localeCompare(b.headword)),
    }))
    .filter((g) => g.items.length > 0);

  const searching = query.trim() !== '';
  const inFilter = words.filter((w) => filter === 'all' || props.statusFor(w.normalized) === filter);
  const hits = searching ? searchSaved(inFilter, query) : [];
  const hitsInAll = searching && hits.length === 0 && filter !== 'all' ? searchSaved(words, query).length : 0;
  const filterName = filter === 'all' ? '' : `${STATUS_LABEL[filter].toLowerCase()} `;
  // A removed word's row folds shut first, then the word goes and the Undo message comes; Undo unfolds the row when it returns.
  const rowEls = useRef(new Map<string, HTMLElement>());
  const folding = useRef(new Set<string>());
  const unfold = useRef<string | null>(null);
  const removeWord = (w: SavedWord) => {
    if (folding.current.has(w.normalized)) return;
    const finish = () => {
      folding.current.delete(w.normalized);
      props.onRemoveWord(w);
      removed(`Removed “${w.headword}”`, () => { unfold.current = w.normalized; setTimeout(() => { unfold.current = null; }, 1000); props.onRestoreWord(w); });
    };
    const el = rowEls.current.get(w.normalized);
    if (!el) { finish(); return; }
    folding.current.add(w.normalized);
    el.inert = true;
    foldRow(el, false).then(finish);
  };
  const wordRow = (w: SavedWord, mark?: SavedMark) => {
    const status = props.statusFor(w.normalized);
    return (
      <div key={w.normalized} className="ui-list-item saved-item" ref={(el) => {
        if (!el) { rowEls.current.delete(w.normalized); return; }
        rowEls.current.set(w.normalized, el);
        if (unfold.current === w.normalized) { unfold.current = null; void foldRow(el, true); }
      }}>
        <button type="button" className="saved-open" onClick={(e) => props.onOpenWord(w, e.currentTarget.querySelector<HTMLElement>('.saved-hw'))}>
          <span className="saved-hw"><Marked text={w.headword} mark={mark} field="headword" /></span>
          <span className="saved-hi" lang="hi"><Marked text={w.meaning_hi} mark={mark} field="hindi" /></span>
        </button>
        {status !== 'new' && (
          <span className={`ui-tag review-status ui-tag--${status}`}>{status === 'mastered' ? 'Mastered' : 'Learning'}</span>
        )}
        <IconButton surface="paper" aria-label={`Remove ${w.headword} from saved words`} onClick={() => removeWord(w)}>
          <CloseIcon />
        </IconButton>
      </div>
    );
  };

  const total = words.length + pages.length + notes.length;

  // When the segment changes, the list below cross-fades over 120 ms (SV1). It is keyed by the choice, so the first draw
  // and later edits to the list do not fade.
  const swapSig = `${tab}|${filter}|${historyFilter}`;
  const lastSig = useRef(swapSig);
  const swapped = useRef(false);
  if (lastSig.current !== swapSig) { lastSig.current = swapSig; swapped.current = true; }
  const swap = (key: string, children: React.ReactNode) => (
    <div key={key} className={swapped.current ? 'saved-swap motion-fade' : 'saved-swap'} data-swapped={swapped.current || undefined}>{children}</div>
  );

  const { history, isSaved } = props;
  const unsavedCount = history.filter((w) => !isSaved(w.normalized)).length;
  const historyGroups = GROUP_ORDER
    .map((name) => ({
      name,
      items: history
        .filter((w) => whenGroup(w.last_at, now) === name && (historyFilter === 'all' || !isSaved(w.normalized)))
        .sort((a, b) => b.last_at - a.last_at),
    }))
    .filter((g) => g.items.length > 0);
  // The count is hidden on narrow phones (saved.css) so the four tabs fit.
  const tabLabel = (name: string, n: number) => <>{name}<span className="saved-tab-count"> · {n}</span></>;

  return (
    <section className="saved" id="saved-screen" aria-labelledby="saved-title">
      <div className="saved-head">
        <div>
          <h1 id="saved-title" className="saved-title" tabIndex={-1} ref={headingRef}>Saved</h1>
          <p className="saved-summary">{tab === 'history' ? `${plural(words.length, 'word')} · ${history.length} looked up` : total ? `${plural(words.length, 'word')} · ${plural(pages.length, 'page')} · ${plural(notes.length, 'note')}` : 'Nothing saved yet'}</p>
          <button type="button" className="lookup-link tour-howlink tour-howlink--desk" id="saved-how-btn" onClick={props.onHowItWorks}>How saving works ›</button>
        </div>
        <Button variant="desk" className="app-desktop-only" id="close-saved-btn" onClick={props.onBackToBook}>
          <BookIcon /> {props.backLabel}
        </Button>
      </div>

      <div className="saved-tabs">
        <Segmented<Tab>
          label="Show saved"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'words', label: tabLabel('Words', words.length), id: 'saved-tab-words' },
            { value: 'pages', label: tabLabel('Pages', pages.length), id: 'saved-tab-pages' },
            { value: 'notes', label: tabLabel('Notes', notes.length), id: 'saved-tab-notes' },
            { value: 'history', label: tabLabel('History', history.length), id: 'saved-tab-history' },
          ]}
        />
      </div>

      {tab === 'words' && props.dueCount > 0 && !searching && (
        <Button variant="primary" full id="saved-review-btn" className="saved-review" onClick={props.onReview}>
          Review {props.dueCount} word{props.dueCount === 1 ? '' : 's'} now ›
        </Button>
      )}

      {tab === 'words' && words.length > 0 && (
        <>
          {!searching && <ProgressBar progress={props.progress} surface="desk" id="saved-progress" />}
          {(words.length >= SAVED_SEARCH_FROM || searching) && (
            <div className="saved-search" role="search">
              <SearchIcon />
              <input type="search" id="saved-search" className="saved-search-input" placeholder="Find a saved word"
                aria-label="Find a saved word" autoComplete="off" autoCapitalize="none" spellCheck={false} enterKeyHint="search"
                value={query} onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Escape' && query) { e.preventDefault(); setQuery(''); } }} />
              {query && (
                <button type="button" className="saved-search-clear" id="saved-search-clear" aria-label="Clear the search"
                  onClick={() => { setQuery(''); document.getElementById('saved-search')?.focus(); }}>
                  <CloseIcon />
                </button>
              )}
            </div>
          )}
          <div className="saved-filter">
            <Segmented<'all' | ReviewStatus>
              label="Show words"
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'all', label: `All · ${words.length}` },
                ...(['new', 'learning', 'mastered'] as const).map((s) => ({ value: s, label: `${STATUS_LABEL[s]} · ${props.progress[s]}` })),
              ]}
            />
          </div>
        </>
      )}

      {/* One status line, always in the page while Words shows, so screen readers announce each change of the search:
          the count, or (read out only; the box below shows it) that nothing matches. */}
      {tab === 'words' && words.length > 0 && (
        <p className={searching && hits.length ? 'saved-search-count' : 'ui-visually-hidden'} id="saved-search-count" role="status">
          {!searching ? '' : hits.length
            ? `${hits.length} of ${plural(inFilter.length, `${filterName}word`)}`
            : `No ${filterName}saved word matches “${query.trim()}”.`}
        </p>
      )}

      {tab === 'words' && swap(`words-${filter}`, <>
        {tab === 'words' && searching && (
          <>
            {hits.length ? (
              <div className="ui-list saved-list" id="saved-search-results">{hits.map((h) => wordRow(h.word, h.mark))}</div>
            ) : (
              <div className="saved-filter-empty" id="saved-search-empty">
                <p>No {filterName}saved word matches “{query.trim()}”.</p>
                {hitsInAll > 0 ? (
                  <button type="button" className="lookup-link tour-howlink tour-howlink--desk" id="saved-search-all" onClick={() => { setFilter('all'); document.getElementById('saved-search')?.focus(); }}>
                    Show all saved words · {plural(hitsInAll, 'match', 'matches')} ›
                  </button>
                ) : (
                  <button type="button" className="lookup-link tour-howlink tour-howlink--desk" id="saved-search-lookup" onClick={() => props.onLookUp(query.trim())}>
                    Look it up in the book ›
                  </button>
                )}
              </div>
            )}
          </>
        )}

        {tab === 'words' && !searching && (
          groups.length === 0 ? (
            words.length > 0 ? (
              <p className="saved-filter-empty" id="saved-filter-empty">
                {filter === 'mastered'
                  ? 'No words mastered yet. A word is mastered after four right answers in a row, spread over a couple of weeks.'
                  : filter === 'learning'
                    ? 'No words being learned right now. Words move here after their first review.'
                    : 'No new words. Every saved word has had at least one review.'}
              </p>
            ) : (
              <>
                <p className="saved-empty">No saved words yet. Open any word and tap <b>Save word</b> to keep it here.</p>
                <button type="button" className="lookup-link tour-howlink tour-howlink--desk" id="saved-learn-link" onClick={props.onOpenGuide}>How to learn with Panna ›</button>
              </>
            )
          ) : (
            <div className="ui-list saved-list">
              {groups.map((g) => (
                <div key={g.name} role="group" aria-label={g.name}>
                  <div className="ui-list-group">{g.name}</div>
                  {g.items.map((w) => wordRow(w))}
                </div>
              ))}
            </div>
          )
        )}
      </>)}

      {tab === 'pages' && swap('pages', (
        pages.length === 0 ? (
          <p className="saved-empty">No marked pages yet. Tap the ribbon to mark a spread, or fold a page’s top corner.</p>
        ) : (
          <div className="ui-list saved-list">
            {pages.map(({ kind, page }) => {
              const label = kind === 'ribbon' ? `Pages ${page}–${page + 1}` : `Page ${page}`;
              return (
                <div key={`${kind}-${page}`} className="ui-list-item saved-item">
                  <button type="button" className="saved-open" onClick={() => props.onGoToPage(page)}>
                    <span className="saved-hw">{label}</span>
                    <PageWords page={page} through={kind === 'ribbon' ? page + 1 : page} loadPage={props.loadPage} />
                  </button>
                  <span className="ui-tag">{kind === 'ribbon' ? 'Ribbon' : 'Folded corner'}</span>
                  <IconButton surface="paper" aria-label={`Remove the ${kind === 'ribbon' ? 'ribbon from' : 'fold on'} ${label.toLowerCase()}`}
                    onClick={() => { props.onRemovePage(kind, page); removed(`Removed the ${kind === 'ribbon' ? 'ribbon' : 'fold'} from ${label.toLowerCase()}`, () => props.onRestorePage(kind, page)); }}>
                    <CloseIcon />
                  </IconButton>
                </div>
              );
            })}
          </div>
        )
      ))}

      {tab === 'notes' && swap('notes', (
        notes.length === 0 ? (
          <p className="saved-empty">No pencil notes yet. Tap a page’s outer margin to write one.</p>
        ) : (
          <div className="ui-list saved-list">
            {[...notes].sort((a, b) => b.created_at - a.created_at).map((note) => (
              <div key={note.id} className="ui-list-item saved-item">
                <button type="button" className="saved-open" onClick={() => props.onGoToPage(note.page_number)}>
                  <span className={`saved-note saved-note--${note.color}`}>{note.text}</span>
                  <span className="saved-sub">on page {note.page_number}</span>
                </button>
                <IconButton surface="paper" aria-label={`Delete the note on page ${note.page_number}`}
                  onClick={() => { props.onDeleteNote(note); removed('Deleted a pencil note', () => props.onRestoreNote(note)); }}>
                  <CloseIcon />
                </IconButton>
              </div>
            ))}
          </div>
        )
      ))}

      {tab === 'history' && (
        history.length === 0 ? (
          <p className="saved-empty" id="history-empty">{HISTORY_EMPTY}</p>
        ) : (
          <>
            <div className="history-bar">
              <div className="saved-filter history-filter">
                <Segmented<'all' | 'unsaved'>
                  label="Show looked-up words"
                  value={historyFilter}
                  onChange={setHistoryFilter}
                  options={[
                    { value: 'all', label: `All · ${history.length}`, id: 'history-filter-all' },
                    { value: 'unsaved', label: `Not saved · ${unsavedCount}`, id: 'history-filter-unsaved' },
                  ]}
                />
              </div>
              <Button variant="desk" size="small" id="history-edit-btn" aria-pressed={editing} onClick={() => setEditing((e) => !e)}>
                {editing ? 'Done' : 'Edit'}
              </Button>
            </div>
            {swap(`history-${historyFilter}`, <>
            {historyGroups.length === 0 ? (
              <p className="saved-filter-empty" id="history-filter-empty">Every word here is saved.</p>
            ) : historyGroups.map((g) => (
              <div key={g.name} role="group" aria-label={g.name} className="history-group">
                <div className="history-group-name">{g.name}</div>
                <div className="ui-list saved-list">
                  {g.items.map((w) => {
                    const saved = isSaved(w.normalized);
                    const label = sourceLabel(w);
                    const time = lookupTime(w.last_at, now);
                    return (
                      <div key={w.normalized} className="ui-list-item saved-item history-row">
                        <button type="button" className="saved-open history-open" onClick={(e) => openRow(w, e.currentTarget.querySelector<HTMLElement>('.saved-hw'))}>
                          <span className="history-line">
                            <span className="saved-hw history-hw">{w.headword}</span>
                            {w.count >= 3 && <span className="history-count">{w.count}×<span className="ui-visually-hidden"> looked up</span></span>}
                          </span>
                          <span className="history-line">
                            {w.meaning_hi && <span className="saved-hi" lang="hi">{w.meaning_hi}</span>}
                            <span className="history-via">{w.meaning_hi ? ' · ' : ''}{label ? `${label}, ${time}` : time}</span>
                          </span>
                        </button>
                        {editing ? (
                          <IconButton surface="paper" className="history-remove" aria-label={`Remove ${w.headword} from history`}
                            onClick={() => { props.onRemoveHistory(w.normalized); removed(`Removed “${w.headword}” from history`, () => props.onRestoreHistory([w])); }}>
                            <CloseIcon />
                          </IconButton>
                        ) : (
                          <button type="button" className="history-star" aria-pressed={saved} aria-busy={pending.has(w.normalized)}
                            aria-label={`Save ${w.headword}`}
                            onClick={() => toggleStar(w)}>
                            <StarIcon />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
            </>)}
            {editing && (
              <Button variant="desk" full id="history-clear-btn" className="history-clear"
                onClick={() => { const all = history; props.onClearHistory(); setEditing(false); removed('Cleared history', () => props.onRestoreHistory(all)); }}>
                Clear history
              </Button>
            )}
          </>
        )
      )}

      <div className="saved-toast-slot" role="status" aria-live="polite">
        {toastPresence && shownToast && (
          <div ref={toastRef} className="saved-toast motion-fade" data-state={toastPresence} inert={toastPresence === 'closing'}>
            <span>{shownToast.text}</span>
            {shownToast.undo && (
              <button type="button" className="saved-undo" onClick={() => { shownToast.undo?.(); clearTimeout(toastTimer.current); setToast(null); }}>Undo</button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
