// Checks the desk scene's pure parts (src/lib/desk.ts): the lamp's geometry and what a device remembers.
// Usage: npx tsx scripts/test-desk.ts
import { readDesk, writeDesk, aimToScene, BOOK_DEFAULT_AIM, BOOK_HEAD_MIN, BOOK_REACH, bookLampFits, fitBookReach, shadeBox, shadeReachBox, clampScene, DEFAULT_AIM, lampGeometry, parseDesk, PHONE_POOL, sceneToAim, SCENE_H, SCENE_W, TODAY_REACH, type LampReach } from '../src/lib/desk';

let checks = 0, failures = 0;
function check(label: string, ok: boolean, detail?: unknown) {
  checks++;
  if (ok) console.log(`✓ ${label}`);
  else { failures++; console.error(`✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}

check('the scene is 940 × 400', SCENE_W === 940 && SCENE_H === 400);
const far = lampGeometry({ x: 2000, y: 2000 }), near = lampGeometry({ x: -2000, y: -2000 });
check('the shade’s pivot stays within its reach (x 130–205, y 45–100)', far.px === 205 && far.py === 100 && near.px === 130 && near.py === 45, { far, near });
check('the shade never reaches the book (its cloth starts at x 288)', [0, 0.5, 1].every((fy) => [0, 0.5, 1].every((fx) => lampGeometry({ x: fx * 940, y: fy * 400 }).px + 74 + 8 < 288)));
const mid = lampGeometry(aimToScene(DEFAULT_AIM));
check('the pivot leans toward the aim', lampGeometry({ x: 800, y: 200 }).px > mid.px && lampGeometry({ x: 300, y: 200 }).px < mid.px);
check('the shade points at the aim', Math.abs(Math.atan2(200 - mid.py, 0.53 * 940 - mid.px) - mid.ang) < 0.05, mid);
check('the mouth is 66 units along the shade', Math.abs(Math.hypot(mid.mx - mid.px, mid.my - mid.py) - 66) < 1e-9);
check('the pool is never smaller than 90', lampGeometry({ x: 230, y: 100 }).r === 90 && mid.r >= 90);
check('the pool grows with distance', lampGeometry({ x: 800, y: 360 }).r > mid.r);

check('aim fractions round-trip through scene units', JSON.stringify(sceneToAim(aimToScene({ x: 0.25, y: 0.75 }))) === JSON.stringify({ x: 0.25, y: 0.75 }));
check('a dragged aim stays inside the scene', JSON.stringify(clampScene({ x: -50, y: 900 })) === JSON.stringify({ x: 20, y: 388 }) && JSON.stringify(clampScene({ x: 2000, y: 0 })) === JSON.stringify({ x: 920, y: 40 }));

check('stored junk reads as nothing', JSON.stringify(parseDesk('x')) === '{}' && JSON.stringify(parseDesk(null)) === '{}' && JSON.stringify(parseDesk([1])) === '{}');
check('a valid state reads back', JSON.stringify(parseDesk({ aim: { x: 0.5, y: 0.2 }, light: 'A', noted: true })) === JSON.stringify({ aim: { x: 0.5, y: 0.2 }, light: 'A', noted: true }));
check('an aim outside 0–1 or not numbers is dropped', parseDesk({ aim: { x: 1.5, y: 0.2 } }).aim === undefined && parseDesk({ aim: { x: '0.5', y: 0.2 } }).aim === undefined);
check('an unknown light version is dropped', parseDesk({ light: 'C' }).light === undefined);
check('noted must be true to count', parseDesk({ noted: 'yes' }).noted === undefined);

// ── the Book page's lamp: bookAim, a custom reach, and where the lamp fits ──
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
check('bookAim reads back like aim', same(parseDesk({ bookAim: { x: 0.25, y: 0.28 } }).bookAim, { x: 0.25, y: 0.28 }));
check('a bookAim outside 0–1 or not numbers is dropped', parseDesk({ bookAim: { x: 1.2, y: 0 } }).bookAim === undefined && parseDesk({ bookAim: { x: '0.5', y: '0.5' } }).bookAim === undefined);
const both = parseDesk({ aim: { x: 0.5, y: 0.5 }, bookAim: { x: 0.1, y: 0.1 } });
check('aim and bookAim are independent', same(both.aim, { x: 0.5, y: 0.5 }) && same(both.bookAim, { x: 0.1, y: 0.1 }));
check('the Book defaults', same(BOOK_DEFAULT_AIM, { x: 0.25, y: 0.28 }) && same(PHONE_POOL, { x: 0.45, y: 0.23 }));
check('lampGeometry(t) is lampGeometry(t, TODAY_REACH) on a grid', [0, 0.5, 1].every((fy) => [0, 0.5, 1].every((fx) => {
  const t = { x: fx * 940, y: fy * 400 };
  return same(lampGeometry(t), lampGeometry(t, TODAY_REACH));
})));
const reach: LampReach = { x: [-120, -40], y: [-80, -20], rest: { x: -80, y: -50 }, origin: { x: 0, y: 0 }, lean: 0.12, leanY: 0.08 };
const rf = lampGeometry({ x: 5000, y: 5000 }, reach), rn = lampGeometry({ x: -5000, y: -5000 }, reach);
check('a custom reach clamps the pivot', rf.px === -40 && rf.py === -20 && rn.px === -120 && rn.py === -80, { rf, rn });
const view = { w: 400, h: 300 }, spread = { left: 100, top: 100, right: 300, bottom: 200 };
check('a lamp inside the view and clear of the spread fits', bookLampFits({ left: 10, top: 10, right: 60, bottom: 90 }, [spread], view));
check('a lamp touching the spread does not fit', !bookLampFits({ left: 60, top: 120, right: 100, bottom: 160 }, [spread], view));
check('a lamp partly outside the view does not fit', !bookLampFits({ left: -5, top: 10, right: 40, bottom: 60 }, [spread], view) && !bookLampFits({ left: 350, top: 10, right: 410, bottom: 60 }, [spread], view));

// ── the Book page's reach: the shade (74 units along its angle, ± 38 across) never covers the spread or the left arrow ──
const shadeOf = (t: { x: number; y: number }) => {
  const g = lampGeometry(t, BOOK_REACH); const c = Math.cos(g.ang), s = Math.sin(g.ang);
  const pts = [0, 74].flatMap((a) => [-38, 38].map((k) => ({ x: g.px + a * c - k * s, y: g.py + a * s + k * c })));
  return { left: Math.min(...pts.map((p) => p.x)), right: Math.max(...pts.map((p) => p.x)), top: Math.min(...pts.map((p) => p.y)), bottom: Math.max(...pts.map((p) => p.y)) };
};
type Box = { left: number; right: number; top: number; bottom: number };
const hits = (b: Box, r: Box) => b.left <= r.right && b.right >= r.left && b.top <= r.bottom && b.bottom >= r.top;
const SPREAD_Q = { left: 0, top: 0, right: Infinity, bottom: Infinity }, LEFT_ARROW = { left: -52, top: 288, right: -12, bottom: 352 };
const aims = [[0, 0], [1120, 0], [0, 640], [1120, 640], [BOOK_DEFAULT_AIM.x * 1120, BOOK_DEFAULT_AIM.y * 640]].map(([x, y]) => ({ x, y }));
const bad = aims.map((t) => ({ t, b: shadeOf(t) })).filter(({ b }) => hits(b, SPREAD_Q) || hits(b, LEFT_ARROW));
check('the Book lamp’s shade stays off the spread and the left arrow at every corner', Boolean(BOOK_REACH) && bad.length === 0, bad);
const g0 = BOOK_REACH && lampGeometry({ x: 280, y: 179 }, BOOK_REACH);
check('the Book lamp’s light comes from the left of the spread and slants down-right', Boolean(g0) && g0.px < 0 && g0.mx < 0 && g0.ang > 0 && g0.ang < Math.PI / 2, g0);

// ── fitting the Book lamp to the gutter (spread units; the cover reaches 14 units left of the spread) ──
const within = (b: Box, r: Box) => b.left >= r.left - 0.06 && b.right <= r.right + 0.06 && b.top >= r.top - 0.06 && b.bottom <= r.bottom + 0.06;
// Measured gutters: [name, spread scale k, the spread's left edge in px, the left arrow's top in px]; the header ends 28 px above the spread.
for (const [name, k, left, arrowTop] of [['1440 × 900', 1, 133, 388], ['1430 × 900', 1, 128, 388], ['1400 × 900', 1, 113, 388], ['1280 × 800', 0.977, 67, 381], ['1024 × 768', 0.776, 56, 324]] as const) {
  const free = { left: -left / k, right: -14, top: -28 / k, bottom: (arrowTop - 100) / k };
  const f = fitBookReach(free, [8 / k, 4 / k]);
  const u = f && shadeReachBox(1120, 640, f.reach);
  const inset = f && { left: free.left + f.margin, right: free.right - f.margin, top: free.top + f.margin, bottom: free.bottom - f.margin };
  check(`${name}: the lamp fits the gutter (head ${f?.scale}, margin ${f ? (f.margin * k).toFixed(0) : '-'} px)`, Boolean(f && u && inset && within(u, inset) && f.scale >= BOOK_HEAD_MIN && f.scale <= 1), { free, f, u });
  const m = f && lampGeometry({ x: 280, y: 179.2 }, f.reach);
  check(`${name}: its light comes from up and to the left of the resting pool`, Boolean(m && m.mx < 0 && m.my < 179.2), m);
  if (k === 1 && left >= 128) check(`${name}: at least 8 px from the book and the header`, (f?.margin ?? 0) * k >= 8, f?.margin);
}
const wide = fitBookReach({ left: -373, right: -14, top: -28, bottom: 288 }, [8, 4]);
check('a wide gutter gets the full-size head, turning freely', wide?.scale === 1 && wide.angle === null && wide.squash === 1, wide);
check('no room at all: no lamp', fitBookReach({ left: -30, right: -14, top: -28, bottom: 288 }, [8, 4]) === null);
const half = shadeBox({ x: 600, y: 300 }, { ...BOOK_REACH, scale: 0.5 }), full = shadeBox({ x: 600, y: 300 }, BOOK_REACH);
check('a half-size head has a box half as big', Math.abs((half.right - half.left) * 2 - (full.right - full.left)) < 2 && Math.abs((half.bottom - half.top) * 2 - (full.bottom - full.top)) < 2, { half, full });
const gHalf = lampGeometry({ x: 600, y: 300 }, { ...BOOK_REACH, scale: 0.5 });
check('a half-size head has its mouth half as far from the hinge', Math.abs(Math.hypot(gHalf.mx - gHalf.px, gHalf.my - gHalf.py) - 33) < 1e-9);
const steep = lampGeometry({ x: 1120, y: 0 }, { ...BOOK_REACH, angle: [Math.PI / 3, Math.PI] });
check('an angle floor keeps the head steep', Math.abs(steep.ang - Math.PI / 3) < 1e-9);

// A failed save is kept for the visit, but only until storage works again.
{
  const mem = new Map<string, string>(); let broken = true;
  (globalThis as any).localStorage = { getItem: (k: string) => mem.get(k) ?? null, removeItem: (k: string) => { mem.delete(k); },
    setItem: (k: string, v: string) => { if (broken) throw new Error('full'); mem.set(k, v); } };
  writeDesk({ light: 'B' });
  check('a failed save is still read back within the visit', readDesk().light === 'B');
  broken = false;
  writeDesk({ light: 'A' });
  mem.set('panna_desk', JSON.stringify({ light: 'B', noted: true }));
  check('once storage works again, what it holds is read, not the old failed save', readDesk().light === 'B' && readDesk().noted === true, readDesk());
}

console.log(`\nDesk:${checks - failures}/${checks} checks passed.`);
if (failures) process.exit(1);
