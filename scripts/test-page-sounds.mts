// The page-turn recordings: the file and its table of parts, which part plays when, and the engine with a stand-in
// AudioContext.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { PAGE_SOUNDS_SRC, TAKES } from '../src/lib/page-sounds';

let failures = 0, total = 0;
function check(label: string, ok: boolean, detail?: unknown) {
  total++;
  if (ok) console.log(`✓ ${label}`);
  else { failures++; console.error(`✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}

// ── The file and its table ──
{
  const file = `public${PAGE_SOUNDS_SRC}`;
  check('the sound file is there and small (80 KB at most)', existsSync(file) && statSync(file).size <= 80_000, existsSync(file) && statSync(file).size);
  check('its sources are noted beside it', readFileSync('public/sounds/SOURCES.txt', 'utf8').includes('CC0'));
  check('eight takes', TAKES.length === 8, TAKES.length);
  const parts = TAKES.flatMap((t) => [t.lift, t.land]);
  const gaps = parts.map((p, i) => p.at - (i ? parts[i - 1].at + parts[i - 1].dur : 0));
  check('0.15 s of silence before every part', gaps.every((g) => Math.abs(g - 0.15) < 0.001), gaps);
  check('each lift is loudest inside itself', TAKES.every((t) => t.lift.peak > 0 && t.lift.peak < t.lift.dur));
}

console.log(`\n${total - failures}/${total} checks passed.`);
if (failures) process.exit(1);
