// Panna's Google Play listing. Until its address is pasted in below (once the app is live), the Credits modal's
// "Get Panna on Google Play" link stays hidden.
import type { Surface } from './surface';

/** The Play listing's address. Empty until the app is live on Google Play. */
export const PLAY_STORE_URL = '';

/** Android phones and tablets: the only devices the Play listing is for. */
export const ANDROID_DEVICE = /Android/;

/** window.__pannaPlayStoreUrl (tests) ?? PLAY_STORE_URL. */
function listing(): string {
  const override = typeof window !== 'undefined' ? (window as Window & { __pannaPlayStoreUrl?: string }).__pannaPlayStoreUrl : undefined;
  return override ?? PLAY_STORE_URL;
}

/** The Play listing to link to; '' unless reading in a browser (not either app) on Android. */
export function playStoreLink(userAgent: string, surface: Surface, url: string = listing()): string {
  if (surface !== 'browser' || !ANDROID_DEVICE.test(userAgent)) return '';
  return url.startsWith('https://') ? url : '';
}
