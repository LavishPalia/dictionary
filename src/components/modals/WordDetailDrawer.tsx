'use client';

import React, { useEffect, useRef, useState } from 'react';
import { DictionaryEntry, RelatedWord } from '@/lib/types';
import { describePos } from '@/lib/pos';
import { exampleBlank } from '@/lib/example';
import { flyToSaved, haptic } from '@/lib/motion';
import { SpeechLang, speechUnavailableReason, useSpeaking, useSpeechVoices } from '@/lib/speech';
import { Button, IconButton, Sheet } from '@/components/ui';
import { WordLink } from '@/components/ui/WordLink';
import { CloseIcon, MicIcon, ShareIcon, SpeakerIcon, StarIcon } from '@/components/ui/icons';
import { ReportForm } from './ReportForm';
import { REPORTS_ENABLED } from '@/lib/report';
import { shareLink, shareNotice, siteOrigin, wordShareText, wordShareUrl } from '@/lib/share';
import type { FirstLook } from '@/components/shell/useFirstLook';

interface WordDetailDrawerProps {
  entry: DictionaryEntry | null;
  pageNumber: number;
  isOpen: boolean;
  onClose: () => void;
  onSelectWord: (headword: string, destPage?: number) => void;
  /** Show a similar or opposite word in this sheet. */
  onOpenRelated: (word: RelatedWord) => void;
  /** The word this sheet was reached from through a similar/opposite chip, if any; onBack shows it again. */
  backTo?: string | null;
  onBack?: () => void;
  /** Starts the word card tour on this word. */
  onTourCard: () => void;
  isBookmarked: boolean;
  onToggleBookmark: (entry: DictionaryEntry) => void;
  /** For saved words: when the word next comes up in Review. */
  reviewNote?: string | null;
  /** This open was the reader's 3rd lookup of an unsaved word: say so above Save (hidden once saved). */
  nudge?: { times: number; span: 'week' | 'month' } | null;
  /** When the word was first looked up, if on an earlier day: "First looked up 26 Oct" under Save. */
  firstLookedUp?: number | null;
  /** The book build being read, sent with a problem report. */
  dataVersion: string;
  /** Opened by voice: what was heard, and up to 2 other book words it could have been. */
  heard?: { text: string; alternates: string[] } | null;
  /** Show one of the heard alternates in this sheet (the strip stays). */
  onPickHeard?: (headword: string) => void;
  /** This is a newcomer's first card: the search box stays in use beside it, and the day's word is labelled as such. */
  firstLook?: FirstLook | null;
  /** The first card's note about the search box was pressed. */
  onSearchInstead: () => void;
  /** The card has left the screen. */
  onGone: () => void;
  /** This is the word whose own page (/word/…) was loaded: its name is the page's main heading. */
  isPageWord?: boolean;
}

/** The sentence with the headword in <b>; a blank that does not fit the sentence is ignored. */
export function exampleParts(example: NonNullable<DictionaryEntry['example']>): React.ReactNode {
  const { en } = example;
  const blank = exampleBlank(example);
  if (!blank) return en;
  const [start, length] = blank;
  return <>{en.slice(0, start)}<b>{en.slice(start, start + length)}</b>{en.slice(start + length)}</>;
}

// The word sheet: a bottom sheet on phones, a side panel beside the book on desktop. Hindi is the largest
// thing after the word itself. Example sentences and similar/opposite words appear only for entries that have them.
export const WordDetailDrawer: React.FC<WordDetailDrawerProps> = ({
  entry,
  pageNumber,
  isOpen,
  onClose,
  onSelectWord,
  onOpenRelated,
  backTo,
  onBack,
  onTourCard,
  isBookmarked,
  onToggleBookmark,
  reviewNote,
  nudge,
  firstLookedUp,
  dataVersion,
  heard,
  onPickHeard,
  firstLook,
  onSearchInstead,
  onGone,
  isPageWord = false,
}) => {
  const { speaking, say, stop } = useSpeaking();
  const speech = useSpeechVoices();
  // The drawer stays mounted, so closing the sheet or changing word must end the audio itself.
  useEffect(() => { stop(); }, [entry?.normalized, isOpen, stop]);
  // The ink stamp plays only when the reader saves, not when reopening a word saved earlier.
  const [justSaved, setJustSaved] = useState(false);
  useEffect(() => setJustSaved(false), [entry?.normalized, isOpen]);
  // "Report a problem" shows its form in place of the card's body (a second sheet on top would fight this one for
  // Escape and focus); a new word or closing the card goes back to the word.
  const [reporting, setReporting] = useState(false);
  useEffect(() => setReporting(false), [entry?.normalized, isOpen]);
  // "Link copied" (or why nothing happened) under Save and Share, read out by screen readers; gone after a few seconds.
  const [shareNote, setShareNote] = useState('');
  const shareTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => { clearTimeout(shareTimer.current); setShareNote(''); }, [entry?.normalized, isOpen]);
  useEffect(() => () => clearTimeout(shareTimer.current), []);
  const share = async (word: DictionaryEntry) => {
    const outcome = await shareLink({ title: `${word.headword} · Panna`, text: wordShareText(word), url: wordShareUrl(siteOrigin(), word.headword) }, 'word');
    const note = shareNotice(outcome);
    if (!note) return;
    clearTimeout(shareTimer.current);
    setShareNote(note);
    shareTimer.current = setTimeout(() => setShareNote(''), 4000);
  };
  const backFromReport = () => {
    setReporting(false);
    requestAnimationFrame(() => document.getElementById('report-btn')?.focus());
  };

  if (!entry) return null;

  const unavailable: Record<SpeechLang, string | null> = {
    en: speechUnavailableReason(speech, 'en'),
    hi: speechUnavailableReason(speech, 'hi'),
  };

  // A second press of the speaker you are hearing stops it; the other language's speaker takes over.
  const playSpeech = (lang: SpeechLang) => {
    if (unavailable[lang]) return;
    say(lang, lang === 'en' ? entry.headword : entry.meaning_hi, speech.voices[lang], lang === 'en' ? 'en-IN' : 'hi-IN');
  };

  const pos = describePos(entry.pos);
  const Title = isPageWord ? 'h1' : 'h2';
  const related = ([['similar', 'Similar'], ['opposite', 'Opposite']] as const)
    .map(([kind, label]) => ({ kind, label, words: entry[kind] ?? [] }))
    .filter((r) => r.words.length > 0);
  const speakButton = (lang: SpeechLang, label: React.ReactNode, what: string) => (
    <Button
      id={`speak-${lang}-btn`}
      size="small"
      onClick={() => playSpeech(lang)}
      disabled={!!unavailable[lang]}
      title={unavailable[lang] ?? (speaking === lang ? 'Stop' : `Say the ${what} aloud`)}
      // The name starts with the button's own word (English / हिंदी), as voice control expects.
      aria-label={`${lang === 'hi' ? 'हिंदी' : 'English'}: say the ${what} aloud${unavailable[lang] ? ` (${unavailable[lang]})` : ''}`}
      aria-pressed={speaking === lang}
      data-speaking={speaking === lang ? '' : undefined}
    >
      <SpeakerIcon speaking={speaking === lang} />{label}
    </Button>
  );

  return (
    <Sheet open={isOpen} onClose={onClose} labelledBy="word-sheet-title" id="word-sheet" scrimId="word-drawer-backdrop" variant="side"
      backCloses={() => !window.location.pathname.startsWith('/word/')} reach="[data-first-look] .app-search" modal={!firstLook} onGone={onGone}>
      {heard && (
        <p className="word-heard" id="word-heard" role="status">
          <MicIcon />Heard <i>{heard.text}</i>
          {heard.alternates.length > 0 && onPickHeard && (
            <> · Did you mean {heard.alternates.slice(0, 2).map((h, i) => (
              <React.Fragment key={h}>
                {i > 0 && ', '}
                <button type="button" className="lookup-link word-heard-alt" onClick={() => onPickHeard(h)}>{h}</button>
              </React.Fragment>
            ))}?</>
          )}
        </p>
      )}
      <div className="word-head">
        <div>
          {backTo && onBack && (
            <button type="button" className="lookup-link word-back" id="word-back-btn" onClick={onBack}
              aria-label={`Back to “${backTo}”`}>
              ‹ {backTo}
            </button>
          )}
          {firstLook?.kind === 'today' && firstLook.word === entry.normalized && (
            <p className="word-first-label" id="word-first-label">Today’s word · <span lang="hi">आज का शब्द</span></p>
          )}
          <div className="word-title-row">
            <Title id="word-sheet-title" className="word-title">{entry.headword}</Title>
            {entry.pronunciation_deva && (
              <span className="word-pron" lang="hi" title="How it sounds, in Devanagari">{entry.pronunciation_deva}</span>
            )}
          </div>
          {pos.label && (
            <span className="ui-tag word-pos" title={entry.pos}>{pos.label}{pos.hint && ` · ${pos.hint}`}</span>
          )}
        </div>
        <IconButton id="close-word-drawer" surface="paper" aria-label="Close word details" onClick={onClose}>
          <CloseIcon />
        </IconButton>
      </div>

      {reporting ? <ReportForm entry={entry} dataVersion={dataVersion} onBack={backFromReport} heading={isPageWord ? 'h2' : 'h3'} /> : (<>
      <p className="word-hi" lang="hi">{entry.meaning_hi}</p>
      <p className="word-def">{entry.definition_en}</p>
      {entry.example && (
        <div id="word-example" className="word-example">
          <p className="word-example-en">{exampleParts(entry.example)}</p>
          <p className="word-example-hi" lang="hi">{entry.example.hi}</p>
          {/* An unreviewed entry already carries the card's own note; a reviewed one needs this one. */}
          {entry.reviewed === 1 && <p className="word-provenance word-example-note" id="word-example-note">Example machine-written · not yet checked</p>}
        </div>
      )}

      <div className="word-actions">
        {speakButton('en', 'English', 'English word')}
        {speakButton('hi', <span lang="hi">हिंदी</span>, 'Hindi meaning')}
      </div>

      {related.length > 0 && (
        <>
          <hr className="ui-divider" />
          <div id="word-related">
            {related.map(({ kind, label, words }) => (
              <div key={kind} className="word-related">
                <div className="ui-label" id={`word-${kind}-label`}>{label}</div>
                <ul className="word-related-list" id={`word-${kind}`} aria-labelledby={`word-${kind}-label`}>
                  {words.map((w) => (
                    <li key={w.headword}>
                      <WordLink headword={w.headword} className="ui-chip" onOpen={() => onOpenRelated(w)} title={`Open “${w.headword}”`}>{w.headword}</WordLink>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </>
      )}

      <hr className="ui-divider" />
      {/* Shown on a newcomer's first card only (first-look.css, by the mark on <html>), so a shared link has it from the first paint. */}
      <button type="button" className="word-first-note" id="word-first-note" onClick={onSearchInstead}>
        Looking for another word? Type it in the search box.
        <span lang="hi">कोई और शब्द? ऊपर खोज में लिखिए।</span>
      </button>
      {nudge && !isBookmarked && (
        <p className="word-nudge" id="word-nudge">
          You’ve looked this up <b>{nudge.times} times</b> this {nudge.span}. Save it, and Review will help it stick.
        </p>
      )}
      <div className="word-actions">
        <Button
          id="save-word-btn"
          variant={isBookmarked ? 'primary' : 'paper'}
          aria-pressed={isBookmarked}
          className={isBookmarked && justSaved ? 'motion-stamp' : undefined}
          onClick={(event) => {
            if (!isBookmarked) { setJustSaved(true); flyToSaved(event.currentTarget); haptic(10); }
            onToggleBookmark(entry);
          }}
          style={{ flex: 1 }}
        >
          <StarIcon />{isBookmarked ? 'Saved' : 'Save word'}
        </Button>
        <Button id="share-word-btn" onClick={() => { void share(entry); }} aria-label={`Share “${entry.headword}”`}>
          <ShareIcon />Share
        </Button>
      </div>
      <p className="word-share-note" id="word-share-note" role="status">{shareNote}</p>

      {reviewNote && <p className="word-review-note" id="word-review-note">{reviewNote}</p>}
      {firstLookedUp != null && (
        <p className="word-first-looked" id="word-first-looked">
          First looked up {new Date(firstLookedUp).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
        </p>
      )}

      <div className="word-foot">
        <span className="word-provenance">
          {entry.reviewed === 0 ? 'Machine-written · not yet checked by a reviewer' : ''}
        </span>
        <span className="word-foot-links">
          {REPORTS_ENABLED && (
            <button type="button" className="lookup-link tour-howlink" id="report-btn" onClick={() => setReporting(true)}>Report a problem</button>
          )}
          <button type="button" className="lookup-link tour-howlink" id="word-tour-btn" onClick={onTourCard}>Tour this card ›</button>
        </span>
        <button type="button" className="lookup-link word-goto" id="see-on-page-btn"
          onClick={() => { onClose(); onSelectWord(entry.headword, pageNumber); }}>
          See on page {pageNumber.toLocaleString('en-IN')} ›
        </button>
      </div>
      </>)}
    </Sheet>
  );
};
