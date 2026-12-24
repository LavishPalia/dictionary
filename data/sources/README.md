# data/sources — committed inputs for the offline dictionary pipeline

Everything the build needs is committed here. Third-party raw downloads live in `raw/` (git-ignored) and are
only needed to regenerate `lemmas.jsonl` and `own-words.txt`; re-fetch them with `bash scripts/fetch-sources.sh`.

| File | What it is | Produced by | Licence / attribution |
| --- | --- | --- | --- |
| `infl.txt` | AGID inflection database (SCOWL project), lemma → inflected forms | downloaded, pinned | AGID: free use with copyright notice (Kevin Atkinson) |
| `heteronyms.json` | POS-specific CMUdict phoneme overrides for common heteronyms | hand-curated | Project Panna; phoneme source CMUdict |
| `lemmas.jsonl` | Ranked headword candidates: lemma, rank, dominant POS, printed POS label, WordNet/CMUdict presence. No raw counts. | `npm run data:lemmas` | derived from SUBTLEX-US (Brysbaert & New 2009; PoS: Brysbaert, New & Keuleers 2012) |
| `own-words.txt` | Headwords that are also a form of another word but mainly a word of their own (*evening*, *butter*) | `npm run data:own-words` | derived from SUBTLEX-US |
| `lemma-rejects.jsonl` | High-frequency words dropped as noise (no WordNet sense, not a SCOWL lemma) — for audit | `npm run data:lemmas` | — |
| `coverage-stats.json` | Coverage of the lemma list by band (content vs function words, CMUdict gaps) | `npm run data:lemmas` | — |
| `blocklist.txt` | Slurs and explicit vulgarity excluded from headwords | hand-written | Project Panna |
| `closed-class-words.jsonl` | ~300 function words (pronouns, prepositions, determiners, conjunctions, modals, numbers, interjections) that override generated entries | hand-written | Project Panna / Original Editorial |
| `corrections.jsonl` | Hand-made fixes to generated entries, and words the generators left out | hand-written | Project Panna |
| `pilot/` | Phase 1 Gemini gloss pilot: 200 stratified entries, review sheet, summary | `npm run data:pilot` | machine-generated (Gemini) from WordNet 3.1 senses |
| `review-queue.jsonl` | Entries that failed the length/validation gate after 3 attempts — fix by hand, never truncate | gloss generator | — |
| `checksums.json` | SHA-256 of pinned inputs | — | — |

WordNet 3.1 (`wordnet-db` npm package) and CMUdict (`cmu-pronouncing-dictionary` npm package) are read from
`node_modules`, pinned by `package-lock.json`.

## Review status (`reviewed` flag)

* `1` — written or checked by a person. The 453 original book entries (`scripts/seed-entries.ts`,
  `scripts/expanded-entries.ts`, `scripts/paginate.ts`) are `1`.
* `0` — not yet checked by a native Hindi speaker. **All closed-class entries are `0`** until the
  native-speaker pass is done; flip each to `1` only after it is checked.

## Gemini key

Gloss generation reads `GEMINI_API_KEY` from the environment or from `.env.local` (git-ignored). Never commit it.

## Building the book database

`npm run build:data` (also run automatically by `predev` and `prebuild`) runs `scripts/init-db.ts`, which builds
`data/dictionary.db` (git-ignored) from the hand-written entries (`scripts/seed-entries.ts`,
`scripts/companion-entries.ts`, `scripts/expanded-entries.ts`) and `closed-class-words.jsonl`:

* One entry per headword. When the hand-written lists repeat a headword, the first one wins (seed, then
  companion, then expanded). When a closed-class word is also a hand-written headword (*mine*), the function-word
  sense wins.
* Entries are sorted alphabetically and laid out 8 per page (4 per column) from page 1. Page numbers are never
  hard-coded and change whenever entries are added.
* `meta.data_version` is a hash of the book contents. The client sends it with `/api/page/[n]?v=…`, so cached
  pages are discarded when the book changes.

Checks: `npm run test:pagination` (structure), `npm run verify:determinism` (two builds give identical tables),
`npm run test:api` (needs a running server).
On Windows the database can't be replaced while `npm run dev` has it open, so stop the server before rebuilding.

## Phase 3: pronunciation and inflection lookup

`build:data` writes each generated word's pronunciation in Devanagari with `scripts/phonetics.ts`: from its sounds in
CMUdict and, where those leave a choice, from its letters (कैबिन, पॉकेट), with a word made of two kept whole (नोटबुक).
`scripts/lib/hindi-spellings.ts` holds the words Hindi has long written its own way (पुलिस, होटल); add a word there when
the rules get it wrong. `heteronyms.json` gives the sounds by part of speech where a spelling has two (*wind*). The
`pronunciation_deva` in `hindi-glosses.jsonl` is used only for words CMUdict doesn't have. Hand-written entries keep their
own pronunciations, and are the yardstick in `npm run test:phonetics`.

During `build:data`, words that lead to a printed headword without being one are linked to it in `forms`
(`scripts/lib/word-links.ts`): AGID's inflected forms, British spellings that share a WordNet sense with the headword
(*colour* → *color*), and a few other names (*saree* → *sari*). Exact headwords take precedence; a matching form appears
as a search result for its headword, and `/word/<form>` redirects to it. Forms with no printed headword are skipped, so
a new entry brings its forms along. When a form leads to the wrong word, add the pair to `UNRELATED` there. "Understand
a sentence" takes the commoner of the two when a word is both a headword and a form (*left* → *leave*), except for the
words in `own-words.txt`, which mean themselves; run `npm run data:own-words` after adding or removing entries. Check:
`npm run test:word-links`.

## Phase 4: full lexicon

`npm run data:phase4` calls Gemini only from this offline script. It walks the ranked content lemmas, skips the
curated editorial and closed-class overrides, and writes a pinned `hindi-glosses.jsonl` only when the target of
25,000 total printed entries is complete. Interrupted work is kept in `hindi-glosses-progress.jsonl` and resumes
automatically; set `PHASE4_MAX_REQUESTS=1` for a one-batch run. Batches default to 20 lemmas, configurable through
`GEMINI_BATCH_SIZE`. The generated review sheet `PHASE4_TOP5000_REVIEW.csv` is written after full generation.
Generated rows stay at `reviewed: 0` until a native Hindi speaker checks them. The generator never runs as part of
`build:data`, `dev`, or `build`.

## Corrections

`corrections.jsonl` holds the hand-made fixes, one row per word, applied after every generated layer so that they
survive regenerating it: new values for fields of an entry (`entry`), a new example (`example`), its similar and opposite
words (`related`, in place of the generated ones), or a whole word that was left out (`add: true`, with a `rank` like
those in `lemmas.jsonl`; Hindi search, Review and "Understand a sentence" go by it, and Review takes its wrong options
from the nearest ranks, so many words must not share one). `note` says why. The build stops at a mistake, and at a file whose hash isn't the one in `checksums.json`.

* **Names have capitals** (*Christmas*, *an African mammal*). The generated text came back in lower case, so the build
  puts them in from the lists in `scripts/lib/names.ts`.
* **Similar and opposite words fit the sense that is printed.** A pair that holds only for another sense (*mint* and
  *deal*) goes in `OTHER_SENSE` in `scripts/lib/related.ts`; a generated pair is dropped once the two words no longer
  share a part of speech.

**Proofreading.** `npm run data:proofread` has Gemini read the built book, 200 entries at a time, and lists what it takes
for a mistake. It changes nothing by itself:

1. `-- --second` shows each suggestion to another model, as the entry would read with it.
2. A person goes through the ones that the second model finds fault with (`-- --list`) and a sample of the others
   (`-- --list --agreed`), and writes a decision for each word in `scratch/proofread/decisions.txt`; `-- --accept-agreed`
   says yes to the agreed ones.
3. `-- --apply` puts the accepted ones here. The entries that changed count as unread again.

Every request hides a few known mistakes (`scripts/fixtures/known-mistakes.jsonl`) among the entries, and `-- --status`
shows how many of them each model found. The free tier allows about 20 requests a day for each model, refused ones
included, so a whole reading takes days; the script stops when the day's requests are gone and carries on where it was.
The work so far is only in `scratch/proofread/`, which git ignores: keep a copy.

Checks: `npm run test:corrections` (every row) and `npm run test:book-text` (the text of the whole book: "a" or "an",
doubled words, capitals, broken letters).
