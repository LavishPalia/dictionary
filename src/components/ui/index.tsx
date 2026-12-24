'use client';

import { forwardRef, useEffect, useId, useLayoutEffect, useRef } from 'react';
import type { ButtonHTMLAttributes, HTMLAttributes, KeyboardEvent, ReactNode } from 'react';
import { DUR, exitMs, useLastOpen, usePresence } from '@/lib/motion';
import { useSheetDrag } from './sheetDrag';

// Shared building blocks for the redesign. Styling lives in src/styles/ui.css.
const cx = (...names: Array<string | false | null | undefined>) => names.filter(Boolean).join(' ');

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'paper' | 'primary' | 'desk';
  size?: 'normal' | 'small';
  full?: boolean;
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'paper', size = 'normal', full, className, type = 'button', ...rest }, ref) {
  return (
    <button
      ref={ref}
      type={type}
      className={cx('ui-btn', variant !== 'paper' && `ui-btn--${variant}`, size === 'small' && 'ui-btn--small', full && 'ui-btn--full', className)}
      {...rest}
    />
  );
});

// Icon-only buttons must say what they do.
type IconButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { 'aria-label': string; surface?: 'desk' | 'paper' };

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { surface = 'desk', className, type = 'button', ...rest }, ref) {
  return <button ref={ref} type={type} className={cx('ui-iconbtn', surface === 'paper' && 'ui-iconbtn--paper', className)} {...rest} />;
});

export function Chip({ className, type = 'button', ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type={type} className={cx('ui-chip', className)} {...rest} />;
}

export function Card({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cx('ui-card', className)} {...rest} />;
}

export function Badge({ count, label }: { count: number; label: string }) {
  if (count <= 0) return null;
  return <span className="ui-badge" {...(label ? { 'aria-label': label } : { 'aria-hidden': true })}>{count > 99 ? '99+' : count}</span>;
}

// A radio group drawn as joined pills. Arrow keys move between options, as for native radios.
export function Segmented<T extends string>({ label, options, value, onChange, disabled, describedBy }: {
  label: string;
  options: Array<{ value: T; label: ReactNode; id?: string }>;
  value: T;
  onChange: (value: T) => void;
  /** Shown but not changeable: aria-disabled, so it stays focusable and the reason in the element `describedBy` names is announced. */
  disabled?: boolean;
  describedBy?: string;
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const groupRef = useRef<HTMLDivElement>(null);
  const pillRef = useRef<HTMLElement>(null);
  const lastValue = useRef<T | null>(null);
  const lastTransform = useRef('');
  // One pill under the chosen segment (SV1): a block 100 px wide that is moved and stretched with transform alone. The
  // first draw, a resize and a change of the labels set it at once; only a change of choice slides.
  const placePill = (slide: boolean) => {
    const group = groupRef.current, pill = pillRef.current;
    const button = refs.current[options.findIndex((o) => o.value === value)];
    if (!group || !pill || !button || !group.clientWidth) return;
    // Exact (fractional) edges, kept inside the control so rounding never adds a pixel of scroll.
    const box = button.getBoundingClientRect(), edge = group.getBoundingClientRect();
    const left = Math.max(0, box.left - edge.left - group.clientLeft);
    const width = Math.min(box.width, group.clientWidth - left);
    const transform = `translateX(${left}px) scaleX(${width / 100})`;
    if (lastTransform.current === transform) return;
    lastTransform.current = transform;
    if (!slide) pill.style.transition = 'none';
    pill.style.transform = transform;
    if (!slide) { void pill.offsetWidth; pill.style.transition = ''; }
    group.dataset.pill = '';
  };
  useLayoutEffect(() => {
    placePill(lastValue.current !== null && lastValue.current !== value);
    lastValue.current = value;
  });
  const placeRef = useRef(placePill);
  placeRef.current = placePill;
  useEffect(() => {
    const group = groupRef.current;
    if (!group || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(() => placeRef.current(false));
    watch.observe(group);
    return () => watch.disconnect();
  }, []);
  const onKeyDown = (event: KeyboardEvent, index: number) => {
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = (index + step + options.length) % options.length;
    onChange(options[next].value);
    refs.current[next]?.focus();
  };
  return (
    <div ref={groupRef} className={disabled ? 'ui-seg ui-seg--disabled' : 'ui-seg'} role="radiogroup" aria-label={label} aria-describedby={describedBy}>
      <i ref={pillRef} className="ui-seg-pill" aria-hidden="true" />
      {options.map((option, index) => {
        const checked = option.value === value;
        return (
          <button
            key={option.value}
            id={option.id}
            ref={(el) => { refs.current[index] = el; }}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            aria-disabled={disabled || undefined}
            onClick={() => { if (!disabled) onChange(option.value); }}
            onKeyDown={(event) => { if (!disabled) onKeyDown(event, index); }}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export function Switch({ checked, onChange, label, id, disabled, describedBy }: { checked: boolean; onChange: (checked: boolean) => void; label: string; id?: string; disabled?: boolean; describedBy?: string }) {
  return <button id={id} type="button" role="switch" aria-checked={checked} aria-label={label} aria-describedby={describedBy} className="ui-switch" disabled={disabled} onClick={() => onChange(!checked)} />;
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Modal sheet: slides up from the bottom on phones, centred on wider screens. Closes on Escape or a tap
// outside, keeps Tab inside, locks page scroll, and returns focus to whatever opened it. Pass returnFocusTo
// when the opener is known: Safari does not focus a button when it is clicked, so "whatever had focus" is not it.
// variant "side" docks to the right edge on wide screens (still a bottom sheet on phones). Pass labelledBy to
// use a heading inside children as the dialog's name instead of the built-in title, or ariaLabel to name it without one.
// Closing slides it back out (ui.css) with what it showed; focus goes back at once. While it leaves it is no longer a
// dialog, and inert: keyboard shortcuts work again straight away, and nothing in it can be reached.
// On phones its handle is a button that closes it, and a finger can drag the sheet down to close it (sheetDrag.ts).
export function Sheet({ open, onClose, onGone, title, hideTitle, labelledBy, ariaLabel, children, id, scrimId, className, returnFocusTo, backCloses, reach, modal = true, variant = 'center' }: {
  open: boolean;
  onClose: () => void;
  /** Called once it has left the screen, its slide out included. */
  onGone?: () => void;
  /** A part of the page (a selector, matching only while this is so) that stays in use beside the sheet: Tab goes from the
   *  sheet's last control into it, and from its last back to the sheet, and a reader already in it stays there. */
  reach?: string;
  /** False while there is such a part. */
  modal?: boolean;
  /** Asked on opening; false when the sheet has a history entry of its own, so the browser's Back already closes it. */
  backCloses?: () => boolean;
  title?: string;
  hideTitle?: boolean;
  labelledBy?: string;
  ariaLabel?: string;
  scrimId?: string;
  variant?: 'center' | 'side';
  children: ReactNode;
  id?: string;
  className?: string;
  returnFocusTo?: () => HTMLElement | null;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const returnFocusRef = useRef(returnFocusTo);
  returnFocusRef.current = returnFocusTo;
  const backClosesRef = useRef(backCloses);
  backClosesRef.current = backCloses;
  const reachRef = useRef(reach);
  reachRef.current = reach;
  const onGoneRef = useRef(onGone);
  onGoneRef.current = onGone;
  // The scrim carries data-state: its exit (the sheet sliding out, its dark layer fading) ends the closing state. A sheet
  // covers the page, so it counts in the overlay store while on screen or leaving.
  const scrim = useRef<HTMLDivElement>(null);
  const presence = usePresence(open, exitMs(DUR.sheet), { ref: scrim, covers: true });
  const shown = useLastOpen(children, open);
  const grab = useRef<HTMLButtonElement>(null);
  useSheetDrag({ open, scrim, sheet: panel, grab, titleId: ariaLabel ? null : labelledBy ?? titleId, onClose });
  const wasOnScreen = useRef(false);
  useEffect(() => {
    if (!presence && wasOnScreen.current) onGoneRef.current?.();
    wasOnScreen.current = presence !== null;
  }, [presence]);

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    // Android's Back closes the sheet, instead of moving the page under it. This needs no history entry, so closing
    // with a button spends no Back step. Browsers without CloseWatcher (Safari, Firefox) carry on as before.
    const Watcher = (window as Window & { CloseWatcher?: new () => { onclose: (() => void) | null; destroy: () => void } }).CloseWatcher;
    const watcher = Watcher && backClosesRef.current?.() !== false ? new Watcher() : null;
    if (watcher) watcher.onclose = () => onCloseRef.current();
    // Focus the sheet itself: screen readers announce its name, and no button shows a focus ring
    // before the reader has pressed a key. Tab then reaches the first control.
    const node = panel.current;
    const beside = () => (reachRef.current ? document.querySelector(reachRef.current) : null);
    if (!beside()?.contains(opener)) node?.focus();
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onCloseRef.current(); return; } // preventDefault: the watcher would close it again
      if (event.key !== 'Tab' || !panel.current) return;
      // Round the sheet's controls, and through what is left in reach. Only what is shown: the handle is hidden on wider screens.
      const parts = [panel.current, beside()]
        .map((part) => Array.from(part?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []).filter((el) => el.getClientRects().length > 0))
        .filter((items) => items.length > 0);
      const back = event.shiftKey, here = document.activeElement;
      const at = back && here === panel.current ? 0 : parts.findIndex((items) => items[back ? 0 : items.length - 1] === here);
      const next = parts[(at + 1) % parts.length];
      if (at < 0 || !next) return; // not at an edge: the browser's own Tab
      event.preventDefault();
      next[back ? next.length - 1 : 0].focus();
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      watcher?.destroy();
      document.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = overflow;
      // Focus already sent elsewhere (say, to the search box a voice result filled) stays where it is.
      const now = document.activeElement;
      if (now && now !== document.body && !node?.contains(now)) return;
      const target = returnFocusRef.current?.() ?? opener;
      if (target && target !== document.body) target.focus();
    };
  }, [open]);

  if (!presence) return null;
  const closing = presence === 'closing';
  return (
    <div ref={scrim} id={scrimId} className={cx('ui-scrim', variant === 'side' && 'ui-scrim--side', 'motion-fade')} data-state={presence} inert={closing}
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div
        ref={panel}
        id={id}
        role={closing ? undefined : 'dialog'}
        aria-modal={closing || !modal ? undefined : true}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabel ? undefined : labelledBy ?? titleId}
        tabIndex={-1}
        className={cx('ui-sheet', variant === 'side' && 'ui-sheet--side', className)}
      >
        <button ref={grab} type="button" className="ui-sheet-grab" aria-label="Close" onClick={onClose} />
        {!labelledBy && !ariaLabel && <h2 id={titleId} className={hideTitle ? 'ui-visually-hidden' : 'ui-sheet-title'}>{title}</h2>}
        {shown}
      </div>
    </div>
  );
}
