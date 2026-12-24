// The first duel's guide: one line above the board, in English and Hindi, that says the next thing to do. It is worked out
// from the game on screen, so it stays true when the player does something else, and after a reload.
// The Hindi lines are in the owner's native Hindi check list.
import { apply, type Action, type CellId, type GameState, type Puzzle, type SlotId } from '../../engine';
import { hintCells } from '../controller/selectors';
import type { Pending, Snapshot } from '../controller/types';

/**
 * The deal the guide leads through: your first tiles spell STAR, Professor Quill's answer finishes no word, and your next
 * five all fit at once. test:duel-content pins it, so a change to the rules, Quill or the board that alters it fails there.
 */
export const FIRST_SEED = 4897;
/** The answer the first turn spells: its picture is its clue, and its S is given. */
export const FIRST_WORD: SlotId = 'a:1:1';

export interface GuideLine {
  /** Names the step (the browser tests read it). */
  k: 'tile' | 'next' | 'last' | 'tap' | 'other-tile' | 'wrong-square' | 'submit' | 'scored' | 'his-turn' | 'your-turn' | 'all-five' | 'hint' | 'wrong' | 'stuck' | 'later';
  en: string;
  hi: string;
  /** The square that glows, and the rack slot of the tile that goes there (none when that tile is already on the board). */
  cell?: CellId;
  rackSlot?: number;
  /** Submit is the next thing to press. */
  submit?: true;
}

const endsTurn = (a: Action) => a.t === 'submit' || a.t === 'pass' || a.t === 'swap';

/** The first turn, letter by letter, until its word is on the board. */
function firstTurn(p: Puzzle, state: GameState, pending: Pending[], lifted: number | null): GuideLine {
  const word = p.slots.find(s => s.id === FIRST_WORD)!, rack = state.racks.you;
  const on = (c: CellId) => pending.find(t => t.cell === c);
  const wrong = word.cells.map(on).find(t => t && rack[t.rackSlot] !== p.solution[t.cell]);
  if (wrong) {
    const want = p.solution[wrong.cell], has = rack[wrong.rackSlot];
    return { k: 'wrong-square', en: `That square needs ${want}. Tap the ${has} to take it back.`, hi: `इस खाने में ${want} आएगा। ${has} पर टैप करके उसे वापस लें।` };
  }
  const open = word.cells.filter(c => !state.filled[c] && !on(c));
  if (!open.length) return { k: 'submit', en: `That’s ${word.answer}. Press Submit to score it.`, hi: `${word.answer} बन गया। अंक पाने के लिए Submit दबाएँ।`, submit: true };

  const cell = open[0], letter = p.solution[cell];
  const free = rack.findIndex((l, i) => l === letter && !pending.some(t => t.rackSlot === i));
  const at = free < 0 ? { cell } : { cell, rackSlot: free };
  if (lifted !== null && lifted === free) return { k: 'tap', en: 'Now tap the glowing square.', hi: 'अब चमकते खाने पर टैप करें।', ...at };
  if (lifted !== null && free >= 0) return { k: 'other-tile', en: `That’s ${rack[lifted]}. Pick up ${letter} instead.`, hi: `यह ${rack[lifted]} है। इसकी जगह ${letter} उठाएँ।`, ...at };
  const placed = word.cells.length - open.length - word.cells.filter(c => state.filled[c]).length;
  if (!placed) return { k: 'tile', en: `The clue ⭐ says ${word.answer}. Drag ${letter} to the glowing square.`, hi: `सुराग ⭐ यानी ${word.answer}। ${letter} को चमकते खाने पर खींचें।`, ...at };
  return open.length > 1
    ? { k: 'next', en: `Good! Now ${letter}.`, hi: `बढ़िया! अब ${letter}।`, ...at }
    : { k: 'last', en: `Now ${letter}, to finish ${word.answer}.`, hi: `अब ${letter}, और ${word.answer} पूरा।`, ...at };
}

/** What the tiles just submitted earn, said while the points fly. */
function scored(p: Puzzle, state: GameState, pending: Pending[]): GuideLine {
  const { state: after, events } = apply(p, state, { t: 'submit', place: pending.map(t => ({ ...t })) });
  const tiles = events.flatMap(e => (e.e === 'judged' ? e.tiles : [])), words = events.flatMap(e => (e.e === 'word' ? [e] : []));
  const right = tiles.filter(t => t.ok).length, wrong = tiles.length - right, bonus = words.reduce((n, w) => n + w.points, 0);
  const en: string[] = [], hi: string[] = [];
  if (right) { en.push(`${right} right ${right === 1 ? 'letter' : 'letters'} +${right}`); hi.push(`${right} सही अक्षर +${right}`); }
  if (words.length === 1) {
    const answer = p.slots.find(s => s.id === words[0].slot)!.answer;
    en.push(`${answer} finished +${bonus}`); hi.push(`${answer} पूरा +${bonus}`);
  } else if (words.length) { en.push(`${words.length} words finished +${bonus}`); hi.push(`${words.length} शब्द पूरे +${bonus}`); }
  if (events.some(e => e.e === 'emptyHand')) { en.push('all five +5'); hi.push('पाँचों टाइलें +5'); }
  // Wrong tiles take points only down to 0, before a finished word adds its own (src/duel/engine/score.ts).
  const lost = Math.min(wrong, state.scores.you + right);
  if (wrong) {
    en.push(`${wrong} wrong${lost ? ` −${lost}` : ''}${lost < wrong ? ' (never below 0)' : ''}`);
    hi.push(`${wrong} गलत${lost ? ` −${lost}` : ''}${lost < wrong ? ' (0 से नीचे नहीं)' : ''}`);
  }
  if (!after.over && after.turn === 'quill' && lost === wrong) { en.push('Now Professor Quill plays'); hi.push('अब प्रोफ़ेसर क्विल की बारी'); }
  return { k: 'scored', en: en.join(' · '), hi: hi.join(' · ') };
}

/** The picture clues your tiles can finish, all of them together, as emoji: two at most, so the line stays short. */
function inReach(p: Puzzle, state: GameState): string[] {
  let hand = state.racks.you.filter((l): l is string => l !== null), cells = new Set<CellId>();
  const out: string[] = [];
  for (const s of p.slots) {
    if (s.clue.kind !== 'pic' || !s.clue.img) continue;
    const need = s.cells.filter(c => !state.filled[c]);
    if (!need.length) continue;
    const left = [...hand], fits = need.filter(c => !cells.has(c)).every((c) => {
      const i = left.indexOf(p.solution[c]);
      return i >= 0 && left.splice(i, 1).length === 1;
    });
    if (!fits) continue;
    hand = left;
    cells = new Set([...cells, ...need]);
    out.push(String.fromCodePoint(...s.clue.img.split('-').map(h => parseInt(h, 16))));
    if (out.length === 2) break;
  }
  return out;
}

const HINT: GuideLine = { k: 'hint', en: 'Your tiles go in the glowing squares.', hi: 'आपकी टाइलें चमकते खानों में आएँगी।' };
const HIS_TURN: GuideLine = { k: 'his-turn', en: 'Now Professor Quill plays.', hi: 'अब प्रोफ़ेसर क्विल की बारी।' };

/** The line for this moment. Null: nothing new to say, so the last one stays (while Professor Quill plays), or the game is over. */
export function guideLine(p: Puzzle, { state, pending, lifted, busy, judging, hintOn }: Pick<Snapshot, 'state' | 'pending' | 'lifted' | 'busy' | 'judging' | 'hintOn'>): GuideLine | null {
  if (state.over) return null;
  if (busy) {
    if (judging) return scored(p, state, pending);
    // Said here only after a pass or a swap: after a submit, the points' line has just said it.
    return state.turn === 'quill' && state.log[state.log.length - 1]?.t !== 'submit' ? HIS_TURN : null;
  }
  const ended = state.log.filter(endsTurn), glows = hintOn && hintCells(p, state, pending).length > 0;
  if (!ended.length) {
    const line = firstTurn(p, state, pending, lifted);
    return glows && line.cell !== undefined ? HINT : line; // with Hint on, more than one square glows
  }

  const held = state.racks.you.filter(l => l !== null).length;
  if (pending.length === held) {
    return held === state.racks.you.length
      ? { k: 'all-five', en: 'All five placed! If every one is right, you get 5 extra points.', hi: 'पाँचों टाइलें रख दीं! सब सही हुईं तो 5 अंक और मिलेंगे।', submit: true }
      : { k: 'submit', en: 'All your tiles are placed. Press Submit.', hi: 'आपकी सारी टाइलें रख दी गईं। Submit दबाएँ।', submit: true };
  }
  if (glows) return HINT;
  // Every tile has a square of its own, so when none glows for the ones in hand, a placed tile is on it.
  if (hintOn) return { k: 'wrong-square', en: 'A tile you placed is on the wrong square. Tap it to take it back.', hi: 'आपकी रखी कोई टाइल गलत खाने में है। उस पर टैप करके उसे वापस लें।' };
  const last = ended[ended.length - 1];
  if (last.t !== 'submit') return { k: 'stuck', en: 'Every tile you hold fits somewhere. Hint shows where.', hi: 'आपकी हर टाइल कहीं न कहीं आती है। Hint बताता है कहाँ।' };
  if (last.place.some(t => state.filled[t.cell]?.by !== 'you')) {
    return { k: 'wrong', en: 'A wrong tile costs 1 point and comes back. Hint shows where your tiles go.', hi: 'गलत टाइल पर 1 अंक कटता है और वह लौट आती है। Hint बताता है कि टाइलें कहाँ आएँगी।' };
  }
  if (ended.length === 1) {
    const pics = inReach(p, state), his = state.lastQuill.length ? ['Blue letters are his. ', 'नीले अक्षर उनके हैं। '] : ['', ''];
    return pics.length
      ? { k: 'your-turn', en: `${his[0]}Your turn! Your tiles can finish ${pics.join(' and ')}.`, hi: `${his[1]}अब आपकी बारी! आपकी टाइलों से ${pics.join(' और ')} ${pics.length > 1 ? 'पूरे हो सकते हैं' : 'पूरा हो सकता है'}।` }
      : { k: 'your-turn', en: `${his[0]}Your turn! Every tile you hold fits somewhere.`, hi: `${his[1]}अब आपकी बारी! आपकी हर टाइल कहीं न कहीं आती है।` };
  }
  return { k: 'later', en: 'When the board is full, the higher score wins.', hi: 'बोर्ड भरने पर जिसके अंक ज़्यादा, वही जीता।' };
}
