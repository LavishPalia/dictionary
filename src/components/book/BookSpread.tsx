'use client';

/**
 * BookSpread — The main book view.
 *
 * Animation strategy:
 *   – At rest: DOM-rendered pages (sharp text, accessible, selectable).
 *   – During flip: a CSS 3D perspective container replaces the DOM view.
 *     PageFlipLeaf components animate the turning leaf using rotateY with
 *     backface-visibility so front/back faces switch at the spine.
 *   – During riffle: 5 cascaded PageFlipLeaf components with staggered delays (at Calm motion, one leaf: the
 *     ghost leaves are decoration).
 *   – The flip layer and its single-turn leaf are mounted once, in idle time after first paint, and stay: the leaf is
 *     drawn once beneath the pages, then waits hidden, so the first turn after load doesn't stall.
 *
 * No Three.js / WebGL. Pure CSS 3D. Always renders.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BookPage, MarginNote } from '@/lib/types';
import { GuideWords } from './GuideWords';
import { PageColumn } from './PageColumn';
import { PronunciationFooter } from './PronunciationFooter';
import { ThumbIndex } from './ThumbIndex';
import { PageFace, PageFlipLeaf, PERSPECTIVE } from './PageFlipLeaf';
import { SilkRibbon } from './SilkRibbon';
import { DogEar } from './DogEar';
import { Marginalia } from './Marginalia';
import { soundEngine } from '@/lib/audio';
import { useMotionLevel, useReducedMotion, whenTransitionDone } from '@/lib/motion';
import { InkLines } from './InkLines';
import { BookLightLayer } from './lamp/BookLightLayer';
import type { LightVersion } from '@/lib/desk';

// ─────────────────────────────────────────────────────────────────────────────
//  Types
// ─────────────────────────────────────────────────────────────────────────────
interface BookSpreadProps {
  leftPage: BookPage | null;
  rightPage: BookPage | null;
  targetLeftPage?: BookPage | null;
  targetRightPage?: BookPage | null;
  highlightedWord?: string;
  activeLetter: string;
  thumbMap: Record<string, number>;
  isFlipping?: boolean;
  flipDirection?: 'forward' | 'backward';
  isRiffle?: boolean;
  flipDuration?: number;
  canPrev?: boolean;
  canNext?: boolean;
  isBookmarked?: boolean;
  dogEaredPages?: number[];
  marginNotes?: MarginNote[];
  onToggleBookmark?: () => void;
  onToggleDogEar?: (pageNum: number) => void;
  onAddMarginNote?: (pageNum: number, text: string, color: 'blue' | 'graphite' | 'crimson', topPct: number) => void;
  onDeleteMarginNote?: (noteId: string) => void;
  onFlipComplete?: () => void;
  onInteractiveDragEnd?: (completed: boolean) => void;
  onSelectWord?: (headword: string) => void;
  onSelectLetter: (letter: string, pageNum: number) => void;
  onPrevPage: () => void;
  onNextPage: () => void;
  /** A spread being fetched (slow connection): faint ink lines show over both pages until it arrives. */
  loadingPage?: number | null;
  /** The lamp's light under the ink (Evening), in this version; none when the lamp isn't mounted. */
  lampVersion?: LightVersion | null;
}

/** Runs `run` in idle time (a short timer where the browser has no idle callbacks); returns a cancel. */
function whenIdle(run: () => void): () => void {
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(run, { timeout: 2000 });
    return () => window.cancelIdleCallback(id);
  }
  const id = window.setTimeout(run, 200);
  return () => window.clearTimeout(id);
}

/** A page corner's lift (N7): the corner curls up off the page beneath, with a small shadow. Art only, never a target:
 *  it sits in the corner's own trigger and lifts while the pointer is over it (book-lamp.css). */
const CornerLift = () => (
  <span className="page-corner-lift" aria-hidden="true">
    <i className="page-corner-shadow" />
    <i className="page-corner-under" />
    <i className="page-corner-flap" />
  </span>
);

// ─────────────────────────────────────────────────────────────────────────────
//  BookSpread
// ─────────────────────────────────────────────────────────────────────────────
export const BookSpread: React.FC<BookSpreadProps> = ({
  leftPage,
  rightPage,
  targetLeftPage = null,
  targetRightPage = null,
  loadingPage = null,
  lampVersion = null,
  highlightedWord,
  activeLetter,
  thumbMap,
  isFlipping = false,
  flipDirection = 'forward',
  isRiffle = false,
  flipDuration = 1000,
  canPrev = true,
  canNext = true,
  isBookmarked = false,
  dogEaredPages = [],
  marginNotes = [],
  onToggleBookmark,
  onToggleDogEar = () => {},
  onAddMarginNote = () => {},
  onDeleteMarginNote = () => {},
  onFlipComplete = () => {},
  onSelectWord,
  onSelectLetter,
  onPrevPage,
  onNextPage,
}) => {
  // ── Riffle cascade leaf counter ──────────────────────────────────────────
  const NUM_RIFFLE_LEAVES = 5;
  const riffleCompletedRef = useRef(0);
  // At Calm a riffle turns one leaf, like a single turn (it still sounds like a riffle).
  const ghostLeaves = useMotionLevel() === 'full';

  // The flip layer, mounted once in idle time after first paint (and at once if a turn comes first); not while pages
  // turn instantly (Instant, or motion Off), until they no longer do. The audio context is made at the first gesture
  // (Instant turns sound as well): made as the first turn starts it costs a long frame.
  const reducedMotion = useReducedMotion();
  const turnsAnimate = flipDuration > 0 && !reducedMotion;
  const [flipLayerReady, setFlipLayerReady] = useState(false);
  // The spread can sit inside a hidden Book section (the front page); a leaf warmed there has no layout to warm. So wait
  // until the container is displayed, and any switch of screen bringing it in (T3) is over, so the warm-up's long frame
  // never falls in the cross-fade. (A turn mounts the layer at once, wherever it is.)
  const containerRef = useRef<HTMLDivElement>(null);
  const [displayed, setDisplayed] = useState(false);
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setDisplayed(true); return; }
    let cancel = () => {};
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      cancel = whenTransitionDone(() => setDisplayed(true), 'place');
    });
    io.observe(el);
    return () => { io.disconnect(); cancel(); };
  }, []);
  useEffect(() => (turnsAnimate && !flipLayerReady && displayed ? whenIdle(() => setFlipLayerReady(true)) : undefined), [turnsAnimate, flipLayerReady, displayed]);
  useEffect(() => { if (isFlipping && turnsAnimate) setFlipLayerReady(true); }, [isFlipping, turnsAnimate]);
  useEffect(() => soundEngine.warm(), []);
  const ghostRiffle = isRiffle && ghostLeaves;

  // ── Riffle stagger timing ────────────────────────────────────────────────
  const leafDuration = Math.max(450, Math.min(flipDuration * 0.75, 900));
  const stagger = 130; // ms between leaf liftoffs

  // Each time a flip begins: reset the riffle counter, and play its whole sound, booked over the time it takes.
  useEffect(() => {
    if (!isFlipping) return;
    riffleCompletedRef.current = 0;
    const dir = flipDirection === 'forward' ? 1 : -1;
    if (isRiffle) soundEngine.playRiffle({ ms: ghostRiffle ? leafDuration + (NUM_RIFFLE_LEAVES - 1) * stagger : flipDuration, dir });
    else soundEngine.playPageTurn({ ms: flipDuration, dir });
  // As the flip has them when it begins: a setting changed mid-turn doesn't sound it again.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFlipping]);

  // ── Determine base-layer page state ─────────────────────────────────────
  // When flipping forward: right base immediately shows targetRight (revealed under turning leaf).
  // When flipping backward: left base immediately shows targetLeft.
  const baseLeft  = isFlipping && flipDirection === 'backward' ? targetLeftPage  : leftPage;
  const baseRight = isFlipping && flipDirection === 'forward'  ? targetRightPage : rightPage;

  // ── For single turn: decide which page the turning leaf carries ──────────
  // Forward: outgoing = rightPage, incoming = targetLeftPage
  // Backward: outgoing = leftPage, incoming = targetRightPage
  const singleOutgoing = flipDirection === 'forward' ? rightPage : leftPage;
  const singleIncoming = flipDirection === 'forward' ? targetLeftPage : targetRightPage;

  // ── Riffle leaf complete handler ─────────────────────────────────────────
  const handleRiffleLeafComplete = useCallback(() => {
    riffleCompletedRef.current += 1;
    if (riffleCompletedRef.current >= NUM_RIFFLE_LEAVES) {
      riffleCompletedRef.current = 0;
      onFlipComplete();
    }
  }, [onFlipComplete]);

  // ── Touch swipe navigation (tablets / touch laptops) ─────────────────────
  const touchStartXRef = useRef<number | null>(null);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartXRef.current = e.touches[0].clientX;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartXRef.current === null || isFlipping) return;
    const deltaX = e.changedTouches[0].clientX - touchStartXRef.current;
    touchStartXRef.current = null;
    if (Math.abs(deltaX) > 48) {
      if (deltaX < 0 && canNext) {
        onNextPage();
      } else if (deltaX > 0 && canPrev) {
        onPrevPage();
      }
    }
  };

  return (
    <div
      id="book-spread-container"
      ref={containerRef}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      style={{
        position: 'relative',
        width: '1120px',
        height: '640px',
        boxShadow: '0 30px 60px rgba(0,0,0,.6)',
        borderRadius: '3px',
        // CSS 3D perspective container — makes rotateY look truly 3D
        perspective: `${PERSPECTIVE}px`,
        perspectiveOrigin: '50% 42%',
      }}
    >
      {loadingPage !== null && <InkLines page={loadingPage} pages={2} columns={2} />}
      {/* ================================================================
          BASE LAYER — the resting book spread (always visible underneath)
          ================================================================ */}
      <div
        /*
         * At rest this layer is a pure animation underlay — the DOM overlay
         * below is the single accessible copy of the text. While a flip is in
         * flight the overlay is unmounted, so this layer is the one that stays
         * exposed (and it shows the incoming spread, which is where the reader
         * is going).
         */
        aria-hidden={!isFlipping}
        // The light on these copies is drawn only while a flip runs (book-lamp.css); the resting pages above carry it.
        data-book-base=""
        data-flipping={isFlipping ? '' : undefined}
        style={{
          position: 'absolute',
          inset: 0,
          // During flip: visible underneath the turning leaf animation
          zIndex: 5,
        }}
      >
        {/* Vintage leather / cloth cover underlay */}
        <div
          style={{
            position: 'absolute',
            inset: '-14px -22px -14px -14px',
            background: 'var(--binding)',
            borderRadius: '6px',
            boxShadow: 'inset 0 0 40px rgba(0,0,0,.5)',
            pointerEvents: 'none',
            zIndex: 1,
          }}
        />

        {/* LEFT BASE PAGE */}
        <div
          style={{
            position: 'absolute',
            top: 0, left: 0,
            width: '560px', height: '640px',
            zIndex: 2,
          }}
        >
          <PageFace page={baseLeft} isLeftPage={true} highlightedWord={highlightedWord} lampVersion={lampVersion} />
        </div>

        {/* RIGHT BASE PAGE */}
        <div
          style={{
            position: 'absolute',
            top: 0, right: 0,
            width: '560px', height: '640px',
            zIndex: 2,
          }}
        >
          <PageFace page={baseRight} isLeftPage={false} highlightedWord={highlightedWord} lampVersion={lampVersion} />
        </div>

        {/* Spine center-fold shadow */}
        <div
          style={{
            position: 'absolute',
            left: '545px', top: 0,
            width: '30px', height: '640px',
            background: 'linear-gradient(to right, transparent, rgba(60,35,10,.45) 50%, transparent)',
            pointerEvents: 'none',
            zIndex: 3,
          }}
        />
      </div>

      {/* ================================================================
          DOM OVERLAY — visible when at rest, for sharp selectable text
          ================================================================ */}
      {!isFlipping && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 15,
            pointerEvents: 'auto',
          }}
        >
          {/* LEFT PAGE (interactive, selectable text) */}
          <div
            className={lampVersion ? 'page-inset book-lit' : 'page-inset'}
            style={{
              position: 'absolute',
              top: 0, left: 0,
              width: '560px', height: '640px',
              boxSizing: 'border-box',
              padding: '26px 38px',
              background: 'linear-gradient(to right, var(--parch) 0%, var(--parch-2) 85%, var(--page-gutter) 100%)',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            {lampVersion && <BookLightLayer originX={0} width={560} height={640} version={lampVersion} />}
            {leftPage ? (
              <>
                <DogEar
                  pageNumber={leftPage.page_number}
                  isLeftPage={true}
                  isDogEared={dogEaredPages.includes(leftPage.page_number)}
                  onToggle={onToggleDogEar}
                />
                <Marginalia
                  pageNumber={leftPage.page_number}
                  isLeftPage={true}
                  notes={marginNotes.filter(n => n.page_number === leftPage.page_number)}
                  onAddNote={onAddMarginNote}
                  onDeleteNote={onDeleteMarginNote}
                />
                <GuideWords
                  guideLeft={leftPage.guide_left}
                  pageNumber={leftPage.page_number}
                  guideRight={leftPage.guide_right}
                />
                <div style={{ display: 'flex', gap: '28px', flex: 1, minHeight: 0 }}>
                  <PageColumn entries={leftPage.column1} highlightedWord={highlightedWord} onSelectWord={onSelectWord} />
                  <div style={{ width: '1px', background: 'var(--rule)', alignSelf: 'stretch' }} />
                  <PageColumn entries={leftPage.column2} highlightedWord={highlightedWord} onSelectWord={onSelectWord} />
                </div>
                <PronunciationFooter hints={leftPage.footer_hints} />
              </>
            ) : (
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', fontStyle: 'italic', color: 'var(--page-muted)' }}>
                [Endpapers]
              </div>
            )}
          </div>

          {/* RIGHT PAGE (interactive, selectable text) */}
          <div
            className={lampVersion ? 'page-inset book-lit' : 'page-inset'}
            style={{
              position: 'absolute',
              top: 0, right: 0,
              width: '560px', height: '640px',
              boxSizing: 'border-box',
              padding: '26px 38px',
              background: 'linear-gradient(to left, var(--parch) 0%, var(--parch-2) 85%, var(--page-gutter) 100%)',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            {lampVersion && <BookLightLayer originX={560} width={560} height={640} version={lampVersion} />}
            {rightPage ? (
              <>
                <DogEar
                  pageNumber={rightPage.page_number}
                  isLeftPage={false}
                  isDogEared={dogEaredPages.includes(rightPage.page_number)}
                  onToggle={onToggleDogEar}
                />
                <Marginalia
                  pageNumber={rightPage.page_number}
                  isLeftPage={false}
                  notes={marginNotes.filter(n => n.page_number === rightPage.page_number)}
                  onAddNote={onAddMarginNote}
                  onDeleteNote={onDeleteMarginNote}
                />
                <GuideWords
                  guideLeft={rightPage.guide_left}
                  pageNumber={rightPage.page_number}
                  guideRight={rightPage.guide_right}
                />
                <div style={{ display: 'flex', gap: '28px', flex: 1, minHeight: 0 }}>
                  <PageColumn entries={rightPage.column1} highlightedWord={highlightedWord} onSelectWord={onSelectWord} />
                  <div style={{ width: '1px', background: 'var(--rule)', alignSelf: 'stretch' }} />
                  <PageColumn entries={rightPage.column2} highlightedWord={highlightedWord} onSelectWord={onSelectWord} />
                </div>
                <PronunciationFooter hints={rightPage.footer_hints} />
              </>
            ) : (
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', fontStyle: 'italic', color: 'var(--page-muted)' }}>
                [End of Book]
              </div>
            )}
          </div>

          {/* Spine fold shadow */}
          <div
            style={{
              position: 'absolute',
              left: '545px', top: 0,
              width: '30px', height: '640px',
              background: 'linear-gradient(to right, transparent, rgba(60,35,10,.45) 50%, transparent)',
              pointerEvents: 'none',
            }}
          />

          {/* Bottom-right corner peel trigger. Under a fine pointer its corner lifts a little (N7, book-lamp.css). */}
          {canNext && (
            <div
              onClick={onNextPage}
              title="Click page corner to turn forward"
              className="page-corner"
              data-corner="next"
              style={{
                position: 'absolute',
                right: 0,
                bottom: 0,
                width: '60px',
                height: '60px',
                cursor: 'pointer',
                zIndex: 22,
                background: 'linear-gradient(135deg, transparent 60%, rgba(120,80,30,0.18) 100%)',
                borderBottomRightRadius: '3px',
                transition: 'background 0.2s ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'linear-gradient(135deg, transparent 50%, rgba(120,80,30,0.32) 100%)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'linear-gradient(135deg, transparent 60%, rgba(120,80,30,0.18) 100%)';
              }}
            >
              <CornerLift />
            </div>
          )}

          {/* Bottom-left corner peel trigger */}
          {canPrev && (
            <div
              onClick={onPrevPage}
              title="Click page corner to turn back"
              className="page-corner"
              data-corner="prev"
              style={{
                position: 'absolute',
                left: 0,
                bottom: 0,
                width: '60px',
                height: '60px',
                cursor: 'pointer',
                zIndex: 22,
                background: 'linear-gradient(225deg, transparent 60%, rgba(120,80,30,0.18) 100%)',
                borderBottomLeftRadius: '3px',
                transition: 'background 0.2s ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'linear-gradient(225deg, transparent 50%, rgba(120,80,30,0.32) 100%)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'linear-gradient(225deg, transparent 60%, rgba(120,80,30,0.18) 100%)';
              }}
            >
              <CornerLift />
            </div>
          )}
        </div>
      )}

      {/* Silk Ribbon Bookmark hanging from center spine */}
      <SilkRibbon
        isBookmarked={!!isBookmarked}
        onToggleBookmark={onToggleBookmark || (() => {})}
      />

      {/* ================================================================
          FLIP ANIMATION LAYER
          Mounted once (idle time after first paint) and kept. At rest it lies beneath the base layer (its leaf hidden
          once warmed up); while a flip runs it is above the pages.
          Pivots around the spine — right edge of left page / left edge of right page.
          ================================================================ */}
      {(flipLayerReady || isFlipping) && (
        <div
          aria-hidden={true}
          data-flip-layer=""
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: isFlipping ? 18 : 1,
            // inherit perspective from parent via preserve-3d
            transformStyle: 'preserve-3d',
            pointerEvents: 'none',
          }}
        >
          {/* ── SINGLE PAGE TURN: one leaf, kept mounted; its faces render once per turn ── */}
          <PageFlipLeaf
            key="single"
            turning={isFlipping && !ghostRiffle}
            warmUp={!isFlipping}
            direction={flipDirection}
            duration={flipDuration}
            outgoingPage={singleOutgoing}
            incomingPage={singleIncoming}
            highlightedWord={highlightedWord}
            casts
            onComplete={onFlipComplete}
          />
          {isFlipping && ghostRiffle && (
            /* ── CASCADING RIFFLE: 5 staggered ghost leaves, mounted for the riffle ── */
            Array.from({ length: NUM_RIFFLE_LEAVES }, (_, k) => {
              const isFirst = k === 0;
              const isLast = k === NUM_RIFFLE_LEAVES - 1;
              return (
                <PageFlipLeaf
                  key={`riffle-${k}`}
                  direction={flipDirection}
                  duration={leafDuration}
                  startDelay={k * stagger}
                  zIndexOffset={k}
                  // Only the last leaf casts a shadow (on the page it uncovers): five would darken the page and cost more.
                  casts={isLast}
                  // First and last carry real page content; middle ones are ghosts
                  showGhost={!isFirst && !isLast}
                  riffle
                  outgoingPage={
                    flipDirection === 'forward'
                      ? (isFirst ? rightPage : null)
                      : (isFirst ? leftPage : null)
                  }
                  incomingPage={
                    flipDirection === 'forward'
                      ? (isLast ? targetLeftPage : null)
                      : (isLast ? targetRightPage : null)
                  }
                  onComplete={handleRiffleLeafComplete}
                />
              );
            })
          )}
        </div>
      )}

      {/* ================================================================
          A-Z THUMB INDEX — persistent, stays mounted throughout page turns
          ================================================================ */}
      <ThumbIndex
        activeLetter={activeLetter}
        thumbMap={thumbMap}
        onSelectLetter={onSelectLetter}
      />

      {/* ================================================================
          NAVIGATION BUTTONS — symmetrically aligned & bounds aware
          ================================================================ */}
      <button
        onClick={onPrevPage}
        disabled={isFlipping || !canPrev}
        title={canPrev ? "Turn to previous spread (Left Arrow)" : "At beginning of book"}
        aria-label="Previous spread"
        className="spread-arrow"
        style={{
          position: 'absolute',
          left: '-52px',
          top: '50%',
          transform: 'translateY(-50%)',
          width: '40px',
          height: '64px',
          border: '1px solid var(--sepia)',
          borderRadius: '5px 0 0 5px',
          // At the start of the book: a faint outline in the same box, not a grey block.
          background: canPrev ? undefined : 'transparent',
          color: canPrev ? 'var(--ink)' : 'var(--sepia)',
          fontSize: '24px',
          cursor: canPrev && !isFlipping ? 'pointer' : 'not-allowed',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          boxShadow: canPrev ? '-2px 2px 8px rgba(0,0,0,0.35)' : 'none',
          transition: 'background-color 0.2s, opacity 0.2s',
          zIndex: 28,
          opacity: canPrev && !isFlipping ? 1 : 0.35,
        }}
      >
        ‹
      </button>

      <button
        onClick={onNextPage}
        disabled={isFlipping || !canNext}
        title={canNext ? "Turn to next spread (Right Arrow)" : "At end of book"}
        aria-label="Next spread"
        className="spread-arrow"
        style={{
          position: 'absolute',
          right: '-106px',
          top: '50%',
          transform: 'translateY(-50%)',
          width: '40px',
          height: '64px',
          border: '1px solid var(--sepia)',
          borderRadius: '0 5px 5px 0',
          background: canNext ? undefined : 'transparent', // the end of the book: an outline, as at the start
          color: canNext ? 'var(--ink)' : 'var(--sepia)',
          fontSize: '24px',
          cursor: canNext && !isFlipping ? 'pointer' : 'not-allowed',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          boxShadow: canNext ? '2px 2px 8px rgba(0,0,0,0.35)' : 'none',
          transition: 'background-color 0.2s, opacity 0.2s',
          zIndex: 28,
          opacity: canNext && !isFlipping ? 1 : 0.35,
        }}
      >
        ›
      </button>
    </div>
  );
};

