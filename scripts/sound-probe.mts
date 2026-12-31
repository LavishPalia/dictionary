// For browser tests: hears the book's sounds. Add SOUND_PROBE before the page loads (Page.addScriptToEvaluateOnNewDocument).
import { TAKES } from '../src/lib/page-sounds';

/** A sound as it was started. 'lift' and 'land': recordings. 'made': the generated page turn that stands in for them
 *  (the only 0.35 s buffer). `at`: how long after the call it is heard, in seconds. `t`: the call, by performance.now(). */
export interface Heard { kind: 'lift' | 'land' | 'made'; at: number; t: number }

/** window.__sounds: Heard[], and window.__soundFileReady once the recordings have decoded. */
export const SOUND_PROBE = `(() => {
  const TAKES = ${JSON.stringify(TAKES)};
  const within = (part, offset) => offset >= part.at && offset < part.at + part.dur; // a short turn joins a lift partway in
  window.__sounds = []; window.__soundFileReady = false;
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (when = 0, offset, length) {
    const long = this.buffer?.duration ?? 0, at = when - this.context.currentTime, t = performance.now();
    const kind = long > 3 ? (TAKES.some((k) => within(k.lift, offset)) ? 'lift' : TAKES.some((k) => within(k.land, offset)) ? 'land' : null)
      : Math.abs(long - 0.35) < 0.001 ? 'made' : null;
    if (kind) window.__sounds.push({ kind, at, t });
    return offset === undefined ? start.call(this, when) : start.call(this, when, offset, length);
  };
  const decode = BaseAudioContext.prototype.decodeAudioData;
  BaseAudioContext.prototype.decodeAudioData = function (...a) {
    const done = decode.apply(this, a);
    done.then(() => setTimeout(() => { window.__soundFileReady = true; }), () => {});
    return done;
  };
})();`;

/** In the page: how many of each were started. */
export const SOUND_COUNT = `(() => { const n = { lift: 0, land: 0, made: 0 }; for (const s of window.__sounds) n[s.kind]++; return n; })()`;
