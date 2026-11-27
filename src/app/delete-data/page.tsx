import type { Metadata } from 'next';
import { DeleteSteps, LegalPage } from '@/components/legal/Legal';
import { APP_NAME, APP_NAME_HI } from '@/lib/app-name';

export const metadata: Metadata = {
  title: 'Delete your data — पन्ना (Panna)',
  description: 'How to delete your Panna Duel leaderboard record and everything Panna keeps on your device.',
};

// The data-deletion address Play links to: the privacy policy's Delete section on its own, steps numbered.
export default function DeleteDataPage() {
  return (
    <LegalPage>
      <h1>Delete your data <span lang="hi">अपना डेटा मिटाएँ</span></h1>
      <p>How to delete what {APP_NAME} keeps about you. The full story is in the <a href="/privacy">privacy policy</a>.</p>
      <p lang="hi">{APP_NAME_HI} आपके बारे में जो रखता है, उसे मिटाने का तरीका। पूरी जानकारी <a href="/privacy">निजता नीति</a> में है।</p>
      <section id="delete" aria-label="Steps">
        <DeleteSteps />
      </section>
    </LegalPage>
  );
}
