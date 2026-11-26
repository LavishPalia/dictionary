import type { Metadata } from 'next';
import { DeleteSteps, EFFECTIVE_DATE, Email, LegalPage } from '@/components/legal/Legal';
import { APP_NAME } from '@/lib/app-name';

export const metadata: Metadata = {
  title: 'Privacy policy — पन्ना (Panna)',
  description: 'What Panna keeps on your device, what reaches its server, and how to delete it. No ads, no selling of data.',
};

// The privacy policy Play links to. Each fact here was checked against the code on 27 Nov 2026; the Usage counts
// section says what the Credits notice says (src/components/modals/CreditsModal.tsx), so keep the two together.
export default function PrivacyPage() {
  return (
    <LegalPage>
      <h1>Privacy policy <span lang="hi">निजता नीति</span></h1>
      <p className="legal-date">Effective date: {EFFECTIVE_DATE.en} · <span lang="hi">लागू होने की तारीख: {EFFECTIVE_DATE.hi}</span></p>
      <p>
        {APP_NAME} is an English–Hindi dictionary. It shows no ads and does not sell your data. This page says what stays
        on your device, what reaches {APP_NAME}’s server, and how to delete it.
      </p>
      <p lang="hi">
        {APP_NAME} एक अंग्रेज़ी–हिंदी शब्दकोश है। इसमें कोई विज्ञापन नहीं है, और आपका डेटा बेचा नहीं जाता। यह पेज बताता है कि
        क्या आपके डिवाइस पर ही रहता है, क्या {APP_NAME} के सर्वर तक जाता है, और उसे कैसे मिटाएँ।
      </p>

      <section id="on-device" aria-labelledby="on-device-title">
        <h2 id="on-device-title">On your device <span lang="hi">आपके डिवाइस पर</span></h2>
        <p>
          Your saved words, review records, lookup history and bookplate name, and your Duel games, streak and hints, are
          kept in the browser’s storage on this device. Clearing the site data for {APP_NAME} in the browser removes them;
          uninstalling the {APP_NAME} app, or clearing only its app storage, does not by itself (see Deleting your data,
          below). To keep a copy, use Back up in the ⋯ menu. Finished Duel games also go to {APP_NAME}’s server for the leaderboard
          (below).
        </p>
        <p lang="hi">
          आपके सहेजे गए शब्द, रिव्यू का रिकॉर्ड, खोज का इतिहास और बुकप्लेट का नाम, और Duel के खेल, स्ट्रीक और हिंट, इसी
          डिवाइस पर ब्राउज़र की स्टोरेज में रहते हैं। ब्राउज़र में {APP_NAME} की साइट का डेटा साफ़ करने पर ये मिट जाते हैं;
          {' '}{APP_NAME} ऐप को अनइंस्टॉल करने से, या सिर्फ़ उसकी ऐप स्टोरेज साफ़ करने से, ये अपने-आप नहीं मिटते (नीचे “अपना डेटा मिटाना” देखें)।
          इनकी कॉपी रखनी हो, तो
          ⋯ मेनू में Back up इस्तेमाल करें। पूरे हुए Duel खेल लीडरबोर्ड के लिए {APP_NAME} के सर्वर पर भी जाते हैं (नीचे देखें)।
        </p>
      </section>

      <section id="server" aria-labelledby="server-title">
        <h2 id="server-title">On {APP_NAME}’s server <span lang="hi">{APP_NAME} के सर्वर पर</span></h2>
        <p>
          {APP_NAME} runs on Vercel, and the Duel’s database is Neon Postgres. You have a record there only after you
          finish a Panna Duel game. It holds a random player id, a hashed token (a scrambled copy of the key that shows the
          record is yours), your leaderboard name, your games (the moves, the score and the times) and your weekly totals.
          Your leaderboard name is made up for you, such as “Curious Inkwell”, until you choose another.
        </p>
        <p>
          To limit how many players one address can create in an hour, the server also keeps a one-way (SHA-256) hash of
          your internet (IP) address, with the time, when your player is created. It is stored without your player id,
          and hashes more than an hour old are deleted the next time the server notes a new one. Renames are limited the
          same way, by your player id rather than your address; that note is cleared out the same way, or when you delete
          your record.
        </p>
        <p lang="hi">
          {APP_NAME}, Vercel पर चलता है, और Duel का डेटाबेस Neon Postgres है। वहाँ आपका रिकॉर्ड तभी बनता है जब आप Panna Duel
          का कोई खेल पूरा करते हैं। उसमें होता है: एक रैंडम खिलाड़ी आईडी, एक हैश किया हुआ टोकन (उस चाबी की बदली हुई कॉपी, जिससे
          पता चलता है कि रिकॉर्ड आपका है), लीडरबोर्ड पर आपका नाम, आपके खेल (चालें, स्कोर और समय) और हर हफ़्ते के कुल अंक।
          लीडरबोर्ड का नाम आपके लिए अपने-आप बनता है, जैसे “Curious Inkwell”, जब तक आप कोई दूसरा नाम न चुनें।
        </p>
        <p lang="hi">
          एक पते से एक घंटे में कितने खिलाड़ी बन सकते हैं, इसकी सीमा रखने के लिए, खिलाड़ी बनते समय सर्वर आपके इंटरनेट (IP)
          पते का एक-तरफ़ा (SHA-256) हैश, समय के साथ, रखता है। इसके साथ आपकी खिलाड़ी आईडी नहीं रखी जाती, और एक घंटे से पुराने
          हैश, सर्वर के अगली बार ऐसा नोट लिखते समय मिटा दिए जाते हैं। नाम बदलने की सीमा भी इसी तरह रखी जाती है, पर आपके पते
          की जगह आपकी खिलाड़ी आईडी से; वह नोट भी इसी तरह मिटता है, या तब, जब आप अपना रिकॉर्ड मिटाते हैं।
        </p>
      </section>

      <section id="lookups" aria-labelledby="lookups-title">
        <h2 id="lookups-title">Looking up words <span lang="hi">शब्द खोजना</span></h2>
        <p>
          When you look up a word, the search goes to {APP_NAME}’s server to fetch the entry. {APP_NAME} doesn’t keep your
          searches, but the host’s normal request logs exist.
        </p>
        <p lang="hi">
          जब आप कोई शब्द खोजते हैं, तो खोज {APP_NAME} के सर्वर तक जाती है, ताकि उस शब्द की जानकारी लाई जा सके। {APP_NAME} आपकी
          खोजें नहीं रखता, पर होस्ट के सामान्य रिक्वेस्ट लॉग बनते हैं।
        </p>
      </section>

      <section id="usage-counts" aria-labelledby="usage-counts-title">
        <h2 id="usage-counts-title">Usage counts <span lang="hi">इस्तेमाल की गिनती</span></h2>
        <p>
          To see how the book is used, {APP_NAME} counts visits and actions anonymously with PostHog, on its servers in the
          EU. The counts go through {APP_NAME}’s own address (/relay), not straight to PostHog. They hold a random number for
          this device, a made-up nickname, the screens you open and the features you use, and how many words you save or
          review, never which words. They also carry the kind of browser and device you use (its screen size and time
          zone), the site that sent you, and how {APP_NAME} was opened (for example, as an installed app). Your bookplate name is sent only if you tick “Share my name” on your bookplate. No
          email, IP address or search is recorded. Usage counts are off when you switch off ⋯ → Usage counts, and also
          when your browser sends Do Not Track or Global Privacy Control.
        </p>
        <p lang="hi">
          किताब कैसे इस्तेमाल होती है, यह देखने के लिए {APP_NAME} बिना नाम के PostHog से गिनती करता है, जिसके सर्वर यूरोप (EU)
          में हैं। यह गिनती सीधे PostHog नहीं, बल्कि {APP_NAME} के अपने पते (/relay) से होकर जाती है। इसमें होता है: इस डिवाइस के
          लिए एक रैंडम नंबर, एक बनाया हुआ उपनाम, आप कौन-सी स्क्रीन खोलते हैं और कौन-सी सुविधाएँ इस्तेमाल करते हैं, और कितने शब्द
          सहेजे या दोहराए, पर कौन-से शब्द, यह कभी नहीं। साथ में यह भी जाता है कि आप किस तरह का ब्राउज़र और डिवाइस इस्तेमाल करते
          हैं (उसकी स्क्रीन का आकार और टाइम ज़ोन), आप किस साइट से आए, और {APP_NAME} कैसे खोला गया (जैसे, इंस्टॉल किए गए ऐप की
          तरह)। आपकी बुकप्लेट का नाम तभी भेजा जाता है जब आप अपनी बुकप्लेट पर “Share my
          name” पर टिक करें। कोई ईमेल, IP पता या खोज दर्ज नहीं होती। ⋯ → Usage counts बंद करने पर, या ब्राउज़र के Do Not Track
          या Global Privacy Control भेजने पर, यह गिनती बंद रहती है।
        </p>
      </section>

      <section id="reports" aria-labelledby="reports-title">
        <h2 id="reports-title">Reporting a problem <span lang="hi">गड़बड़ी बताना</span></h2>
        <p>
          “Report a problem” on a word sends {APP_NAME} the word, the problems you tick and your note. No IP address or
          browser details are stored with a report. To limit reports per hour, a one-way hash of your IP address is held
          briefly in the server’s memory; it is never saved.
        </p>
        <p lang="hi">
          किसी शब्द पर “Report a problem” से {APP_NAME} को वह शब्द, आपकी चुनी हुई गड़बड़ियाँ और आपका नोट जाता है। रिपोर्ट के साथ
          कोई IP पता या ब्राउज़र की जानकारी नहीं रखी जाती। एक घंटे में भेजी जाने वाली रिपोर्टों की सीमा रखने के लिए, आपके IP पते
          का एक-तरफ़ा हैश थोड़ी देर सर्वर की मेमोरी में रहता है; उसे कभी सहेजा नहीं जाता।
        </p>
      </section>

      <section id="delete" aria-labelledby="delete-title">
        <h2 id="delete-title">Deleting your data <span lang="hi">अपना डेटा मिटाना</span></h2>
        <DeleteSteps />
      </section>

      <section id="contact" aria-labelledby="contact-title">
        <h2 id="contact-title">Contact <span lang="hi">संपर्क</span></h2>
        <p>Questions about privacy, or a request to delete your data: <Email />.</p>
        <p lang="hi">निजता से जुड़ा कोई सवाल हो, या अपना डेटा मिटवाना हो, तो <Email /> पर लिखें।</p>
      </section>
    </LegalPage>
  );
}
