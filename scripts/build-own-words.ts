// Headwords that are also a form of another headword, but mainly a word of their own: "evening" is hardly ever "to even",
// while "left" is mostly "to leave". "Understand a sentence" explains the first kind as itself and the second as its verb.
// A word is its own when its commonest part of speech in SUBTLEX-US is not that of the form.
//
// Output: data/sources/own-words.txt (the words only — no SUBTLEX counts are redistributed)
// Usage:  npm run data:own-words   (needs data/sources/raw/, see data/sources/README.md)
import fs from 'fs';
import path from 'path';
import { SOURCES_DIR, SUBTLEX_TO_AGID, WordNet, loadAgid, loadSubtlexPos, pinChecksum, verifyChecksums } from './lib/lexicon';
import { wordLinks } from './lib/word-links';
import { collectEntries } from './init-db';

/** Their entries explain the comparison itself ("more good"), so they serve better than "good" or "many" would. */
const COMPARISONS = ['better', 'best', 'worse', 'worst', 'more', 'most', 'less', 'least', 'further'];

verifyChecksums(['data/sources/infl.txt', 'data/sources/raw/subtlex-us-pos.tsv']);
const book = new Set(collectEntries().entries.map((e) => e.normalized));
const agid = loadAgid();
const subtlex = loadSubtlexPos();

const lemmasOf = new Map<string, string[]>();
for (const [form, lemma] of wordLinks(book, agid, new WordNet())) if (book.has(form)) lemmasOf.set(form, [...(lemmasOf.get(form) ?? []), lemma]);

const own = [...lemmasOf].filter(([word, lemmas]) => {
  const pos = SUBTLEX_TO_AGID[subtlex.get(word)?.domPos ?? ''];
  return COMPARISONS.includes(word) || !agid.formToParents.get(word)?.some((p) => p.pos === pos && lemmas.includes(p.lemma));
}).map(([word]) => word).sort();

fs.writeFileSync(path.join(SOURCES_DIR, 'own-words.txt'), own.join('\n') + '\n');
pinChecksum('data/sources/own-words.txt');
console.log(`✓ ${own.length} of the ${lemmasOf.size} headwords that are also a form of another are mainly words of their own`);
