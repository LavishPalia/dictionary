'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SearchMatch, SearchResult } from '@/lib/book-data';
import { splitMatch } from '@/lib/highlight';
import type { RecentWord } from '@/lib/history';
import { NoEntryCard } from './NoEntryCard';
import { VoiceSearch } from './VoiceSearch';
import { SearchIcon } from '@/components/ui/icons';
import { Chip } from '@/components/ui';
import { exitMs, useLastOpen, usePresence } from '@/lib/motion';
import { track } from '@/lib/analytics';

/** Text for the box. `show` opens the list for it too ('closest': only the 3 closest matches, as for a heard sentence).
 *  Without it, the list opens only for a word just heard by voice. */
export interface LookupFill { text: string; show?: 'list' | 'closest' }

interface LookupBarProps {
  /** `match` says how it was found ('hindi', 'hinglish', …): usage counts tell Hindi look-ups apart, never the word. */
  onSelectWord: (headword: string, pageNumber: number, meaning_hi?: string, match?: string) => void;
  /** Recent words are looked up again: their stored page may be from an older build of the book. */
  onSelectRecent: (headword: string, savedPage: number) => void;
  /** The newest words from lookup history (at most 8), shown while the box is empty. */
  recent: RecentWord[];
  /** "History ›": opens the full lookup history. */
  onOpenHistory: () => void;
  onBrowseLetter: (letter: string) => void;
  totalEntries: number;
  online: boolean;
  /** One English word was heard: the parent decides whether it is a book word (its card) or fills the box via `query`.
   *  Resolves true when it opened the card. */
  onVoiceWord: (word: string, alternates: string[]) => void | Promise<boolean>;
  /** Open voice search with the mic ready to tap (the "Speak a word" shortcut). */
  voiceReady?: boolean;
  onVoiceReadyDone?: () => void;
  /** Puts this text in the box whenever it changes (the box keeps its own state, so typing doesn't re-render the parent). */
  fill?: LookupFill;
  /** Called with every change of the box's text, typed or filled. */
  onQueryChange?: (query: string) => void;
  /** Given while a card is open that leaves the box in use (a newcomer's first look): called as the reader uses the box, by
   *  a press anywhere in it, a letter, an arrow, Enter or "/". Tab only passes through it, so focus alone is not use. */
  onUse?: () => void;
}

// Display order of result groups, and their labels. Hindi labels lead for Hindi groups, as in the mockups.
const GROUPS: Array<{ id: string; label: string; matches: SearchMatch[] }> = [
  { id: 'words', label: 'English words', matches: ['headword', 'form'] },
  { id: 'hinglish', label: 'हिंदी अर्थ से · Hindi in English letters', matches: ['hinglish'] },
  { id: 'hindi', label: 'हिंदी अर्थ से · from Hindi meanings', matches: ['hindi'] },
  { id: 'sound', label: 'उच्चारण से · sounds like', matches: ['pronunciation'] },
  { id: 'definition', label: 'Found in English definitions', matches: ['definition'] },
];

/** The results in display order: by group, empty groups left out. */
const inGroups = (results: SearchResult[]) =>
  GROUPS.map((g) => ({ ...g, items: results.filter((r) => g.matches.includes(r.match)) })).filter((g) => g.items.length > 0);

/** Whether a result is the very word typed, or the word it is a form of ("harbour", "ran"): not one the letters are only
 *  a part of ("uber" in puberty, "pani" in panic), nor one found by its meaning. */
const isTheWord = (r: SearchResult, typed: string) => {
  const t = typed.toLowerCase();
  return r.match === 'headword' ? r.normalized === t || r.headword.toLowerCase() === t : r.match === 'form' && r.matched_form?.toLowerCase() === t;
};

type Option = { kind: 'result'; result: SearchResult } | { kind: 'recent'; recent: RecentWord };

function Highlighted({ text, query }: { text: string; query: string }) {
  const [before, match, after] = splitMatch(text, query);
  return match ? <>{before}<mark className="lookup-mark">{match}</mark>{after}</> : <>{text}</>;
}

// A window of the definition around the matched words, so a long definition still shows why it matched.
function snippet(text: string, query: string): string {
  const at = text.toLowerCase().indexOf(query.toLowerCase());
  if (at < 0 || text.length <= 80) return text;
  const start = Math.max(0, at - 30);
  const end = Math.min(text.length, at + query.length + 40);
  return `${start > 0 ? '…' : ''}${text.slice(start, end).trim()}${end < text.length ? '…' : ''}`;
}

// The results panel fades in over 140 ms (S1, search.css) and out in 70% of that.
const PANEL_IN_MS = 140;
// How long the last results stay clickable while the next ones load: past this (a slow connection) they stay on show,
// dimmed, but can't be chosen (the panel itself holds still, rather than fading out and back in on every keystroke).
const HOLD_MS = 300;

export const LookupBar: React.FC<LookupBarProps> = ({
  onSelectWord, onSelectRecent, recent, onOpenHistory, onBrowseLetter, totalEntries, online, onVoiceWord, voiceReady, onVoiceReadyDone, fill, onQueryChange, onUse,
}) => {
  const onUseRef = useRef(onUse);
  onUseRef.current = onUse;
  const [query, setOwnQuery] = useState('');
  const onQueryChangeRef = useRef(onQueryChange);
  onQueryChangeRef.current = onQueryChange;
  const setQuery = (next: string) => { setOwnQuery(next); onQueryChangeRef.current?.(next); };
  // What voice search last heard (or a shared word that isn't in the book). While the box still holds it, the list is
  // cut to the 3 closest matches.
  const [voiceText, setVoiceText] = useState<string | null>(null);
  const [results, setResults] = useState<SearchResult[]>([]);
  // The query the current results belong to, so nothing (not even "No entry") shows for a stale query.
  const [resultsFor, setResultsFor] = useState('');
  // Offline answers come from the book pages saved on this device (public/sw.js): all of them, or only those visited.
  // 'unreachable': no connection and nothing to answer from.
  const [offline, setOffline] = useState<null | 'saved' | 'partial' | 'unreachable'>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // A fixed id, like lookup-input: useId() could differ between the server and client render, leaving
  // the server-rendered aria-controls pointing at nothing (a 1-in-10 test:search failure).
  const listboxId = 'lookup-list';
  const optionId = (i: number) => `${listboxId}-opt-${i}`;
  // The headword we just inserted ourselves, so our own setQuery() cannot
  // re-open the dropdown. Cleared by any user edit or by the next search.
  const justSelectedRef = useRef<string | null>(null);
  // The search whose answer isn't in yet, and whether Enter was pressed for it (a quick typist, a phone far from the
  // server): the word typed then opens as the answer comes. Typing on, Escape, a press elsewhere or Back takes that Enter
  // back. (pointerdown, not mousedown: the phone's letter rail sends no mousedown.)
  const waitingRef = useRef<{ enter: boolean } | null>(null);
  const takeEnterBack = useCallback(() => { if (waitingRef.current) waitingRef.current.enter = false; }, []);
  useEffect(() => {
    const onPress = (e: PointerEvent) => { if (!containerRef.current?.contains(e.target as Node)) takeEnterBack(); };
    document.addEventListener('pointerdown', onPress, true);
    window.addEventListener('popstate', takeEnterBack);
    return () => { document.removeEventListener('pointerdown', onPress, true); window.removeEventListener('popstate', takeEnterBack); };
  }, [takeEnterBack]);
  const selectRef = useRef<(item: SearchResult) => void>(() => {});

  // The word last heard by voice, until the parent either opens its card or puts it in the box (a fill of the same
  // text is voice; any other fill is not).
  const heardWordRef = useRef<string | null>(null);
  // Desktop: focus the box after voice (or a share) fills it, so the arrows and Enter work. Phones keep focus where it
  // was (the mic), so the keyboard doesn't cover the list. A frame later, after the overlay has handed focus back to the mic.
  const focusAfterVoice = () => {
    if (window.matchMedia('(min-width: 1024px)').matches) requestAnimationFrame(() => focusQuietly());
  };

  // Usage counts (never what was typed): search_opened when the reader puts focus in the box, and one search_result
  // { found } for a typed search that ends without a word picked from it (focus left the bar, or the tab was hidden).
  // A pick is already counted as word_looked_up (DictionaryApp), so it ends the search with nothing more sent.
  // `settled`: whether the last typed query's results held an entry (null: nothing typed has settled yet).
  const searchRef = useRef<{ settled: boolean | null } | null>(null);
  // The box's text came from typing (not voice, a share, or a picked word): only that settles a search.
  const typedRef = useRef(false);
  // Focus the app moved into the box (after voice, or the ✕): not the reader opening the search.
  const quietFocusRef = useRef(false);
  const focusQuietly = () => { quietFocusRef.current = true; inputRef.current?.focus(); quietFocusRef.current = false; };
  const endSearch = () => {
    const search = searchRef.current;
    searchRef.current = null;
    if (search && search.settled !== null) track('search_result', { found: search.settled, via: 'search' });
  };
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') endSearch(); };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, []);

  useEffect(() => {
    if (fill === undefined) return;
    const heard = heardWordRef.current !== null && fill.text === heardWordRef.current;
    heardWordRef.current = null;
    justSelectedRef.current = null;
    typedRef.current = false;
    setVoiceText(heard || fill.show === 'closest' ? fill.text : null);
    setQuery(fill.text);
    setSelectedIndex(0);
    if (heard || fill.show) { setIsOpen(true); focusAfterVoice(); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fill]);

  // The reader puts the cursor in the box, or changes what it says.
  const boxFocused = () => {
    setIsOpen(true);
    setSelectedIndex(0);
    if (!searchRef.current) {
      searchRef.current = { settled: null };
      if (!quietFocusRef.current) track('search_opened');
    }
  };
  const boxTyped = (text: string) => {
    justSelectedRef.current = null;
    typedRef.current = true;
    setVoiceText(null);
    setQuery(text);
    setIsOpen(true);
  };
  // The box works before the app is awake (on a slow phone, for seconds): a reader already in it has opened a search, and
  // what they have typed is looked for, not lost.
  useEffect(() => {
    const box = inputRef.current;
    if (!box) return;
    if (box === document.activeElement) boxFocused();
    if (box.value) boxTyped(box.value);
  // once, on mount
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Debounced search; a newer query aborts the request for an older one.
  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults([]);
      setResultsFor('');
      justSelectedRef.current = null;
      return;
    }

    if (justSelectedRef.current === query) {
      // Our own selection filled the box: keep the list closed, don't re-search.
      justSelectedRef.current = null;
      setResults([]);
      setResultsFor('');
      return;
    }
    justSelectedRef.current = null;

    const controller = new AbortController();
    const waiting = { enter: false };
    waitingRef.current = waiting;
    const answered = () => { if (waitingRef.current === waiting) waitingRef.current = null; };
    const timer = setTimeout(async () => {
      let first: SearchResult | undefined; // what an Enter pressed while waiting opens
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal: controller.signal });
        // A server error answers no better than no connection: the same card, not the last query's rows left standing.
        if (!res.ok) throw new Error(`search ${res.status}`);
        const data = await res.json();
        const found: SearchResult[] = data.results || [];
        if (typedRef.current && (searchRef.current || document.activeElement === inputRef.current)) {
          searchRef.current = { settled: found.length > 0 && !found[0]?.suggestion }; // as the panel shows it (noEntry)
        }
        setResults(data.results || []);
        setOffline(data.offline ? (data.complete ? 'saved' : 'partial') : null);
        setResultsFor(q);
        setIsOpen(true);
        setSelectedIndex(0);
        answered();
        // Only the word itself opens unseen. For anything else (a word that isn't in the book, half a word, a Hindi word with
        // several English ones) the list shows, for the reader to pick from.
        const top = inGroups(found)[0]?.items[0];
        if (waiting.enter && top && isTheWord(top, q)) first = top;
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        answered();
        setResults([]);
        setOffline('unreachable');
        setResultsFor(q);
        setIsOpen(true);
      }
      if (first) selectRef.current(first);
    }, 150);

    return () => { clearTimeout(timer); controller.abort(); answered(); };
  }, [query]);

  // Click outside listener
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // "/" jumps to the search box from anywhere, unless the reader is already typing somewhere.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return;
      if (!onUseRef.current && document.querySelector('[role="dialog"]')) return;
      e.preventDefault();
      onUseRef.current?.();
      inputRef.current?.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const trimmed = query.trim();
  const showRecent = !trimmed && recent.length > 0;
  const fresh = trimmed !== '' && resultsFor === trimmed;
  const noEntry = fresh && (results.length === 0 || Boolean(results[0]?.suggestion));
  const fromVoice = voiceText !== null && trimmed !== '' && trimmed === voiceText.trim();

  // Results in display order (grouped), which is also the order the arrow keys move through.
  const groups = useMemo(() => {
    if (!fresh || noEntry) return [];
    return inGroups(results);
  }, [fresh, noEntry, results]);

  // Heard by voice: the first 3 in display order, as one list without group headings.
  const shownResults = useMemo(() => {
    const ordered = noEntry ? results : groups.flatMap((g) => g.items);
    return fromVoice ? ordered.slice(0, 3) : ordered;
  }, [noEntry, results, groups, fromVoice]);

  const options: Option[] = useMemo(() => {
    if (showRecent) return recent.map((r) => ({ kind: 'recent' as const, recent: r }));
    return shownResults.map((r) => ({ kind: 'result' as const, result: r }));
  }, [showRecent, recent, shownResults]);

  const panelOpen = isOpen && (showRecent || fresh);
  // Between a keystroke and its results the panel stays put, still showing the old results, so it doesn't fade out and back in.
  // Only a real close (query cleared, Escape, blur, a choice) plays the exit. Held past HOLD_MS, the old rows go stale.
  const shownRef = useRef(false);
  const holding = !panelOpen && isOpen && trimmed !== '' && shownRef.current;
  const panelHeld = panelOpen || holding;
  useEffect(() => { shownRef.current = panelHeld; }, [panelHeld]);
  const [holdOver, setHoldOver] = useState(false);
  useEffect(() => {
    setHoldOver(false);
    if (!holding) return;
    const t = window.setTimeout(() => setHoldOver(true), HOLD_MS);
    return () => window.clearTimeout(t);
  }, [holding]);
  const stale = holding && holdOver;
  const panelRef = useRef<HTMLDivElement>(null);
  const panelPresence = usePresence(panelHeld, exitMs(PANEL_IN_MS), { ref: panelRef });
  const active = panelOpen && options[selectedIndex] ? selectedIndex : -1;

  useEffect(() => {
    if (active >= 0) document.getElementById(optionId(active))?.scrollIntoView({ block: 'nearest' });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  // Phones: put the keyboard away, or it covers the word just chosen. Desktop: the box stays ready for the next word.
  const closeKeyboard = () => {
    if (!window.matchMedia('(min-width: 1024px)').matches) inputRef.current?.blur();
  };

  const handleSelect = (item: SearchResult) => {
    if (searchRef.current) searchRef.current.settled = null; // counted as word_looked_up
    typedRef.current = false;
    justSelectedRef.current = item.headword;
    setQuery(item.headword);
    setIsOpen(false);
    closeKeyboard();
    onSelectWord(item.headword, item.page_number, item.meaning_hi, item.match);
  };
  selectRef.current = handleSelect;

  const handleSelectRecent = (item: RecentWord) => {
    if (searchRef.current) searchRef.current.settled = null; // counted as word_looked_up
    typedRef.current = false;
    justSelectedRef.current = item.headword;
    setQuery(item.headword);
    setIsOpen(false);
    closeKeyboard();
    onSelectRecent(item.headword, item.page);
  };

  const choose = (option: Option) => (option.kind === 'recent' ? handleSelectRecent(option.recent) : handleSelect(option.result));

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (['ArrowDown', 'ArrowUp', 'Enter'].includes(e.key)) onUse?.();
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!panelOpen) { setIsOpen(true); setSelectedIndex(0); return; }
      const n = Math.max(1, options.length);
      setSelectedIndex((prev) => (prev + (e.key === 'ArrowDown' ? 1 : -1) + n) % n);
    } else if (e.key === 'Enter') {
      // 229: this Enter only finishes a word being composed (a Hindi keyboard on a computer). Not isComposing: a phone's
      // search key is a real Enter that comes while the last word is still being composed.
      if (e.nativeEvent.keyCode === 229) return;
      e.preventDefault();
      if (panelOpen && options[selectedIndex]) choose(options[selectedIndex]);
      else if (waitingRef.current) waitingRef.current.enter = true;
    } else if (e.key === 'Escape') {
      takeEnterBack();
      if (panelHeld) setIsOpen(false);
      else if (query) setQuery('');
    }
  };

  const heardText = (text: string) => {
    heardWordRef.current = null;
    justSelectedRef.current = null;
    typedRef.current = false;
    setVoiceText(text);
    setQuery(text);
    setIsOpen(true);
    setSelectedIndex(0);
    focusAfterVoice();
  };

  // The parent opens the word's card, or fills the box with it through `query` (then it counts as heard).
  const heardWord = (word: string, alternates: string[]) => {
    heardWordRef.current = word;
    setVoiceText(null);
    // Its card opened instead: nothing heard is waiting for the box any more.
    Promise.resolve(onVoiceWord(word, alternates)).then((opened) => {
      if (opened && heardWordRef.current === word) heardWordRef.current = null;
    });
  };

  const clearQuery = () => {
    setVoiceText(null);
    setQuery('');
    setIsOpen(true);
    setSelectedIndex(0);
    focusQuietly();
  };

  // One row of the list; `index` is its place in `options`.
  const renderResult = (item: SearchResult, index: number) => {
    return (
      <div
        key={item.normalized}
        id={optionId(index)}
        role="option"
        // Focusable but not a Tab stop: focus stays in the search box (arrow keys), and a list that scrolls has
        // keyboard-reachable content (axe scrollable-region-focusable).
        tabIndex={-1}
        aria-selected={index === active}
        className="lookup-option"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => handleSelect(item)}
        onMouseEnter={() => setSelectedIndex(index)}
      >
        <div className="lookup-option-main">
          <div>
            <span className="lookup-hw">{item.match === 'headword' ? <Highlighted text={item.headword} query={trimmed} /> : item.headword}</span>
            {item.pos && <span className="ui-pos"> {item.pos}</span>}
            {(item.match === 'form' || item.match === 'suggestion') && item.matched_form && item.matched_form.toLowerCase() !== item.normalized && (
              <span className="lookup-note"> · from <i>{item.matched_form}</i></span>
            )}
          </div>
          {item.meaning_hi && (
            <div className="lookup-hi" lang="hi">
              {item.match === 'hindi' ? <Highlighted text={item.meaning_hi} query={trimmed} />
                : item.match === 'hinglish' && item.matched_hi ? <Highlighted text={item.meaning_hi} query={item.matched_hi} />
                : item.meaning_hi}
            </div>
          )}
          {item.match === 'definition' && item.definition_en && (
            <div className="lookup-def"><Highlighted text={snippet(item.definition_en, trimmed)} query={trimmed} /></div>
          )}
          {item.match === 'pronunciation' && <div className="lookup-note">sounds like “{trimmed}”</div>}
        </div>
        <span className="lookup-page">p. {item.page_number.toLocaleString('en-IN')}</span>
      </div>
    );
  };

  let statusText = '';
  if (panelOpen && showRecent) statusText = `${recent.length} recent word${recent.length === 1 ? '' : 's'}`;
  else if (panelOpen && noEntry) statusText = shownResults.length ? `No entry for ${trimmed}. ${shownResults.length} suggestion${shownResults.length === 1 ? '' : 's'}.` : `No entry for ${trimmed}.`;
  else if (panelOpen) statusText = `${options.length} result${options.length === 1 ? '' : 's'}`;

  // The panel's content. It fades out (S1) still showing what it showed, though the query has already moved on.
  const panelBody = useLastOpen(panelOpen ? (
    showRecent ? (
      <>
        <div className="lookup-group lookup-group--row">
          <span id={`${listboxId}-recent`}>Recent</span>
          <button type="button" className="lookup-link" id="lookup-history-link" onMouseDown={(e) => e.preventDefault()}
            onClick={() => { setIsOpen(false); onOpenHistory(); }}>History <span aria-hidden="true">›</span></button>
        </div>
        <div id={listboxId} role="listbox" aria-labelledby={`${listboxId}-recent`}>
          {recent.map((r, i) => (
            <div key={r.headword} id={optionId(i)} role="option" tabIndex={-1} aria-selected={i === active} className="lookup-option lookup-option--recent"
              onMouseDown={(e) => e.preventDefault()} onClick={() => handleSelectRecent(r)} onMouseEnter={() => setSelectedIndex(i)}>
              <span className="lookup-recent-word">{r.headword}</span>
              <span className="lookup-page" aria-hidden="true">⟲</span>
            </div>
          ))}
        </div>
      </>
    ) : noEntry && offline ? (
      <div className="noentry" id="lookup-offline">
        <div className="noentry-title">You’re offline</div>
        <p className="noentry-sub" lang="hi">आप ऑफ़लाइन हैं</p>
        <div className="noentry-sub">
          {offline === 'saved'
            ? <>No entry for “{trimmed}” in the book saved on this device.</>
            : <>Search needs a connection for pages you haven’t opened. To search the whole book offline, use ⋯ → <b>Save the book for offline</b>.</>}
        </div>
        {/^[a-z]/i.test(trimmed) && (
          <div className="noentry-ways">
            <Chip onMouseDown={(e) => e.preventDefault()} onClick={() => { setIsOpen(false); onBrowseLetter(trimmed[0].toUpperCase()); }}>Browse {trimmed[0].toUpperCase()} ›</Chip>
          </div>
        )}
      </div>
    ) : noEntry ? (
      <NoEntryCard
        query={trimmed}
        listboxId={listboxId}
        totalEntries={totalEntries}
        onBrowseLetter={/^[a-z]/i.test(trimmed) ? () => { setIsOpen(false); onBrowseLetter(trimmed[0].toUpperCase()); } : undefined}
      >
        {shownResults.map((item, i) => renderResult(item, i))}
      </NoEntryCard>
    ) : fromVoice ? (
      <div id={listboxId} role="listbox" aria-label="Closest matches">
        {offline === 'partial' && <div className="lookup-group" id="lookup-offline-note">Offline · only pages you’ve opened</div>}
        {shownResults.map((item, i) => renderResult(item, i))}
      </div>
    ) : (
      <div id={listboxId} role="listbox" aria-label="Search results">
        {offline === 'partial' && <div className="lookup-group" id="lookup-offline-note">Offline · only pages you’ve opened</div>}
        {(() => {
          let index = 0;
          return groups.map((g) => (
            <div key={g.id} role="group" aria-labelledby={`${listboxId}-${g.id}`}>
              <div className="lookup-group" id={`${listboxId}-${g.id}`}>{g.label}</div>
              {g.items.map((item) => renderResult(item, index++))}
            </div>
          ));
        })()}
      </div>
    )
  ) : null, panelOpen);

  return (
    <div ref={containerRef} className="app-lookup" style={{ zIndex: 50 }} onPointerDownCapture={onUse} onClickCapture={onUse}>
      <SearchIcon />
      <label htmlFor="lookup-input" className="ui-visually-hidden">Look up a word in English or Hindi</label>
      <input
        ref={inputRef}
        id="lookup-input"
        type="text"
        role="combobox"
        aria-expanded={panelOpen}
        aria-controls={listboxId}
        aria-autocomplete="list"
        aria-activedescendant={active >= 0 ? optionId(active) : undefined}
        autoComplete="off"
        spellCheck="false"
        enterKeyHint="search"
        value={query}
        onChange={(e) => { onUse?.(); boxTyped(e.target.value); }}
        onFocus={boxFocused}
        // Focus moving to the bar's own ✕ or mic keeps the search open; anywhere else ends it. The window losing focus
        // (another window or app) keeps it open, so the focus coming back on return isn't a new search_opened; hiding
        // or closing the tab ends it. An Enter still waiting for its answer hasn't ended without a word yet.
        onBlur={(e) => { if (document.hasFocus() && !containerRef.current?.contains(e.relatedTarget as Node | null) && !waitingRef.current?.enter) endSearch(); }}
        onKeyDown={handleKeyDown}
        placeholder="Type a word · शब्द लिखिए"
      />
      {query ? (
        <button type="button" className="lookup-clear" aria-label="Clear search" onClick={clearQuery}>✕</button>
      ) : (
        <span className="app-lookup-key app-desktop-only" aria-hidden="true">Press <kbd>/</kbd></span>
      )}
      <VoiceSearch online={online} ready={voiceReady} onReadyDone={onVoiceReadyDone} onHeardText={heardText} onHeardWord={heardWord} />
      <div className="ui-visually-hidden" role="status" aria-live="polite">{statusText}</div>

      {panelPresence && (
        <div ref={panelRef} className="lookup-panel motion-fade" id="lookup-panel" data-state={panelPresence} inert={panelPresence === 'closing'}
          data-stale={stale || undefined} onMouseDown={stale ? (e) => e.preventDefault() : undefined}>
          {panelBody}
        </div>
      )}
    </div>
  );
};
