// Browser text-to-speech voice selection. Devices differ a lot: many desktops have no Hindi voice, and some
// browsers load their voice list late (voiceschanged), so the choice is re-made whenever the list changes.
import { useCallback, useEffect, useRef, useState } from 'react';

export type SpeechLang = 'en' | 'hi';

/** Preferred voice languages, best first. Indian English first: it is what Panna's readers hear around them. */
const PREFERENCE: Record<SpeechLang, string[]> = {
  en: ['en-in', 'en-gb', 'en-us', 'en'],
  hi: ['hi-in', 'hi'],
};

const tag = (v: SpeechSynthesisVoice) => v.lang.replace('_', '-').toLowerCase();

export function pickVoice(voices: SpeechSynthesisVoice[], lang: SpeechLang): SpeechSynthesisVoice | null {
  for (const pref of PREFERENCE[lang]) {
    const match = pref.includes('-')
      ? voices.find((v) => tag(v) === pref)
      : voices.find((v) => tag(v) === pref || tag(v).startsWith(`${pref}-`));
    if (match) return match;
  }
  return null;
}

export interface VoiceState {
  /** speechSynthesis exists in this browser. */
  supported: boolean;
  /** The browser has reported its voice list (it may arrive after first render). */
  ready: boolean;
  voices: Record<SpeechLang, SpeechSynthesisVoice | null>;
}

export function useSpeechVoices(): VoiceState {
  const [state, setState] = useState<VoiceState>({ supported: true, ready: false, voices: { en: null, hi: null } });

  useEffect(() => {
    const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
    if (!synth) {
      setState({ supported: false, ready: true, voices: { en: null, hi: null } });
      return;
    }
    const load = () => {
      const voices = synth.getVoices();
      setState({
        supported: true,
        ready: voices.length > 0,
        voices: { en: pickVoice(voices, 'en'), hi: pickVoice(voices, 'hi') },
      });
    };
    load();
    synth.addEventListener('voiceschanged', load);
    return () => synth.removeEventListener('voiceschanged', load);
  }, []);

  return state;
}

/**
 * Why a language cannot be spoken, or null if it can. While the voice list is still loading nothing is
 * reported missing, so a button is never disabled just because the browser was slow.
 */
export function speechUnavailableReason(state: VoiceState, lang: SpeechLang): string | null {
  if (!state.supported) return 'This browser cannot speak words aloud';
  if (state.ready && !state.voices[lang]) {
    return lang === 'hi' ? 'No Hindi voice on this device' : 'No English voice on this device';
  }
  return null;
}

/**
 * One spoken thing at a time, and whether it is still being said (N4). `say(id, ...)` starts it; pressing the same id
 * again stops it; another id takes over. The state clears when the audio ends, fails or is stopped. Cancelling
 * makes some browsers report an error for the old utterance later, so only the current one may clear the state.
 */
export function useSpeaking() {
  const [speaking, setSpeaking] = useState<string | null>(null);
  const current = useRef<{ id: string; utterance: SpeechSynthesisUtterance } | null>(null);

  // Some browsers never report the end (iOS Safari when backgrounded), so a timer clears the state too.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearTimer = () => { if (timer.current) { clearTimeout(timer.current); timer.current = null; } };

  const stop = useCallback(() => {
    clearTimer();
    current.current = null;
    setSpeaking(null);
    if (typeof window !== 'undefined') window.speechSynthesis?.cancel();
  }, []);

  const say = useCallback((id: string, text: string, voice: SpeechSynthesisVoice | null, fallbackLang: string) => {
    const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
    if (!synth) return;
    if (current.current?.id === id) { stop(); return; }
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    if (voice) utterance.voice = voice;
    utterance.lang = voice?.lang ?? fallbackLang;
    utterance.rate = 0.9;
    const done = () => { if (current.current?.utterance === utterance) { clearTimer(); current.current = null; setSpeaking(null); } };
    utterance.onend = done;
    utterance.onerror = done;
    current.current = { id, utterance };
    setSpeaking(id);
    // If nothing starts within 5 s (a cold engine or a network voice can be slow), it won't. Once it starts, a limit with a generous allowance per character.
    const guard = (ms: number) => { clearTimer(); timer.current = setTimeout(() => { if (current.current?.utterance === utterance) stop(); }, ms); };
    utterance.onstart = () => { if (current.current?.utterance === utterance) guard(4000 + text.length * 120); };
    guard(5000);
    try {
      synth.speak(utterance);
    } catch {
      done();
    }
  }, [stop]);

  // Leaving the screen, or the page going to the background, ends the audio.
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden' && current.current) stop(); };
    const onPageHide = () => { if (current.current) stop(); };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onPageHide);
      clearTimer();
      if (current.current) window.speechSynthesis?.cancel();
    };
  }, [stop]);

  return { speaking, say, stop };
}
