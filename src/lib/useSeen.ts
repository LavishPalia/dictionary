'use client';

import { useLayoutEffect, useState, type RefObject } from 'react';

/** True once the element is actually in front of the reader: the tab is showing, the element is not hidden (the first
 *  visit's Book hides Today) and at least `threshold` of it is on screen. Stays true. One-time moments (ink, ticks) wait
 *  for this so they are never used up unseen. */
export function useSeen(ref: RefObject<Element | null>, threshold = 0.5): boolean {
  const [seen, setSeen] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    let inView = false;
    const check = () => {
      if (document.visibilityState !== 'visible' || getComputedStyle(el).visibility === 'hidden' || !inView) return;
      setSeen(true);
    };
    // The first answer is taken synchronously so the first paint is already right.
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      const w = Math.min(r.right, innerWidth) - Math.max(r.left, 0), h = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
      inView = w > 0 && h > 0 && (w * h) / (r.width * r.height) >= threshold;
    }
    check();
    if (typeof IntersectionObserver === 'undefined') { inView = true; check(); }
    const io = typeof IntersectionObserver === 'undefined' ? null
      : new IntersectionObserver((es) => { inView = es[es.length - 1].intersectionRatio >= threshold && es[es.length - 1].isIntersecting; check(); }, { threshold: [threshold] });
    io?.observe(el);
    // visibility:hidden on the first visit lifts by an attribute on <html>.
    const mo = new MutationObserver(check);
    mo.observe(document.documentElement, { attributes: true });
    document.addEventListener('visibilitychange', check);
    return () => { io?.disconnect(); mo.disconnect(); document.removeEventListener('visibilitychange', check); };
  }, [ref, seen, threshold]);
  return seen;
}
