// Where Panna is running (src/lib/surface.ts): inside the Play app (a Trusted Web Activity), as an installed web app, or
// in a browser tab; and when the Credits modal links to the Play listing (src/lib/play-store.ts).
// The browser side (no install offer inside the Play app, the Credits link) is test-first-visit-browser.mjs and
// test-privacy-browser.mjs.
// Usage: npx tsx scripts/test-surface.ts
import { readSurface, TWA_PACKAGE } from '../src/lib/surface';
import { playStoreLink } from '../src/lib/play-store';

let checks = 0, failures = 0;
function check(label: string, ok: boolean, detail?: unknown) {
  checks++;
  if (ok) console.log(`✓ ${label}`);
  else { failures++; console.error(`✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}

const at = (o: Partial<Parameters<typeof readSurface>[0]>) => readSurface({ referrer: '', standalone: false, remembered: null, pkg: TWA_PACKAGE, ...o });

// ── The surface ──
check(`android-app://${TWA_PACKAGE} referrer, not standalone: twa`, at({ referrer: `android-app://${TWA_PACKAGE}/` }) === 'twa', at({ referrer: `android-app://${TWA_PACKAGE}/` }));
check(`android-app://${TWA_PACKAGE} with no slash: twa`, at({ referrer: `android-app://${TWA_PACKAGE}` }) === 'twa');
check('android-app://com.other.app: not twa', at({ referrer: 'android-app://com.other.app/' }) !== 'twa', at({ referrer: 'android-app://com.other.app/' }));
check('a package that only starts with ours: not twa', at({ referrer: `android-app://${TWA_PACKAGE}.other/` }) !== 'twa');
check('empty referrer, remembered twa: twa', at({ remembered: 'twa' }) === 'twa');
check('empty referrer, standalone: pwa', at({ standalone: true }) === 'pwa', at({ standalone: true }));
check('https://google.com/, not standalone: browser', at({ referrer: 'https://google.com/' }) === 'browser', at({ referrer: 'https://google.com/' }));
check('a remembered value other than twa is ignored', at({ remembered: 'pwa' }) === 'browser');
check('the TWA referrer wins over standalone', at({ referrer: `android-app://${TWA_PACKAGE}/`, standalone: true }) === 'twa');
check('the package name is a plain Android package', /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(TWA_PACKAGE), TWA_PACKAGE);

// ── The Play Store link in Credits ──
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 6a) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0 Safari/537.36 Edg/150.0';
const URL = 'https://play.google.com/store/apps/details?id=' + TWA_PACKAGE;
check('no Play listing yet: no link', playStoreLink(ANDROID, 'browser') === '');
check('with a listing, Android browser: the link', playStoreLink(ANDROID, 'browser', URL) === URL);
check('…not inside the Play app', playStoreLink(ANDROID, 'twa', URL) === '');
check('…not in the installed web app', playStoreLink(ANDROID, 'pwa', URL) === '');
check('…not on an iPhone', playStoreLink(IPHONE, 'browser', URL) === '');
check('…not on a desktop', playStoreLink(WINDOWS, 'browser', URL) === '');
check('…and only an https address', playStoreLink(ANDROID, 'browser', 'javascript:alert(1)') === '');

console.log(`\n${checks - failures}/${checks} checks passed`);
process.exit(failures ? 1 : 0);
