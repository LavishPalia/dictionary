// What /privacy and /delete-data share: the sheet of paper they sit on, and the deletion steps (the data-deletion
// page is the privacy policy's Delete section on its own). Server components: no script, readable as plain HTML.
import type { ReactNode } from 'react';
import { APP_NAME } from '@/lib/app-name';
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

/** The deletion steps, English and then Hindi. Facts checked against the code on 27 Nov 2026. */
export function DeleteSteps() {
  return (
    <>
      <ol>
        <li>
          <b>Your Duel record.</b> In <a href={DUEL_SETTINGS}>Panna Duel → Settings</a>, tap “Delete my leaderboard
          record”. This removes your leaderboard name, scores, games and weekly totals from {APP_NAME}’s server. The row
          is there once you have a leaderboard name, after your first finished game. A {APP_NAME} backup restored on
          another device carries the same Duel identity, so that device’s next finished game creates the record again.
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
          <b>Anything else,</b> such as usage counts: write to <Email />.
        </li>
      </ol>
      <ol lang="hi">
        <li>
          <b>Duel का रिकॉर्ड।</b> <a href={DUEL_SETTINGS}>Panna Duel → Settings</a> में “Delete my leaderboard record” पर
          टैप करें। इससे {APP_NAME} के सर्वर से लीडरबोर्ड पर आपका नाम, स्कोर, खेल और हर हफ़्ते के कुल अंक मिट जाते हैं। यह
          विकल्प तब दिखता है जब आपको लीडरबोर्ड का नाम मिल चुका हो, यानी पहला खेल पूरा करने के बाद। अगर किसी दूसरे डिवाइस पर
          {' '}{APP_NAME} का बैकअप रिस्टोर किया गया है, तो उसमें Duel की वही पहचान रहती है, और वहाँ अगला खेल पूरा होते ही
          रिकॉर्ड फिर से बन जाता है।
        </li>
        <li>
          <b>इस डिवाइस पर रखी हर चीज़:</b> आपके सहेजे गए शब्द, रिव्यू का रिकॉर्ड, खोज का इतिहास और बुकप्लेट, और Duel के खेल,
          स्ट्रीक और हिंट। कॉपी रखनी हो, तो पहले ⋯ मेनू में Back up करें। <i>ब्राउज़र में:</i> उस ब्राउज़र की सेटिंग में {APP_NAME}
          {' '}की साइट का डेटा साफ़ करें। <i>Google Play वाले {APP_NAME} ऐप में:</i> Android की Settings → Apps → {APP_NAME} →
          Storage → “Manage space” खोलें। इससे ब्राउज़र में {APP_NAME} की साइट सेटिंग खुलती है, जहाँ साइट का डेटा साफ़ या रीसेट
          करें। सिर्फ़ ऐप को अनइंस्टॉल करने से, या सिर्फ़ उसकी ऐप स्टोरेज साफ़ करने से, ब्राउज़र में रखा आपका डेटा अपने-आप नहीं
          मिटता।
        </li>
        <li>
          <b>बाकी कुछ भी,</b> जैसे Usage counts: <Email /> पर लिखें।
        </li>
      </ol>
    </>
  );
}
