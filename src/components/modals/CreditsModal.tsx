'use client';

import React, { useEffect, useState } from 'react';
import { usageCountsHere } from '@/lib/analytics';
import { APP_NAME, APP_NAME_HI } from '@/lib/app-name';
import { DELETION_CONTACT } from '@/lib/contact';
import { playStoreLink } from '@/lib/play-store';
import { currentSurface } from '@/lib/surface';

interface CreditsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const CreditsModal: React.FC<CreditsModalProps> = ({ isOpen, onClose }) => {
  // The Play listing, for a browser reader on Android: worked out in the browser, never on the server.
  const [playStore, setPlayStore] = useState('');
  // Whether counting is on here, and this device's usage-counts nickname ('': none made yet), read in the browser too.
  const [counts, setCounts] = useState<ReturnType<typeof usageCountsHere>>();
  useEffect(() => {
    if (!isOpen) return;
    setPlayStore(playStoreLink(navigator.userAgent, currentSurface()));
    setCounts(usageCountsHere());
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;
  return (
    <div
      onClick={onClose}
      style={{ position: 'fixed', inset: 0, zIndex: 140, background: 'rgba(20,10,5,.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="credits-title"
        onClick={(event) => event.stopPropagation()}
        style={{ width: '620px', maxWidth: '100%', maxHeight: '85vh', overflowY: 'auto', boxSizing: 'border-box', position: 'relative', padding: '28px 32px', background: 'linear-gradient(135deg, var(--parch), var(--parch-3))', border: '2px solid var(--sepia)', borderRadius: '6px', boxShadow: '0 24px 60px rgba(0,0,0,.7)', color: 'var(--ink)' }}
      >
        <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '16px' }}>
          <h2 id="credits-title" style={{ margin: 0, font: '30px var(--font-fell)' }}>Sources & acknowledgements</h2>
          <button type="button" onClick={onClose} aria-label="Close credits" style={{ border: 0, background: 'transparent', color: 'var(--crimson)', fontSize: '24px', cursor: 'pointer' }}>×</button>
        </header>

        <div style={{ marginTop: '18px', display: 'grid', gap: '15px', lineHeight: 1.5 }}>
          <section>
            <h3 style={{ margin: '0 0 3px', color: 'var(--crimson)', font: '18px var(--font-fell)' }}>Princeton WordNet 3.1</h3>
            <p style={{ margin: 0, fontSize: '14px' }}>Lexical database and sense information used for English vocabulary content. WordNet is made available under a BSD-style license. Princeton University “About WordNet” notice: <a href="https://wordnet.princeton.edu/" target="_blank" rel="noreferrer" style={{ color: 'var(--crimson)' }}>wordnet.princeton.edu</a>.</p>
          </section>
          <section>
            <h3 style={{ margin: '0 0 3px', color: 'var(--crimson)', font: '18px var(--font-fell)' }}>CMU Pronouncing Dictionary</h3>
            <p style={{ margin: 0, fontSize: '14px' }}>English pronunciation data, distributed under a BSD-style license by Carnegie Mellon University: <a href="https://www.speech.cs.cmu.edu/cgi-bin/cmudict" target="_blank" rel="noreferrer" style={{ color: 'var(--crimson)' }}>CMUdict</a>. Devanagari pronunciations are generated approximations, with project-curated overrides for selected words.</p>
          </section>
          <section>
            <h3 style={{ margin: '0 0 3px', color: 'var(--crimson)', font: '18px var(--font-fell)' }}>AGID / SCOWL</h3>
            <p style={{ margin: 0, fontSize: '14px' }}>Inflection data supports lookup of forms such as plurals and verb tenses. AGID is by Kevin Atkinson and is free to use with its copyright notice; SCOWL materials carry their own notices. See <a href="https://wordlist.aspell.net/" target="_blank" rel="noreferrer" style={{ color: 'var(--crimson)' }}>SCOWL</a> and the included data-source notices.</p>
          </section>
          <section id="usage-counts-notice" style={{ borderTop: '1px solid var(--rule)', paddingTop: '12px' }}>
            <h3 style={{ margin: '0 0 5px', color: 'var(--crimson)', font: '18px var(--font-fell)' }}>Usage counts</h3>
            <p style={{ margin: '0 0 7px', fontSize: '14px' }}>To see how the book is used, {APP_NAME} counts visits and actions, without your name, with PostHog: a random number for this device, a made-up nickname, the screens you open and for how long, how long the first one took to load (with your connection type), the campaign tag of a link that brought you here, whether a search found a word, how many words you save or review, and how your Duel games go, never which words or what you searched. It also notes your browser, operating system and language, the kind of device, its screen size, memory and time zone, roughly where you are (such as your city, worked out from your internet address, which isn’t kept), the site that sent you, and how {APP_NAME} was opened. Your name is sent only if you tick “Share my name” on your bookplate. No email, IP address or search text is recorded. Turn it off any time in ⋯ → Usage counts. To have your data deleted, write to <span style={{ whiteSpace: 'nowrap' }}>{DELETION_CONTACT}</span>.
              {counts && !counts.on && <> Usage counts are off on this device.</>}
              {counts?.on && !counts.nickname && <> This device has no usage-counts nickname yet.</>}
              {counts?.nickname && <> This device’s usage-counts nickname is <b className="usage-nickname">{counts.nickname}</b>. Include it when you write to have your usage counts deleted.</>}
              {' '}Read the full <a href="/privacy" style={{ color: 'var(--crimson)' }}>privacy policy</a>.</p>
            <p lang="hi" style={{ margin: 0, fontSize: '14px' }}>{APP_NAME_HI} बिना नाम के गिनता है कि किताब कैसे इस्तेमाल होती है: कौन-सी स्क्रीन खोली गई और कितनी देर, पहली स्क्रीन खुलने में कितना समय लगा, आप किस लिंक से आए (उसका कैम्पेन टैग), खोज में शब्द मिला या नहीं, कितने शब्द सहेजे या दोहराए गए, और Duel के खेल कैसे रहे, पर कौन-से शब्द या आपने क्या खोजा, यह कभी नहीं। साथ में यह भी दर्ज होता है: आपका ब्राउज़र, ऑपरेटिंग सिस्टम और भाषा, किस तरह का डिवाइस है (उसकी स्क्रीन का आकार, मेमोरी, टाइम ज़ोन), आप मोटे तौर पर कहाँ हैं (जैसे आपका शहर; यह अंदाज़ा आपके इंटरनेट पते से लगता है, जो रखा नहीं जाता), आप किस साइट से आए, और {APP_NAME_HI} कैसे खोला गया। आपका नाम तभी भेजा जाता है जब आप अपनी बुकप्लेट पर “Share my name” पर टिक करें। इसे कभी भी ⋯ → Usage counts में बंद करें। अपना डेटा मिटवाने के लिए <span style={{ whiteSpace: 'nowrap' }}>{DELETION_CONTACT}</span> पर लिखें।
              {counts && !counts.on && <> इस डिवाइस पर Usage counts बंद है।</>}
              {counts?.on && !counts.nickname && <> इस डिवाइस का अभी कोई Usage counts उपनाम नहीं बना है।</>}
              {counts?.nickname && <> इस डिवाइस का Usage counts उपनाम <b className="usage-nickname">{counts.nickname}</b> है। Usage counts का डेटा मिटवाने के लिए लिखते समय इसे ज़रूर बताएँ।</>}
              {' '}पूरी जानकारी <a href="/privacy" style={{ color: 'var(--crimson)' }}>निजता नीति</a> में है।</p>
          </section>
          <section style={{ borderTop: '1px solid var(--rule)', paddingTop: '12px' }}>
            <h3 style={{ margin: '0 0 5px', color: 'var(--crimson)', font: '18px var(--font-fell)' }}>Editorial and review status</h3>
            <p style={{ margin: '0 0 7px', fontSize: '14px' }}>The 453 original dictionary entries are Project Panna editorial content and are marked reviewed. The 305 added closed-class entries were machine-assisted and have not yet had native Hindi-speaker review.</p>
            <p style={{ margin: 0, fontSize: '14px' }}>The planned Phase 4 review of the expanded Hindi glosses is not complete. The current staged batch contains 20 generated gloss records awaiting review; do not treat them as human-reviewed or sample-audited.</p>
          </section>
          {playStore && (
            <section style={{ borderTop: '1px solid var(--rule)', paddingTop: '12px' }}>
              <p style={{ margin: 0, fontSize: '14px' }}>
                <a id="play-store-link" href={playStore} style={{ color: 'var(--crimson)' }}>
                  Get {APP_NAME} on Google Play · <span lang="hi">{APP_NAME_HI} को Google Play से पाएँ</span>
                </a>
              </p>
            </section>
          )}
        </div>
      </section>
    </div>
  );
};
