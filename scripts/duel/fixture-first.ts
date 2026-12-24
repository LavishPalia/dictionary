// One-off: writes data/duel/first.json, the small board a newcomer's first duel is played on (/play/game/first).
// It isn't a daily puzzle: it lives outside data/duel/puzzles, is never scheduled, and wins nothing.
// The guide (src/duel/ui/guide/first.ts) leads through its first turn on a fixed deal, and test:duel-content pins that
// deal: the letters, the given squares and the order of the answers all decide what Professor Quill plays.
// Usage: npx tsx scripts/duel/fixture-first.ts
import { writeFileSync } from 'node:fs';
import type { Clue, Puzzle, Slot } from '../../src/duel/engine/types';
import { firstProblems } from './check';
import { dictionary } from './lib/db';
import { pictures } from './words';

// Four words across and four down, with the clues on a row above and a column to the left.
const ACROSS = ['star', 'hire', 'idea', 'pear'];
const GIVEN = [[1, 1], [2, 2], [4, 4]]; // S of STAR/SHIP, I of HIRE/TIDE, R of PEAR/REAR: no two in one answer
/** Words, or the picture that says it. */
const CLUE: Record<string, { text: string } | { img: string }> = {
  star: { img: '2b50' }, hire: { text: 'Give a job to' }, idea: { text: 'A thought' }, pear: { img: '1f350' },
  ship: { img: '1f6a2' }, tide: { text: 'Sea’s rise and fall' }, area: { text: 'A region' }, rear: { text: 'The back part' },
};

const SIZE = ACROSS.length, COLS = SIZE + 1;
const id = (r: number, c: number) => r * COLS + c;
const N = Array.from({ length: SIZE }, (_, i) => i + 1);

function clueOf(word: string): Clue {
  const c = CLUE[word];
  if (!c) throw new Error(`no clue for ${word}`);
  if ('text' in c) return { kind: 'def', text: c.text, full: c.text };
  const pic = pictures().find(p => p.key === c.img);
  if (!pic) throw new Error(`no picture ${c.img}`);
  return { kind: 'pic', img: c.img, full: `Picture: ${pic.alt}` };
}

const entry = dictionary().prepare('select rowid, definition_en, meaning_hi from entries where normalized = ?');
function slot(dir: 'a' | 'd', cells: number[], word: string, clueCell: number, at: [number, number]): Slot {
  const row = entry.get(word) as { rowid: number; definition_en: string; meaning_hi: string } | undefined;
  if (!row) throw new Error(`${word} is not a Panna word`);
  return { id: `${dir}:${at[0]}:${at[1]}`, dir, cells, answer: word.toUpperCase(), clueCell, clue: clueOf(word), sense: { en: row.definition_en, hi: row.meaning_hi, entryId: row.rowid } };
}

const solution: Record<number, string> = {};
for (const r of N) for (const c of N) solution[id(r, c)] = ACROSS[r - 1][c - 1].toUpperCase();
const slots = [
  ...N.map(r => slot('a', N.map(c => id(r, c)), ACROSS[r - 1], id(r, 0), [r, 1])),
  ...N.map(c => slot('d', N.map(r => id(r, c)), ACROSS.map(w => w[c - 1]).join(''), id(0, c), [1, c])),
];
const clueCells = [...N.map(c => id(0, c)), 0, ...N.map(r => id(r, 0))].sort((a, b) => a - b);

const puzzle: Puzzle = { id: 'first', version: 1, rows: COLS, cols: COLS, solution, clueCells, given: GIVEN.map(([r, c]) => id(r, c)), slots };
const problems = firstProblems(puzzle);
if (problems.length) throw new Error(problems.join('\n'));
writeFileSync('data/duel/first.json', JSON.stringify(puzzle, null, 1) + '\n');
console.log(`first: ${slots.map(s => s.answer).join(' ')}, given ${puzzle.given.map(c => solution[c]).join('')}`);
