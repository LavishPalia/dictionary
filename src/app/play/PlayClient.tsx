'use client';

import dynamic from 'next/dynamic';
import { useEffect, useMemo } from 'react';
import { webPlatform } from '../../duel/platform/web';
import { markDuelSeen } from '../../duel/platform/web/entry';
import { registerServiceWorker } from '../../lib/offline';
import { markReady, pageview, startAnalytics, track } from '../../lib/analytics';
import { landDuelEntry } from '../../lib/duel-entry';
import { duelShareUrl, shareLink, siteOrigin } from '../../lib/share';

// The game runs only in the browser: it needs the screen size, touch and audio from the first frame.
// Usage counts' page_ready: the Duel is usable once its code has arrived and drawn (after the next paint; at once in a
// tab opened in the background, which doesn't paint).
const DuelApp = dynamic(() => import('../../duel/ui/DuelApp').then((m) => {
  if (document.visibilityState === 'hidden') markReady('play');
  else requestAnimationFrame(() => requestAnimationFrame(() => markReady('play')));
  return m;
}), { ssr: false });

export default function PlayClient() {
  const platform = useMemo(() => ({
    ...webPlatform(), track,
    shareResult: (text: string) => shareLink({ title: 'Panna Duel', text, url: duelShareUrl(siteOrigin()) }, 'duel'),
  }), []);
  // Usage counts: the Duel counts as one screen, and its finished games as events (src/lib/analytics.ts).
  useEffect(() => { startAnalytics(); pageview('play'); }, []);
  // Before launch, opening /play once is what shows Panna's way in (the Play tab, the Today card) on this device.
  useEffect(() => { markDuelSeen(platform.storage); }, [platform]);
  // Panna's shell registers the worker on its own pages; someone who only ever opens /play needs it too.
  useEffect(() => { void registerServiceWorker(); }, []);
  // Chrome on Android would lay its own "Install" banner over the rack. The browser's menu still installs Panna from here.
  useEffect(() => {
    const noBanner = (e: Event) => e.preventDefault();
    window.addEventListener('beforeinstallprompt', noBanner);
    return () => window.removeEventListener('beforeinstallprompt', noBanner);
  }, []);
  // Arrived from Today's Play (D1): Today's picture lets go once the home has drawn its mini board.
  useEffect(() => landDuelEntry(), []);
  return <DuelApp basePath="/play" platform={platform} />;
}
