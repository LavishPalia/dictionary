// "Findable": the site URL setting, the sitemaps and the old-host redirects.
// Usage: npx tsx scripts/test-findable.ts   (after npm run build:data)
import Database from 'better-sqlite3';
import { createRequire } from 'module';
import { FALLBACK_SITE_URL, SITE_URL, siteUrlFrom, wordPath } from '../src/lib/site-url';
import { listHeadwords } from '../src/lib/book-data';
import { STATIC_SITEMAP_ID, sitemapIds, sitemapUrls } from '../src/lib/sitemap-groups';
import { oldHostRedirects, oldHostRewrites } from '../src/lib/host-redirects.mjs';
import { getWordEntry } from '../src/lib/book-data';
import { HOME_DESCRIPTION, HOME_TITLE, jsonLdHtml, webSiteJsonLd, wordDescription, wordJsonLd, wordTitle } from '../src/lib/search-text';
import type { DictionaryEntry } from '../src/lib/types';

// The path matcher Next uses for redirect sources (it ships without types).
const { pathToRegexp } = createRequire(import.meta.url)('next/dist/compiled/path-to-regexp') as { pathToRegexp: (source: string) => RegExp };

let failures = 0;
function check(ok: boolean, label: string) {
  console.log(`${ok ? '✓' : '✗'} ${label}`);
  if (!ok) failures++;
}

// Site URL
check(siteUrlFrom(undefined) === FALLBACK_SITE_URL, 'unset setting falls back to the current production address');
check(siteUrlFrom('   ') === FALLBACK_SITE_URL, 'a blank setting falls back too');
check(siteUrlFrom('  https://panna.in/  ') === 'https://panna.in', 'the setting is trimmed and loses its trailing slash');
check(siteUrlFrom('https://panna.in//') === 'https://panna.in', 'every trailing slash goes');
check(!SITE_URL.endsWith('/'), `SITE_URL has no trailing slash (${SITE_URL})`);
check(wordPath('X-ray') === '/word/X-ray' && wordPath("o'clock") === "/word/o'clock" && wordPath('a b') === '/word/a%20b',
  'word paths use encodeURIComponent, as the app does');

// Sitemaps
async function sitemaps() {
  const headwords = listHeadwords();
  const db = new Database('data/dictionary.db', { readonly: true });
  const entryCount = (db.prepare('SELECT COUNT(*) AS n FROM entries').get() as { n: number }).n;
  const ids = sitemapIds(headwords);
  check(ids[0] === STATIC_SITEMAP_ID && ids.length > 1, `${ids.length} sitemaps: the static pages, then ${ids.slice(1).join(' ')}`);
  check(ids.every((id) => /^[a-z0-9]+$/.test(id)), 'sitemap ids are URL-safe');

  // What src/app/sitemap.ts serves for each id.
  const { default: sitemap, generateSitemaps } = await import('../src/app/sitemap');
  const generated = (await generateSitemaps()).map((s) => s.id);
  check(JSON.stringify(generated) === JSON.stringify(ids), 'generateSitemaps returns those ids');
  const all: string[] = [];
  let largest = 0;
  for (const id of ids) {
    const urls = (await sitemap({ id })).map((e) => e.url);
    check(JSON.stringify(urls) === JSON.stringify(sitemapUrls(id, headwords)), `sitemap ${id}: ${urls.length} URLs`);
    largest = Math.max(largest, urls.length);
    all.push(...urls);
  }
  const words = all.filter((u) => u.startsWith(`${SITE_URL}/word/`));
  check(words.length === entryCount, `every entry has one sitemap URL (${words.length} of ${entryCount})`);
  check(new Set(all).size === all.length, 'no URL is listed twice');
  check(largest < 50_000, `each sitemap is under 50,000 URLs (largest ${largest})`);
  const listed = new Set(all);
  check(headwords.every((h) => listed.has(`${SITE_URL}${wordPath(h)}`)), 'word URLs use the app\'s encoding');
  check(['/', '/play', '/learn'].every((p) => all.includes(`${SITE_URL}${p}`)), 'the static pages are listed');
}

// Old-host redirects
async function redirects() {
  check(oldHostRedirects(undefined).length === 0, 'no redirects without NEXT_PUBLIC_SITE_URL');
  check(oldHostRedirects('  ').length === 0, 'no redirects for a blank setting');
  check(oldHostRedirects('not a url').length === 0, 'no redirects for a setting that is not a URL');

  const list = oldHostRedirects(' https://panna.in/ ');
  check(list.length === 2, 'one redirect for each old host');
  const hostRe = (r: (typeof list)[number]) => new RegExp(`^${r.has[0].value}$`);
  check(list.every((r) => r.permanent && r.destination === 'https://panna.in/:path'), 'they are permanent (308) and go to the site URL');
  check(hostRe(list[0]).test('panna-v0.vercel.app') && hostRe(list[1]).test('panna-ashen.vercel.app'), 'they match the old hosts');
  const previews = ['panna-v0-git-feature-lavishpalia.vercel.app', 'panna-v0xvercel.app', 'panna.in', 'localhost:3000'];
  check(previews.every((h) => list.every((r) => !hostRe(r).test(h))), 'no other host (previews, the site itself) is redirected');

  const src = pathToRegexp(list[0].source);
  const keeps = ['/', '/word/run', '/page/12', '/learn', '/sitemap.xml', '/relayer', '/sw.json', '/sw-retire.js'];
  const skips = ['/relay', '/relay/e/', '/relay/static/array.js', '/.well-known', '/.well-known/assetlinks.json', '/sw.js'];
  check(keeps.every((p) => src.test(p)), `the redirect covers ${keeps.join(' ')}`);
  check(skips.every((p) => !src.test(p)), 'the analytics proxy, /.well-known and /sw.js stay put');

  // An installed worker on an old host is replaced by one that removes itself (public/sw-retire.js).
  const rewrites = oldHostRewrites(' https://panna.in/ ');
  check(oldHostRewrites(undefined).length === 0, 'no /sw.js rewrite without NEXT_PUBLIC_SITE_URL');
  check(rewrites.length === 2 && rewrites.every((r, i) => r.source === '/sw.js' && r.destination === '/sw-retire.js'
    && r.has[0].value === list[i].has[0].value), 'on each old host, /sw.js is the retiring worker');
  check(oldHostRewrites('https://panna-v0.vercel.app').length === 1, 'but not on an old host that is the site URL');

  check(oldHostRedirects('https://panna-v0.vercel.app').map((r) => r.has[0].value).join() === 'panna-ashen\\.vercel\\.app',
    'an old host that is the site URL is not redirected to itself');

  // next.config.mjs puts them before the trailing-slash redirect, only while the setting is there.
  const before = process.env.NEXT_PUBLIC_SITE_URL;
  try {
    delete process.env.NEXT_PUBLIC_SITE_URL;
    const config = (await import('../next.config.mjs')).default;
    const without = await config.redirects!();
    type Rewrites = { beforeFiles: { source: string }[]; afterFiles: { source: string }[] };
    const rewritesWithout = (await config.rewrites!()) as Rewrites;
    process.env.NEXT_PUBLIC_SITE_URL = 'https://panna.in';
    const withIt = await config.redirects!();
    const rewritesWith = (await config.rewrites!()) as Rewrites;
    check(rewritesWithout.beforeFiles.length === 0 && rewritesWith.beforeFiles.length === 2
      && rewritesWith.beforeFiles.every((r) => r.source === '/sw.js'), 'next.config: the /sw.js rewrites come before the files, only with the setting');
    check(rewritesWith.afterFiles.length === 3 && rewritesWith.afterFiles.every((r) => r.source.startsWith('/relay/')),
      'next.config: the analytics proxy rewrites are unchanged');
    check(without.length === 1 && without[0].destination === '/:path', 'next.config: only the trailing-slash redirect without the setting');
    check(withIt.length === 3 && withIt[2].destination === '/:path' && withIt[0].destination === 'https://panna.in/:path',
      'next.config: the host redirects, then the trailing-slash one, with it');
  } finally {
    if (before === undefined) delete process.env.NEXT_PUBLIC_SITE_URL; else process.env.NEXT_PUBLIC_SITE_URL = before;
  }
}

// What a search result shows: titles, descriptions and structured data.
function searchText() {
  const entry = getWordEntry('ephemeral').entry!;
  const title = wordTitle(entry);
  check(title.startsWith('ephemeral meaning in Hindi: ') && title.includes(entry.meaning_hi.split(',')[0]) && title.endsWith(' | Panna'),
    `a word's title says what people type, and its Hindi meaning (${title})`);
  const about = wordDescription(entry);
  check([entry.meaning_hi, entry.pronunciation_deva, entry.definition_en, entry.example!.en].every((t) => about.includes(t)),
    'its description has the Hindi, the sound, the definition and the example');
  check(!/\.\./.test(about) && !about.includes('undefined'), `and reads cleanly (${about})`);

  const long = { ...entry, meaning_hi: 'एक बहुत लंबा हिंदी अर्थ, दूसरा काफ़ी लंबा हिंदी अर्थ, तीसरा अर्थ' };
  check(wordTitle(long) === 'ephemeral meaning in Hindi: एक बहुत लंबा हिंदी अर्थ | Panna', 'a long list of meanings is cut between two of them');
  const bare: DictionaryEntry = { ...entry, pronunciation_deva: '', definition_en: 'what is it?', example: undefined, similar: undefined, opposite: undefined };
  check(wordDescription(bare) === `ephemeral in Hindi: ${entry.meaning_hi}. Adjective: what is it?`, `an entry with little in it still reads well (${wordDescription(bare)})`);

  const titles = listHeadwords().map((h) => wordTitle(getWordEntry(h).entry!));
  check(new Set(titles).size === titles.length, 'no two words share a title');

  check(/English to Hindi Dictionary/.test(HOME_TITLE) && /Panna/.test(HOME_TITLE) && /Hindi/.test(HOME_DESCRIPTION), 'the front page says what Panna is');
  const term = wordJsonLd(entry);
  check(term['@type'] === 'DefinedTerm' && term.name === 'ephemeral' && term.url === `${SITE_URL}/word/ephemeral` && term.description.includes(entry.meaning_hi), 'a word page is described as a DefinedTerm');
  const site = webSiteJsonLd();
  check(site['@type'] === 'WebSite' && site.name === 'Panna' && site.url === `${SITE_URL}/`, 'the front page gives the site its name');
  const nasty = { a: '</script><b>' };
  check(!jsonLdHtml(nasty).includes('<') && JSON.parse(jsonLdHtml(nasty)).a === nasty.a, 'structured data cannot close its script tag');
}

(async () => {
  await sitemaps();
  searchText();
  await redirects();
  if (failures) {
    console.error(`\n✗ ${failures} check(s) failed.`);
    process.exit(1);
  }
  console.log('\n✓ Findable: site URL, sitemaps, search texts and redirects all correct.');
})();
