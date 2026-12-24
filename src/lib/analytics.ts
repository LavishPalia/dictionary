// Usage counts: the only module that talks to PostHog. Screens call track(), pageview() and the switch below; none
// imports PostHog itself. Counting runs only on the production deploy (or a preview with NEXT_PUBLIC_ANALYTICS_PREVIEW=1,
// or a local build under the browser tests' switch), only with a project token, never when the reader has switched
// "Usage counts" off or the browser sends Do Not Track / Global Privacy Control. PostHog is loaded late, after the
// first paint once the browser is idle; anything counted before that waits in a small in-memory queue. If the tab is
// hidden or closed while PostHog hasn't loaded yet, the waiting page view and page_ready (or left_before_ready) go at
// once in one beacon to the relay, as the device and session PostHog then carries on with.
// What is sent: counts of actions and a scrubbed screen address, never which words (src/lib/analytics-core.ts).

import {
  analyticsTarget, beaconBody, beaconIdentity, beaconPicks, bootstrapFor, browserSaysNo, campaignFrom, deviceHints,
  launchedFrom, likelyBot, nicknameFor, scrubEvent, scrubUrl, SCREEN_PATH, usageCountsOn, uuidv7,
  type AnalyticsEnv, type BootState, type Campaign, type Screen, type WireEvent,
} from './analytics-core';
import { readLaunch } from './launch';
import { currentSurface } from './surface';
import { personName, readBookplate, unshareBookplate } from './bookplate';
import { loadRecords, loadReviewDays, statusOf, streak } from './review';
import { readResults, RESULTS_KEY } from '@/duel/progress';

export type { Screen } from './analytics-core';

const SETTINGS_KEY = 'panna_settings';
/** Set by the browser tests (scripts/test-analytics-browser.mjs) to count on a local build against their fake PostHog. */
export const TEST_SWITCH_KEY = 'panna_analytics_test';
/** Set by the same tests to keep PostHog from loading, as for a reader who leaves in the first seconds (test only). */
export const TEST_HOLD_KEY = 'panna_analytics_test_hold';
/** The same-origin path PostHog is reached through (next.config.mjs rewrites it to PostHog's EU servers). */
export const RELAY_PATH = '/relay';
const MAX_QUEUED = 100;
/** A device ID and session a beacon made before PostHog had its own: handed to PostHog's init (its bootstrap). */
export const BOOT_KEY = 'panna_ph_boot';
/** Where PostHog keeps its state (persistence: 'localStorage'). The beacon only reads it, for the device and session. */
const phKey = (token: string) => `ph_${token}_posthog`;

type PostHog = typeof import('posthog-js/dist/module.slim').default;

type Props = Record<string, string | number | boolean>;
type Queued = { kind: 'event'; name: string; props: Props; at: number } | { kind: 'person'; props: Props };

let target: { env: AnalyticsEnv; token: string } | null | undefined; // undefined: not worked out yet
let started = false;
let loading = false;
let posthog: PostHog | null = null;
let queue: Queued[] = [];
let nickname = '';

// ── Read when this module first runs, before the app's first effects ──
// The app soon rewrites the address (a first visit's front page becomes /page/1; a launch's query is stripped), and
// PostHog loads seconds later, so the launch query and its campaign tags are read here while they are still there.
/** The launch address's query (src/lib/launch.ts reads how the app was opened from it). */
const launchSearch = typeof window === 'undefined' ? '' : window.location.search;
/** The utm tags this page was opened with: on every event of the session, and as the person's first ones. */
const campaign: Campaign = campaignFrom(launchSearch);
/** page_ready, and left_before_ready, are each counted at most once per page load. */
let readyCounted = false;
let leftCounted = false;

function readSettings(): Record<string, unknown> {
  try {
    const parsed = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function getTarget() {
  if (target !== undefined) return target;
  if (typeof window === 'undefined') return null;
  let testSwitch = false;
  try { testSwitch = localStorage.getItem(TEST_SWITCH_KEY) === '1'; } catch {}
  target = analyticsTarget({
    deployEnv: process.env.NEXT_PUBLIC_DEPLOY_ENV ?? '',
    token: process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN ?? '',
    previewFlag: process.env.NEXT_PUBLIC_ANALYTICS_PREVIEW ?? '',
    testSwitch,
  });
  return target;
}

/** The browser asks not to be tracked (Do Not Track or Global Privacy Control). */
export function browserBlocksCounting(): boolean {
  if (typeof navigator === 'undefined') return false;
  return browserSaysNo(navigator as Navigator & { globalPrivacyControl?: boolean }, window as unknown as { doNotTrack?: string | null });
}

/** The reader's "Usage counts" choice (true unless switched off). */
export function usageCountsChosen(): boolean {
  return usageCountsOn(readSettings());
}

/**
 * Whether counting is on here, and this device's usage-counts nickname ('' if it has none), for the Credits notice: a
 * reader asking for their counts to be deleted quotes it, also after switching counting off, which leaves PostHog's
 * stored id in place. It is the nicknameFor() value load() sends; before PostHog has loaded it comes from that id, or
 * from the one a beacon made.
 */
export function usageCountsHere(): { on: boolean; nickname: string } {
  const token = getTarget()?.token;
  if (!token) return { on: false, nickname: '' };
  const stored = readJson(phKey(token)) as { distinct_id?: unknown } | null;
  const id = stored?.distinct_id || (readJson(BOOT_KEY) as BootState | null)?.id;
  return { on: allowed(), nickname: nickname || (typeof id === 'string' && id ? nicknameFor(id) : '') };
}

/** Counting may run on this device right now. */
function allowed(): boolean {
  return getTarget() !== null && usageCountsChosen() && !browserBlocksCounting();
}

function displayMode(): 'standalone' | 'browser' {
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return standalone ? 'standalone' : 'browser';
}

function readJson(key: string): unknown {
  try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; }
}

/** The reading profile, from counts on this device: never which words. */
function readingProfile(): Props {
  const saved = readJson('panna_saved_words');
  const keys = Array.isArray(saved) ? saved.map((w) => (w && typeof w === 'object' ? (w as { normalized?: unknown }).normalized : null)).filter((k): k is string => typeof k === 'string') : [];
  const records = loadRecords();
  return {
    installed: displayMode() === 'standalone',
    surface: currentSurface(),
    saved_words: keys.length,
    mastered_words: keys.filter((k) => statusOf(records[k]) === 'mastered').length,
    review_streak: streak(loadReviewDays(), Date.now()),
    duel_games: readResults(readJson(RESULTS_KEY)).length,
    bookplate: Boolean(readBookplate(readSettings())),
  };
}

/** Sent with every event: which deploy, how the app is shown and where it runs, how it was opened. */
function superProps(env: AnalyticsEnv): Props {
  return { env, display_mode: displayMode(), launched_from: launchedFrom(readLaunch(launchSearch)?.kind), surface: currentSurface() };
}

/** The person's first campaign tags ($set_once: kept from the device's first tagged visit). */
function initialCampaign(): Props {
  return Object.fromEntries(Object.entries(campaign).map(([k, v]) => [`$initial_${k}`, v]));
}

/** The nickname, and the name the profile shows: "Riya · Indigo Owl 3f2" once "Share my name" is ticked. */
function namedPerson(distinctId: string, person: Props): Props {
  nickname = nicknameFor(distinctId);
  return { ...person, name: personName(nickname, readBookplate(readSettings()), true), nickname };
}

function send(item: Queued) {
  if (!posthog) return;
  if (item.kind === 'event') posthog.capture(item.name, item.props, { timestamp: new Date(item.at) });
  else posthog.setPersonProperties(item.props);
}

function enqueue(item: Queued) {
  if (!allowed()) return;
  if (posthog) { send(item); return; }
  if (queue.length < MAX_QUEUED) queue.push(item);
}

/** After the first paint, once the browser is idle. */
function whenIdle(run: () => void) {
  const idle = () => {
    const w = window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number };
    if (w.requestIdleCallback) w.requestIdleCallback(run, { timeout: 4000 });
    else window.setTimeout(run, 1500);
  };
  if (document.readyState === 'complete') idle();
  else window.addEventListener('load', idle, { once: true });
}

async function load() {
  const t = getTarget();
  if (!t || loading || posthog) return;
  loading = true;
  try {
    // The slim build: capture and persistence only (no recording, surveys, toolbar or autocapture code).
    const { default: ph } = await import('posthog-js/dist/module.slim');
    if (!allowed()) { queue = []; return; } // switched off while it loaded: nothing is sent
    // A beacon sent earlier made this device's ID (or this session) before PostHog had one: PostHog carries on with it.
    const bootstrap = bootstrapFor(readJson(phKey(t.token)), readJson(BOOT_KEY) as BootState | null, Date.now());
    ph.init(t.token, {
      api_host: RELAY_PATH,
      ui_host: 'https://eu.posthog.com',
      person_profiles: 'always', // anonymous readers get profiles; identify() is never called
      autocapture: false,
      capture_pageview: false,
      capture_pageleave: true, // how long the last screen was open; its address is scrubbed like every other
      rageclick: false,
      capture_dead_clicks: false,
      capture_heatmaps: false,
      capture_exceptions: false,
      capture_performance: false,
      disable_session_recording: true,
      disable_surveys: true,
      disable_product_tours: true,
      disable_conversations: true,
      disable_web_experiments: true,
      disable_external_dependency_loading: true,
      advanced_disable_flags: true,
      // PostHog would read the tags from the address at each event, but the app has rewritten it by then: they were
      // read at start (campaignFrom) and are registered below under the same names (utm_*, $initial_utm_*).
      save_campaign_params: false,
      persistence: 'localStorage', // no cookies
      respect_dnt: true,
      // Headless browsers look like bots, which PostHog drops: only the local browser tests turn that filter off.
      opt_out_useragent_filter: t.env === 'test',
      ...(bootstrap.distinctID || bootstrap.sessionID ? { bootstrap } : {}),
      before_send: (event) => scrubEvent(event),
    });
    try { localStorage.removeItem(BOOT_KEY); } catch {} // PostHog keeps the device and session itself from here
    // A device switched off earlier, now on again: the reader's choice in panna_settings is what counts.
    if (ph.has_opted_out_capturing()) ph.opt_in_capturing({ captureEventName: false });
    ph.register(superProps(t.env));
    if (Object.keys(campaign).length) ph.register_for_session(campaign); // this session's events, as PostHog does it
    // The nickname and the reading profile ride on this open's first event as its $set: the person is named from their
    // very first event (a separate $set is batched and lands seconds later), and no extra "Set person properties"
    // events are spent. With no event waiting, they go as one $set.
    let person: Props = {};
    const events: Extract<Queued, { kind: 'event' }>[] = [];
    for (const item of queue) {
      if (item.kind === 'person') person = { ...person, ...item.props };
      else events.push(item);
    }
    person = namedPerson(ph.get_distinct_id(), person);
    posthog = ph;
    queue = [];
    const [first, ...rest] = events;
    const setOnce = initialCampaign();
    if (first) ph.capture(first.name, first.props, { timestamp: new Date(first.at), $set: person, ...(Object.keys(setOnce).length ? { $set_once: setOnce } : {}) });
    else ph.setPersonProperties(person, Object.keys(setOnce).length ? setOnce : undefined);
    rest.forEach(send);
  } catch {
    // Offline or blocked: counting simply doesn't happen. Nothing is retried later.
    queue = [];
  } finally {
    loading = false;
  }
}

// ── The tab hidden or closed before PostHog has loaded ──

/** A random UUIDv7 (Math.random only where crypto is missing: it names a device, it guards nothing). */
function newId(): string {
  const bytes = new Uint8Array(10);
  try { crypto.getRandomValues(bytes); } catch { for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256); }
  return uuidv7(Date.now(), bytes);
}

/**
 * Sends the waiting page view and page_ready (or left_before_ready) in one beacon to the relay's capture endpoint, as
 * PostHog would have sent them: the same token, this device's PostHog ID (or one made now and handed to PostHog when it
 * loads), the same session rules, the same scrub. What it sent leaves the queue; the rest waits for PostHog, in case
 * the reader comes back. Each event says beacon: true, so these can be told apart.
 */
function sendBeacon() {
  const t = getTarget();
  if (!t || posthog || !allowed() || typeof navigator.sendBeacon !== 'function') return;
  // PostHog drops a bot's events before sending them (only the local browser tests, headless, turn that off): so does this.
  if (t.env !== 'test' && likelyBot(navigator as Navigator & { userAgentData?: { brands?: Array<{ brand?: string }> } })) return;
  const picks = beaconPicks(queue);
  if (!picks.length) return;
  const now = Date.now();
  const stored = readJson(phKey(t.token)) as { $device_id?: unknown } | null;
  const { distinctId, sessionId, boot } = beaconIdentity(stored, readJson(BOOT_KEY) as BootState | null, now, newId);
  const personItems = queue.filter((q) => q.kind === 'person');
  const person = namedPerson(distinctId, Object.assign({}, ...personItems.map((q) => q.props)));
  const setOnce = initialCampaign();
  const base = {
    token: t.token,
    distinct_id: distinctId,
    $device_id: typeof stored?.$device_id === 'string' ? stored.$device_id : distinctId,
    $session_id: sessionId,
    $lib: 'panna-beacon',
    $current_url: scrubUrl(window.location.href),
    $host: window.location.host,
    $pathname: scrubUrl(window.location.pathname),
    $referrer: scrubUrl(document.referrer) || '$direct',
    $referring_domain: (() => { try { return document.referrer ? new URL(document.referrer).host : '$direct'; } catch { return '$direct'; } })(),
    ...superProps(t.env),
    ...campaign,
    beacon: true,
  };
  const events: WireEvent[] = picks.map((i, n) => {
    const item = queue[i] as Extract<Queued, { kind: 'event' }>;
    const wire: WireEvent = { event: item.name, uuid: newId(), timestamp: new Date(item.at).toISOString(), properties: { ...base, ...item.props } };
    if (n === 0) { wire.$set = person; if (Object.keys(setOnce).length) wire.$set_once = setOnce; }
    return scrubEvent(wire) as WireEvent;
  });
  let sent = false;
  try {
    sent = navigator.sendBeacon(`${RELAY_PATH}/e/?compression=base64`, new Blob([beaconBody(events)], { type: 'application/x-www-form-urlencoded' }));
  } catch {}
  if (!sent) return;
  try { localStorage.setItem(BOOT_KEY, JSON.stringify(boot)); } catch {}
  queue = queue.filter((q, i) => !picks.includes(i) && q.kind !== 'person');
}

function onHidden() {
  if (!allowed()) return;
  if (!readyCounted && !leftCounted) {
    // Left (or switched away) before the first screen was ready: how long they waited.
    leftCounted = true;
    const item: Queued = { kind: 'event', name: 'left_before_ready', props: { ms_to_leave: Math.round(performance.now()) }, at: Date.now() };
    if (posthog) posthog.capture(item.name, item.props, { transport: 'sendBeacon', send_instantly: true });
    else enqueue(item);
  }
  sendBeacon();
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', onHidden);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') onHidden(); });
}

/**
 * Starts counting for this app open: called once by the app shell (and by /play). Sets the reading profile and loads
 * PostHog when idle. Does nothing where counting doesn't run.
 */
export function startAnalytics(): void {
  if (started || typeof window === 'undefined') return;
  started = true;
  if (!allowed()) return;
  enqueue({ kind: 'person', props: readingProfile() });
  whenIdle(() => { if (!heldForTests()) void load(); });
}

function heldForTests(): boolean {
  try { return getTarget()?.env === 'test' && localStorage.getItem(TEST_HOLD_KEY) === '1'; } catch { return false; }
}

/** One action, with counts or a type only: never a word, a search or anything typed. */
export function track(name: string, props: Props = {}): void {
  if (typeof window === 'undefined') return;
  enqueue({ kind: 'event', name, props, at: Date.now() });
}

/** One screen opened. Page turns are not screens. `extra`: a type only (a word card's `from`). */
export function pageview(screen: Screen, extra: Props = {}): void {
  if (typeof window === 'undefined') return;
  const path = SCREEN_PATH[screen];
  track('$pageview', { ...extra, screen, $current_url: `${window.location.origin}${path}`, $pathname: path });
}

/**
 * The first usable screen is on show (painted, and answering taps): counted once per page load as page_ready, with
 * the milliseconds since the page started loading (performance.timeOrigin) and, where the browser says, the
 * connection type and device memory.
 */
export function markReady(screen: Screen): void {
  if (readyCounted || typeof window === 'undefined') return;
  readyCounted = true;
  track('page_ready', { ms: Math.round(performance.now()), screen, ...deviceHints(navigator as Navigator & { connection?: { effectiveType?: unknown }; deviceMemory?: unknown }) });
}

/** The ⋯ menu's "Usage counts" switch: saved in panna_settings (only as false), and applied to PostHog at once. */
export function setUsageCounts(on: boolean): void {
  try {
    const settings = readSettings();
    if (on) delete settings.analytics;
    else settings.analytics = false;
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {}
  if (!on) {
    queue = [];
    try { localStorage.removeItem(BOOT_KEY); } catch {} // a beacon's device ID, never handed to PostHog: not kept
    // Switching counting off also unticks "Share my name": the name is taken back at once, in one last update sent
    // before PostHog stops, and it isn't sent again if counting is switched back on.
    const plate = readBookplate(readSettings());
    if (plate?.share) {
      unshareBookplate();
      if (posthog && nickname) posthog.capture('$set', {}, { $set: { name: nickname }, send_instantly: true });
    }
    posthog?.opt_out_capturing();
    return;
  }
  // A share tick can't be set while counting is off: one stored as ticked is stale, and must not send the name now.
  unshareBookplate();
  if (!allowed()) return;
  if (posthog) { posthog.opt_in_capturing({ captureEventName: false }); return; }
  if (started) {
    enqueue({ kind: 'person', props: readingProfile() });
    void load();
  }
}

/**
 * The bookplate was saved, changed or removed: the profile's name follows at once (the nickname, or the plate's name
 * with the share tick) along with whether a plate exists. Before PostHog has loaded nothing is needed: loading reads
 * the plate itself.
 */
export function syncBookplate(): void {
  if (!posthog || !nickname || !allowed()) return;
  const plate = readBookplate(readSettings());
  posthog.capture('$set', {}, { $set: { name: personName(nickname, plate, true), bookplate: Boolean(plate) }, send_instantly: true });
}
