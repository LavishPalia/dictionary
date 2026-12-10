// Redirects from Panna's old Vercel addresses to the site's own address (NEXT_PUBLIC_SITE_URL), for next.config.mjs.
// Plain JavaScript so next.config.mjs can import it; scripts/test-findable.ts tests it.

/** The hosts Panna was served from before it had its own domain. Previews use other hosts and are never redirected. */
export const OLD_HOSTS = ['panna-v0.vercel.app', 'panna-ashen.vercel.app'];

/**
 * One 308 redirect per old host to the site URL, keeping the path and query. Empty when the setting is unset (or
 * not a URL), and an old host that is the site's own host is left out, so a request is never sent to itself.
 * The analytics proxy (/relay) and /.well-known stay on the host they were asked of.
 * @param {string | undefined} siteUrlSetting the raw NEXT_PUBLIC_SITE_URL
 * @returns {{ source: string, has: { type: 'host', value: string }[], destination: string, permanent: true }[]}
 */
export function oldHostRedirects(siteUrlSetting) {
  const site = (siteUrlSetting ?? '').trim().replace(/\/+$/, '');
  if (!site) return [];
  let host;
  try { host = new URL(site).host; } catch { return []; }
  return OLD_HOSTS.filter((old) => old !== host).map((old) => ({
    source: '/:path((?!relay(?:/|$)|\\.well-known(?:/|$)).*)',
    has: [{ type: 'host', value: old.replace(/\./g, '\\.') }],
    destination: `${site}/:path`,
    permanent: true,
  }));
}
