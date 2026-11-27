// What /privacy and /delete-data share: the sheet of paper they sit on, and the deletion steps (the data-deletion
// page is the privacy policy's Delete section on its own). Server components: no script, readable as plain HTML.
import type { ReactNode } from 'react';
import { APP_NAME, APP_NAME_HI } from '@/lib/app-name';
import { DELETION_CONTACT } from '@/lib/contact';
import '@/styles/legal.css';

/** The day these pages took effect. Change it when the policy changes. */
export const EFFECTIVE_DATE = { en: '27 November 2026', hi: '27 नवंबर 2026' };

/** Where the Duel's "Delete my leaderboard record" row is (src/duel/ui/settings/Settings.tsx). */
const DUEL_SETTINGS = '/play/settings';

export function LegalPage({ children }: { children: ReactNode }) {
  return (
    <main className="legal">
      <article className="legal-paper">
        <a className="legal-back" href="/">← Back to {APP_NAME}</a>
        {children}
      </article>
    </main>
  );
}

export const Email = () => <a href={`mailto:${DELETION_CONTACT}`}>{DELETION_CONTACT}</a>;

/** Where a reader finds this device's usage-counts nickname (src/components/modals/CreditsModal.tsx, from ReadingMenu). */
export const NICKNAME_PATH = '⋯ → Sources & credits';

/**
 * The deletion steps, English and then Hindi, then what stays after a delete and for how long (Play asks for both).
 * Facts checked against the code on 27 Nov 2026.
 */
export function DeleteSteps() {
  return (
    <>
      <ol>
        <li>
          <b>Your Duel record.</b> In <a href={DUEL_SETTINGS}>Panna Duel → Settings</a>, tap “Delete my leaderboard
          record”. This removes your leaderboard name, scores, games and weekly totals from {APP_NAME}’s server. The row
          is there once you have a leaderboard name, after your first finished game. A {APP_NAME} backup restored on any
          device carries the same Duel identity, so that device’s next finished game creates the record again.
        </li>
        <li>
          <b>Everything on this device:</b> your saved words, review records, lookup history and bookplate, and your Duel
          games, streak and hints. To keep a copy first, use Back up in the ⋯ menu. <i>In a browser:</i> clear the site
          data for {APP_NAME} in that browser’s settings. <i>In the {APP_NAME} app from Google Play:</i> open Android
          Settings → Apps → {APP_NAME} → Storage → “Manage space”. That opens {APP_NAME}’s site settings in the browser,
          where you clear or reset the site’s data. Uninstalling the app, or clearing only its app storage, does not by
          itself remove the reading data the browser keeps.
        </li>
        <li>
          <b>Anything else,</b> such as usage counts: write to <Email />. For usage counts, include this device’s
          nickname, shown in {NICKNAME_PATH}, under Usage counts.
        </li>
      </ol>
      <div id="what-stays">
        <p><b>What stays, and for how long.</b> After you delete your Duel record:</p>
        <ul>
          <li>
            The SHA-256 hash of your internet (IP) address, kept to limit how many players one address creates, stays.
            It is stored without your player id, and is deleted once it is over an hour old, the next time any player
            joins or changes their name.
          </li>
          <li>
            The public leaderboard can show your old name for up to five and a half minutes, from the copy the network
            keeps for speed. Another player’s device can show the board it last loaded until it loads the board again.
          </li>
          <li>
            The hosting provider (Vercel) keeps its normal request logs, and the database provider (Neon) keeps a short
            history for restoring the database; both are cleared on those providers’ own schedules.
          </li>
          <li>Usage counts are not removed by deleting your Duel record; step 3 says how to ask.</li>
        </ul>
        <p>Requests by email are answered within 30 days.</p>
      </div>
      <ol lang="hi">
        <li>
          <b>Duel का रिकॉर्ड।</b> <a href={DUEL_SETTINGS}>{APP_NAME_HI} Duel → Settings</a> में “Delete my leaderboard
          record” पर टैप करें। इससे {APP_NAME_HI} के सर्वर से लीडरबोर्ड पर आपका नाम, स्कोर, खेल और हर हफ़्ते के कुल अंक मिट
          जाते हैं। यह विकल्प तब दिखता है जब आपको लीडरबोर्ड का नाम मिल चुका हो, यानी पहला खेल पूरा करने के बाद। अगर किसी भी
          डिवाइस पर {APP_NAME_HI} का बैकअप रिस्टोर किया जाता है, तो उसमें Duel की वही पहचान रहती है, और वहाँ अगला खेल पूरा
          होते ही रिकॉर्ड फिर से बन जाता है।
        </li>
        <li>
          <b>इस डिवाइस पर रखी हर चीज़:</b> आपके सहेजे गए शब्द, रिव्यू का रिकॉर्ड, खोज का इतिहास और बुकप्लेट, और Duel के खेल,
          स्ट्रीक और हिंट। कॉपी रखनी हो, तो पहले ⋯ मेनू में Back up करें। <i>ब्राउज़र में:</i> उस ब्राउज़र की सेटिंग में
          {' '}{APP_NAME_HI} की साइट का डेटा साफ़ करें। <i>Google Play वाले {APP_NAME_HI} ऐप में:</i> Android की Settings → Apps
          → {APP_NAME_HI} → Storage → “Manage space” खोलें। इससे ब्राउज़र में {APP_NAME_HI} की साइट सेटिंग खुलती है, जहाँ साइट का डेटा
          साफ़ या रीसेट करें। सिर्फ़ ऐप को अनइंस्टॉल करने से, या सिर्फ़ उसकी ऐप स्टोरेज साफ़ करने से, ब्राउज़र में रखा आपका डेटा
          अपने-आप नहीं मिटता।
        </li>
        <li>
          <b>बाकी कुछ भी,</b> जैसे Usage counts: <Email /> पर लिखें। Usage counts के लिए, इस डिवाइस का उपनाम भी लिखें। यह
          {' '}{NICKNAME_PATH} में, Usage counts के नीचे दिखता है।
        </li>
      </ol>
      <div lang="hi">
        <p><b>क्या रह जाता है, और कब तक।</b> Duel का रिकॉर्ड मिटाने के बाद:</p>
        <ul>
          <li>
            एक पते से कितने खिलाड़ी बनें, इसकी सीमा रखने के लिए रखा गया आपके इंटरनेट (IP) पते का SHA-256 हैश रह जाता है। इसके
            साथ आपकी खिलाड़ी आईडी नहीं रखी जाती। एक घंटे से पुराना हो जाने के बाद, जब अगली बार कोई भी खिलाड़ी जुड़ता है या अपना
            नाम बदलता है, तब यह मिटा दिया जाता है।
          </li>
          <li>
            सार्वजनिक लीडरबोर्ड पर आपका पुराना नाम, नेटवर्क की रखी कॉपी से, साढ़े पाँच मिनट तक दिख सकता है। किसी दूसरे खिलाड़ी के
            डिवाइस पर, उसका आख़िरी बार लोड किया हुआ लीडरबोर्ड तब तक दिख सकता है, जब तक वह उसे फिर से लोड न करे।
          </li>
          <li>
            होस्टिंग कंपनी (Vercel) के सामान्य रिक्वेस्ट लॉग, और डेटाबेस कंपनी (Neon) का, डेटाबेस वापस लाने के लिए रखा गया
            थोड़े समय का इतिहास भी रह जाते हैं; ये उन कंपनियों के अपने तय समय पर मिटते हैं।
          </li>
          <li>Duel का रिकॉर्ड मिटाने से Usage counts नहीं मिटते; उनके लिए क्या करें, यह तीसरे कदम में लिखा है।</li>
        </ul>
        <p>ईमेल से आए अनुरोधों का जवाब 30 दिनों के अंदर दिया जाता है।</p>
      </div>
    </>
  );
}
