// Usage counts, the pure parts: when counting runs, the reader's nickname, and the URL scrub that keeps every looked-up
// word on the device. No DOM and no PostHog here, so scripts/test-analytics.ts can check all of it in Node.
// The browser side (loading PostHog, the queue, the switch) is src/lib/analytics.ts.

/** The deploys counting runs on. 'test' is a local build with the browser tests' switch set (never a Vercel deploy). */
export type AnalyticsEnv = 'production' | 'preview' | 'test';

export interface AnalyticsBuild {
  /** VERCEL_ENV at build time: 'production', 'preview', 'development', or '' off Vercel. */
  deployEnv: string;
  /** NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN. */
  token: string;
  /** NEXT_PUBLIC_ANALYTICS_PREVIEW: '1' lets a preview deploy count, for testing on real PostHog. */
  previewFlag: string;
  /** The browser tests' switch (localStorage), honoured only off Vercel. */
  testSwitch: boolean;
}

/** The token a test run uses: the tests answer every /relay request themselves, so it never reaches PostHog. */
export const TEST_TOKEN = 'phc_panna_test';

/** Where counting runs, and with which token; null means nothing loads and nothing is sent. */
export function analyticsTarget(b: AnalyticsBuild): { env: AnalyticsEnv; token: string } | null {
  if (b.deployEnv === 'production') return b.token ? { env: 'production', token: b.token } : null;
  if (b.deployEnv === 'preview') return b.token && b.previewFlag === '1' ? { env: 'preview', token: b.token } : null;
  if (b.deployEnv === '' && b.testSwitch) return { env: 'test', token: TEST_TOKEN };
  return null;
}

/** Do Not Track or Global Privacy Control: the browser asks not to be tracked, so counting stays off. */
export function browserSaysNo(nav: { doNotTrack?: string | null; globalPrivacyControl?: boolean } | undefined, win?: { doNotTrack?: string | null }): boolean {
  if (!nav) return false;
  const dnt = nav.doNotTrack ?? win?.doNotTrack;
  return dnt === '1' || dnt === 'yes' || nav.globalPrivacyControl === true;
}

/** The reader's choice in panna_settings: on unless `analytics` is false (it is only ever written as false). */
export function usageCountsOn(settings: unknown): boolean {
  return !(settings && typeof settings === 'object' && (settings as { analytics?: unknown }).analytics === false);
}

// ── Nicknames ──
// A colour and an animal or object, from a hash of the device's random ID, plus the ID's last 3 characters:
// "Indigo Owl 3f2". 64 × 64 = 4,096 pairs; the tag keeps look-alikes apart, and PostHog tells readers apart by ID anyway.
export const NICK_COLOURS = [
  'Amber', 'Apricot', 'Aqua', 'Ash', 'Azure', 'Beige', 'Berry', 'Blush', 'Bronze', 'Cedar', 'Cherry', 'Cinnamon',
  'Citrus', 'Clay', 'Cobalt', 'Copper', 'Coral', 'Cream', 'Crimson', 'Cyan', 'Dusky', 'Ebony', 'Emerald', 'Fern',
  'Golden', 'Graphite', 'Hazel', 'Henna', 'Honey', 'Indigo', 'Ivory', 'Jade', 'Jasmine', 'Lavender', 'Lemon', 'Lilac',
  'Lime', 'Mango', 'Maroon', 'Mint', 'Misty', 'Mocha', 'Moss', 'Ochre', 'Olive', 'Opal', 'Peach', 'Pearl', 'Pine',
  'Plum', 'Rose', 'Ruby', 'Rust', 'Saffron', 'Sage', 'Sandal', 'Sapphire', 'Scarlet', 'Silver', 'Slate', 'Teal',
  'Topaz', 'Turmeric', 'Violet',
] as const;
export const NICK_THINGS = [
  'Owl', 'Kite', 'Peacock', 'Parrot', 'Myna', 'Sparrow', 'Heron', 'Crane', 'Swan', 'Koel', 'Hornbill', 'Kingfisher',
  'Tiger', 'Elephant', 'Deer', 'Fox', 'Otter', 'Panda', 'Squirrel', 'Rabbit', 'Tortoise', 'Dolphin', 'Whale', 'Gecko',
  'Firefly', 'Butterfly', 'Dragonfly', 'Bee', 'Lotus', 'Lamp', 'Lantern', 'Quill', 'Inkpot', 'Compass', 'Comet', 'Star',
  'Moon', 'Cloud', 'River', 'Pebble', 'Feather', 'Leaf', 'Banyan', 'Neem', 'Marigold', 'Kettle', 'Teacup', 'Bell',
  'Drum', 'Flute', 'Sitar', 'Veena', 'Anchor', 'Lighthouse', 'Harbour', 'Meadow', 'Mountain', 'Island', 'Monsoon',
  'Rainbow', 'Sunbird', 'Bulbul', 'Robin', 'Falcon',
] as const;

/** FNV-1a, 32 bits: a fixed, well-spread hash, the same in every browser. */
function fnv1a(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** The made-up name for a device ID: always the same for the same ID. */
export function nicknameFor(id: string): string {
  const h = fnv1a(id);
  const colour = NICK_COLOURS[h % NICK_COLOURS.length];
  const thing = NICK_THINGS[(h >>> 16) % NICK_THINGS.length];
  const tag = id.replace(/[^0-9a-z]/gi, '').slice(-3).toLowerCase();
  return tag ? `${colour} ${thing} ${tag}` : `${colour} ${thing}`;
}

// ── The URL scrub ──
// Every address that leaves the device is a pattern: /word/serendipity → /word/[word], /page/412 → /page/[n], a Duel
// date → [date], no hash, and of the query only the five campaign tags (a share launch carries the shared text in its
// query: every other key is dropped, and that text with it).

/** The campaign tags kept, in this order: they say which link brought the reader, never what they looked up. */
export const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'] as const;
export type Campaign = Partial<Record<(typeof UTM_KEYS)[number], string>>;
/** The longest tag value kept. */
export const UTM_MAX = 64;

/** The campaign tags in a query string ('?a=1&utm_source=x') or URLSearchParams, in UTM_KEYS order, each cut to
 * UTM_MAX characters. Empty ones are left out. */
export function campaignFrom(search: string | URLSearchParams): Campaign {
  const params = typeof search === 'string' ? new URLSearchParams(search) : search;
  const out: Campaign = {};
  for (const key of UTM_KEYS) {
    const value = params.get(key)?.trim();
    if (value) out[key] = value.slice(0, UTM_MAX);
  }
  return out;
}

/** The kept tags as a query string: '' or '?utm_source=…'. */
function campaignQuery(search: string | URLSearchParams): string {
  const kept = new URLSearchParams(campaignFrom(search) as Record<string, string>).toString();
  return kept ? `?${kept}` : '';
}

/** One path, as a pattern. */
export function scrubPath(path: string): string {
  if (/^\/word(\/|$)/.test(path)) return path === '/word' ? path : '/word/[word]';
  if (/^\/page\/[^/]+/.test(path)) return '/page/[n]';
  return path.replace(/\d{4}-\d{2}-\d{2}/g, '[date]').replace(/\/p\d{4,}(\.v\d+)?/g, '/[puzzle]');
}

/** A full URL or a bare path, as a pattern: origin kept, path scrubbed, hash dropped, and of the query only the
 * campaign tags. Junk becomes ''. */
export function scrubUrl(value: string): string {
  if (!value || value === '$direct') return value; // PostHog's marker for no referrer
  if (value.startsWith('/')) {
    const noHash = value.split('#')[0];
    const q = noHash.indexOf('?');
    return q < 0 ? scrubPath(noHash) : scrubPath(noHash.slice(0, q)) + campaignQuery(noHash.slice(q + 1));
  }
  try {
    const u = new URL(value);
    if (u.protocol === 'http:' || u.protocol === 'https:') return `${u.origin}${scrubPath(u.pathname)}${campaignQuery(u.searchParams)}`;
    // Another scheme has no origin ("null"): android-app://app.panna.dictionary/… (the Play app) keeps scheme and host.
    return u.host ? `${u.protocol}//${u.host}` : '';
  } catch {
    return '';
  }
}

/** Property names that hold an address: PostHog's own ($current_url, $pathname, $referrer, $initial_referrer,
 * $session_entry_url, $prev_pageview_pathname…) and any of ours. $referring_domain is a bare host and is kept. */
const ADDRESS_KEY = /(url|pathname|referrer|href)$/i;
/** Properties dropped outright: the page title can name the word on screen, and PostHog's search keyword (ph_keyword,
 * $initial_ph_keyword, $session_entry_ph_keyword: read from a search engine's referrer) is what the reader typed there. */
const DROPPED = new Set(['title', '$title']);
const DROPPED_SUFFIX = /ph_keyword$/;

function scrubProps(props: Record<string, unknown> | undefined): void {
  if (!props) return;
  for (const key of Object.keys(props)) {
    if (DROPPED.has(key) || DROPPED_SUFFIX.test(key)) { delete props[key]; continue; }
    const value = props[key];
    if (typeof value === 'string' && ADDRESS_KEY.test(key)) props[key] = scrubUrl(value);
  }
}

/** PostHog's before_send: the event with every address scrubbed, in its properties, $set and $set_once. */
export function scrubEvent<T extends { properties?: Record<string, unknown>; $set?: Record<string, unknown>; $set_once?: Record<string, unknown> }>(event: T | null): T | null {
  if (!event) return event;
  scrubProps(event.properties);
  scrubProps(event.$set);
  scrubProps(event.$set_once);
  const nested = event.properties as { $set?: Record<string, unknown>; $set_once?: Record<string, unknown> } | undefined;
  scrubProps(nested?.$set);
  scrubProps(nested?.$set_once);
  return event;
}

// ── Screens ──
/** The screens a page view is counted for, and the address pattern each is counted under. */
export type Screen = 'today' | 'book' | 'saved' | 'review' | 'learn' | 'word' | 'play';
export const SCREEN_PATH: Record<Screen, string> = {
  today: '/', book: '/page/[n]', saved: '/saved', review: '/review', learn: '/learn', word: '/word/[word]', play: '/play',
};

/** How the app was opened, from src/lib/launch.ts's kind: sent with every event. */
export type LaunchedFrom = 'share' | 'voice' | 'shortcut' | 'normal';
export function launchedFrom(kind: string | undefined): LaunchedFrom {
  return kind === 'share' ? 'share' : kind === 'voice' ? 'voice' : kind === 'open' ? 'shortcut' : 'normal';
}

// ── Before PostHog loads: page_ready, early leavers and the beacon ──
// PostHog loads late (src/lib/analytics.ts), so a reader who leaves in the first seconds was never counted. When the tab
// is hidden or closed first, the waiting page view and page_ready (or left_before_ready) go in one navigator.sendBeacon
// to the relay, as the device and session PostHog then carries on with.

/** A UUIDv7 (time-ordered, the kind PostHog makes its device and session IDs), from a time and 10 random bytes. */
export function uuidv7(now: number, random: ArrayLike<number>): string {
  const b: number[] = [];
  let t = Math.max(0, Math.floor(now));
  for (let i = 5; i >= 0; i--) { b[i] = t % 256; t = Math.floor(t / 256); }
  for (let i = 6; i < 16; i++) b[i] = (random[i - 6] ?? 0) & 0xff;
  b[6] = 0x70 | (b[6] & 0x0f); // version 7
  b[8] = 0x80 | (b[8] & 0x3f); // variant 10
  const hex = b.map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** PostHog's idle limit for a session (its default, which Panna keeps): the beacon keeps to it too. */
export const SESSION_IDLE_MS = 30 * 60 * 1000;

/** What a beacon left for PostHog to carry on with: a device ID made before PostHog had one, and the session. */
export interface BootState { id?: string; sid?: string; sidAt?: number }

/** PostHog's own saved state (localStorage ph_<token>_posthog): its device ID, and its session as
 * [last activity, session ID, start]. Anything else reads as nothing saved. */
function phState(stored: unknown): { id: string; sid: string; last: number } {
  const ph = stored && typeof stored === 'object' ? stored as { distinct_id?: unknown; $sesid?: unknown } : {};
  const ses = Array.isArray(ph.$sesid) ? ph.$sesid : [];
  const live = typeof ses[0] === 'number' && typeof ses[1] === 'string' && ses[1] !== '';
  return { id: typeof ph.distinct_id === 'string' ? ph.distinct_id : '', sid: live ? ses[1] as string : '', last: live ? ses[0] as number : 0 };
}

/**
 * The device and session a beacon is sent as. A device PostHog already knows keeps its ID, and its session while that
 * is live (idle under 30 minutes); otherwise the beacon's own are used, or made. `boot` is what to keep for next time.
 */
export function beaconIdentity(stored: unknown, boot: BootState | null, now: number, newId: () => string): { distinctId: string; sessionId: string; boot: BootState } {
  const ph = phState(stored);
  const next: BootState = { ...(boot ?? {}) };
  const distinctId = ph.id || (next.id ??= newId());
  const ours = next.sid && next.sidAt !== undefined && now - next.sidAt < SESSION_IDLE_MS ? next.sid : '';
  const phLive = ph.sid && now - ph.last < SESSION_IDLE_MS;
  let sessionId: string;
  if (ours && (!phLive || (next.sidAt ?? 0) > ph.last)) sessionId = ours; // our session is the newer one
  else if (phLive) sessionId = ph.sid;
  else sessionId = next.sid = newId();
  if (sessionId === next.sid) next.sidAt = now;
  return { distinctId, sessionId, boot: next };
}

/** PostHog's init `bootstrap`, so it carries on as the beacon's device and session: our device ID only while PostHog
 * has none of its own, and our session only while it is live and newer than PostHog's. */
export function bootstrapFor(stored: unknown, boot: BootState | null, now: number): { distinctID?: string; sessionID?: string } {
  if (!boot) return {};
  const ph = phState(stored);
  const out: { distinctID?: string; sessionID?: string } = {};
  if (!ph.id && boot.id) out.distinctID = boot.id;
  if (boot.sid && boot.sidAt !== undefined && now - boot.sidAt < SESSION_IDLE_MS && boot.sidAt > ph.last) out.sessionID = boot.sid;
  return out;
}

/** One event as PostHog's capture endpoint takes it. */
export interface WireEvent {
  event: string;
  uuid: string;
  timestamp: string;
  properties: Record<string, unknown>;
  $set?: Record<string, unknown>;
  $set_once?: Record<string, unknown>;
}

/** Which queued items a beacon takes (indexes, in queue order): the first page view still waiting, and page_ready or
 * left_before_ready if one is waiting. Everything else stays queued for PostHog, in case the reader comes back. */
export function beaconPicks(queue: ReadonlyArray<{ kind: string; name?: string }>): number[] {
  const first = (name: string) => queue.findIndex((q) => q.kind === 'event' && q.name === name);
  const view = first('$pageview');
  const ready = first('page_ready');
  return [view, ready >= 0 ? ready : first('left_before_ready')].filter((i) => i >= 0).sort((x, y) => x - y);
}

/** A beacon's body, the way posthog-js sends its own beacons: form data holding base64 JSON (no preflight). */
export function beaconBody(events: WireEvent[]): string {
  const bytes = new TextEncoder().encode(JSON.stringify(events));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `data=${encodeURIComponent(btoa(binary))}`;
}

/** page_ready's device hints, where the browser has them (Chrome, Edge, Android): the connection's effective type and
 * the rounded device memory in GB. */
export function deviceHints(nav: { connection?: { effectiveType?: unknown }; deviceMemory?: unknown } | undefined): { connection?: string; device_memory?: number } {
  const out: { connection?: string; device_memory?: number } = {};
  const type = nav?.connection?.effectiveType;
  if (typeof type === 'string' && /^(slow-2g|2g|3g|4g)$/.test(type)) out.connection = type;
  if (typeof nav?.deviceMemory === 'number' && Number.isFinite(nav.deviceMemory)) out.device_memory = nav.deviceMemory;
  return out;
}

/** posthog-js's list of bot user agents (DEFAULT_BLOCKED_UA_STRS in @posthog/core, checked against it by
 * scripts/test-analytics.ts). PostHog drops their events before sending; the beacon, sent without PostHog, must too. */
export const BOT_UA = [
  'amazonbot', 'amazonproductbot', 'app.hypefactors.com', 'applebot', 'archive.org_bot', 'awariobot', 'backlinksextendedbot',
  'baiduspider', 'bingbot', 'bingpreview', 'chrome-lighthouse', 'dataforseobot', 'deepscan', 'duckduckbot', 'facebookexternal',
  'facebookcatalog', 'http://yandex.com/bots', 'hubspot', 'ia_archiver', 'leikibot', 'linkedinbot', 'meta-externalagent',
  'mj12bot', 'msnbot', 'nessus', 'petalbot', 'pinterestbot', 'prerender', 'rogerbot', 'screaming frog', 'sebot-wa', 'sitebulb',
  'slackbot', 'slurp', 'trendictionbot', 'turnitin', 'twitterbot', 'vercel-screenshot', 'vercelbot', 'yahoo! slurp', 'yandexbot',
  'zoombot', 'bot.htm', 'bot.php', '(bot;', 'bot/', 'crawler', 'ahrefsbot', 'ahrefssiteaudit', 'semrushbot', 'siteauditbot',
  'splitsignalbot', 'gptbot', 'oai-searchbot', 'chatgpt-user', 'perplexitybot', 'better uptime bot', 'sentryuptimebot',
  'uptimerobot', 'headlesschrome', 'lightpanda', 'cypress', 'google-hoteladsverifier', 'adsbot-google', 'apis-google',
  'duplexweb-google', 'feedfetcher-google', 'google favicon', 'google web preview', 'google-read-aloud', 'googlebot',
  'googleother', 'google-cloudvertexbot', 'googleweblight', 'mediapartners-google', 'storebot-google', 'google-inspectiontool',
  'bytespider',
];

/** A crawler, a page-preview fetcher or an automated browser, as posthog-js decides it (isLikelyBot): its user agent or
 * client-hint brands name one, or the browser is driven by automation (navigator.webdriver). */
export function likelyBot(nav: { userAgent?: string; webdriver?: boolean; userAgentData?: { brands?: Array<{ brand?: string }> } } | undefined): boolean {
  if (!nav) return false;
  const named = (s: string | undefined) => Boolean(s) && BOT_UA.some((b) => (s as string).toLowerCase().includes(b));
  if (named(nav.userAgent)) return true;
  try { if (nav.userAgentData?.brands?.some((b) => named(b?.brand))) return true; } catch {}
  return Boolean(nav.webdriver);
}
