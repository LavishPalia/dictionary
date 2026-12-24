// Words that lead to a headword without being one: its inflected forms (AGID), and its British or other spelling
// (colour → color, organised → organize). Search, /word/<form> and "Understand a sentence" all follow these links.
import type { AgidData, WnPos, WordNet } from './lexicon';

/** British spellings, undone. A pair counts only if WordNet gives both spellings the same meaning. */
const TO_AMERICAN: [RegExp, string][] = [
  [/our/, 'or'], [/ou(?=l[dt])/, 'o'], [/re$/, 'er'], [/is(?=(e|er|able|ation|ational|ing|ed)$)/, 'iz'], [/ys(?=(e|er)$)/, 'yz'], [/ogue$/, 'og'], [/ce$/, 'se'],
  [/^oe|ae|oe/, 'e'], [/l(?=(ful|ment)$)|l$/, 'll'], [/ll(?=(en|ing|ed|er|or|ous|ery)$)/, 'l'], [/ph(?=[ua]r)/, 'f'], [/^sc(?=e)|sc(?=y$)/, 'sk'], [/gement$/, 'gment'], [/([aeiou])s(?=y$)/, '$1z'],
];

/** Spellings and forms that neither those rules nor AGID reach. */
const OTHER: Record<string, string> = {
  cannot: 'can', saree: 'sari', gaol: 'jail', groundnut: 'peanut', aubergine: 'eggplant',
};

/** Pairs that only look like one word: inner is not "more in", and an eagre is a tide. */
const UNRELATED = new Set(['inner in', 'outer out', 'porter port', 'canter cant', 'boa boon', 'moped mop', 'moped mope', 'bode bide', 'rove reeve', 'forest fore', 'interest inter', 'eagre eager', 'prise prize']);

const POS: WnPos[] = ['n', 'v', 'a', 'r'];

/** Every [form, headword] link for a book with these headwords. */
export function wordLinks(book: { has(word: string): boolean }, agid: AgidData, wn: WordNet): [string, string][] {
  const links: [string, string][] = [];
  for (const [form, parents] of agid.formToParents) {
    for (const { lemma } of parents) if (form !== lemma && book.has(lemma) && !UNRELATED.has(`${form} ${lemma}`)) links.push([form, lemma]);
  }

  const sameMeaning = (a: string, b: string) => POS.some((pos) => { const other = wn.senseOffsets(b, pos); return wn.senseOffsets(a, pos).some((o) => other.includes(o)); });
  const addSpelling = (word: string, headword: string) => {
    if (book.has(word) || !book.has(headword) || UNRELATED.has(`${word} ${headword}`)) return;
    links.push([word, headword]);
    for (const forms of agid.lemmaForms.get(word)?.values() ?? []) for (const form of forms) if (form !== word && !book.has(form)) links.push([form, headword]); // colours, honoured
  };
  for (const word of wn.lemmas()) {
    for (const [british, american] of TO_AMERICAN) {
      const other = word.replace(british, american);
      if (other === word || !wn.has(other) || !sameMeaning(word, other)) continue;
      addSpelling(word, other);
      addSpelling(other, word);
    }
  }
  for (const [word, headword] of Object.entries(OTHER)) addSpelling(word, headword);
  return links;
}
