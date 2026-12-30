// "Findable" against a running production build: robots.txt, the sitemap index, a word page's canonical and preview
// image, the image itself, noindex on the book pages, and every page's tags in its <head>.
// Usage: npm run build && npx next start, then node scripts/test-findable-http.mjs [base]   (PANNA_BASE also works)
const BASE = process.argv[2] || process.env.PANNA_BASE || 'http://localhost:3000';

let failures = 0;
function check(ok, label) {
  console.log(`${ok ? '✓' : '✗'} ${label}`);
  if (!ok) failures++;
}
const get = (path) => fetch(`${BASE}${path}`, { redirect: 'manual' });
const meta = (html, attr, name) => html.match(new RegExp(`<meta ${attr}="${name}" content="([^"]*)"`))?.[1];

const robots = await get('/robots.txt');
const robotsText = await robots.text();
check(robots.status === 200, `/robots.txt answers 200 (${robots.status})`);
check(/Disallow: \/api\//.test(robotsText) && /Disallow: \/relay\//.test(robotsText), 'robots.txt keeps crawlers out of /api/ and /relay/');
check(/Sitemap: https?:\/\/\S+\/sitemap\.xml/.test(robotsText), 'robots.txt points at the sitemap');

const index = await get('/sitemap.xml');
const indexXml = await index.text();
const children = [...indexXml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
check(index.status === 200 && /<sitemapindex/.test(indexXml), `/sitemap.xml is a sitemap index (${index.status})`);
check(children.some((u) => u.endsWith('/sitemap/pages.xml')) && children.some((u) => u.endsWith('/sitemap/a.xml')),
  `it lists the child sitemaps (${children.length})`);
const child = await get('/sitemap/a.xml');
const childXml = await child.text();
check(child.status === 200 && /<urlset/.test(childXml) && /\/word\//.test(childXml), '/sitemap/a.xml lists word pages');

const word = await get('/word/angler');
const html = await word.text();
const canonical = html.match(/<link rel="canonical" href="([^"]*)"/)?.[1];
const ogImage = meta(html, 'property', 'og:image');
check(word.status === 200, `/word/angler answers 200 (${word.status})`);
check(!!canonical && canonical.endsWith('/word/angler'), `it has a canonical URL (${canonical})`);
check(meta(html, 'property', 'og:url') === canonical, 'its og:url is the canonical URL');
check(!!ogImage && /\/word\/angler\/opengraph-image/.test(ogImage), `it has its own og:image (${ogImage})`);
check(meta(html, 'property', 'og:site_name') === 'Panna' && meta(html, 'property', 'og:locale') === 'en_IN', 'og:site_name Panna, og:locale en_IN');
check(meta(html, 'name', 'twitter:card') === 'summary_large_image', 'twitter:card summary_large_image');
check(!/<meta name="robots"/.test(html), 'a word page may be indexed');
check(/<title>angler meaning in Hindi: /.test(html), 'its title says "angler meaning in Hindi"');
const h1s = [...html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/g)].map((m) => m[1]);
check(h1s.length === 1 && h1s[0] === 'angler', `its one <h1> is the word (${h1s.join(' | ')})`);
const jsonLd = (page) => [...page.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
check(jsonLd(html).some((d) => d['@type'] === 'DefinedTerm' && d.name === 'angler' && d.url === canonical), 'it carries its DefinedTerm data');
check(jsonLd(await (await get('/')).text()).some((d) => d['@type'] === 'WebSite' && d.name === 'Panna'), 'the front page carries the site\'s name');

// Crawlers follow only <a href>: from the front page's words, the links must lead on through the book.
const wordLinks = (page) => [...new Set([...page.matchAll(/<a [^>]*href="(\/word\/[^"]+)"/g)].map((m) => m[1]))];
const linked = wordLinks(html);
check(linked.length >= 16 && linked.includes('/word/angler'), `a word page links to the words on its two pages (${linked.length})`);
const ephemeral = await (await get('/word/ephemeral')).text(); // angler has none
const similar = [...(ephemeral.match(/id="word-related"[\s\S]*?<hr/)?.[0] ?? '').matchAll(/<a [^>]*href="(\/word\/[^"]+)"/g)];
check(similar.length > 0, `and to its similar and opposite words (${similar.length})`);
check(wordLinks(await (await get('/')).text()).length >= 8 && wordLinks(await (await get('/page/100')).text()).length >= 16, 'so do the front page and the book pages');
const followed = await Promise.all(linked.slice(0, 5).map((path) => get(path)));
check(followed.every((r) => r.status === 200), 'the links answer 200, with no redirect on the way');

const image = await get(new URL(ogImage ?? '/word/angler/opengraph-image').pathname + (ogImage ? new URL(ogImage).search : ''));
const bytes = new Uint8Array(await image.arrayBuffer());
check(image.status === 200 && image.headers.get('content-type') === 'image/png', `the og:image is a PNG (${image.status} ${image.headers.get('content-type')})`);
check(bytes[0] === 0x89 && bytes[1] === 0x50 && bytes.length > 10_000, `and has a picture in it (${bytes.length} bytes)`);

for (const path of ['/', '/learn', '/play']) {
  const page = await (await get(path)).text();
  check(/\/opengraph-image/.test(meta(page, 'property', 'og:image') ?? '') && /<link rel="canonical"/.test(page), `${path} has a canonical URL and the site's og:image`);
}
const noImage = await get('/word/nosuchwordzz/opengraph-image');
check(noImage.status === 404, `a missing word's og:image answers 404 (${noImage.status})`);
const site = await get('/opengraph-image');
check(site.status === 200 && site.headers.get('content-type') === 'image/png', 'the site image is a PNG');

// A page without its own canonical (here a missing word's 404) must not inherit the front page's.
const missing = await get('/word/nosuchwordzz');
const missingHtml = await missing.text();
check(missing.status === 404 && !/<link rel="canonical"/.test(missingHtml) && !meta(missingHtml, 'property', 'og:url'),
  `a missing word answers 404 with no canonical or og:url (${missing.status})`);

// Google takes a canonical link only from the <head>, and browsers look for the app's manifest only there: without it
// Panna can't be installed from that page. (Next would put a dynamic page's tags in the <body>: see next.config.mjs.)
const AGENTS = {
  'a phone': 'Mozilla/5.0 (Linux; Android 14; Pixel 6a) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36',
  Googlebot: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
};
const TAGS = { title: /<title>/, description: /<meta name="description"/, canonical: /<link rel="canonical"/, manifest: /<link rel="manifest"/ };
for (const [who, agent] of Object.entries(AGENTS)) for (const path of ['/', '/page/1', '/word/angler', '/learn', '/play', '/privacy']) {
  const page = await (await fetch(`${BASE}${path}`, { headers: { 'user-agent': agent } })).text();
  const head = page.slice(0, page.indexOf('</head>'));
  const out = Object.keys(TAGS).filter((tag) => !TAGS[tag].test(head));
  check(out.length === 0, `${path} for ${who}: its title, description, canonical link and manifest are in the <head>${out.length ? ` (not there: ${out.join(', ')})` : ''}`);
}

const book = await (await get('/page/1')).text();
check(/<meta name="robots" content="noindex, follow"\/>/.test(book), '/page/1 is noindex, follow');

if (failures) {
  console.error(`\n✗ ${failures} check(s) failed.`);
  process.exit(1);
}
console.log('\n✓ Findable on the built site: robots, sitemaps, canonical, previews, noindex, and tags in the <head>.');
