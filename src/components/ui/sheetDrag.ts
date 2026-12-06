'use client';

import { useLayoutEffect, useRef, type RefObject } from 'react';

// M1: a phone bottom sheet follows a finger down. Let go past 30% of its height, or flick it down faster than 0.5 px/ms,
// and it closes through onClose, so it leaves by its own exit (ui.css), from wherever the finger left it: the exit's
// keyframes give only their end. Otherwise it springs back (ui.css, [data-drag='back']).
// The drag starts on the handle or the sheet's header, or on its content (not a text field) when that is scrolled to the top and the
// finger moves down. Upward and sideways moves are left to the browser, and so is content that is scrolled down.
// While it follows, only the sheet's transform and the scrim's dark layer change (through --sheet-dim), with no render.
const CLOSE_AT = 0.3; // of the sheet's height
const FLICK = 0.5; // px per ms, over the last 100 ms
const FLICK_WINDOW = 100;
// A finger on a text field, or any text field focused in the sheet: a flick there must not close the sheet and lose what was
// typed, so only the handle and header drag then.
const FIELD = 'input, textarea, select, [contenteditable]';

// A move this small (px) says nothing about direction yet; the browser does not scroll that little either.
const SLOP = 4;
// From this width the sheet is a centred dialog with no handle (ui.css).
const DIALOG = '(min-width: 768px)';
// A closing release holds the sheet where the finger left it this long for the close to start (a popstate is async).
const CLOSE_WAIT = 400;
// The header ends this far (px) below the title, however the consumer wraps its children.
const HEAD_PAD = 16;

type Gesture = { id: number; x0: number; y0: number; head: boolean; body: boolean; target: Element; drag: boolean; dy: number; h: number; pts: Array<[number, number]> };

const touchOf = (list: TouchList, id: number) => Array.from(list).find((t) => t.identifier === id);

/** Nothing between `from` and the sheet (both included) is scrolled down. */
function atTop(from: Element, sheet: HTMLElement): boolean {
  for (let el: Element | null = from; el; el = el.parentElement) {
    if (el.scrollTop > 1) return false; // a pixel left over from a scroll back up is not seen
    if (el === sheet) break;
  }
  return true;
}

export function useSheetDrag({ open, scrim, sheet, grab, titleId, onClose }: {
  open: boolean;
  scrim: RefObject<HTMLDivElement | null>;
  sheet: RefObject<HTMLDivElement | null>;
  grab: RefObject<HTMLButtonElement | null>;
  /** The dialog's title: the sheet's child that holds it is its header. */
  titleId: string | null;
  onClose: () => void;
}): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const titleRef = useRef(titleId);
  titleRef.current = titleId;

  // A layout effect: a sheet reopened while it was leaving loses where the finger left it before it is drawn again.
  useLayoutEffect(() => {
    const panel = sheet.current, layer = scrim.current;
    if (!open || !panel || !layer) return;
    const settle = () => { panel.style.transform = ''; panel.style.willChange = ''; layer.style.removeProperty('--sheet-dim'); };
    settle();
    delete layer.dataset.drag;

    let g: Gesture | null = null;
    let check = 0;
    // The top of the sheet down to the foot of its header (the handle, and the child holding the title).
    // The header is capped at the title's own row, so a consumer that wraps title and body in one child gets no big header.
    const titleEl = () => (titleRef.current ? document.getElementById(titleRef.current) : null);
    const headFoot = () => {
      const title = titleEl();
      let head: Element | null = title;
      while (head && head.parentElement !== panel) head = head.parentElement;
      const foot = head && title ? Math.min(head.getBoundingClientRect().bottom, title.getBoundingClientRect().bottom + HEAD_PAD) : -Infinity;
      return Math.max(grab.current?.getBoundingClientRect().bottom ?? -Infinity, foot);
    };
    const springBack = () => {
      layer.dataset.drag = 'back';
      settle();
    };
    const onStart = (e: TouchEvent) => {
      if (g?.drag) springBack(); // a second finger: a pinch, not a drag
      g = null;
      if (e.touches.length !== 1 || window.matchMedia(DIALOG).matches) return;
      const t = e.touches[0];
      const top = panel.getBoundingClientRect().top;
      const typing = Boolean((e.target as Element).closest?.(FIELD)) || (panel.contains(document.activeElement) && Boolean(document.activeElement?.matches(FIELD)));
      g = { id: t.identifier, x0: t.clientX, y0: t.clientY, head: t.clientY >= top && t.clientY <= headFoot(), body: !typing, target: e.target as Element,
        drag: false, dy: 0, h: 0, pts: [[e.timeStamp, t.clientY]] };
    };
    let seen: Event | null = null; // the header and the panel both hear a move
    const onMove = (e: TouchEvent) => {
      if (seen === e) return;
      seen = e;
      if (!g) return;
      const t = touchOf(e.changedTouches, g.id);
      if (!t) return;
      const dx = t.clientX - g.x0, dy = t.clientY - g.y0;
      if (!g.drag) {
        if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return;
        // Not ours: sideways, upward, content scrolled down, or the browser already scrolling (the move can't be stopped).
        if (dy <= Math.abs(dx) || !(g.head || (g.body && atTop(g.target, panel))) || !e.cancelable) { g = null; return; }
        g.drag = true;
        g.h = panel.offsetHeight;
        delete layer.dataset.drag;
        // An entrance still playing would hide the drag (an animation wins over inline styles): it ends here.
        for (const a of layer.getAnimations({ subtree: true })) {
          const target = (a.effect as KeyframeEffect | null)?.target;
          if ((target === panel || target === layer) && a.effect?.getComputedTiming().endTime !== Infinity) a.finish();
        }
        panel.style.willChange = 'transform';
      }
      if (e.cancelable) e.preventDefault(); // the sheet moves, not its content
      g.dy = Math.max(0, dy);
      g.pts.push([e.timeStamp, t.clientY]);
      panel.style.transform = `translateY(${g.dy}px)`;
      layer.style.setProperty('--sheet-dim', String(Math.max(0, 1 - g.dy / g.h)));
    };
    const onEnd = (e: TouchEvent) => {
      if (!g || !touchOf(e.changedTouches, g.id)) return;
      const done = g;
      g = null;
      if (!done.drag) return;
      if (e.cancelable) e.preventDefault(); // no click after a drag (a tap on the handle closes the sheet)
      // The speed over the moves in the last 100 ms: a finger that stopped before it lifted has none.
      const pts = done.pts.filter(([at]) => e.timeStamp - at <= FLICK_WINDOW);
      const [t0, y0] = pts[0] ?? [0, 0], [t1, y1] = pts[pts.length - 1] ?? [0, 0];
      const speed = t1 > t0 ? (y1 - y0) / (t1 - t0) : 0;
      if (e.type === 'touchend' && done.dy > 0 && (done.dy > CLOSE_AT * done.h || speed > FLICK)) {
        onCloseRef.current();
        // Held where the finger left it until the close starts (this effect then ends and clears the wait). A sheet whose
        // onClose keeps it open springs back after a generous wait.
        check = window.setTimeout(springBack, CLOSE_WAIT);
      } else springBack();
    };
    const onTransitionEnd = (e: TransitionEvent) => { if (e.target === panel && e.propertyName === 'transform') delete layer.dataset.drag; };
    panel.addEventListener('touchstart', onStart, { passive: true });
    // Passive-first: the panel's move listener may stop a scroll only while its content is at the top, so scrolled content
    // never makes the browser wait. The handle and the title's row always can, so a header drag works over scrolled content.
    const scrolled = new Set<EventTarget>();
    let blocking = false;
    const setBlocking = (on: boolean) => {
      if (on === blocking) return;
      panel.removeEventListener('touchmove', onMove);
      panel.addEventListener('touchmove', onMove, { passive: !on });
      blocking = on;
    };
    setBlocking(true);
    const onScroll = (e: Event) => {
      const el = e.target as HTMLElement;
      scrolled.forEach((x) => { if (!(x as Element).isConnected) scrolled.delete(x); });
      if (el.scrollTop > 1) scrolled.add(el); else scrolled.delete(el);
      setBlocking(scrolled.size === 0);
    };
    panel.addEventListener('scroll', onScroll, { capture: true, passive: true });
    const title = titleEl();
    const heads = new Set<HTMLElement>([grab.current, title, title && title.parentElement !== panel ? title.parentElement : null].filter((x): x is HTMLElement => !!x));
    heads.forEach((el) => el.addEventListener('touchmove', onMove, { passive: false }));
    panel.addEventListener('touchend', onEnd, { passive: false });
    panel.addEventListener('touchcancel', onEnd);
    panel.addEventListener('transitionend', onTransitionEnd);
    // Closing keeps the sheet where the finger left it: its exit starts from there.
    return () => {
      clearTimeout(check);
      panel.removeEventListener('scroll', onScroll, { capture: true });
      panel.removeEventListener('touchmove', onMove);
      heads.forEach((el) => el.removeEventListener('touchmove', onMove));
      panel.removeEventListener('touchstart', onStart);
      panel.removeEventListener('touchend', onEnd);
      panel.removeEventListener('touchcancel', onEnd);
      panel.removeEventListener('transitionend', onTransitionEnd);
    };
  }, [open, scrim, sheet, grab]);
}
