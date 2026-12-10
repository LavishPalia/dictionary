// "Share": a word card or a finished Duel, sent from the phone's share sheet or copied as a link. Every link carries
// utm_* tags, so PostHog can tell a shared link's visits from people pasting the address by hand
// (src/lib/analytics-core.ts reads them back on arrival). What is counted is the method only, never the word.

import { track } from './analytics';

export type ShareFrom = 'word' | 'duel';
/** What happened: the share sheet was used, the link was copied, the reader closed the sheet, or nothing worked. */
export type ShareOutcome = 'native' | 'copy' | 'cancelled' | 'failed';

/** The site's address: NEXT_PUBLIC_SITE_URL when set (the canonical domain), else wherever this page is open. */
export function siteOrigin(): string {
  const env = (process.env.NEXT_PUBLIC_SITE_URL ?? '').trim().replace(/\/+$/, '');
  if (env) return env;
  return typeof window === 'undefined' ? '' : window.location.origin;
}

/** A link to `path` on `origin`, tagged as a reader's share from `campaign`. */
export function taggedUrl(origin: string, path: string, campaign: ShareFrom): string {
  const query = new URLSearchParams({ utm_source: 'share', utm_medium: 'reader', utm_campaign: campaign });
  return `${origin}${path}?${query}`;
}

/** The word's own page, under its canonical headword (a variant spelling would redirect and lose the tags). */
export function wordShareUrl(origin: string, headword: string): string {
  return taggedUrl(origin, `/word/${encodeURIComponent(headword)}`, 'word');
}

export function duelShareUrl(origin: string): string {
  return taggedUrl(origin, '/play', 'duel');
}

/** "serendipity — संयोग": the share sheet adds the link after it. */
export function wordShareText(entry: { headword: string; meaning_hi: string }): string {
  return `${entry.headword} — ${entry.meaning_hi}`;
}

/** Phones and tablets get the share sheet; a desktop's (Windows, macOS) is clumsier than a copied link. */
function wantsShareSheet(data: ShareData): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return false;
  if (navigator.canShare && !navigator.canShare(data)) return false;
  return window.matchMedia?.('(pointer: coarse)').matches ?? false;
}

/** Copies with the Clipboard API, or the old way where that is missing or refused (an http page, an older WebView). */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; }
  } catch {}
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

/**
 * Shares the link: the share sheet on a phone, else the link copied. A share or a copy is counted as `word_shared`
 * with its method and where it came from; a sheet the reader closed is not counted (nothing was shared).
 */
export async function shareLink(data: { title: string; text: string; url: string }, from: ShareFrom): Promise<ShareOutcome> {
  if (wantsShareSheet(data)) {
    try {
      await navigator.share(data);
      track('word_shared', { method: 'native', from });
      return 'native';
    } catch (e) {
      if ((e as { name?: unknown } | null)?.name === 'AbortError') return 'cancelled';
      // Refused for another reason (no user gesture left, a policy): the copied link still works.
    }
  }
  if (await copyText(data.url)) {
    track('word_shared', { method: 'copy', from });
    return 'copy';
  }
  return 'failed';
}

/** What to tell the reader after a share; the share sheet speaks for itself. */
export function shareNotice(outcome: ShareOutcome): string | null {
  if (outcome === 'copy') return 'Link copied';
  if (outcome === 'failed') return 'Couldn’t share or copy the link';
  return null;
}
