'use client';

import { useEffect, useRef, useState } from 'react';
import { track } from '@/lib/analytics';
import type { FirstWord } from '@/lib/types';

// A newcomer's first look (src/lib/first-visit.ts): a word card, open, with the search box lit above it. On a shared
// word's own link that is the link's word, its card already open in the page the server sent. On the front page it is the
// day's word, which the head script has asked for: the app opens it over the book, at once or as soon as it arrives.
//
// <html data-first-look> is on while that first card is on screen, its slide out included; first-look.css lights the box by
// it. On a word link the head script has set it, so the box is lit from the first paint.

/** 'today': the day's word, on the front page. 'link': the word a shared link is for. */
export interface FirstLook { kind: 'today' | 'link'; word: string }

/** How long the front page waits for the day's word once the app is awake. After that it is the book, as it stands. */
const WAIT_MS = 4000;
/** Doing anything ends the wait too: the card must not open over what the reader has begun. */
const BEGUN = ['pointerdown', 'keydown', 'wheel'] as const;

const light = (on: boolean) => { document.documentElement.toggleAttribute('data-first-look', on); };

/**
 * `cardOpen`: the word card is open. `openWord` opens the day's word (and its page of the book); false if the answer
 * doesn't hold it. Counted as first_look { action, kind }, never which word.
 */
export function useFirstLook(cardOpen: boolean, openWord: (first: FirstWord) => boolean) {
  const [state, setState] = useState<FirstLook | 'waiting' | 'over' | null>(null);
  const look = typeof state === 'object' ? state : null;
  // The look going on now, so that one press (a pointerdown, then its click) ends it once.
  const lookRef = useRef<FirstLook | null>(null);
  const openRef = useRef(openWord);
  openRef.current = openWord;

  const begin = (next: FirstLook) => { lookRef.current = next; light(true); setState(next); };
  const end = (action: 'search' | 'close') => {
    const ended = lookRef.current;
    if (!ended) return;
    lookRef.current = null;
    setState('over');
    track('first_look', { action, kind: ended.kind });
  };

  useEffect(() => { if (look) track('first_look', { action: 'shown', kind: look.kind }); }, [look]);
  // ✕, Escape, Back, "See on page"…: any way the card closes that wasn't the search box.
  useEffect(() => { if (look && !cardOpen) end('close'); }, [look, cardOpen]);
  // Another card opened before the first had slid out: that one is not a first look.
  useEffect(() => { if (state === 'over' && cardOpen) light(false); }, [state, cardOpen]);

  useEffect(() => {
    if (state !== 'waiting') return;
    let live = true;
    const stop = () => {
      live = false;
      window.clearTimeout(timer);
      BEGUN.forEach((type) => window.removeEventListener(type, giveUp, { capture: true }));
    };
    const settle = (first: FirstWord | null) => {
      if (!live) return;
      stop();
      if (first && openRef.current(first)) begin({ kind: 'today', word: first.word });
      else { setState('over'); track('first_look', { action: 'missed', kind: 'today' }); }
    };
    const giveUp = () => settle(null);
    const timer = window.setTimeout(giveUp, WAIT_MS);
    BEGUN.forEach((type) => window.addEventListener(type, giveUp, { capture: true, passive: true }));
    void (window.__pannaFirstWord?.promise ?? Promise.resolve(null)).then(settle);
    return stop;
  }, [state]);

  return {
    look,
    /** The day's word hasn't come yet: nothing else (a tip) should take its place. */
    waiting: state === 'waiting',
    /** Opened at a word's own address: its card is open. */
    onLink: (word: string) => begin({ kind: 'link', word }),
    /** Opened at the front page, now showing the book. */
    onFrontPage: () => {
      const first = window.__pannaFirstWord?.value;
      if (first && openWord(first)) begin({ kind: 'today', word: first.word });
      else setState('waiting');
    },
    /** The search box is being used instead (the app closes the card). */
    searched: () => end('search'),
    /** A similar or opposite word was opened in the card. */
    related: () => { if (look) track('first_look', { action: 'related', kind: look.kind }); },
    /** The word card has left the screen. */
    gone: () => light(false),
  };
}
