// The one-time tips after the first duel (UI-DESIGN §3.6). The first duel's own guide is first.ts.
// The Hindi lines are in the owner's native Hindi check list.

import type { Platform, Storage } from '../../platform/types';
import { guideDone, GUIDE_KEY } from '../../progress';

export type TipId = 'clues' | 'hint' | 'word' | 'swap' | 'calendar';

export const LATER: Record<TipId, { en: string; hi: string }> = {
  clues: { en: 'Some squares hold two clues: the top one goes across, the bottom one down. Tap a clue to read it larger.', hi: 'कुछ खानों में दो सुराग हैं: ऊपर वाला दाईं ओर चलता है, नीचे वाला नीचे की ओर। बड़ा करके पढ़ने के लिए सुराग पर टैप करें।' },
  hint: { en: 'Stuck? Hint lights every square where your tiles belong.', hi: 'हिंट बताता है कि आपकी टाइलें कहाँ जाएँगी।' },
  word: { en: 'Try Word: pick a clue and see its answer in faint letters.', hi: 'वर्ड से किसी सुराग का उत्तर हल्के अक्षरों में दिखता है।' },
  swap: { en: 'Swap trades your tiles with the bag. Swap and pass is free.', hi: 'स्वैप से आप अपनी टाइलें बदल सकते हैं।' },
  calendar: { en: 'Lost days stay open. Tap any day on the calendar to play it.', hi: 'कैलेंडर से किसी भी दिन का खेल खेलें।' },
};

/** `coach`: the first duel is finished or skipped, so nobody is led to it again. */
export interface GuideState { coach: boolean; tips: TipId[] }

export function readGuide(raw: unknown): GuideState {
  const g = raw as Partial<GuideState> | null;
  const known = (t: unknown): t is TipId => typeof t === 'string' && t in LATER;
  return { coach: guideDone(raw), tips: Array.isArray(g?.tips) ? g.tips.filter(known) : [] };
}

/** The first duel is behind this person: from now on the daily is their way in. */
export function endFirst(storage: Storage) {
  storage.set(GUIDE_KEY, { ...readGuide(storage.get(GUIDE_KEY)), coach: true });
}

/** …because they chose to go straight to the daily. */
export function skipFirst(platform: Platform) {
  if (guideDone(platform.storage.get(GUIDE_KEY))) return; // playing it once more: there is nothing to skip
  endFirst(platform.storage);
  platform.track?.('duel_progress', { mode: 'first', step: 'skipped' });
}

/** The next tip that has become useful and hasn't been shown. `firstDaily`: a daily board, before any daily is finished. */
export function nextTip(seen: Set<string>, ev: { wrongOrPass: number; dryTurns: number; passes: number; finished: number; firstDaily?: boolean }): TipId | null {
  if (!seen.has('clues') && ev.firstDaily) return 'clues';
  if (!seen.has('hint') && ev.wrongOrPass >= 1) return 'hint';
  if (!seen.has('word') && ev.dryTurns >= 2) return 'word';
  if (!seen.has('swap') && ev.passes >= 2) return 'swap';
  if (!seen.has('calendar') && ev.finished >= 1) return 'calendar';
  return null;
}
