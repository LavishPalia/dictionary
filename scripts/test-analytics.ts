// Usage counts, the pure parts (src/lib/analytics-core.ts): where counting runs, Do Not Track, the switch's setting,
// nicknames, and the URL scrub that keeps looked-up words on the device. The browser side is test-analytics-browser.mjs.
// Usage: npx tsx scripts/test-analytics.ts
import fs from 'node:fs';
import vm from 'node:vm';
import { duelShareUrl, taggedUrl, wordShareText, wordShareUrl } from '../src/lib/share';
import {
  analyticsTarget, browserSaysNo, launchedFrom, nicknameFor, NICK_COLOURS, NICK_THINGS, scrubEvent, scrubPath, scrubUrl,
  SCREEN_PATH, TEST_TOKEN, usageCountsOn, campaignFrom, UTM_KEYS, uuidv7, beaconIdentity, bootstrapFor, beaconPicks, beaconBody,
  deviceHints, SESSION_IDLE_MS, BOT_UA, likelyBot,
} from '../src/lib/analytics-core';
import { DEFAULT_BLOCKED_UA_STRS } from '@posthog/core/utils';

let checks = 0, failures = 0;
function check(label: string, ok: boolean, detail?: unknown) {
  checks++;
  if (ok) console.log(`✓ ${label}`);
  else { failures++; console.error(`✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// ── Where counting runs ──
const build = (o: Partial<Parameters<typeof analyticsTarget>[0]>) => analyticsTarget({ deployEnv: '', token: '', previewFlag: '', testSwitch: false, ...o });
check('production with the token counts', eq(build({ deployEnv: 'production', token: 'phc_x' }), { env: 'production', token: 'phc_x' }));
check('production without the token: nothing', build({ deployEnv: 'production' }) === null);
check('production ignores the test switch', eq(build({ deployEnv: 'production', token: 'phc_x', testSwitch: true }), { env: 'production', token: 'phc_x' }));
check('production without a token ignores the test switch too', build({ deployEnv: 'production', testSwitch: true }) === null);
check('a preview without the flag: nothing', build({ deployEnv: 'preview', token: 'phc_x' }) === null);
check('a preview with the flag but no token: nothing', build({ deployEnv: 'preview', previewFlag: '1' }) === null);
check('a preview with the flag and the token counts as preview', eq(build({ deployEnv: 'preview', token: 'phc_x', previewFlag: '1' }), { env: 'preview', token: 'phc_x' }));
check('a preview never takes the test switch', build({ deployEnv: 'preview', testSwitch: true }) === null);
check('a local build: nothing, even with a token', build({ token: 'phc_x', previewFlag: '1' }) === null);
check('a local build with the test switch counts as test, with the test token', eq(build({ testSwitch: true, token: 'phc_real' }), { env: 'test', token: TEST_TOKEN }));
check('Vercel development: nothing', build({ deployEnv: 'development', token: 'phc_x', testSwitch: true }) === null);

// ── Do Not Track and GPC ──
check('DNT 1 says no', browserSaysNo({ doNotTrack: '1' }));
check('DNT yes (old Firefox) says no', browserSaysNo({ doNotTrack: 'yes' }));
check('window.doNotTrack (old Edge/Safari) says no', browserSaysNo({ doNotTrack: null }, { doNotTrack: '1' }));
check('GPC says no', browserSaysNo({ globalPrivacyControl: true }));
check('DNT 0 or unset is fine', !browserSaysNo({ doNotTrack: '0' }) && !browserSaysNo({}) && !browserSaysNo(undefined));

// ── The switch's setting ──
check('no settings: on', usageCountsOn({}) && usageCountsOn(null) && usageCountsOn('junk'));
check('analytics: false is off', !usageCountsOn({ analytics: false, lighting: 'day' }));
check('anything but false is on', usageCountsOn({ analytics: true }) && usageCountsOn({ analytics: 'false' }));

// ── Nicknames ──
const word = /^[A-Z][a-z]+$/;
check('64 colours, all distinct single words', NICK_COLOURS.length === 64 && new Set(NICK_COLOURS).size === 64 && NICK_COLOURS.every((w) => word.test(w)));
check('64 animals or objects, all distinct single words', NICK_THINGS.length === 64 && new Set(NICK_THINGS).size === 64 && NICK_THINGS.every((w) => word.test(w)));
check('no word is in both lists', NICK_COLOURS.every((c) => !(NICK_THINGS as readonly string[]).includes(c)));
const id = '019a6f2e-4b1c-7d3e-9f80-2a1b3c4d53f2';
check('the same ID always gets the same nickname', nicknameFor(id) === nicknameFor(id) && nicknameFor(id) === nicknameFor(String(id)));
check('a nickname reads "Colour Thing tag", the tag being the ID\'s last 3 characters', /^[A-Z][a-z]+ [A-Z][a-z]+ 3f2$/.test(nicknameFor(id)), nicknameFor(id));
const ids = Array.from({ length: 3000 }, (_, i) => `019a6f2e-4b1c-7d3e-9f80-${(0x10000000 + i * 7919).toString(16)}`);
const pairs = new Set(ids.map((i) => nicknameFor(i).split(' ').slice(0, 2).join(' ')));
check('3,000 IDs spread over many name pairs (> 1,800 of 4,096)', pairs.size > 1800, pairs.size);
const colours = new Set(ids.map((i) => nicknameFor(i).split(' ')[0]));
const things = new Set(ids.map((i) => nicknameFor(i).split(' ')[1]));
check('every colour and every thing gets used', colours.size === 64 && things.size === 64, { colours: colours.size, things: things.size });
check('a short or odd ID still gets a readable name', /^[A-Z][a-z]+ [A-Z][a-z]+ ab$/.test(nicknameFor('ab')) && /^[A-Z][a-z]+ [A-Z][a-z]+$/.test(nicknameFor('')));
check('the nickname is stable across runs (pinned)', nicknameFor('0192f1d0-0000-7000-8000-000000000abc') === nicknameFor('0192f1d0-0000-7000-8000-000000000abc') && nicknameFor('x') === 'Blush Tiger x', nicknameFor('x'));

// ── The URL scrub ──
check('/word/serendipity → /word/[word]', scrubPath('/word/serendipity') === '/word/[word]');
check('/word/a%20cappella → /word/[word]', scrubPath('/word/a%20cappella') === '/word/[word]');
check('/page/412 → /page/[n]', scrubPath('/page/412') === '/page/[n]');
check('/learn, / and /play unchanged', scrubPath('/learn') === '/learn' && scrubPath('/') === '/' && scrubPath('/play') === '/play');
check('a Duel date and puzzle become patterns', scrubPath('/play/2026-11-05') === '/play/[date]' && scrubPath('/duel/p/p0067.v1.json') === '/duel/p/[puzzle].json', [scrubPath('/play/2026-11-05'), scrubPath('/duel/p/p0067.v1.json')]);
check('a full URL keeps its origin, loses its (untagged) query and hash', scrubUrl('https://panna-ashen.vercel.app/word/camel?x=1#top') === 'https://panna-ashen.vercel.app/word/[word]');
check('a share launch loses the shared text', scrubUrl('https://panna-ashen.vercel.app/?share_text=my%20secret%20camel') === 'https://panna-ashen.vercel.app/');
check('a bare path with a query is scrubbed', scrubUrl('/page/9?v=abc') === '/page/[n]');
check('an outside referrer keeps only its address, not its search', scrubUrl('https://www.google.com/search?q=camel+meaning+in+hindi') === 'https://www.google.com/search');
check('junk becomes empty, empty stays empty', scrubUrl('not a url') === '' && scrubUrl('') === '');
check('PostHog keeps $direct (no referrer) as it is', scrubUrl('$direct') === '$direct');
check('the Play app\'s android-app:// referrer keeps its scheme and package, not "null"',
  scrubUrl('android-app://app.panna.dictionary/') === 'android-app://app.panna.dictionary'
  && scrubUrl('android-app://com.google.android.gm/https/mail.google.com/x?q=1') === 'android-app://com.google.android.gm',
  [scrubUrl('android-app://app.panna.dictionary/'), scrubUrl('android-app://com.google.android.gm/https/mail.google.com/x?q=1')]);
check('a scheme with no host becomes empty', scrubUrl('mailto:someone@example.com') === '', scrubUrl('mailto:someone@example.com'));

// ── Campaign tags ──
check('the five utm tags are kept, in order, whatever order they came in',
  scrubUrl('https://x.app/?utm_term=t&utm_content=c&utm_campaign=diwali&utm_medium=social&utm_source=insta') === 'https://x.app/?utm_source=insta&utm_medium=social&utm_campaign=diwali&utm_content=c&utm_term=t',
  scrubUrl('https://x.app/?utm_term=t&utm_content=c&utm_campaign=diwali&utm_medium=social&utm_source=insta'));
check('a share launch keeps its utm tags and loses the shared text, title and link',
  scrubUrl('https://x.app/?share_text=my%20secret%20camel&share_title=camel&share_url=https%3A%2F%2Fa.b%2Fcamel&utm_source=whatsapp&utm_campaign=launch') === 'https://x.app/?utm_source=whatsapp&utm_campaign=launch',
  scrubUrl('https://x.app/?share_text=my%20secret%20camel&share_title=camel&share_url=https%3A%2F%2Fa.b%2Fcamel&utm_source=whatsapp&utm_campaign=launch'));
check('other keys go, utm or not (gclid, fbclid, utm_id, q, voice)',
  scrubUrl('https://x.app/word/camel?gclid=abc&fbclid=def&utm_id=9&q=camel&voice=1&utm_medium=cpc#x') === 'https://x.app/word/[word]?utm_medium=cpc');
check('a tag value is cut to 64 characters', scrubUrl(`https://x.app/?utm_campaign=${'a'.repeat(100)}`) === `https://x.app/?utm_campaign=${'a'.repeat(64)}`);
check('an empty tag is dropped, and a query of nothing kept leaves no "?"', scrubUrl('https://x.app/page/4?utm_source=&v=2') === 'https://x.app/page/[n]');
check('a bare path keeps its tags too', scrubUrl('/page/9?share_text=camel&utm_source=yt#top') === '/page/[n]?utm_source=yt');
check('a tag value with spaces or Hindi stays encoded and whole', scrubUrl('https://x.app/?utm_campaign=दिवाली%20sale') === `https://x.app/?utm_campaign=${encodeURIComponent('दिवाली').replace(/%20/g, '+')}+sale`,
  scrubUrl('https://x.app/?utm_campaign=दिवाली%20sale'));
check('campaignFrom reads the tags (trimmed, cut, in order) and nothing else',
  JSON.stringify(campaignFrom('?share_text=camel&utm_medium=%20social%20&utm_source=insta&utm_campaign=')) === JSON.stringify({ utm_source: 'insta', utm_medium: 'social' }));
check('campaignFrom of no query is empty', JSON.stringify(campaignFrom('')) === '{}' && UTM_KEYS.length === 5);
const tagged = scrubEvent({
  properties: {
    $current_url: 'https://x.app/?share_text=camel&utm_source=insta', utm_source: 'insta', utm_campaign: 'diwali',
    $session_entry_url: 'https://x.app/?share_text=camel&utm_source=insta', $session_entry_utm_source: 'insta',
    ph_keyword: 'camel meaning in hindi', $search_engine: 'google',
  },
  $set_once: { $initial_utm_source: 'insta', $initial_current_url: 'https://x.app/word/camel?utm_source=insta', $initial_ph_keyword: 'camel' },
});
check('the scrub keeps PostHog\'s utm_*, $initial_utm_* and $session_entry_utm_* properties',
  tagged?.properties?.utm_source === 'insta' && tagged?.properties?.utm_campaign === 'diwali' && tagged?.properties?.$session_entry_utm_source === 'insta' && tagged?.$set_once?.$initial_utm_source === 'insta', tagged);
check('…and the tags inside its addresses, without the share text',
  tagged?.properties?.$current_url === 'https://x.app/?utm_source=insta' && tagged?.$set_once?.$initial_current_url === 'https://x.app/word/[word]?utm_source=insta', tagged);
check('the search-engine keyword PostHog reads from a referrer is dropped in every form', !/camel/.test(JSON.stringify(tagged)) && tagged?.properties?.$search_engine === 'google', tagged);

const event = scrubEvent({
  event: '$pageview',
  properties: {
    $current_url: 'https://x.app/word/camel?share_text=camel', $pathname: '/word/camel', $referrer: 'https://x.app/page/12?q=camel',
    $referring_domain: 'x.app', $session_entry_url: 'https://x.app/?share_text=hello', $prev_pageview_pathname: '/page/77',
    title: 'Camel — Panna', $title: 'Camel', screen: 'word', saved_words: 4,
    $set: { $current_url: 'https://x.app/word/camel' }, $set_once: { $initial_current_url: 'https://x.app/word/camel', $initial_pathname: '/word/camel', $initial_referrer: 'https://www.google.com/search?q=camel' },
  },
  $set: { $current_url: 'https://x.app/word/camel', name: 'Indigo Owl 3f2' },
  $set_once: { $initial_referrer: 'https://www.google.com/search?q=camel', $initial_current_url: 'https://x.app/page/5?share_text=camel' },
});
const text = JSON.stringify(event);
check('a scrubbed event holds no word, page number or query anywhere', !/camel|hello|\/page\/\d|\/page\/12|\/page\/77|share_text|\?q=/i.test(text), text);
check('the scrub keeps what it should', event?.properties?.$referring_domain === 'x.app' && event?.properties?.screen === 'word' && event?.properties?.saved_words === 4 && event?.$set?.name === 'Indigo Owl 3f2');
check('page titles are dropped', !('title' in (event?.properties ?? {})) && !('$title' in (event?.properties ?? {})));
check('a null event passes through', scrubEvent(null) === null);

// ── Screens and launches ──
check('every screen counts under a pattern with no word or number', Object.values(SCREEN_PATH).every((p) => p === scrubPath(p) && !/\d/.test(p)));
check('launches map to share / voice / shortcut / normal', launchedFrom('share') === 'share' && launchedFrom('voice') === 'voice' && launchedFrom('open') === 'shortcut' && launchedFrom('missing') === 'normal' && launchedFrom(undefined) === 'normal');

// ── Before PostHog loads: the beacon ──
const T0 = Date.UTC(2026, 11, 10, 6, 0, 0);
const idA = uuidv7(T0, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
check('uuidv7 is a version-7 UUID with the variant bits', /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(idA), idA);
check('uuidv7 carries its time (as PostHog reads a bootstrap session\'s start from it)', parseInt(idA.replace(/-/g, '').slice(0, 12), 16) === T0);
check('uuidv7s sort by time', uuidv7(T0 + 1, [0]) > uuidv7(T0, [255, 255, 255, 255, 255, 255, 255, 255, 255, 255]));
let made = 0;
const mint = () => `id-${++made}`;
const fresh = beaconIdentity(null, null, T0, mint);
check('a first visit: a device ID and a session are made, and kept for PostHog', fresh.distinctId === 'id-1' && fresh.sessionId === 'id-2' && eq(fresh.boot, { id: 'id-1', sid: 'id-2', sidAt: T0 }), fresh);
const again = beaconIdentity(null, fresh.boot, T0 + 60_000, mint);
check('a second beacon before PostHog loads: the same device and session', again.distinctId === 'id-1' && again.sessionId === 'id-2' && again.boot.sidAt === T0 + 60_000, again);
const later = beaconIdentity(null, again.boot, T0 + 60_000 + SESSION_IDLE_MS, mint);
check('after 30 idle minutes: the same device, a new session', later.distinctId === 'id-1' && later.sessionId === 'id-3', later);
const known = { distinct_id: 'ph-device', $device_id: 'ph-device', $sesid: [T0 - 5 * 60_000, 'ph-session', T0 - 20 * 60_000] };
const kept = beaconIdentity(known, null, T0, mint);
check('a device PostHog knows keeps its ID and its live session, and nothing is made', kept.distinctId === 'ph-device' && kept.sessionId === 'ph-session' && !kept.boot.id && !kept.boot.sid, kept);
const stale = { ...known, $sesid: [T0 - SESSION_IDLE_MS - 1, 'ph-session', T0 - 3_600_000] };
const restarted = beaconIdentity(stale, null, T0, mint);
check('PostHog\'s session gone idle: its device ID, a new session', restarted.distinctId === 'ph-device' && restarted.sessionId === 'id-4' && restarted.boot.sid === 'id-4' && !restarted.boot.id, restarted);
check('junk in PostHog\'s state reads as nothing saved', beaconIdentity({ distinct_id: 5, $sesid: 'x' }, null, T0, mint).distinctId === 'id-5');

check('bootstrap: our device ID while PostHog has none, and our live session', eq(bootstrapFor(null, fresh.boot, T0 + 1000), { distinctID: 'id-1', sessionID: 'id-2' }));
check('bootstrap: nothing of ours once PostHog has a device ID and a newer session', eq(bootstrapFor(known, { id: 'id-1', sid: 'id-2', sidAt: T0 - 10 * 60_000 }, T0), {}));
check('bootstrap: our newer session over PostHog\'s idle one, never our device over its device', eq(bootstrapFor(stale, restarted.boot, T0 + 1000), { sessionID: 'id-4' }));
check('bootstrap: our session not after 30 idle minutes', eq(bootstrapFor(null, fresh.boot, T0 + SESSION_IDLE_MS), { distinctID: 'id-1' }));
check('bootstrap: nothing without a beacon', eq(bootstrapFor(null, null, T0), {}));

const q = (name: string) => ({ kind: 'event', name });
check('the beacon takes the first page view and page_ready, nothing else', eq(beaconPicks([{ kind: 'person' }, q('word_looked_up'), q('$pageview'), q('page_ready'), q('$pageview')]), [2, 3]));
check('…or left_before_ready when page_ready isn\'t there', eq(beaconPicks([q('left_before_ready'), q('$pageview')]), [0, 1]));
check('…page_ready over left_before_ready if both wait', eq(beaconPicks([q('$pageview'), q('left_before_ready'), q('page_ready')]), [0, 2]));
check('…and nothing from a queue without them', eq(beaconPicks([{ kind: 'person' }, q('search_opened')]), []));
const wire = [{ event: '$pageview', uuid: 'u', timestamp: new Date(T0).toISOString(), properties: { token: 't', distinct_id: 'd', note: 'हिंदी' } }];
const body = beaconBody(wire);
check('the beacon body is posthog-js\'s own form: data=<base64 JSON>, UTF-8 kept', body.startsWith('data=') && Buffer.from(decodeURIComponent(body.slice(5)), 'base64').toString('utf8') === JSON.stringify(wire));
check('device hints: the connection type and memory where given, nothing odd', eq(deviceHints({ connection: { effectiveType: '3g' }, deviceMemory: 4 }), { connection: '3g', device_memory: 4 })
  && eq(deviceHints({ connection: { effectiveType: 'wifi<script>' }, deviceMemory: 'lots' }), {}) && eq(deviceHints(undefined), {}));

// The beacon skips bots as posthog-js does: the same list (this fails when a posthog-js update changes it).
check('BOT_UA is posthog-js\'s own bot list', eq([...BOT_UA].sort(), [...DEFAULT_BLOCKED_UA_STRS].sort()), DEFAULT_BLOCKED_UA_STRS.filter((s: string) => !BOT_UA.includes(s)));
check('bots: Googlebot, a headless Chrome, Lighthouse and an automated browser are bots',
  likelyBot({ userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' })
  && likelyBot({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/120.0 Safari/537.36' })
  && likelyBot({ userAgent: 'Mozilla/5.0 Chrome/120 Safari/537.36', userAgentData: { brands: [{ brand: 'HeadlessChrome' }] } })
  && likelyBot({ userAgent: 'Mozilla/5.0 Chrome/120 Safari/537.36', webdriver: true }));
check('bots: a phone (a Cubot too) and a desktop browser are not',
  !likelyBot({ userAgent: 'Mozilla/5.0 (Linux; Android 13; CUBOT KingKong 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36', webdriver: false })
  && !likelyBot({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36 Edg/120.0' })
  && !likelyBot(undefined));

// ── The service worker never keeps /relay ──
// public/sw.js run in a sandbox with just enough of a worker's globals to reach cacheFor.
const swSource = fs.readFileSync('public/sw.js', 'utf8');
const sandbox: Record<string, unknown> = { self: { location: { origin: 'https://x.app' }, addEventListener: () => {} }, URL, Request: class {}, console };
vm.runInNewContext(`${swSource}\nthis.__cacheFor = cacheFor; this.__isRelay = isRelay;`, sandbox);
const cacheFor = sandbox.__cacheFor as (u: URL) => string | null;
const isRelay = sandbox.__isRelay as (u: URL) => boolean;
check('sw.js: cacheFor never caches /relay/', ['/relay/e/', '/relay/i/v0/e/?compression=gzip-js', '/relay/static/x.js', '/relay/array/phc/config.js', '/relay/decide/'].every((p) => cacheFor(new URL(`https://x.app${p}`)) === null));
check('sw.js: /relay is recognised (so warm and fetch skip it), /relayed is not', isRelay(new URL('https://x.app/relay/e/')) && isRelay(new URL('https://x.app/relay')) && !isRelay(new URL('https://x.app/relayed')));
check('sw.js: warm() and the fetch handler both skip /relay', /isRelay\(u\)\) return;/.test(swSource) && /url\.origin !== self\.location\.origin \|\| isRelay\(url\)\) return;/.test(swSource));
check('sw.js: other addresses still cache as before', cacheFor(new URL('https://x.app/api/page/3?v=1')) === 'panna-book-v1' && cacheFor(new URL('https://x.app/_next/static/a.js')) === 'panna-static-v1');

const eqJ = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// Share links (src/lib/share.ts)
check('share: a word link is the word page, tagged', wordShareUrl('https://panna.app', 'ice cream') === 'https://panna.app/word/ice%20cream?utm_source=share&utm_medium=reader&utm_campaign=word', wordShareUrl('https://panna.app', 'ice cream'));
check('share: the Duel link is /play, tagged', duelShareUrl('https://panna.app') === 'https://panna.app/play?utm_source=share&utm_medium=reader&utm_campaign=duel');
check('share: a tagged link reads back as its campaign', eqJ(campaignFrom(new URL(taggedUrl('https://x.app', '/play', 'duel')).search), { utm_source: 'share', utm_medium: 'reader', utm_campaign: 'duel' }));
check('share: the text is the word and its Hindi', wordShareText({ headword: 'camel', meaning_hi: 'ऊँट' }) === 'camel — ऊँट');

console.log(`\n${checks - failures}/${checks} checks passed`);
process.exit(failures ? 1 : 0);
