// The first duel for its browser tests: its puzzle, whole games of it, and every line its guide says in many of them.
import { readFileSync } from 'node:fs';
import { emptyCells, RULES_ID, type GameState, type Puzzle } from '../../src/duel/engine';
import { FIRST } from '../../src/duel/progress';
import { GameController } from '../../src/duel/ui/controller/controller';
import { FIRST_SEED, guideLine, type GuideLine } from '../../src/duel/ui/guide/first';
import { playGame } from './play';

export const FIRST_PUZZLE = JSON.parse(readFileSync('data/duel/first.json', 'utf8')) as Puzzle;

/** The same numbers every run, from 0 up to 1. */
export function dice(seed: number): () => number {
  let r = seed;
  return () => (r = (r * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
}

/** A game as the browser stores it. */
export const savedGame = (state: GameState) => ({
  puzzleId: FIRST_PUZZLE.id, puzzleVersion: FIRST_PUZZLE.version, rules: RULES_ID, seed: state.seed, log: state.log, startedAt: '2026-01-01T00:00:00Z', score: state.scores, over: state.over,
});

/** A finished game that ends the way asked for. */
export function finishedFirst(wanted: 'win' | 'loss') {
  for (let seed = 1; seed < 2000; seed++) {
    const { state } = playGame(FIRST_PUZZLE, seed, wanted === 'win' ? 1 : 0.25, dice(seed)), { you, quill } = state.scores;
    if (state.over && (wanted === 'win' ? you > quill : you < quill)) return savedGame(state);
  }
  throw new Error(`no ${wanted} found`);
}

/** The guide's lines over `games` games of its deal at each of three skills, longest first. */
export async function guideLines(games = 60): Promise<GuideLine[]> {
  const lines = new Map<string, GuideLine>();
  const play = async (skill: number, rand: () => number) => {
    const kept = new Map<string, unknown>();
    const platform = {
      storage: { get: (k: string) => kept.get(k) ?? null, has: (k: string) => kept.has(k), set: (k: string, v: unknown) => { kept.set(k, structuredClone(v)); }, remove: (k: string) => { kept.delete(k); } },
      help: { balance: () => ({ hint: 0, word: 0 }), spend: () => true, earn() {} }, net: { enqueue() {} },
    };
    const note = () => { const l = guideLine(FIRST_PUZZLE, c.snapshot()); if (l) lines.set(l.en, l); };
    const c: GameController = new GameController(FIRST_PUZZLE, FIRST, platform as never, { resolve: async () => note(), arrive: async () => note(), toast() {} } as never, { seed: FIRST_SEED });
    c.subscribe(note);
    note();
    for (let i = 0; i < 40 && !c.snapshot().state.over; i++) {
      if (rand() < 0.1) await c.hint();
      const { state } = c.snapshot(), tiles = 1 + Math.floor(rand() * 5);
      state.racks.you.forEach((l, slot) => {
        if (l === null || slot >= tiles) return;
        if (rand() < 0.3) { c.lift(slot); c.lift(null); }
        const open = emptyCells(FIRST_PUZZLE, state).filter(x => !c.snapshot().pending.some(t => t.cell === x));
        const right = open.find(x => FIRST_PUZZLE.solution[x] === l);
        const cell = rand() < skill && right !== undefined ? right : open[Math.floor(rand() * open.length)];
        if (cell !== undefined) c.place(slot, cell);
      });
      if (rand() < 0.1) await c.pass(); else await c.submit();
    }
  };
  for (const skill of [1, 0.8, 0.4]) for (let i = 0; i < games; i++) await play(skill, dice(skill * 1000 + i));
  return [...lines.values()].sort((a, b) => b.en.length + b.hi.length - a.en.length - a.hi.length);
}
