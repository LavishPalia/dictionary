'use client';

import React from 'react';

interface SilkRibbonProps {
  isBookmarked: boolean;
  onToggleBookmark: () => void;
}

// The ribbon hangs SHORT px over the spread, or LONG px when it marks it. The silk is drawn at full length and scaled
// down from the top, so changing length moves only a transform (never the layout); the button around it takes its
// new height at once, as the area that can be clicked.
const SHORT = 96;
const LONG = 360;
const DROP = 'transform 0.45s cubic-bezier(0.34, 1.56, 0.64, 1)';

export const SilkRibbon: React.FC<SilkRibbonProps> = ({
  isBookmarked,
  onToggleBookmark,
}) => {
  const length = isBookmarked ? LONG : SHORT;
  return (
    <button
      type="button"
      id="silk-ribbon"
      className="book-control"
      onClick={onToggleBookmark}
      aria-pressed={isBookmarked}
      aria-label={isBookmarked ? 'Ribbon: these pages are marked. Remove the ribbon' : 'Mark these pages with the ribbon'}
      title={isBookmarked ? 'Page bookmarked! Click to remove bookmark ribbon' : 'Click to place silk bookmark ribbon on this spread'}
      style={{
        border: 0, padding: 0, margin: 0, display: 'block',
        position: 'absolute',
        top: '-12px',
        left: '549px',
        width: '24px',
        height: `${length}px`,
        background: 'transparent',
        cursor: 'pointer',
        zIndex: 30,
        transition: 'transform 0.2s ease',
        transformOrigin: 'top center',
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.transform = 'scale(1.04) rotate(1deg)';
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.transform = 'scale(1) rotate(0deg)';
      }}
    >
      {/* The silk, swallowtail cut */}
      <span
        aria-hidden="true"
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          width: '24px',
          height: `${LONG}px`,
          background: 'linear-gradient(to right, var(--ribbon-dark) 0%, var(--ribbon-light) 45%, var(--ribbon-deep) 100%)',
          clipPath: 'polygon(0 0, 100% 0, 100% 100%, 50% 88%, 0 100%)',
          boxShadow: '3px 4px 12px rgba(0,0,0,0.5)',
          transformOrigin: 'top',
          transform: `scaleY(${length / LONG})`,
          transition: DROP,
        }}
      />

      {/* Golden embroidered edge border line, always 16px short of the tip. Outside the silk and scaled on its own: its
          length (length − 16) moves in step with the silk's on the same curve, so it keeps that gap all through the drop. */}
      <span
        aria-hidden="true"
        style={{
          position: 'absolute',
          top: 0,
          left: '2px',
          right: '2px',
          height: `${LONG - 16}px`,
          borderLeft: '1px solid rgba(201, 162, 74, 0.45)',
          borderRight: '1px solid rgba(201, 162, 74, 0.45)',
          transformOrigin: 'top',
          transform: `scaleY(${(length - 16) / (LONG - 16)})`,
          transition: DROP,
        }}
      />

      {/* Gold star seal when bookmarked: it rides down with the tip (outside the silk, so it isn't stretched).
          Hidden, it waits where the short ribbon's tip would put it. */}
      <span
        aria-hidden="true"
        className="ribbon-star"
        style={{
          position: 'absolute',
          bottom: '42px',
          left: '50%',
          transform: `translate(-50%, ${isBookmarked ? 0 : SHORT - LONG}px)`,
          transition: DROP,
          visibility: isBookmarked ? 'visible' : 'hidden',
          color: 'var(--ribbon-star)',
          fontSize: '14px',
          textShadow: '0 1px 2px rgba(0,0,0,0.8)',
          userSelect: 'none',
        }}
      >
        ★
      </span>
    </button>
  );
};
