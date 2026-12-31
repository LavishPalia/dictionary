/**
 * The book's sounds. Page turns are recordings (page-sounds.ts), downloaded once, after the first tap and only while
 * Page sounds is on. Until they are ready, or if they can't be had, a generated paper sound stands in: a turn never
 * waits for the file. The margin notes' pencil is always generated.
 */
import { nextTake, PAGE_SOUNDS_SRC, riffleHits, SIDE, SOON, TAKES, turnHits, vary, type Hit, type TurnDir } from './page-sounds';

/** The recordings' level, chosen by the owner by ear (31 Dec 2026): 2.5 times what matched the generated sound's. */
const LEVEL = 0.165;
/** Browsers' MP3 decoders may leave the file up to 60 ms late: each part plays this much past its end (it is silent
 *  there), so its tail is never cut. */
const TAIL = 0.06;
/** The fade-in of a part joined partway in (seconds). */
const FADE = 0.015;
/** After a failed download, the next turn to try again comes no sooner than this. */
const RETRY_MS = 60_000;
/** Where the generated turn starts: as the page nears the spine. */
const GENERATED_AT = 0.44;

export interface SoundDeps { audioContext?: () => AudioContext; fetchFn?: typeof fetch; rnd?: () => number; now?: () => number }

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private isMuted: boolean = false;
  /** The decoded recordings, once there. */
  private file: AudioBuffer | null = null;
  private loading = false;
  private retryAt = 0;
  private lastTake: number | null = null;
  /** What is playing or booked, so it can be stopped. */
  private live = new Set<AudioBufferSourceNode>();
  private readonly rnd: () => number;
  private readonly now: () => number;

  /** `deps`: stand-ins, for the tests. */
  constructor(private readonly deps: SoundDeps = {}) {
    this.rnd = deps.rnd ?? Math.random;
    this.now = deps.now ?? Date.now;
  }

  private createContext() {
    if (this.ctx) return;
    if (this.deps.audioContext) { this.ctx = this.deps.audioContext(); return; }
    if (typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
  }

  private initContext() {
    this.createContext();
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
    void this.load();
  }

  /** Downloads and decodes the recordings, once. */
  private async load() {
    const ctx = this.ctx;
    if (!ctx || this.file || this.loading || this.now() < this.retryAt) return;
    this.loading = true;
    try {
      const res = await (this.deps.fetchFn ?? fetch)(PAGE_SOUNDS_SRC, { priority: 'low' });
      if (!res.ok) throw new Error(String(res.status));
      this.file = await ctx.decodeAudioData(await res.arrayBuffer());
    } catch {
      this.retryAt = this.now() + RETRY_MS; // the generated sound stands in
    } finally {
      this.loading = false;
    }
  }

  private track(source: AudioBufferSourceNode) {
    this.live.add(source);
    source.addEventListener('ended', () => this.live.delete(source));
  }

  /** Plays parts of the recordings, each at its time. */
  private play(ctx: AudioContext, file: AudioBuffer, hits: Hit[]) {
    const t0 = ctx.currentTime;
    for (const { part, at, vol, rate, pan, skip = 0 } of hits) {
      const source = ctx.createBufferSource();
      source.buffer = file;
      source.playbackRate.value = rate;
      const gain = ctx.createGain();
      if (skip) { // joined partway in: a quick fade, so it doesn't click
        gain.gain.setValueAtTime(0, t0 + at);
        gain.gain.linearRampToValueAtTime(LEVEL * vol, t0 + at + FADE);
      } else gain.gain.value = LEVEL * vol;
      source.connect(gain);
      if (typeof ctx.createStereoPanner === 'function') {
        const side = ctx.createStereoPanner();
        side.pan.value = pan;
        gain.connect(side).connect(ctx.destination);
      } else gain.connect(ctx.destination);
      source.start(t0 + at, part.at + skip, part.dur - skip + TAIL);
      this.track(source);
    }
  }

  private takeNext(): number {
    this.lastTake = nextTake(this.lastTake, this.rnd);
    return this.lastTake;
  }

  private armed = false;

  /**
   * Makes the audio context at the first gesture, ahead of the first sound: creating it takes 50-100 ms, which would
   * otherwise stall the first page turn as it starts. A gesture lets it start without a browser warning. A touch
   * counts only when it lifts (pointerup): its pointerdown is not a user activation, and making the context there
   * would delay the first swipe's finger-follow.
   * Idempotent. While sounds are muted the listeners stay, so unmuting later still gets a warm context.
   */
  public warm() {
    if (this.armed || this.ctx || typeof window === 'undefined') return;
    this.armed = true;
    const events = ['pointerdown', 'pointerup', 'keydown'] as const;
    const onGesture = (e: Event) => {
      if (this.isMuted) return;
      if (e.type === 'pointerdown' && (e as PointerEvent).pointerType === 'touch') return;
      this.initContext();
      events.forEach((e) => window.removeEventListener(e, onGesture));
    };
    events.forEach((e) => window.addEventListener(e, onGesture, { passive: true }));
  }

  /** Muted: whatever is playing or booked stops too. */
  public setMuted(muted: boolean) {
    this.isMuted = muted;
    if (!muted) return;
    this.live.forEach((source) => source.stop());
    this.live.clear();
  }

  public getMuted(): boolean {
    return this.isMuted;
  }

  /** A page turning over `ms`: call it as the turn starts. With no `ms`, a page changed at once: one short turn. */
  public playPageTurn({ ms, dir = 1 }: { ms?: number; dir?: TurnDir } = {}) {
    if (this.isMuted) return;
    this.initContext();
    if (!this.ctx) return;
    if (this.file) this.play(this.ctx, this.file, turnHits(this.takeNext(), ms ?? 400, dir, this.rnd));
    else this.generatedTurn(ms === undefined ? 0 : (ms / 1000) * GENERATED_AT);
  }

  /** A long jump of `ms` through many pages. */
  public playRiffle({ ms, dir = 1 }: { ms: number; dir?: TurnDir }) {
    if (this.isMuted) return;
    this.initContext();
    if (!this.ctx) return;
    if (this.file) { this.play(this.ctx, this.file, riffleHits(ms, dir, this.rnd)); return; }
    this.generatedRiffle();
    this.generatedTurn((ms / 1000) * 0.66); // the last page of the jump
  }

  /** The ribbon, and a corner folded or unfolded: a page lifted a little, quietly. */
  public playCornerLift() {
    if (this.isMuted) return;
    this.initContext();
    if (!this.ctx) return;
    if (this.file) this.play(this.ctx, this.file, [{ part: TAKES[this.takeNext()].lift, at: SOON, vol: 0.5, rate: vary(1, 0.05, this.rnd), pan: 0 }]);
    else this.generatedTurn(0);
  }

  /** A finger has begun to pull the page over: its lift plays now. Returns the turn's take, for swipeLand; null when no
   *  recording is ready (nothing plays: the generated sound, if the page does turn, waits for swipeLand). Nor does it make
   *  the audio context then: the finger is down, and the page would stall under it (see warm). */
  public swipeLift(dir: TurnDir): number | null {
    if (this.isMuted || !this.file) return null;
    this.initContext();
    if (!this.ctx) return null;
    const take = this.takeNext();
    this.play(this.ctx, this.file, [{ part: TAKES[take].lift, at: SOON, vol: vary(1, 0.12, this.rnd), rate: vary(1, 0.05, this.rnd), pan: SIDE * dir }]);
    return take;
  }

  /** The finger let go: the page lands over `ms`. `back`: it falls back where it was, softly. */
  public swipeLand({ take, ms, dir, back = false }: { take: number | null; ms: number; dir: TurnDir; back?: boolean }) {
    if (this.isMuted) return;
    this.initContext();
    if (!this.ctx) return;
    if (take === null || !this.file) { if (!back) this.generatedTurn(0); return; }
    this.play(this.ctx, this.file, [{ part: TAKES[take].land, at: (ms / 1000) * (back ? 0.8 : 0.9), vol: vary(back ? 0.35 : 1, 0.12, this.rnd),
      rate: vary(1, 0.05, this.rnd), pan: (back ? SIDE : -SIDE) * dir }]);
  }

  /** The stand-in for a page turn, starting `delay` seconds from now. */
  private generatedTurn(delay: number) {
    if (!this.ctx) return;

    const t = this.ctx.currentTime + delay;
    const sampleRate = this.ctx.sampleRate;
    const duration = 0.35;
    const bufferSize = sampleRate * duration;
    const buffer = this.ctx.createBuffer(1, bufferSize, sampleRate);
    const output = buffer.getChannelData(0);

    // Pink-like noise with friction variations for paper scraping
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      output[i] = (b0 + b1 + b2) * 0.18;
    }

    const whiteNoise = this.ctx.createBufferSource();
    whiteNoise.buffer = buffer;

    // Filter to simulate dry antique parchment friction
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1400, t);
    filter.frequency.exponentialRampToValueAtTime(700, t + duration * 0.7);
    filter.frequency.exponentialRampToValueAtTime(300, t + duration);
    filter.Q.setValueAtTime(1.8, t);

    // Gain envelope: fast attack, paper flutter, soft fade
    const gainNode = this.ctx.createGain();
    gainNode.gain.setValueAtTime(0.001, t);
    gainNode.gain.linearRampToValueAtTime(0.22, t + 0.04);
    gainNode.gain.exponentialRampToValueAtTime(0.12, t + 0.15);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, t + duration);

    whiteNoise.connect(filter);
    filter.connect(gainNode);
    gainNode.connect(this.ctx.destination);

    whiteNoise.start(t);
    whiteNoise.stop(t + duration);
    this.track(whiteNoise);
  }

  /** The stand-in for a long jump: a run of even ticks. */
  private generatedRiffle() {
    if (!this.ctx) return;

    const t = this.ctx.currentTime;
    const flips = 12;
    const interval = 0.038;

    for (let i = 0; i < flips; i++) {
      const flipTime = t + i * interval;
      const duration = 0.08;
      const bufferSize = this.ctx.sampleRate * duration;
      const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);

      for (let j = 0; j < bufferSize; j++) {
        data[j] = (Math.random() * 2 - 1) * 0.12;
      }

      const src = this.ctx.createBufferSource();
      src.buffer = buffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.setValueAtTime(800 + i * 40, flipTime);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, flipTime);
      gain.gain.linearRampToValueAtTime(0.14, flipTime + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, flipTime + duration);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);

      src.start(flipTime);
      src.stop(flipTime + duration);
      this.track(src);
    }
  }

  /**
   * Soft paper slide / pencil stroke scritch sound
   */
  public playPaperSlide() {
    if (this.isMuted) return;
    this.initContext();
    if (!this.ctx) return;

    const t = this.ctx.currentTime;
    const duration = 0.18;
    const bufferSize = this.ctx.sampleRate * duration;
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);

    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * 0.08;
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2200, t);
    filter.frequency.exponentialRampToValueAtTime(1200, t + duration);
    filter.Q.setValueAtTime(3.0, t);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.08, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);

    src.start(t);
    src.stop(t + duration);
  }
}

export const soundEngine = new SoundEngine();
