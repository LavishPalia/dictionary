// Similar and opposite words for the word sheet and Review, from Princeton WordNet 3.1. Deterministic.
//
// Similar: other words in the synset of the word's most common sense (plus, for adjectives, the synsets that sense is
// "similar to"). Opposite: WordNet's antonyms of the word itself in its three most common senses, and for a
// "satellite" adjective (huge, haughty) the antonyms of the head adjective its first sense hangs from.
// Only words that are in Panna, with a matching part of speech, are kept, so every chip opens an entry. A word is
// only offered if the shared meaning is one of its own three most common senses ("get" is not similar to "begin").
// "Similar to" clusters are broad, so a word from one must have the cluster as its main meaning. Similar words are
// ordered close synonyms first, then by how common they are; the rarest (archaic or jocular, like "brobdingnagian")
// are left out.
import { WnPos, WordNet } from './lexicon';

export const MAX_SIMILAR = 5;
export const MAX_OPPOSITE = 3;
const SIMILAR_SENSES = 1;
const OPPOSITE_SENSES = 3;
const SALIENT_SENSES = 3;
export const RARE_RANK = 25000;
/** Gemini links are kept only to words ranked this common or better (null rank counts as rare, so is dropped). */
export const GEMINI_RARE_RANK = 10000;

export interface Related {
  similar: string[]; // normalized headwords, best first
  opposite: string[];
}

/** WordNet parts of speech in a Panna pos label such as "n.", "v. t.", "prep. & adv.". */
export function wnPosesOf(pos: string): WnPos[] {
  const out: WnPos[] = [];
  for (const part of pos.split('&').map((p) => p.trim())) {
    const p: WnPos | null = /^adj\./.test(part) ? 'a' : /^adv\./.test(part) ? 'r' : /^n\./.test(part) ? 'n'
      : /^(v\.|modal v\.|aux\. v\.)/.test(part) ? 'v' : null;
    if (p && !out.includes(p)) out.push(p);
  }
  return out;
}

/** posByWord: every Panna headword (normalized) and its pos label; rank: frequency rank (1 = most common). */
export function findRelated(wn: WordNet, posByWord: Map<string, string>, rank: Map<string, number>): Map<string, Related> {
  const posesOf = new Map([...posByWord].map(([w, pos]) => [w, wnPosesOf(pos)]));
  const out = new Map<string, Related>();

  for (const [word, poses] of posesOf) {
    const similar: { word: string; tier: number }[] = [];
    const opposite: string[] = [];
    const accept = (candidate: string, pos: WnPos, offset: string, taken: string[]) => {
      const c = candidate.toLowerCase();
      if (c === word || taken.includes(c) || /\s/.test(c)) return null;
      if (!posesOf.get(c)?.includes(pos)) return null; // not in Panna, or Panna has it as another part of speech
      const sense = wn.senseOffsets(c, pos).indexOf(offset);
      return sense >= 0 && sense < SALIENT_SENSES ? { c, sense } : null;
    };
    const addSimilar = (candidate: string, pos: WnPos, offset: string, tier: number) => {
      const found = accept(candidate, pos, offset, similar.map((s) => s.word));
      if (!found || (rank.get(found.c) ?? Infinity) > RARE_RANK || (tier === SIMILAR_SENSES && found.sense > 0)) return;
      similar.push({ word: found.c, tier });
    };
    const addOpposite = (candidate: string, pos: WnPos, offset: string) => {
      const found = opposite.length < MAX_OPPOSITE && accept(candidate, pos, offset, opposite);
      if (found) opposite.push(found.c);
    };

    for (const pos of poses) {
      const senses = wn.senseOffsets(word, pos);
      senses.forEach((offset, sense) => {
        const synset = wn.links(pos, offset);
        if (sense < SIMILAR_SENSES) {
          for (const w of synset.words) addSimilar(w, pos, offset, sense);
          if (pos === 'a' && sense === 0) {
            for (const p of synset.pointers) {
              if (p.symbol === '&') for (const w of wn.links(p.pos, p.offset).words) addSimilar(w, pos, p.offset, SIMILAR_SENSES);
            }
          }
        }
        if (sense < OPPOSITE_SENSES) {
          const self = synset.words.findIndex((w) => w.toLowerCase() === word) + 1;
          for (const p of synset.pointers) {
            if (p.symbol === '!' && p.source === self) addOpposite(wn.links(p.pos, p.offset).words[p.target - 1], pos, p.offset);
          }
        }
      });
      // Indirect antonyms: huge → (similar to) large → (antonym) small.
      const first = senses.length ? wn.links(pos, senses[0]) : null;
      if (pos === 'a' && first?.satellite) {
        for (const head of first.pointers.filter((p) => p.symbol === '&')) {
          const headSynset = wn.links(head.pos, head.offset);
          for (const p of headSynset.pointers) {
            if (p.symbol === '!') addOpposite(wn.links(p.pos, p.offset).words[p.target - 1], pos, p.offset);
          }
        }
      }
    }
    const best = similar
      .filter((s) => !opposite.includes(s.word)) // WordNet can list a word as both (damned / blessed): keep the opposite
      .map((s, i) => ({ ...s, i, rank: rank.get(s.word) ?? Infinity }))
      .sort((a, b) => a.tier - b.tier || a.rank - b.rank || a.i - b.i)
      .slice(0, MAX_SIMILAR).map((s) => s.word);
    if (best.length || opposite.length) out.set(word, { similar: best, opposite });
  }
  return out;
}

const pairKey = (a: string, b: string) => (a < b ? `${a} ${b}` : `${b} ${a}`);

/**
 * Pairs that hold for another sense than the one Panna prints: its "mole" is a mark on the skin, not a spy, and its
 * "buns" are bread. They are never linked, as similar or as opposite, either way round. A word whose printed sense is
 * changed (corrections.jsonl) may need a line here: its Gemini words were chosen for the old sense.
 */
const OTHER_SENSE = new Set(`
  arc: spark
  ass: backside bottom buns seat stern
  batsman: batter slugger
  batter: hitter slugger
  beaver: beard whiskers
  blunt: candid diplomatic forthright frank outspoken
  buns: backside bottom buttocks derriere hindquarters keister prat seat stern tush
  capsicum: pepper
  chaser: pursuer
  cob: hazelnut
  cock: faucet hammer valve
  cub: greenhorn laddie rookie
  darkened: old young
  dating: calculation
  devolution: evolution
  elements: storm weather
  eyes: perspective view
  felicitous: inept
  figure: fig
  fox: dodger
  frost: icing
  glossary: gloss
  gulp: blow
  haggard: worn
  hamlet: crossroads
  hardy: audacious dauntless intrepid
  hitter: slugger
  hoops: basketball
  impious: sanctimonious
  interjection: ejaculation
  iris: flag
  irresolute: bent
  jack: laborer labourer mariner seaman
  leaflet: cusp
  logarithm: log
  mint: deal lot mass mountain pile
  mole: agent informer mol spy
  nil: cipher zip
  overanxious: secure
  patty: cake
  porter: doorman
  potter: thrower
  quadrilateral: quadrangle
  regrets: acceptance
  rhombus: diamond
  rove: drift ramble
  sandy: blond blonde flaxen
  screw: jailer
  spite: venom
  stark: conditional unconditional
  tank: vest
  thorn: irritant sticker
  undigested: understood
  unintentional: fashioned intentional
  untouched: empty full
  victor: master
  visionary: airy impractical windy
  vista: aspect
`.trim().split('\n').flatMap((line) => {
  const [word, others] = line.trim().split(': ');
  return others.split(' ').map((other) => pairKey(word, other));
}));

export type RelatedSource = 'wordnet' | 'gemini' | 'hand';
export interface SourcedLink { word: string; source: RelatedSource }
export interface SourcedRelated { similar: SourcedLink[]; opposite: SourcedLink[] }
/** One line of data/sources/related-gemini.jsonl. */
export interface GeminiRow { normalized: string; similar: string[]; opposite: string[]; model?: string }

/**
 * Adds Gemini's links after WordNet's (WordNet's keep their order, less any OTHER_SENSE pair). pure and deterministic:
 * rows are processed sorted by normalized, words in file order. Defensive: a word that is not an entry, is the word
 * itself, or is already linked (either kind) is skipped; the caps count WordNet's links first.
 * Opposites also work both ways: if A is opposite B, B gets A too, unless B is full, or already links A.
 * Similar links are not made two-way.
 * A Gemini link (either direction) is kept only when the word linked TO has freq_rank <= GEMINI_RARE_RANK, and while
 * both words still have a part of speech in common: a correction can turn "right", printed as an adverb, into an adjective.
 */
export function mergeGeminiLinks(wordnet: Map<string, Related>, rows: GeminiRow[], isEntry: (word: string) => boolean, rank: Map<string, number>,
  samePos: (a: string, b: string) => boolean = () => true): Map<string, SourcedRelated> {
  const out = new Map<string, SourcedRelated>();
  for (const [word, r] of [...wordnet].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) {
    const printed = (w: string) => !OTHER_SENSE.has(pairKey(word, w));
    out.set(word, {
      similar: r.similar.filter(printed).map((w) => ({ word: w, source: 'wordnet' as const })),
      opposite: r.opposite.filter(printed).map((w) => ({ word: w, source: 'wordnet' as const })),
    });
  }
  const linksOf = (word: string): SourcedRelated => {
    let l = out.get(word);
    if (!l) out.set(word, (l = { similar: [], opposite: [] }));
    return l;
  };
  const linked = (l: SourcedRelated, other: string) => [...l.similar, ...l.opposite].some((x) => x.word === other);
  const lists = (word: string, kind: 'similar' | 'opposite', other: string) => !!out.get(word)?.[kind].some((x) => x.word === other);
  const add = (word: string, kind: 'similar' | 'opposite', other: string): boolean => {
    const l = linksOf(word);
    if (other === word || !isEntry(word) || !isEntry(other) || linked(l, other) || OTHER_SENSE.has(pairKey(word, other))) return false;
    if ((rank.get(other) ?? Infinity) > GEMINI_RARE_RANK) return false; // the word being linked to must be common
    if (!samePos(word, other)) return false;
    // Never contradict: a pair is not similar (either way round) and opposite at once.
    const clash: 'similar' | 'opposite' = kind === 'similar' ? 'opposite' : 'similar';
    if (lists(other, clash, word)) return false;
    if (l[kind].length >= (kind === 'similar' ? MAX_SIMILAR : MAX_OPPOSITE)) return false;
    l[kind].push({ word: other, source: 'gemini' });
    return true;
  };

  const sorted = [...rows].sort((a, b) => (a.normalized < b.normalized ? -1 : a.normalized > b.normalized ? 1 : 0));
  for (const row of sorted) for (const w of row.similar ?? []) add(row.normalized, 'similar', w);
  // Opposites after every similar link is in place, so a similar link always wins over an opposite.
  const added: [string, string][] = [];
  for (const row of sorted) {
    for (const w of row.opposite ?? []) if (add(row.normalized, 'opposite', w)) added.push([row.normalized, w]);
  }
  // Reverse only the opposites Gemini actually added (not WordNet's, not skipped ones), after every word has its own
  // links so its own suggestions come first.
  for (const [word, other] of added) add(other, 'opposite', word);
  // Drop entries that ended up empty (a skipped link can leave one behind).
  for (const [word, l] of out) if (!l.similar.length && !l.opposite.length) out.delete(word);
  return out;
}

/**
 * Puts the lists written by hand (`related` in corrections.jsonl) in place of the generated ones. They speak for both
 * sides: another word keeps its link to such a word only if the hand-written list has it too. But a list that gives some
 * opposites need not give them all: WordNet's stay on the other words (imprisoned: free, whose own list says paid, costly).
 * An opposite works both ways, like Gemini's, unless the other word has its own list, or this word is too rare to show
 * there. It goes before Gemini's, and takes the place of one in a full list.
 */
export function applyHandLinks(links: Map<string, SourcedRelated>, hand: Map<string, Partial<Related>>, isEntry: (word: string) => boolean, rank: Map<string, number>,
  samePos: (a: string, b: string) => boolean): void {
  const KINDS = ['similar', 'opposite'] as const;
  for (const [word, l] of links) {
    l.similar = l.similar.filter((x) => !hand.has(x.word) || hand.get(x.word)!.similar?.includes(word));
    l.opposite = l.opposite.filter((x) => {
      const list = hand.get(x.word);
      return !list || list.opposite?.includes(word) || (x.source === 'wordnet' && list.opposite?.length && !list.similar?.includes(word));
    });
  }
  for (const [word, lists] of hand) {
    const sourced = { similar: [] as SourcedLink[], opposite: [] as SourcedLink[] };
    for (const kind of KINDS) {
      for (const other of lists[kind] ?? []) {
        const fail = (why: string) => { throw new Error(`corrections.jsonl: "${word}": the ${kind} word "${other}" ${why}`); };
        if (!isEntry(other)) fail('is not in the book');
        if (!samePos(word, other)) fail('is another part of speech');
        if (hand.get(other)?.[kind === 'similar' ? 'opposite' : 'similar']?.includes(word)) fail(`calls "${word}" the reverse`);
        sourced[kind].push({ word: other, source: 'hand' });
      }
    }
    links.set(word, sourced);
  }
  for (const [word, { opposite }] of hand) {
    if ((rank.get(word) ?? Infinity) > GEMINI_RARE_RANK) continue;
    for (const other of opposite ?? []) {
      const l = links.get(other) ?? { similar: [], opposite: [] };
      if (hand.has(other) || l.opposite.some((x) => x.word === word)) continue;
      const gemini = l.opposite.findIndex((x) => x.source === 'gemini'); // the first of Gemini's: they are last
      if (l.opposite.length >= MAX_OPPOSITE) {
        if (gemini < 0) continue;
        l.opposite.pop();
      }
      l.opposite.splice(gemini < 0 ? l.opposite.length : gemini, 0, { word, source: 'hand' });
      links.set(other, l);
    }
  }
  for (const [word, l] of links) if (!l.similar.length && !l.opposite.length) links.delete(word);
}
