// The file that ties the Play app to this site (public/.well-known/assetlinks.json). Without a match for the key an
// install was signed with, Android shows Panna inside a browser bar.
// Usage: npx tsx scripts/test-assetlinks.ts
import { existsSync, readFileSync } from 'node:fs';
import { TWA_PACKAGE } from '../src/lib/surface';

// The keys an install of Panna can carry. All are public. Google's three are in Play Console → Protected with Play →
// Play Store protection → Manage Play app signing → "Copy all certificate fingerprints".
const KEYS = {
  'the upload key (builds installed straight from the PC)': '6B:08:3A:7C:C9:11:B9:FB:0B:60:72:C5:38:78:F3:68:27:84:07:8D:E6:96:8C:E2:61:A2:E8:4C:14:00:EA:7C',
  'Play signing key, the one in Google\'s own snippet': 'C3:D3:7A:2A:C6:92:7E:DA:58:7F:30:F0:AD:D1:E4:B4:F4:73:90:3C:A0:AF:69:E4:3E:43:AE:D9:A3:E9:96:70',
  'Play signing key, second of three': '9E:B2:7D:0E:99:36:9B:B0:B6:4A:1D:D1:BB:A2:CD:17:53:B7:8C:A8:FE:2A:FE:DA:A9:EF:73:6A:E2:66:CB:63',
  'Play signing key, third of three': 'C6:61:A0:CD:2B:E8:A2:B5:9B:C3:D9:E9:1C:46:52:AE:AE:8F:02:CA:6E:EB:70:54:5E:FF:C8:D7:19:96:5A:DB',
};

let checks = 0, failures = 0;
function check(label: string, ok: boolean, detail?: unknown) {
  checks++;
  if (ok) console.log(`✓ ${label}`);
  else { failures++; console.error(`✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}

const FILE = 'public/.well-known/assetlinks.json';
check(`${FILE} exists`, existsSync(FILE));
if (existsSync(FILE)) {
  const list = JSON.parse(readFileSync(FILE, 'utf8'));
  check('one statement', Array.isArray(list) && list.length === 1, list);
  const { relation, target } = list[0];
  check('it lets the app open this site\'s addresses, and nothing more', JSON.stringify(relation) === '["delegate_permission/common.handle_all_urls"]', relation);
  check('it names an Android app', target.namespace === 'android_app', target.namespace);
  check('the package is the one the site knows the app by', target.package_name === TWA_PACKAGE, target.package_name);
  const prints: string[] = target.sha256_cert_fingerprints;
  check('every fingerprint is a SHA-256 in capitals with colons', prints.every((p) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(p)), prints);
  for (const [name, print] of Object.entries(KEYS)) check(`has ${name}`, prints.includes(print));
  check('and no other key', prints.length === Object.keys(KEYS).length && new Set(prints).size === prints.length, prints);
}

console.log(`${checks} checks, ${failures} failures`);
if (failures) process.exit(1);
