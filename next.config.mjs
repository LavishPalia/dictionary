import { oldHostRedirects, oldHostRewrites } from './src/lib/host-redirects.mjs';

// Everything is self-hosted and the app makes no third-party requests, so the policy can be strict.
// 'unsafe-inline' stays for scripts and styles until nonces are added (Next's inline bootstrap scripts need it).
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

// harfbuzzjs's files, listed for the link-preview image routes: it is imported at run time, so the tracer misses them.
const HARFBUZZ_FILES = ['package.json', 'dist/index.mjs', 'dist/harfbuzz.js', 'dist/harfbuzz.wasm'].map((f) => `./node_modules/harfbuzzjs/${f}`);

const securityHeaders = [
  { key: 'Content-Security-Policy', value: csp },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(self), geolocation=()' },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Every page's title, canonical link and manifest go in its <head>. For anyone but a few bots, Next streams a dynamic
  // page's into the <body>, where Google doesn't take a canonical link and browsers don't look for the manifest: Panna
  // couldn't be installed from a word link, a page of the book or the Duel. (Partial prerendering, which Panna doesn't
  // use, would be off for every browser with this.)
  htmlLimitedBots: /.*/,
  // Panna never uses next/image; turning the optimiser off removes the /_next/image endpoint.
  images: { unoptimized: true },
  // Which Vercel deploy this is ('production', 'preview', or '' locally), for the Duel's pre-launch hiding
  // (src/duel/platform/web/entry.ts), without relying on Vercel exposing its system variables to the browser.
  // NEXT_PUBLIC_DEPLOY_ENV is the same for usage counts (src/lib/analytics.ts): PostHog starts only on 'production', or on
  // 'preview' while NEXT_PUBLIC_ANALYTICS_PREVIEW=1 is set for Preview in Vercel.
  env: { NEXT_PUBLIC_DUEL_ENV: process.env.VERCEL_ENV ?? '', NEXT_PUBLIC_DEPLOY_ENV: process.env.VERCEL_ENV ?? '' },
  // Usage counts reach PostHog's EU servers through this site's own /relay path, so the CSP keeps connect-src 'self'.
  // Order matters: the static and array paths go to the assets host. (PostHog's Next.js reverse-proxy guide.)
  async rewrites() {
    return {
      // On the old addresses, once the site has moved, /sw.js is a worker that removes itself (src/lib/host-redirects.mjs).
      beforeFiles: oldHostRewrites(process.env.NEXT_PUBLIC_SITE_URL),
      afterFiles: [
        { source: '/relay/static/:path*', destination: 'https://eu-assets.i.posthog.com/static/:path*' },
        { source: '/relay/array/:path*', destination: 'https://eu-assets.i.posthog.com/array/:path*' },
        { source: '/relay/:path*', destination: 'https://eu.i.posthog.com/:path*' },
      ],
      fallback: [],
    };
  },
  // PostHog's API paths end in a slash (/e/, /i/v0/e/); Next's redirect to the unslashed path would break them. The
  // redirect below puts it back for every other address, so /learn/ still goes to /learn as before.
  skipTrailingSlashRedirect: true,
  async redirects() {
    return [
      // Old Vercel addresses go to the site's own domain, only once NEXT_PUBLIC_SITE_URL is set (src/lib/host-redirects.mjs).
      ...oldHostRedirects(process.env.NEXT_PUBLIC_SITE_URL),
      { source: '/:path((?!relay(?:/|$)).+)/', destination: '/:path', permanent: true },
    ];
  },
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      // Duel puzzles are published under their hash, so a name never changes content.
      { source: '/duel/p/:file*', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] },
      // So are the sounds: a new sound gets a new version in its name.
      { source: '/duel/sounds/:file*', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] },
      // The page-turn sounds too.
      { source: '/sounds/:file*', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] },
      // And the intro film: a new cut gets a new version in its name. Without this, a browser revalidating a half-cached
      // film (weak ETag, max-age=0) could fail to play it a second time ("Format error").
      { source: '/intro/:file*', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] },
    ];
  },
  // better-sqlite3 is a native module: load it from node_modules at runtime instead of bundling it.
  // harfbuzzjs (shapes Hindi for the link-preview images) loads its .wasm beside it, so it stays in node_modules too.
  serverExternalPackages: ['better-sqlite3', 'harfbuzzjs'],
  // Ship the generated database with every server route ('/**' — '/*' would miss the root page).
  outputFileTracingIncludes: {
    '/**': ['./data/dictionary.db'],
    // The fonts the link-preview images are drawn with (src/og/card.tsx).
    '/opengraph-image': ['./src/og/fonts/*.ttf', ...HARFBUZZ_FILES],
    '/word/[headword]/opengraph-image': ['./src/og/fonts/*.ttf', ...HARFBUZZ_FILES],
    // What the Duel's server reads: the published puzzles to replay games on, and the word lists for names.
    '/api/duel/games': ['./data/duel/puzzles/**', './data/duel/published.json'],
    '/api/duel/players': ['./data/sources/blocklist.txt', './data/duel/names-blocked.txt'],
    '/api/duel/players/me': ['./data/sources/blocklist.txt', './data/duel/names-blocked.txt'],
  },
};

export default nextConfig;
