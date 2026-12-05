'use client';

/**
 * PageFlipLeaf — A single animated page-turning leaf using CSS 3D perspective.
 *
 * It moves outside React, as the phone's turn does (PhoneLeafTurn): a rAF loop writes the leaf's transform and its
 * shades' opacity through refs (draw → leafFrame), and the faces render once per turn, when their pages change.
 *
 * Geometry:
 *   Forward flip (right page → left):
 *     Leaf sits at left=560px, pivots at its LEFT edge (the spine).
 *     rotateY: 0° → -180°.
 *     Front shows outgoing right page; back shows incoming left page.
 *
 *   Backward flip (left page → right):
 *     Leaf sits at left=0px, pivots at its RIGHT edge (the spine).
 *     rotateY: 0° → +180°.
 *     Front shows outgoing left page; back shows incoming right page.
 *
 * Parent container must set: perspective + transform-style: preserve-3d.
 */

import React, { useLayoutEffect, useRef, CSSProperties } from 'react';
import { BookPage } from '@/lib/types';
import { GuideWords } from './GuideWords';
import { PageColumn } from './PageColumn';
import { PronunciationFooter } from './PronunciationFooter';
import { BookLightLayer } from './lamp/BookLightLayer';
import type { LightVersion } from '@/lib/desk';
import { useLastOpen } from '@/lib/motion';

const PAGE_W = 560;
const PAGE_H = 640;

// ─────────────────────────────────────────────────────────────────────────────
//  Shared page face — renders real HTML dictionary content
// ─────────────────────────────────────────────────────────────────────────────
interface PageFaceProps {
  page: BookPage | null;
  isLeftPage: boolean;
  highlightedWord?: string;
  style?: CSSProperties;
  /** The lamp's light under the ink, for the spread's base-layer copies only (the turning leaves never get it). */
  lampVersion?: LightVersion | null;
}

export const PageFace: React.FC<PageFaceProps> = ({
  page,
  isLeftPage,
  highlightedWord,
  style,
  lampVersion = null,
}) => {
  const bg = isLeftPage
    ? 'linear-gradient(to right, var(--parch) 0%, var(--parch-2) 85%, var(--page-gutter) 100%)'
    : 'linear-gradient(to left, var(--parch) 0%, var(--parch-2) 85%, var(--page-gutter) 100%)';

  return (
    <div
      className={lampVersion ? 'page-inset book-lit' : 'page-inset'}
      style={{
        position: 'absolute',
        inset: 0,
        boxSizing: 'border-box',
        padding: '26px 38px',
        background: bg,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        ...style,
      }}
    >
      {lampVersion && <BookLightLayer originX={isLeftPage ? 0 : PAGE_W} width={PAGE_W} height={PAGE_H} version={lampVersion} />}
      {page ? (
        <>
          <GuideWords
            guideLeft={page.guide_left}
            pageNumber={page.page_number}
            guideRight={page.guide_right}
          />
          <div style={{ display: 'flex', gap: '28px', flex: 1, minHeight: 0 }}>
            <PageColumn
              entries={page.column1}
              highlightedWord={highlightedWord}
            />
            <div
              style={{
                width: '1px',
                background: 'var(--rule)',
                alignSelf: 'stretch',
                flexShrink: 0,
              }}
            />
            <PageColumn
              entries={page.column2}
              highlightedWord={highlightedWord}
            />
          </div>
          <PronunciationFooter hints={page.footer_hints} />
        </>
      ) : (
        <div
          style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontStyle: 'italic',
            color: 'var(--page-muted)',
            fontSize: '15px',
          }}
        >
          {isLeftPage ? '[Endpapers]' : '[End of Book]'}
        </div>
      )}
    </div>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
//  Ghost paper sheet for mid-riffle frames (no real text needed)
// ─────────────────────────────────────────────────────────────────────────────
const GhostPage: React.FC<{ isLeftPage: boolean }> = ({ isLeftPage }) => {
  const bg = isLeftPage
    ? 'linear-gradient(to right, var(--parch) 0%, var(--parch-2) 85%, var(--page-gutter) 100%)'
    : 'linear-gradient(to left, var(--parch) 0%, var(--parch-2) 85%, var(--page-gutter) 100%)';
  return (
    <div
      className="page-inset--back"
      style={{
        position: 'absolute',
        inset: 0,
        background: bg,
        display: 'flex',
        flexDirection: 'column',
        gap: 7,
        padding: '30px 40px',
        boxSizing: 'border-box',
        overflow: 'hidden',
      }}
    >
      {Array.from({ length: 24 }, (_, i) => (
        <div
          key={i}
          style={{
            height: 7,
            borderRadius: 2,
            background: `rgba(100,70,30,${0.06 + (i % 4) * 0.03})`,
            width: `${55 + ((i * 17) % 40)}%`,
          }}
        />
      ))}
    </div>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
//  Easing: slow lift → smooth glide → soft landing
// ─────────────────────────────────────────────────────────────────────────────
function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/**
 * The leaf at one angle (rotateY, degrees: 0 lies flat where it starts, ±180 lies turned over): everything that moves
 * with the turn, as transforms and opacities only. `draw` writes it to the DOM each frame; a new layer that moves with
 * the leaf (a cast shadow, a sheen) gets its value here and a ref there.
 */
export function leafFrame(angle: number) {
  const lift = Math.abs(Math.sin((angle * Math.PI) / 180)); // 0 flat, 1 standing up from the spine
  return { leaf: `rotateY(${angle}deg)`, shade: String(lift) };
}

/** One face's paper and ink. Memoised: it renders when its page changes (once per turn), never per frame. */
const LeafFace = React.memo(function LeafFace({ page, isLeftPage, ghost, highlightedWord }: {
  page: BookPage | null; isLeftPage: boolean; ghost: boolean; highlightedWord?: string;
}) {
  return ghost
    ? <GhostPage isLeftPage={isLeftPage} />
    : <PageFace page={page} isLeftPage={isLeftPage} highlightedWord={highlightedWord} />;
});

// ─────────────────────────────────────────────────────────────────────────────
//  PageFlipLeaf — the animated page leaf
// ─────────────────────────────────────────────────────────────────────────────
export interface PageFlipLeafProps {
  /** The page turning away — shown on the front face as the leaf lifts */
  outgoingPage: BookPage | null;
  /** The page revealed after the flip — shown on the back face */
  incomingPage: BookPage | null;
  /** Render ghost (simplified) page instead of real content — for mid-riffle leaves */
  showGhost?: boolean;
  direction: 'forward' | 'backward';
  /** True while this leaf turns: it turns from 0 each time this becomes true. False: it waits, hidden (display: none),
   *  keeping the pages of its last turn, so nothing renders when a turn ends. */
  turning?: boolean;
  /** Mounted while no turn runs (BookSpread mounts its leaf in idle time after first paint): drawn for two frames at
   *  rest, beneath the pages, then hidden, so the browser builds the 3D layers now and the first real turn is warm. */
  warmUp?: boolean;
  /** Duration of this individual leaf animation in ms */
  duration: number;
  /** Stagger delay before animation starts in ms */
  startDelay?: number;
  highlightedWord?: string;
  /** z-index additive offset — successive riffle leaves sit above each other */
  zIndexOffset?: number;
  /** Called when leaf animation finishes */
  onComplete?: () => void;
  /** Called when the leaf passes ~50% (the spine crossing) — fire sounds here */
  onMidpoint?: () => void;
}

export const PageFlipLeaf: React.FC<PageFlipLeafProps> = ({
  outgoingPage,
  incomingPage,
  showGhost = false,
  direction,
  turning = true,
  warmUp = false,
  duration,
  startDelay = 0,
  highlightedWord,
  zIndexOffset = 0,
  onComplete,
  onMidpoint,
}) => {
  const leafRef = useRef<HTMLDivElement>(null);
  const frontShadeRef = useRef<HTMLDivElement>(null);
  const backShadeRef = useRef<HTMLDivElement>(null);
  // The latest callbacks (the parent passes new ones each render); the loop calls whichever is current.
  const callbacks = useRef({ onComplete, onMidpoint });
  useLayoutEffect(() => { callbacks.current = { onComplete, onMidpoint }; });
  // What the faces show: this turn's pages, kept while the leaf waits.
  const shown = useLastOpen({ outgoingPage, incomingPage, showGhost, direction, highlightedWord }, turning);

  /** Puts the leaf at `angle` without a React render. */
  const draw = (angle: number) => {
    const f = leafFrame(angle);
    if (leafRef.current) leafRef.current.style.transform = f.leaf;
    if (frontShadeRef.current) frontShadeRef.current.style.opacity = f.shade;
    if (backShadeRef.current) backShadeRef.current.style.opacity = f.shade;
  };
  /** Flat and hidden. The inline transform goes too, so only a turning leaf carries one. */
  const rest = (hide: boolean) => {
    const leaf = leafRef.current;
    if (!leaf) return;
    leaf.style.transform = '';
    if (frontShadeRef.current) frontShadeRef.current.style.opacity = '';
    if (backShadeRef.current) backShadeRef.current.style.opacity = '';
    leaf.style.display = hide ? 'none' : '';
  };

  const drawnRef = useRef(false); // shown at least once (warmed up, or turned)
  useLayoutEffect(() => {
    if (!turning) {
      if (!warmUp || drawnRef.current) { rest(true); return; }
      rest(false);
      let raf = requestAnimationFrame(() => { raf = requestAnimationFrame(() => { drawnRef.current = true; rest(true); }); });
      return () => cancelAnimationFrame(raf);
    }
    drawnRef.current = true;
    if (leafRef.current) leafRef.current.style.display = '';
    draw(0);
    const targetAngle = direction === 'forward' ? -180 : 180;
    let raf = 0;
    let start = 0;
    let midpointFired = false;
    const tick = (now: number) => {
      if (!start) start = now;
      const raw = Math.min(1, (now - start) / duration);
      draw(easeInOutCubic(raw) * targetAngle);
      // Sound / midpoint callback
      if (raw >= 0.44 && !midpointFired) {
        midpointFired = true;
        callbacks.current.onMidpoint?.();
      }
      if (raw < 1) raf = requestAnimationFrame(tick);
      else callbacks.current.onComplete?.();
    };
    const begin = () => { raf = requestAnimationFrame(tick); };
    const delayTimer = startDelay > 0 ? setTimeout(begin, startDelay) : undefined;
    if (!delayTimer) begin();
    return () => {
      clearTimeout(delayTimer);
      cancelAnimationFrame(raf);
    };
  // A turn starts when `turning` becomes true, with the direction, duration and delay it has then. (`warmUp` going false,
  // a riffle starting during the warm-up, hides the leaf at once.)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turning, warmUp]);

  // Forward flip: leaf is the RIGHT page — sits at left=560, pivots at left edge (spine)
  // Backward flip: leaf is the LEFT page — sits at left=0, pivots at right edge (spine)
  const isForward = shown.direction === 'forward';
  const leafLeft = isForward ? PAGE_W : 0;
  const transformOrigin = isForward ? 'left center' : 'right center';

  // Front face content direction
  const frontIsLeft = !isForward; // forward→front is right page; backward→front is left page
  const backIsLeft = isForward;   // forward→back becomes left page; backward→back becomes right page

  // Each face darkens as the leaf tilts through space (its shade's opacity, from leafFrame).
  return (
    <div ref={leafRef} className="flip-leaf" data-leaf={shown.direction} style={{ left: leafLeft, transformOrigin, zIndex: 20 + zIndexOffset }}>
      {/* ── FRONT FACE: page being turned away ──────────────────────── */}
      <div className="flip-leaf-face" data-face="front">
        <LeafFace page={shown.outgoingPage} isLeftPage={frontIsLeft} ghost={shown.showGhost} highlightedWord={shown.highlightedWord} />
        <div ref={frontShadeRef} className="flip-leaf-shade" />
      </div>

      {/* ── BACK FACE: page revealed after full flip ─────────────────── */}
      <div className="flip-leaf-face flip-leaf-face--back" data-face="back">
        <LeafFace page={shown.incomingPage} isLeftPage={backIsLeft} ghost={shown.showGhost} highlightedWord={shown.highlightedWord} />
        <div ref={backShadeRef} className="flip-leaf-shade" />
      </div>
    </div>
  );
};
