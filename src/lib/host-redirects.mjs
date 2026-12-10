// Redirects from Panna's old Vercel addresses to the site's own address (NEXT_PUBLIC_SITE_URL), for next.config.mjs.
// Plain JavaScript so next.config.mjs can import it; scripts/test-findable.ts tests it.

/** The hosts Panna was served from before it had its own domain. Previews use other hosts and are never redirected. */
export const OLD_HOSTS = ['panna-v0.vercel.app', 'panna-ashen.vercel.app'];

/**
 * One 308 redirect per old host to the site URL, keeping the path and query. Empty when the setting is unset (or
 * not a URL), and an old host that is the site's own host is left out, so a request is never sent to itself.
 * The analytics proxy (/relay) and /.well-known stay on the host they were asked of, and so does /sw.js (see
 * oldHostRewrites).
 * @param {string | undefined} siteUrlSetting the raw NEXT_PUBLIC_SITE_URL
 * @returns {{ source: string, has: { type: 'host', value: string }[], destination: string, permanent: true }[]}
 */
export function oldHostRedirects(siteUrlSetting) {
  const site = siteFrom(siteUrlSetting);
  if (!site) return [];
  return movedHosts(site).map((has) => ({
    source: '/:path((?!relay(?:/|$)|\\.well-known(?:/|$)|sw\\.js$).*)',
    has,
    destination: `${site.url}/:path`,
    permanent: true,
  }));
}

/**
 * On the old hosts, /sw.js is answered with public/sw-retire.js once the redirects are on. A reader's installed
 * worker there can't follow them: it fetches pages in cors mode, so the 308 to another origin fails and it serves
 * its cached copy, and a redirected /sw.js would fail every update check, so it could never be replaced. The retire
 * worker is fetched on the next update check, removes itself and its caches, and reloads the open tabs, which then
 * follow the redirect. A beforeFiles rewrite, as public/sw.js would otherwise be served first.
 * @param {string | undefined} siteUrlSetting the raw NEXT_PUBLIC_SITE_URL
 * @returns {{ source: string, has: { type: 'host', value: string }[], destination: string }[]}
 */
export function oldHostRewrites(siteUrlSetting) {
  const site = siteFrom(siteUrlSetting);
  if (!site) return [];
  return movedHosts(site).map((has) => ({ source: '/sw.js', has, destination: '/sw-retire.js' }));
}

/** @param {string | undefined} setting */
function siteFrom(setting) {
  const url = (setting ?? '').trim().replace(/\/+$/, '');
  if (!url) return null;
  try { return { url, host: new URL(url).host }; } catch { return null; }
}

/** The host conditions for the old hosts other than the site's own. @param {{ host: string }} site */
function movedHosts(site) {
  return OLD_HOSTS.filter((old) => old !== site.host).map((old) => [{ type: /** @type {'host'} */ ('host'), value: old.replace(/\./g, '\\.') }]);
}
