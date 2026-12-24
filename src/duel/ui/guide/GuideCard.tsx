import { useEffect, useRef } from 'react';
import type { CellId, Puzzle } from '../../engine';
import type { Snapshot } from '../controller/types';
import type { Stage } from '../fx/stage';
import { picSrc } from '../game/ClueCell';
import { FIRST_SEED, guideLine, type GuideLine } from './first';

/**
 * The first duel's guide at this moment, or null when this game has none (another deal of the board, or another game).
 * `says` is the last line that had something new to say; `now` is null while that one is only being held, so nothing
 * on the board glows as Professor Quill plays.
 */
export function useGuide(p: Puzzle, snap: Snapshot, on: boolean): { says: GuideLine; now: GuideLine | null } | null {
  const guided = on && snap.state.seed === FIRST_SEED;
  const now = guided ? guideLine(p, snap) : null;
  const held = useRef<GuideLine | null>(null);
  if (now || !guided) held.current = now;
  return held.current && { says: held.current, now };
}

/** A line with its clue pictures drawn as they are on the board, not in the device's own emoji. */
const pictured = (line: string) => line.split(/(\p{Extended_Pictographic})/u).map((part, i) =>
  (i % 2 ? <img key={i} src={picSrc(part.codePointAt(0)!.toString(16))} alt={part} draggable={false} /> : part));

/** The guide's line, above the board. Its height is fixed, so the board never moves as the words change. */
export function GuideCard({ line, onSkip }: { line: GuideLine; onSkip: () => void }) {
  // The turns are read out in full as they are played (src/duel/ui/announce.ts).
  const heard = line.k === 'scored' || line.k === 'his-turn';
  return (
    <div className="duel-guidecard" id="duel-guide" data-k={line.k}>
      <div role="status">
        <div aria-hidden={heard || undefined}>
          <p className="coach-en">{pictured(line.en)}</p>
          <p className="coach-hi" lang="hi">{pictured(line.hi)}</p>
        </div>
      </div>
      <button type="button" id="duel-guide-skip" aria-label="Skip the first duel" onClick={onSkip}>Skip</button>
    </div>
  );
}

/** The first move, shown: a see-through tile glides from the rack to the glowing square, over and over. */
export function GuideHand({ stage, letter, from, to }: { stage: Stage; letter: string; from: number; to: CellId }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const tile = el.current, rack = stage.el('rack', from), cell = stage.el('cell', to);
    if (!tile || !rack || !cell) return;
    let glide: Animation | undefined, frame = 0;
    const play = () => {
      const a = rack.getBoundingClientRect(), b = cell.getBoundingClientRect(), s = b.width / a.width;
      const at = (r: DOMRect, scale: number) => `translate3d(${r.left + (r.width - a.width) / 2}px,${r.top + (r.height - a.height) / 2}px,0) scale(${scale})`;
      glide?.cancel();
      glide = tile.animate([
        { transform: at(a, 1), opacity: 0 },
        { transform: at(a, 1.08), opacity: 0.8, offset: 0.14 },
        { transform: at(b, s), opacity: 0.8, offset: 0.62 },
        { transform: at(b, s), opacity: 0, offset: 0.8 },
        { transform: at(b, s), opacity: 0 },
      ], { duration: 2600, delay: 700, iterations: Infinity, easing: 'ease-in-out' });
    };
    // Told once at the start, and again whenever the board or the rack takes another size, or the window does: a phone's
    // address bar coming and going moves them without resizing them.
    const again = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(play); };
    const watch = new ResizeObserver(again);
    watch.observe(rack);
    watch.observe(cell);
    addEventListener('resize', again);
    return () => { watch.disconnect(); removeEventListener('resize', again); cancelAnimationFrame(frame); glide?.cancel(); };
  }, [stage, from, to]);
  return <div className="duel-tile duel-guidehand" ref={el} aria-hidden="true"><span className="lt">{letter}</span></div>;
}
