// Where Panna is running: inside the Play app (a Trusted Web Activity), as a web app installed from the browser, or in a
// browser tab. Chrome opens the Play app's first page with document.referrer = android-app://<package>/; later loads in
// the same app don't carry it, so the answer is remembered for the session.

export type Surface = 'twa' | 'pwa' | 'browser';

/** The Play app's Android package name (also what /.well-known/assetlinks.json names). */
export const TWA_PACKAGE = 'app.panna.dictionary';

/** sessionStorage key: 'twa' once this session was seen opening inside the Play app. */
export const SURFACE_KEY = 'panna_surface';

/** The surface, from what the page can see. Pure. */
export function readSurface(o: { referrer: string; standalone: boolean; remembered: string | null; pkg: string }): Surface {
  const app = `android-app://${o.pkg}`;
  // The package must end there: android-app://app.panna.dictionary.other/ is another app.
  if (o.referrer === app || o.referrer.startsWith(`${app}/`) || o.remembered === 'twa') return 'twa';
  return o.standalone ? 'pwa' : 'browser';
}

/** The surface this page is on. Browser only (on the server it is 'browser'). */
export function currentSurface(): Surface {
  if (typeof window === 'undefined') return 'browser';
  let remembered: string | null = null;
  try { remembered = sessionStorage.getItem(SURFACE_KEY); } catch {}
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const surface = readSurface({ referrer: document.referrer, standalone, remembered, pkg: TWA_PACKAGE });
  if (surface === 'twa' && remembered !== 'twa') {
    try { sessionStorage.setItem(SURFACE_KEY, 'twa'); } catch {}
  }
  return surface;
}

/** Panna is open as an app (the Play app or an installed web app), so installing it isn't offered. */
export function isInstalledApp(): boolean {
  return currentSurface() !== 'browser';
}
