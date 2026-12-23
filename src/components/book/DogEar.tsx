'use client';

import React, { useLayoutEffect, useRef, useState } from 'react';
import { soundEngine } from '@/lib/audio';
import { EASE, liveExitMs, prefersReducedMotion } from '@/lib/motion';

interface DogEarProps {
  pageNumber: number;
  isLeftPage: boolean;
  isDogEared: boolean;
  onToggle: (pageNumber: number) => void;
}

const FOLD_SIZE = 46; // the folded corner's box, in px
const FOLD_MS = 240; // N8: the fold, both ways (× the Page-turn speed; a 120 ms fade under motion Off)
const HOLE_OPACITY = 0.35;
const shadowOf = (isLeftPage: boolean) => isLeftPage
  ? 'drop-shadow(2px 3px 5px rgba(60,35,10,0.45))'
  : 'drop-shadow(-2px 3px 5px rgba(60,35,10,0.45))';

/** The folded corner as it lies (the same at rest as before N8): the shadow where the corner was, and the flap turned
 *  over onto the page. The refs let a fold or unfold move them. */
function FoldArt({ isLeftPage, holeRef, flapRef }: {
  isLeftPage: boolean; holeRef: React.Ref<HTMLDivElement>; flapRef: React.Ref<HTMLDivElement>;
}) {
  return (
    <>
      {/* Cutout parchment under-layer hole shadow */}
      <div
        ref={holeRef}
        style={{
          position: 'absolute',
          inset: 0,
          clipPath: isLeftPage
            ? `polygon(0 0, 100% 0, 0 100%)`
            : `polygon(0 0, 100% 0, 100% 100%)`,
          background: 'linear-gradient(135deg, var(--fold-hole-1) 0%, var(--fold-hole-2) 100%)',
          opacity: HOLE_OPACITY,
        }}
      />

      {/* Turned flap triangle showing underside of parchment paper */}
      <div
        ref={flapRef}
        style={{
          position: 'absolute',
          inset: 0,
          clipPath: isLeftPage
            ? `polygon(0 0, 100% 100%, 0 100%)`
            : `polygon(100% 0, 0 100%, 100% 100%)`,
          background: isLeftPage
            ? 'linear-gradient(135deg, var(--fold-flap-1) 0%, var(--fold-flap-2) 60%, var(--fold-flap-3) 100%)'
            : 'linear-gradient(225deg, var(--fold-flap-1) 0%, var(--fold-flap-2) 60%, var(--fold-flap-3) 100%)',
          borderBottom: '1px solid rgba(138, 116, 82, 0.7)',
          borderRight: isLeftPage ? '1px solid rgba(138, 116, 82, 0.7)' : 'none',
          borderLeft: !isLeftPage ? '1px solid rgba(138, 116, 82, 0.7)' : 'none',
        }}
      >
        {/* Subtle fold crease line along hypotenuse */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: isLeftPage
              ? 'linear-gradient(135deg, var(--fold-sheen) 0%, transparent 40%)'
              : 'linear-gradient(225deg, var(--fold-sheen) 0%, transparent 40%)',
          }}
        />
      </div>
    </>
  );
}

/** The page's own paper where the flap lay before it folded over (the flap mirrored across its crease): the side of
 *  the sheet that faces up until it turns past upright. Shown only during a fold. */
function FoldPaper({ isLeftPage, paperRef }: { isLeftPage: boolean; paperRef: React.Ref<HTMLDivElement> }) {
  return (
    <div
      ref={paperRef}
      aria-hidden="true"
      style={{
        position: 'absolute',
        inset: 0,
        clipPath: isLeftPage ? 'polygon(0 0, 100% 0, 100% 100%)' : 'polygon(0 0, 100% 0, 0 100%)',
        background: 'var(--parch)',
        backfaceVisibility: 'hidden',
        WebkitBackfaceVisibility: 'hidden',
        opacity: 0,
      }}
    />
  );
}

export const DogEar: React.FC<DogEarProps> = ({
  pageNumber,
  isLeftPage,
  isDogEared,
  onToggle,
}) => {
  // N8: a fold the reader just made, playing ('in' folds the corner down, 'out' unfolds it), on this page.
  const [fold, setFold] = useState<{ dir: 'in' | 'out'; page: number } | null>(null);
  const playing = fold?.page === pageNumber ? fold.dir : null;
  const holeRef = useRef<HTMLDivElement>(null);
  const flapRef = useRef<HTMLDivElement>(null);
  const paperRef = useRef<HTMLDivElement>(null);
  const leavingRef = useRef<HTMLSpanElement>(null);

  // A fold cancelled mid-play (a turn, a quick re-toggle) must not replay when this page shows again.
  useLayoutEffect(() => { setFold((f) => (f && f.page !== pageNumber ? null : f)); }, [pageNumber]);

  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    soundEngine.playPageTurn();
    setFold({ dir: isDogEared ? 'out' : 'in', page: pageNumber });
    onToggle(pageNumber);
  };

  // The flap turns over along its crease (its hypotenuse), 240 ms, ink ease: folding, it lifts off the page toward the
  // reader and lands turned over; unfolding reverses it. The paper side shows while it faces up, and the hole's shadow
  // comes and goes with it. Web Animations, so nothing stays on the corner afterwards.
  // Motion Off: the folded corner fades in or out over 120 ms instead.
  useLayoutEffect(() => {
    if (!playing) return;
    const hole = holeRef.current, flap = flapRef.current, paper = paperRef.current, leaving = leavingRef.current;
    if (!hole || !flap || typeof flap.animate !== 'function') { setFold(null); return; }
    const folding = playing === 'in';
    const fade = prefersReducedMotion();
    // An unfolding corner holds its last frame (nothing shows) until it unmounts.
    const timing: KeyframeAnimationOptions = { duration: liveExitMs(FOLD_MS), easing: fade ? 'linear' : EASE.ink, fill: folding ? 'none' : 'forwards' };
    const play = (el: Element, frames: Keyframe[]) => el.animate(folding ? frames : [...frames].reverse(), timing);
    const animations: Animation[] = [];
    if (fade) {
      if (folding) animations.push(play(hole, [{ opacity: 0 }, { opacity: HOLE_OPACITY }]), play(flap, [{ opacity: 0 }, { opacity: 1 }]));
      else if (leaving) animations.push(play(leaving, [{ opacity: 0 }, { opacity: 1 }]));
    } else {
      // The crease: the right page's flap runs from top right to bottom left, the left page's from top left to bottom
      // right. The flap faces away until it passes upright (hidden meanwhile); the paper side is the same sheet.
      const turn = (deg: number) => `perspective(600px) rotate3d(1, ${isLeftPage ? 1 : -1}, 0, ${deg}deg)`;
      flap.style.backfaceVisibility = 'hidden';
      animations.push(play(hole, [{ opacity: 0 }, { opacity: HOLE_OPACITY }]), play(flap, [{ transform: turn(180) }, { transform: turn(0) }]));
      // The paper side fades in as it lifts; unfolding, it fades out on its way down, gone before it would lie over the
      // page's print. (Offsets are in eased progress; it faces away, hidden, for the other half.)
      if (paper) animations.push(paper.animate(folding
        ? [{ transform: turn(0), opacity: 0 }, { opacity: 1, offset: 0.2 }, { transform: turn(-180), opacity: 1 }]
        : [{ transform: turn(-180), opacity: 1 }, { opacity: 1, offset: 0.5 }, { opacity: 0, offset: 0.8 }, { transform: turn(0), opacity: 0 }], timing));
    }
    let live = true;
    // A folded flap lies face up again; an unfolded one stays hidden until its corner unmounts.
    const end = () => { if (!live) return; if (folding) flap.style.backfaceVisibility = ''; setFold(null); };
    void Promise.all(animations.map((a) => a.finished)).then(end, end);
    return () => { live = false; flap.style.backfaceVisibility = ''; animations.forEach((a) => a.cancel()); };
  }, [playing, isLeftPage]);

  if (isDogEared) {
    return (
      <button
        type="button"
        id={`dog-ear-corner-${pageNumber}`}
        className="book-control"
        onClick={handleClick}
        aria-pressed={true}
        aria-label={`Page ${pageNumber}: corner folded. Unfold it`}
        title={`Page ${pageNumber} is dog-eared! Click to unfold corner`}
        style={{
        border: 0, padding: 0, margin: 0, display: 'block',
          background: 'transparent',
          position: 'absolute',
          top: 0,
          left: isLeftPage ? 0 : 'auto',
          right: isLeftPage ? 'auto' : 0,
          width: `${FOLD_SIZE}px`,
          height: `${FOLD_SIZE}px`,
          cursor: 'pointer',
          zIndex: 26,
          filter: shadowOf(isLeftPage),
          transition: 'transform var(--dur-quick) var(--ease-out)',
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.transform = 'scale(1.05)';
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.transform = 'scale(1)';
        }}
      >
        <FoldArt isLeftPage={isLeftPage} holeRef={holeRef} flapRef={flapRef} />
        {playing === 'in' && <FoldPaper isLeftPage={isLeftPage} paperRef={paperRef} />}
      </button>
    );
  }

  // Unfolded state: subtle interactive peel hover target
  return (
    <>
      <button
        type="button"
        id={`dog-ear-trigger-${pageNumber}`}
        className="book-control"
        onClick={handleClick}
        aria-pressed={false}
        aria-label={`Fold the corner of page ${pageNumber}`}
        title={`Fold corner of Page ${pageNumber} (dog-ear)`}
        style={{
          border: 0, padding: 0, margin: 0, display: 'block',
          position: 'absolute',
          top: 0,
          left: isLeftPage ? 0 : 'auto',
          right: isLeftPage ? 'auto' : 0,
          width: '38px',
          height: '38px',
          cursor: 'pointer',
          zIndex: 26,
          background: isLeftPage
            ? 'linear-gradient(135deg, rgba(120,80,30,0.12) 0%, transparent 60%)'
            : 'linear-gradient(225deg, rgba(120,80,30,0.12) 0%, transparent 60%)',
          transition: 'opacity 0.2s ease', // the gradient swaps at once (gradients can't animate)
          opacity: 0.6,
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.opacity = '1';
          e.currentTarget.style.background = isLeftPage
            ? 'linear-gradient(135deg, rgba(120,80,30,0.28) 0%, transparent 75%)'
            : 'linear-gradient(225deg, rgba(120,80,30,0.28) 0%, transparent 75%)';
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.opacity = '0.6';
          e.currentTarget.style.background = isLeftPage
            ? 'linear-gradient(135deg, rgba(120,80,30,0.12) 0%, transparent 60%)'
            : 'linear-gradient(225deg, rgba(120,80,30,0.12) 0%, transparent 60%)';
        }}
      />
      {/* N8: the corner unfolding, over the trigger, then gone. Art only: clicks reach the trigger beneath. */}
      {playing === 'out' && (
        <span
          ref={leavingRef}
          className="dog-ear-unfolding"
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: 0,
            left: isLeftPage ? 0 : 'auto',
            right: isLeftPage ? 'auto' : 0,
            width: `${FOLD_SIZE}px`,
            height: `${FOLD_SIZE}px`,
            zIndex: 26,
            pointerEvents: 'none',
            filter: shadowOf(isLeftPage),
          }}
        >
          <FoldArt isLeftPage={isLeftPage} holeRef={holeRef} flapRef={flapRef} />
          <FoldPaper isLeftPage={isLeftPage} paperRef={paperRef} />
        </span>
      )}
    </>
  );
};
