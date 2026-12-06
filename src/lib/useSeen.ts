'use client';

import { useLayoutEffect, useState, type RefObject } from 'react';
import { subscribeTransitions, transitionRunning } from './view-transition';

/** Whether the element is in front of the reader right now: the tab is showing, the element is not hidden (a hidden Today
 *  consumes nothing), no switch of screen is still fading it in (T3) and at least `threshold` of it is on screen and clear
 *  of the phone's fixed bottom bar. It follows the reader: scrolled away it turns false again, so one-time moments (ink,
 *  ticks) are never used up unseen. */
export function useSeen(ref: RefObject<Element | null>, threshold = 0.5): boolean {
  const [seen, setSeen] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      if (document.visibilityState !== 'visible' || transitionRunning('place') || getComputedStyle(el).visibility === 'hidden') return false;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      // The bottom bar sits over the page, so what is under it is not seen.
      const bar = document.querySelector('.app-bottomnav');
      const barTop = bar && getComputedStyle(bar).display !== 'none' ? bar.getBoundingClientRect().top : innerHeight;
      const w = Math.min(r.right, innerWidth) - Math.max(r.left, 0), h = Math.min(r.bottom, innerHeight, barTop) - Math.max(r.top, 0);
      return w > 0 && h > 0 && (w * h) / (r.width * r.height) >= threshold;
    };
    const update = () => setSeen(measure());
    // The first answer is taken synchronously so the first paint is already right.
    update();
    let raf = 0;
    const soon = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; update(); }); };
    const io = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(soon, { threshold: [0, threshold, 1] });
    io?.observe(el);
    addEventListener('scroll', soon, { passive: true, capture: true });
    addEventListener('resize', soon);
    document.addEventListener('visibilitychange', update);
    const stopTransitions = subscribeTransitions(soon);
    return () => {
      stopTransitions();
      io?.disconnect(); if (raf) cancelAnimationFrame(raf);
      removeEventListener('scroll', soon, true); removeEventListener('resize', soon);
      document.removeEventListener('visibilitychange', update);
    };
  }, [ref, threshold]);
  return seen;
}
