// The Duel's progress rules (src/duel/progress.ts): IST days, won days, the streak and the day Play opens.
// Usage: npx tsx scripts/test-duel-progress.ts
import { RULES_ID } from '../src/duel/engine';
import { afterFirst, duelAction, duelLine, duelSubLine, entryVisible, matchingSave, newcomer, todayDuel } from '../src/duel/platform/web/entry';
import type { ClientSchedule, Platform, Storage } from '../src/duel/platform/types';
import { addDays, bestFor, calendarMonth, FIRST, FIRST_KEY, guideDone, istToday, monthRange, playDate, readResults, streak, wonDays, type DuelResult } from '../src/duel/progress';
import { endFirst, skipFirst } from '../src/duel/ui/guide/tips';
import { parsePath } from '../src/duel/ui/router';

let failures = 0;
function check(label: string, ok: boolean, detail?: unknown) {
  if (ok) console.log(`✓ ${label}`);
  else { failures++; console.error(`✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}

const r = (date: string, you: number, quill: number): DuelResult => ({ date, puzzle: 'p0002.v1', you, quill, at: `${date}T10:00:00Z` });
const won = (...dates: string[]) => new Set(dates);

// ── Dates ──
check('IST day before 18:30 UTC', istToday(new Date('2026-11-03T18:29:00Z')) === '2026-11-03');
check('IST day after 18:30 UTC', istToday(new Date('2026-11-03T18:31:00Z')) === '2026-11-04');
check('addDays back over February', addDays('2026-03-01', -1) === '2026-02-28');
check('addDays over the year', addDays('2026-12-31', 1) === '2027-01-01');

// ── Results ──
check('no results stored', readResults(null).length === 0 && readResults('x').length === 0);
check('malformed rows dropped', readResults([{ date: 'bad' }, { ...r('2026-11-01', 5, 3), date: '1 Nov' }, 7, null]).length === 0);
check('a valid row survives', readResults([r('2026-11-01', 5, 3)]).length === 1);
check('a non-finite score is dropped', readResults([{ ...r('2026-11-01', 5, 3), you: 'x' }]).length === 0);

// ── Won days ──
const w = wonDays([r('2026-11-01', 40, 41), r('2026-11-02', 41, 41), r('2026-11-03', 30, 41), r('2026-11-03', 50, 41)]);
check('a loss and a tie are not wins', !w.has('2026-11-01') && !w.has('2026-11-02'));
check('a later win of a lost day is', w.has('2026-11-03'));

// ── Streak ──
const three = won('2026-11-02', '2026-11-03', '2026-11-04');
check('streak ending today', streak(three, '2026-11-04') === 3);
check('streak still shows while today is open', streak(three, '2026-11-05') === 3);
check('streak gone after a missed day', streak(three, '2026-11-06') === 0);
check('a gap breaks it', streak(won('2026-11-02', '2026-11-04'), '2026-11-04') === 1);
check('across a month end', streak(won('2026-10-30', '2026-10-31', '2026-11-01'), '2026-11-01') === 3);
check('no wins', streak(won(), '2026-11-04') === 0);

// ── Which day Play opens ──
const sched = ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05'];
check('today scheduled and open → today', playDate(sched, won(), '2026-11-04') === '2026-11-04');
check('today won → latest open past day', playDate(sched, won('2026-11-04', '2026-11-03'), '2026-11-04') === '2026-11-02');
check('everything won → today', playDate(sched, won(...sched), '2026-11-05') === '2026-11-05');
check('today unscheduled → latest open scheduled past day',
  playDate(['2026-11-01', '2026-11-02', '2026-11-03'], won('2026-11-03'), '2026-11-06') === '2026-11-02');
check('empty schedule → today', playDate([], won(), '2026-11-04') === '2026-11-04');
check('a future day is never picked', playDate(['2026-11-10'], won(), '2026-11-04') === '2026-11-04');
check('schedule order does not matter', playDate(['2026-11-02', '2026-11-01'], won(), '2026-11-06') === '2026-11-02');

// ── The way in: who sees it before launch ──
const vis = (o: Partial<Parameters<typeof entryVisible>[0]>) => entryVisible({ launched: false, vercelEnv: undefined, host: 'localhost', seen: false, ...o });
check('production: hidden', !vis({ vercelEnv: 'production', host: 'panna-ashen.vercel.app' }));
check('production, opened /play once: shown', vis({ vercelEnv: 'production', host: 'panna-ashen.vercel.app', seen: true }));
check('a preview deploy: shown', vis({ vercelEnv: 'preview', host: 'panna-git-x.vercel.app' }));
check('the production host without the env: hidden', !vis({ host: 'panna-ashen.vercel.app' }));
check('localhost: shown', vis({}));
check('launched: shown', vis({ vercelEnv: 'production', host: 'panna-ashen.vercel.app', launched: true }));

// ── The Today card's state ──
function mem(entries: Record<string, unknown> = {}): Storage {
  const m = new Map(Object.entries(entries).map(([k, v]) => [k, JSON.stringify(v)]));
  return {
    get: <T>(k: string) => (m.has(k) ? JSON.parse(m.get(k)!) as T : null),
    has: (k) => m.has(k), set: (k, v) => { m.set(k, JSON.stringify(v)); }, remove: (k) => { m.delete(k); },
  };
}
const T = '2026-11-04';
const SCHED = { dates: { '2026-11-02': 'p0002.v1', '2026-11-03': 'p0003.v1', [T]: 'p0004.v1' }, files: {} };
const save = (puzzleId: string, you: number, quill: number, over = false) => ({ puzzleId, puzzleVersion: 1, rules: RULES_ID, seed: 1, log: [], startedAt: '', score: { you, quill }, over });
const G = `panna_duel_game:${T}`;
/** Someone who has finished or skipped the first duel. */
const known = (entries: Record<string, unknown> = {}) => mem({ panna_duel_guide: { coach: true, tips: [] }, ...entries });
let td = todayDuel(T, SCHED, known());
check('card: no save → new, a daily', td.state === 'new' && !td.practice);
td = todayDuel(T, SCHED, known({ [G]: save('p0004', 24, 19) }));
check('card: a game under way → playing 24 to 19', td.state === 'playing' && td.you === 24 && td.quill === 19, td);
td = todayDuel(T, SCHED, mem({ [G]: save('p0004', 55, 41, true), panna_duel_results: [r(T, 55, 41), r('2026-11-03', 50, 40)] }));
check('card: won today → won, next is the latest open day', td.state === 'won' && td.you === 55 && td.next === '2026-11-02', td);
check('card: the streak counts today and yesterday', td.streak === 2, td.streak);
td = todayDuel(T, SCHED, mem({ [G]: save('p0004', 38, 41, true), panna_duel_results: [r(T, 38, 41)] }));
check('card: lost → over 38 to 41', td.state === 'over' && td.you === 38 && td.quill === 41, td);
td = todayDuel(T, SCHED, known({ [G]: save('p0004', 40, 40, true) }));
check('card: a tie is over, not won', td.state === 'over' && td.you === 40, td);
td = todayDuel(T, SCHED, mem({ [G]: save('p0004', 3, 2), panna_duel_results: [r(T, 55, 41)] }));
check('card: replaying a won day keeps the win', td.state === 'won' && td.you === 55 && td.replaying, td);
td = todayDuel(T, SCHED, known({ [G]: save('p0004', 50, 40, true) }));
check('card: a won save without its result row still counts as won', td.state === 'won' && td.you === 50, td);
td = todayDuel(T, { ...SCHED, dates: { ...SCHED.dates, [T]: 'p0004.v2' } }, known({ [G]: save('p0004', 24, 19) }));
check('card: a save of an older version → new', td.state === 'new', td);
td = todayDuel(T, SCHED, known({ [G]: { ...save('p0004', 24, 19), rules: 'older' } }));
check('card: a save from other rules → new, as the game starts afresh', td.state === 'new', td);
td = todayDuel(T, null, known({ [G]: { ...save('p0004', 24, 19), rules: 'older' } }));
check('card: a save from other rules → new, even with the schedule unknown', td.state === 'new', td);
td = todayDuel('2026-11-05', SCHED, mem({ panna_duel_results: [r('2026-11-03', 50, 40)] }));
check('card: no puzzle today but an open past daily → next is that day', td.state === 'new' && td.practice && td.next === '2026-11-04', td);
td = todayDuel(T, SCHED, known({ [G]: save('p0001', 24, 19) }));
check("card: a practice save on a day that now has its daily → new", td.state === 'new' && !td.practice, td);
td = todayDuel(T, { dates: {}, files: {} }, known());
check('card: today unscheduled → practice', td.state === 'new' && td.practice);
td = todayDuel(T, { dates: {}, files: {} }, known({ [G]: save('p0001', 30, 20, true) }));
check('card: a won practice game → won, no next', td.state === 'won' && td.practice && td.next === null, td);
td = todayDuel(T, null, known({ [G]: save('p0004', 24, 19) }));
check("card: schedule unknown → today's save is trusted", td.state === 'playing' && !td.practice, td);
td = todayDuel(T, SCHED, known({ [G]: { junk: true } }));
check('card: a broken save → new', td.state === 'new');

// ── Someone new to the game: their way in is the first duel ──
const F = `panna_duel_game:${FIRST}`, moved = [{ t: 'pass' }];
const first = (you: number, quill: number, over = false, log: unknown[] = moved) => ({ ...save('first', you, quill, over), log });
check('new: nothing stored', newcomer(mem(), T) && newcomer(mem({ panna_duel_guide: { coach: false, tips: ['hint'] } }), T) && newcomer(mem({ panna_duel_guide: 'junk' }), T));
check('new: not once the first duel is finished or skipped', !newcomer(known(), T) && guideDone({ coach: true }) && !guideDone(null) && !guideDone({ coach: 'yes' }));
check('new: not with a finished daily, won or lost', !newcomer(mem({ panna_duel_results: [r('2026-11-02', 10, 41)] }), T));
check('new: not once the first duel is over, even if the page closed before it said so', !newcomer(mem({ [F]: first(29, 21, true) }), T));
check('new: still so in the middle of the first duel', newcomer(mem({ [F]: first(7, 2) }), T));
check('new: a move made on that day keeps it, a deal only looked at does not', !newcomer(mem({ [G]: { ...save('p0004', 3, 2), log: moved } }), T) && newcomer(mem({ [G]: save('p0004', 0, 0) }), T));
check('new: …and that is about that day alone', newcomer(mem({ [G]: { ...save('p0004', 3, 2), log: moved } }), '2026-11-02'));
td = todayDuel(T, SCHED, mem());
check('card: someone new → the first duel', td.state === 'first' && !td.playing && duelLine(td) === 'A two-minute word duel' && JSON.stringify(duelAction(td)) === JSON.stringify({ href: '/play/game/first', label: 'Play your first duel' }) && /small crossword/.test(duelSubLine(td) ?? ''), td);
td = todayDuel(T, SCHED, mem({ [F]: first(7, 2) }));
check('card: …under way → its score, and Continue', td.state === 'first' && td.playing && duelLine(td) === 'You lead 7 to 2' && duelAction(td)?.label === 'Continue your first duel' && duelAction(td)?.href === '/play/game/first', td);
td = todayDuel(T, SCHED, mem({ [F]: first(0, 0, false, []) }));
check('card: …only looked at → as if new', td.state === 'first' && !td.playing, td);
td = todayDuel(T, SCHED, mem({ [F]: { ...first(7, 2), rules: 'older' } }));
check('card: …saved under other rules → as if new', td.state === 'first' && !td.playing && td.you === 0, td);
td = todayDuel(T, SCHED, mem({ [F]: first(21, 29, true) }));
check('card: the first duel over → today’s', td.state === 'new' && duelLine(td) === 'Today’s puzzle is ready', td);
check('card: no first duel where nobody is led to it', todayDuel(T, SCHED, mem(), false).state === 'new');
check('card: the schedule unknown → still the first duel, which needs none', todayDuel(T, null, mem()).state === 'first');
check('first: the save key is its puzzle\'s', matchingSave(first(7, 2), FIRST_KEY) !== null);
{
  const storage = mem({ panna_duel_guide: { coach: false, tips: ['hint'] } }), sent: string[] = [];
  const platform = { storage, track: (name: string, props: Record<string, unknown>) => { sent.push([name, ...Object.values(props)].join(':')); } } as unknown as Platform;
  skipFirst(platform);
  skipFirst(platform);
  check('first: skipping it is kept, along with the tips read', JSON.stringify(storage.get('panna_duel_guide')) === '{"coach":true,"tips":["hint"]}' && !newcomer(storage, T), storage.get('panna_duel_guide'));
  check('first: …and counted once', sent.join() === 'duel_progress:first:skipped', sent);
  const other = mem();
  endFirst(other);
  check('first: so is finishing it', guideDone(other.get('panna_duel_guide')) && !newcomer(other, T));
  // Cookies blocked, or a full phone: nothing is kept, and still nobody may be led back to it for ever.
  const blocked: Storage = { get: () => null, has: () => false, set() {}, remove() {} };
  check('first: …and where the browser keeps nothing, this visit remembers', newcomer(blocked, T) && (endFirst(blocked), !newcomer(blocked, T)) && newcomer(mem(), T));
}
{
  const after = (store: Record<string, unknown> = {}, sched: ClientSchedule | null = SCHED, asked?: string) => afterFirst(sched, mem(store), T, asked);
  check('after the first duel: today’s', JSON.stringify(after()) === JSON.stringify({ date: T, href: `/play/game/${T}` }), after());
  check('…or the day a link was for', after({}, SCHED, '2026-11-03').date === '2026-11-03', after({}, SCHED, '2026-11-03'));
  const ended = { dates: { '2026-11-02': 'p0002.v1', '2026-11-03': 'p0003.v1' }, files: {} };
  check('…or, with none today, the latest day still open, whatever the link said', after({}, ended).date === '2026-11-03' && after({}, ended, T).date === '2026-11-03' && after({}, ended, '2026-11-02').date === '2026-11-02', [after({}, ended), after({}, ended, T)]);
  check('…dealt afresh when that game is over', after({ [G]: { ...save('p0004', 9, 30, true), log: moved } }).href === `/play/game/${T}?fresh=1`, after({ [G]: { ...save('p0004', 9, 30, true), log: moved } }));
  check('…and the day itself while the schedule can’t be loaded', after({}, null).date === T && after({}, null, '2026-11-03').date === '2026-11-03');
}

// The calendar
{
  const res = (date: string, you: number, quill: number): DuelResult => ({ date, puzzle: 'p0002.v1', you, quill, at: 'x' });
  const days = (from: number, to: number, m = '2026-10') => Array.from({ length: to - from + 1 }, (_, i) => `${m}-${String(from + i).padStart(2, '0')}`);
  const none = () => null;
  const m = calendarMonth('2026-10', days(5, 31), [res('2026-10-07', 30, 20), res('2026-10-08', 20, 30), res('2026-10-09', 25, 25)], none, '2026-10-20');
  const kind = (d: number) => m.coins[d - 1].kind;
  check('calendar: one coin per day of the month', m.coins.length === 31 && m.coins[30].date === '2026-10-31', m.coins.length);
  check('calendar: before the first scheduled date → blank', kind(4) === 'blank');
  check('calendar: a won day', kind(7) === 'won');
  check('calendar: a lost day stays open', kind(8) === 'open');
  check('calendar: a tie stays open', kind(9) === 'open');
  check('calendar: today', kind(20) === 'today');
  check('calendar: after today → future', kind(21) === 'future');
  check('calendar: the most recent open past day', kind(19) === 'latest-open' && kind(18) === 'open', [kind(19), kind(18)]);
  check('calendar: won/total counts scheduled days only', m.won === 1 && m.total === 27, m);
  check('calendar: a part-blank month earns no seal', !calendarMonth('2026-10', days(5, 31), days(5, 31).map(d => res(d, 2, 1)), none, '2026-11-20').sealed);
  check('calendar: a fully won month is sealed', calendarMonth('2026-10', days(1, 31), days(1, 31).map(d => res(d, 2, 1)), none, '2026-11-20').sealed);
  const won = calendarMonth('2026-10', days(1, 31), [res('2026-10-20', 2, 1)], none, '2026-10-20');
  check('calendar: today won is won, and the day before is the latest open', won.coins[19].kind === 'won' && won.coins[18].kind === 'latest-open');
  const ring = calendarMonth('2026-10', days(1, 31), [], d => (d === '2026-10-20' ? 0.4 : null), '2026-10-20');
  check('calendar: a game under way shows its progress', ring.coins[19].progress === 0.4 && ring.coins[18].progress === null);
  const gap = calendarMonth('2026-12', days(1, 29, '2026-12'), [], none, '2026-12-31');
  check('calendar: today without a daily stays blank', gap.coins[30].kind === 'blank' && gap.coins[28].kind === 'latest-open');
  check('best: the highest win across replays', JSON.stringify(bestFor([res('2026-10-07', 30, 20), res('2026-10-07', 52, 40), res('2026-10-07', 41, 39)], '2026-10-07')) === '{"you":52,"quill":40}');
  check('best: a lower replay after does not lower it', bestFor([res('2026-10-07', 52, 40), res('2026-10-07', 30, 20)], '2026-10-07')?.you === 52);
  check('best: losses do not count', bestFor([res('2026-10-07', 20, 30)], '2026-10-07') === null);
  check('months: the first scheduled month to today', JSON.stringify(monthRange(['2026-11-02', '2026-09-01'], '2026-11-05')) === '{"first":"2026-09","last":"2026-11"}');
  check('months: no schedule → this month only', JSON.stringify(monthRange([], '2026-11-05')) === '{"first":"2026-11","last":"2026-11"}');
}

// A save the calendar may trust (Review Focus 3)
{
  const s = (over: Record<string, unknown> = {}) => ({ puzzleId: 'p0002', puzzleVersion: 1, rules: RULES_ID, seed: 1, log: [], startedAt: '', score: { you: 3, quill: 1 }, over: false, ...over });
  check('save: matches its key', matchingSave(s(), 'p0002.v1') !== null);
  check('save: a republished version does not', matchingSave(s(), 'p0002.v2') === null);
  check('save: other rules do not', matchingSave(s({ rules: 'older' }), 'p0002.v1') === null);
  check('save: no score does not', matchingSave(s({ score: undefined }), 'p0002.v1') === null);
  check('save: junk does not', matchingSave({ junk: true }, 'p0002.v1') === null && matchingSave(null, 'p0002.v1') === null);
  check('save: with no key known, trusted', matchingSave(s(), null) !== null);
}

// Routes
check('route: /play is the home', (parsePath('/play', '2026-11-01') as { screen: string }).screen === 'home');
check('route: /play/settings', (parsePath('/play/settings', '2026-11-01') as { screen: string }).screen === 'settings');
check('route: /play/how', (parsePath('/play/how/', '2026-11-01') as { screen: string }).screen === 'how');

if (failures) { console.error(`\n${failures} failed`); process.exit(1); }
console.log('\nAll duel progress checks passed.');
