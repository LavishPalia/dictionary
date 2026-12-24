// The privacy page (/privacy) and the data-deletion page (/delete-data): the addresses Play is given. Their sections,
// the Hindi, the link to the Duel's settings, accessibility in Day and Evening, no sideways scroll on a 360px phone,
// the Credits modal's link to /privacy, and its Google Play link (Android browsers only, never inside the Play app).
// Usage: node scripts/test-privacy-browser.mjs   (needs the app running on localhost:3000)
import { spawn, spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
// A page of the book to open the ⋯ menu from (page numbers change when the book grows).
const CALM_PAGE = new Database('data/dictionary.db', { readonly: true })
  .prepare("SELECT page_number FROM entries WHERE normalized = 'calm'").get().page_number;

const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9367;
const BASE = 'http://localhost:3000';
const USER_DATA = path.join(process.cwd(), 'scratch', `panna-privacy-edge-${process.pid}-${Date.now()}`);
const CONTACT = 'panna.dictionary@gmail.com';
const PRIVACY_SECTIONS = ['on-device', 'server', 'lookups', 'usage-counts', 'reports', 'delete', 'contact'];
let checks = 0;
let failures = 0;
function check(label, ok, detail) {
  checks++;
  if (ok) console.log(`✓ ${label}`);
  else { failures++; console.error(`✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  // ── 1. The server HTML: what a reviewer (or a crawler) gets with no script ──
  const privacy = await fetch(`${BASE}/privacy`);
  const privacyHtml = await privacy.text();
  check('/privacy answers 200', privacy.status === 200, privacy.status);
  check('/privacy has an <h1>', /<h1[\s>]/.test(privacyHtml));
  for (const id of PRIVACY_SECTIONS) check(`/privacy has the section #${id}`, privacyHtml.includes(`id="${id}"`));
  check('/privacy gives the contact address', privacyHtml.includes(CONTACT));
  check('/privacy has Hindi marked lang="hi"', privacyHtml.includes('lang="hi"'));
  check('/privacy links to the Duel settings', privacyHtml.includes('href="/play/settings"'));
  check('/privacy names the Duel row exactly', privacyHtml.includes('Delete my leaderboard record'));
  // What the server keeps to limit abuse is said where it happens (Duel sign-up, reports).
  const sectionOf = (id) => privacyHtml.split(`id="${id}"`)[1]?.split('<section')[0] ?? '';
  check('/privacy: the server section says the IP address is kept only as a SHA-256 hash', /SHA-256/.test(sectionOf('server')) && /IP/.test(sectionOf('server')));
  check('/privacy: the reports section says the IP hash is held in memory, never saved', /memory/.test(sectionOf('reports')) && /never saved/.test(sectionOf('reports')));
  // Deleting in the Play app: its data lives in the browser, so the steps name "Manage space", and nothing claims
  // that clearing the app's own data removes reading data.
  const WRONG_CLAIM = /app’s data, removes|Clear Panna’s app data|ऐप का डेटा साफ़ करने पर ये मिट/;
  check('/privacy: #delete names “Manage space”', sectionOf('delete').includes('Manage space'));
  check('/privacy: no claim that clearing app data removes reading data', !WRONG_CLAIM.test(privacyHtml));
  check('/privacy: #on-device says uninstalling does not remove it by itself', /does not by itself/.test(sectionOf('on-device')));
  check('/privacy: usage counts name the browser and device details', /screen size/.test(sectionOf('usage-counts')) && /time zone/.test(sectionOf('usage-counts')));
  check('/privacy: the reports clause is scoped to reports', /stored with a report/.test(sectionOf('reports')));
  // The Credits path a reader follows to find this device's usage-counts nickname.
  const CREDITS_PATH = /⋯ → Sources &(amp;)? credits/;
  check('/privacy: usage counts name the operating system, language and memory too', ['operating system', 'language', 'memory'].every((t) => sectionOf('usage-counts').includes(t)));
  // PostHog works out a rough location from the address it is sent, and keeps it: said in both languages.
  check('/privacy: usage counts say roughly where you are is kept, and the IP address is not', /city and postcode area/.test(sectionOf('usage-counts')) && /not the address/.test(sectionOf('usage-counts'))
    && /पिन कोड/.test(sectionOf('usage-counts')) && /IP पता नहीं रखा जाता/.test(sectionOf('usage-counts')));
  // How long each thing is kept (Play asks), in both languages.
  check('/privacy: usage counts say how long they are kept', /about a year/.test(sectionOf('usage-counts')) && /एक साल/.test(sectionOf('usage-counts')));
  check('/privacy: the server section says how long the record and the moves are kept', /until you delete it/.test(sectionOf('server')) && /30 days old/.test(sectionOf('server')) && /30 दिन/.test(sectionOf('server')));
  // The first duel and practice games stay on the device; how a game goes is counted (duel_started, duel_progress, duel_finished).
  check('/privacy: the server section says which Duel games are not sent', /first duel and practice games are not sent/.test(sectionOf('server')) && /अभ्यास के खेल नहीं भेजे जाते/.test(sectionOf('server')));
  check('/privacy: usage counts say how each Duel game goes', /how far\s+you get, won or lost/.test(sectionOf('usage-counts')) && /कहाँ तक पहुँचे, जीते या हारे/.test(sectionOf('usage-counts')));
  check('/privacy: the reports section says how long reports are kept', /as long as they help/.test(sectionOf('reports')));
  check('/privacy: looking up words covers voice search and shared text', /speech service/.test(sectionOf('lookups')) && /tap the mic/.test(sectionOf('lookups')) && /share text/.test(sectionOf('lookups')) && /माइक/.test(sectionOf('lookups')));
  check('/privacy: #on-device names the notes, ribbons, settings and offline copies', ['margin notes', 'ribbons and folded pages', 'settings', 'without a connection'].every((t) => sectionOf('on-device').includes(t)));
  check('/privacy says that what is sent travels encrypted', (privacyHtml.match(/HTTPS/g) ?? []).length >= 2);
  // Clearing the device erases the nickname, so asking for the usage counts comes before it, in both languages.
  const inOrder = (html, a, b) => html.indexOf(a) >= 0 && html.indexOf(a) < html.indexOf(b);
  const countsFirst = (html) => inOrder(html, 'Your usage counts.', 'Everything on this device:') && inOrder(html, 'आपके इस्तेमाल की गिनती', 'इस डिवाइस पर रखी हर चीज़')
    && html.includes('step 2 says how to ask') && html.includes('दूसरे कदम');
  check('/privacy: #delete asks for the usage counts before the device is cleared', countsFirst(sectionOf('delete')));
  check('/privacy: usage counts say where to find this device’s nickname', CREDITS_PATH.test(sectionOf('usage-counts')) && /nickname/.test(sectionOf('usage-counts')));
  check('/privacy: no hash is called one-way (it is unsalted)', !/one-way|एक-तरफ़ा/.test(privacyHtml));
  check('/privacy: the server section names the times and each game’s details', /last used/.test(sectionOf('server')) && /Professor Quill/.test(sectionOf('server')));
  // What stays after a delete, and for how long (Play asks for both): the same part on both pages.
  const STAYS = ['id="what-stays"', 'What stays', 'five and a half minutes', 'request logs', '30 days'];
  check('/privacy: #delete says what stays, and for how long', STAYS.every((t) => sectionOf('delete').includes(t)), STAYS.filter((t) => !sectionOf('delete').includes(t)));
  check('/privacy: #delete says where to find the nickname', CREDITS_PATH.test(sectionOf('delete')));
  check('/privacy: a restored backup brings the record back on any device', /restored on any device/.test(sectionOf('delete')));
  check('/privacy has a title', /<title>[^<]*Privacy[^<]*<\/title>/i.test(privacyHtml));
  check('/privacy has a description', /<meta name="description" content="[^"]+"/.test(privacyHtml));

  const del = await fetch(`${BASE}/delete-data`);
  const delHtml = await del.text();
  check('/delete-data answers 200', del.status === 200, del.status);
  check('/delete-data has an <h1>', /<h1[\s>]/.test(delHtml));
  check('/delete-data links to the Duel settings', delHtml.includes('href="/play/settings"'));
  check('/delete-data names the Duel row exactly', delHtml.includes('Delete my leaderboard record'));
  check('/delete-data numbers the steps', /<ol[\s>]/.test(delHtml));
  check('/delete-data gives the contact address', delHtml.includes(CONTACT));
  check('/delete-data has Hindi marked lang="hi"', delHtml.includes('lang="hi"'));
  check('/delete-data links to the full policy', delHtml.includes('href="/privacy"'));
  check('/delete-data names “Manage space”', delHtml.includes('Manage space'));
  check('/delete-data: no claim that clearing app data removes reading data', !WRONG_CLAIM.test(delHtml));
  check('/delete-data says what stays, and for how long', STAYS.every((t) => delHtml.includes(t)), STAYS.filter((t) => !delHtml.includes(t)));
  check('/delete-data says where to find the nickname', CREDITS_PATH.test(delHtml));
  check('/delete-data asks for the usage counts before the device is cleared', countsFirst(delHtml));
  check('/delete-data says what to do once the device is already cleared', /already cleared this\s+device/.test(delHtml) && /पहले ही साफ़/.test(delHtml));

  // ── 2. In a browser ──
  const edge = spawn(EDGE_PATH, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${USER_DATA}`,
    '--disable-gpu', '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
  let socket;
  try {
    let endpoint;
    for (let i = 0; i < 40 && !endpoint; i++) {
      await sleep(250);
      try { endpoint = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((t) => t.type === 'page')?.webSocketDebuggerUrl; }
      catch {}
    }
    if (!endpoint) throw new Error('Could not connect to Edge DevTools');
    socket = new WebSocket(endpoint);
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
    let nextId = 1;
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = nextId++;
      const onMessage = (event) => {
        const message = JSON.parse(event.data);
        if (message.id !== id) return;
        socket.removeEventListener('message', onMessage);
        message.error ? reject(new Error(message.error.message)) : resolve(message.result);
      };
      socket.addEventListener('message', onMessage);
      socket.send(JSON.stringify({ id, method, params }));
    });
    const evaluate = async (expression) =>
      (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.value;
    await send('Page.enable');
    await send('Runtime.enable');
    const setSize = (size) => send('Emulation.setDeviceMetricsOverride', { width: size.width, height: size.height, deviceScaleFactor: 1, mobile: size.mobile });
    // A static page: loaded once its <h1> is there and the fonts have settled.
    const openStatic = async (url, size) => {
      await setSize(size);
      await send('Page.navigate', { url: `${BASE}${url}` });
      for (let i = 0; i < 60; i++) {
        await sleep(250);
        try { if (await evaluate(`document.readyState === 'complete' && Boolean(document.querySelector('h1'))`)) { await evaluate('document.fonts.ready.then(() => true)'); return true; } }
        catch {}
      }
      return false;
    };
    const click = async (selector) => {
      for (let i = 0; i < 40; i++) { if (await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.click(); return true; })()`)) return true; await sleep(100); }
      return false;
    };
    const AXE = fs.readFileSync(path.join(process.cwd(), 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
    const axe = async () => {
      await evaluate(`(() => { if (!window.axe) { const s = document.createElement('script'); s.textContent = ${JSON.stringify(AXE)}; document.head.appendChild(s); } return true; })()`);
      return evaluate(`axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] }, exclude: [['nextjs-portal']] }).then((r) => r.violations.map((v) => v.id + ': ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))`);
    };
    const setLight = (light) => evaluate(`(() => { document.documentElement.setAttribute('data-light', ${JSON.stringify(light)}); return new Promise((r) => setTimeout(() => r(true), 2300)); })()`);
    const sideways = () => evaluate(`({ doc: document.documentElement.scrollWidth, body: document.body.scrollWidth, width: innerWidth })`);

    const PHONE = { width: 360, height: 740, mobile: true };
    const DESKTOP = { width: 1440, height: 900, mobile: false };
    for (const url of ['/privacy', '/delete-data']) {
      for (const size of [PHONE, DESKTOP]) {
        const label = `${url} at ${size.width}px`;
        check(`${label}: opens`, await openStatic(url, size));
        const w = await sideways();
        check(`${label}: no sideways scroll`, w && w.doc <= w.width && w.body <= w.width, w);
        // Every Hindi paragraph follows an English one and is marked for screen readers.
        const hindi = await evaluate(`(() => { const walk = document.createTreeWalker(document.querySelector('main'), NodeFilter.SHOW_TEXT);
          const bare = [];
          for (let n = walk.nextNode(); n; n = walk.nextNode()) if (/[\\u0900-\\u097F]/.test(n.textContent) && !n.parentElement.closest('[lang="hi"]')) bare.push(n.textContent.slice(0, 40));
          return bare; })()`);
        check(`${label}: all Devanagari text sits inside lang="hi"`, Array.isArray(hindi) && hindi.length === 0, hindi);
        // The name in Hindi is पन्ना: no Latin "Panna" in the Hindi (the email address is lower case).
        const latin = await evaluate(`[...document.querySelectorAll('main [lang="hi"]')].filter((el) => el.textContent.includes('Panna')).map((el) => el.textContent.slice(0, 60))`);
        check(`${label}: the Hindi says पन्ना, never “Panna”`, Array.isArray(latin) && latin.length === 0, latin);
        for (const light of ['day', 'evening']) {
          await setLight(light);
          const violations = await axe();
          check(`${label}, ${light}: axe finds nothing`, Array.isArray(violations) && violations.length === 0, violations);
        }
      }
    }
    // The paper look follows Evening: the card's background changes when the light does.
    await openStatic('/privacy', DESKTOP);
    await setLight('day');
    const dayInk = await evaluate(`getComputedStyle(document.querySelector('main')).getPropertyValue('--parch').trim()`);
    await setLight('evening');
    const eveningInk = await evaluate(`getComputedStyle(document.querySelector('main')).getPropertyValue('--parch').trim()`);
    check('/privacy: the paper darkens in Evening', dayInk && eveningInk && dayInk !== eveningInk, { dayInk, eveningInk });

    // ── 3. The Credits modal links to /privacy ──
    await setSize(DESKTOP);
    await send('Page.navigate', { url: `${BASE}/page/${CALM_PAGE}` });
    await sleep(500);
    await evaluate(`(() => { localStorage.clear(); localStorage.setItem('panna_visited', '1');
      localStorage.setItem('panna_tours', JSON.stringify({ seen: { start: 1, word: 1, review: 1, settings: 1, marks: 1 }, tips: {}, welcomeDone: true, tipsOff: true, listOpened: true })); return true; })()`);
    await send('Page.navigate', { url: `${BASE}/page/${CALM_PAGE}` });
    for (let i = 0; i < 60; i++) {
      await sleep(250);
      if (await evaluate(`(() => { const el = document.querySelector('#menu-btn'); return Boolean(el && Object.keys(el).some((k) => k.startsWith('__reactFiber$'))); })()`)) break;
    }
    await sleep(500);
    await click('#menu-btn'); await sleep(500);
    await click('#open-credits-btn'); await sleep(600);
    check('Credits: no Google Play link on a desktop browser before the listing exists', !(await evaluate(`Boolean(document.querySelector('#play-store-link'))`)));
    const link = await evaluate(`(() => { const a = document.querySelector('[aria-labelledby="credits-title"] a[href="/privacy"]'); return a ? a.textContent.trim() : null; })()`);
    check('the Credits modal links to /privacy', Boolean(link), link);
    const notice = await evaluate(`document.querySelector('#usage-counts-notice')?.textContent ?? ''`);
    check('the Credits notice still gives the contact address', notice.includes(CONTACT), notice);
    check('the Credits notice names the browser and device details', notice.includes('browser, operating system and language') && notice.includes('screen size, memory and time zone') && notice.includes('टाइम ज़ोन') && notice.includes('मेमोरी'), notice);
    check('the Credits notice says roughly where you are is noted, in English and Hindi', notice.includes('roughly where you are') && notice.includes('आप मोटे तौर पर कहाँ हैं'), notice);
    // A local build doesn't count, so there is no nickname to give.
    check('Credits, counting off: the notice says so, and gives no nickname', notice.includes('Usage counts are off on this device') && !(await evaluate(`Boolean(document.querySelector('.usage-nickname'))`)), notice);
    const creditsLatin = await evaluate(`[...document.querySelectorAll('[aria-labelledby="credits-title"] [lang="hi"]')].filter((el) => el.textContent.includes('Panna')).map((el) => el.textContent.slice(0, 60))`);
    check('Credits: the Hindi says पन्ना, never “Panna”', Array.isArray(creditsLatin) && creditsLatin.length === 0, creditsLatin);

    // ── 3b. Counting on: the notice gives this device's nickname, the one PostHog knows it by ──
    // The browser tests' switch turns counting on for a local build; PostHog's own stored id is seeded, and /relay is
    // blocked so nothing leaves. nicknameFor('0192f1d0-0000-7000-8000-000000000abc') is 'Blush Otter abc' (test:analytics).
    await send('Network.enable');
    await send('Network.setBlockedURLs', { urls: ['*/relay*'] });
    await evaluate(`(() => { localStorage.setItem('panna_analytics_test', '1');
      localStorage.setItem('ph_phc_panna_test_posthog', JSON.stringify({ distinct_id: '0192f1d0-0000-7000-8000-000000000abc' })); return true; })()`);
    await send('Page.navigate', { url: `${BASE}/page/${CALM_PAGE}` });
    for (let i = 0; i < 60; i++) {
      await sleep(250);
      if (await evaluate(`(() => { const el = document.querySelector('#menu-btn'); return Boolean(el && Object.keys(el).some((k) => k.startsWith('__reactFiber$'))); })()`)) break;
    }
    await sleep(500);
    await click('#menu-btn'); await sleep(500);
    await click('#open-credits-btn'); await sleep(600);
    const eqNick = (found) => Array.isArray(found) && found.length === 2 && found.every((n) => n === 'Blush Otter abc');
    const nick = await evaluate(`[...document.querySelectorAll('.usage-nickname')].map((el) => el.textContent.trim())`);
    const onNotice = await evaluate(`document.querySelector('#usage-counts-notice')?.textContent ?? ''`);
    check('Credits, counting on: the notice shows this device’s nickname, in English and Hindi', eqNick(nick), nick);
    check('…and asks for it with a deletion request', /Include it when you write/.test(onNotice) && !onNotice.includes('Usage counts are off'), onNotice);
    // ── 3c. Counting switched off later: the counts from before are still held, so the nickname still shows ──
    await evaluate(`(() => { const s = JSON.parse(localStorage.getItem('panna_settings') || '{}'); localStorage.setItem('panna_settings', JSON.stringify({ ...s, analytics: false })); return true; })()`);
    await send('Page.navigate', { url: `${BASE}/page/${CALM_PAGE}` });
    for (let i = 0; i < 60; i++) {
      await sleep(250);
      if (await evaluate(`(() => { const el = document.querySelector('#menu-btn'); return Boolean(el && Object.keys(el).some((k) => k.startsWith('__reactFiber$'))); })()`)) break;
    }
    await sleep(500);
    await click('#menu-btn'); await sleep(500);
    await click('#open-credits-btn'); await sleep(600);
    const offNick = await evaluate(`[...document.querySelectorAll('.usage-nickname')].map((el) => el.textContent.trim())`);
    const offNotice = await evaluate(`document.querySelector('#usage-counts-notice')?.textContent ?? ''`);
    check('Credits, counting switched off: it says so, and still gives the nickname', eqNick(offNick) && offNotice.includes('Usage counts are off on this device') && offNotice.includes('इस डिवाइस पर Usage counts बंद है'), { offNick, offNotice });
    await send('Network.setBlockedURLs', { urls: [] });
    await evaluate(`(() => { localStorage.removeItem('panna_settings'); for (const k of Object.keys(localStorage)) if (k === 'panna_analytics_test' || k.startsWith('ph_')) localStorage.removeItem(k); return true; })()`);

    // ── 4. The Credits modal's Google Play link: for a browser reader on Android, once the listing's address is set ──
    // (window.__pannaPlayStoreUrl stands in for src/lib/play-store.ts's PLAY_STORE_URL, empty until the app is live.)
    const LISTING = 'https://play.google.com/store/apps/details?id=app.panna.dictionary';
    const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 6a) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Mobile Safari/537.36';
    const ownUa = await evaluate('navigator.userAgent');
    const playLink = async ({ listing, ua, referrer }) => {
      await send('Emulation.setUserAgentOverride', { userAgent: ua ?? ownUa });
      await evaluate('sessionStorage.clear(); true'); // a Play app open earlier in this tab is remembered for the session
      // Edge drops a non-http referrer given to Page.navigate, so the Play app's android-app:// one is set on the page.
      const source = [listing ? `window.__pannaPlayStoreUrl = ${JSON.stringify(listing)};` : '',
        referrer ? `Object.defineProperty(document, 'referrer', { get: () => ${JSON.stringify(referrer)} });` : ''].join('\n');
      const script = source.trim() ? await send('Page.addScriptToEvaluateOnNewDocument', { source }) : null;
      await send('Page.navigate', { url: `${BASE}/page/${CALM_PAGE}` });
      for (let i = 0; i < 60; i++) {
        await sleep(250);
        if (await evaluate(`(() => { const el = document.querySelector('#menu-btn'); return Boolean(el && Object.keys(el).some((k) => k.startsWith('__reactFiber$'))); })()`)) break;
      }
      await sleep(500);
      await click('#menu-btn'); await sleep(500);
      await click('#open-credits-btn'); await sleep(600);
      const found = await evaluate(`(() => { const a = document.querySelector('[aria-labelledby="credits-title"] #play-store-link');
        return { open: Boolean(document.querySelector('[aria-labelledby="credits-title"]')), referrer: document.referrer,
          link: a ? { href: a.getAttribute('href'), target: a.getAttribute('target'), text: a.textContent.trim(), hindi: a.querySelector('[lang="hi"]')?.textContent.trim() ?? null } : null }; })()`);
      if (script) await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: script.identifier });
      await send('Emulation.setUserAgentOverride', { userAgent: ownUa });
      return found;
    };
    let play = await playLink({ listing: LISTING, ua: ANDROID_UA });
    check('Credits, Android browser with a listing: the Google Play link shows', play.open && play.link?.href === LISTING && !play.link.target, play);
    check('…in English and Hindi, the Hindi marked lang="hi"', play.link?.text.includes('Get Panna on Google Play') && play.link?.hindi === 'पन्ना को Google Play से पाएँ', play.link);
    play = await playLink({ ua: ANDROID_UA });
    check('Credits, Android browser, no listing yet: no link', play.open && play.link === null, play);
    play = await playLink({ listing: LISTING });
    check('Credits, desktop browser with a listing: no link', play.open && play.link === null, play);
    play = await playLink({ listing: LISTING, ua: ANDROID_UA, referrer: 'android-app://app.panna.dictionary/' });
    check('Credits, inside the Play app: the page sees the android-app:// referrer', play.referrer === 'android-app://app.panna.dictionary/', play.referrer);
    check('Credits, inside the Play app: no link', play.open && play.link === null, play);
  } finally {
    socket?.close();
    if (edge.pid) spawnSync('taskkill', ['/PID', String(edge.pid), '/T', '/F'], { stdio: 'ignore' });
    await sleep(300);
    try { fs.rmSync(USER_DATA, { recursive: true, force: true }); } catch {}
  }
}

main()
  .then(() => {
    console.log(`\n${checks - failures}/${checks} checks passed`);
    process.exit(failures ? 1 : 0);
  })
  .catch((err) => { console.error(err); process.exit(1); });
