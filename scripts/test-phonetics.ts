import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { dictionary as cmu } from 'cmu-pronouncing-dictionary';
import { collectEntries } from './init-db';
import { HINDI_SPELLINGS } from './lib/hindi-spellings';
import { cmuToDevanagari, speller } from './phonetics';

const { entries } = collectEntries();
const book = new Map(entries.map((e) => [e.normalized, e.pronunciation_deva]));

/** Words as the finished book spells them, a line per rule: "work वर्क · girl गर्ल". */
const EXPECTED = `
work वर्क · girl गर्ल · first फ़र्स्ट · king किंग · chair चेयर · school स्कूल · love लव · worm वर्म · year ईयर · sure श्योर · story स्टोरी
wheel व्हील · whist व्हिस्ट · vision विज़न · question क्वेश्चन · usual यूज़ुअल · fluctuate फ़्लक्चुएट · length लेंथ · trust ट्रस्ट
after आफ़्टर · class क्लास · dance डांस · cat कैट · active ऐक्टिव · faith फ़ेथ · leaf लीफ़
license लाइसेंस · agency एजेंसी · install इंस्टॉल · concert कॉन्सर्ट · response रिस्पॉन्स · bones बोन्स · frenzy फ़्रेंज़ी · cloverleaf क्लोवरलीफ़
cabin कैबिन · pocket पॉकेट · melody मेलोडी · biology बायोलॉजी · popular पॉपुलर · fireman फ़ायरमैन · official ऑफ़िशियल · efficient इफ़िशिएंट
finished फ़िनिश्ट · mixed मिक्स्ट · wanted वॉन्टेड · opened ओपन्ड · steroid स्टेरॉयड · avoid अवॉइड
partner पार्टनर · unusual अनयूज़ुअल · mishap मिसहैप · history हिस्ट्री · interact इंटरऐक्ट · transitional ट्रांसिशनल
notebook नोटबुक · toolbox टूलबॉक्स · airport एयरपोर्ट · afternoon आफ़्टरनून · bookworm बुकवर्म · teammate टीममेट · backup बैकअप · interview इंटरव्यू
button बटन · carpet कार्पेट · cotton कॉटन · committee कमिटी · cartoon कार्टून · parking पार्किंग · tattoo टैटू
certainly सर्टनली · careful केयरफ़ुल · finally फ़ाइनली · processing प्रोसेसिंग · directional डायरेक्शनल
guru गुरु · muslim मुस्लिम · cheetah चीता · police पुलिस · hotel होटल · ticket टिकट · film फ़िल्म · doctor डॉक्टर · plumber प्लमर
gps जीपीएस · vip वीआईपी · sos एसओएस
tearoom टीरूम · windpipe विंडपाइप · harelip हेयरलिप · undigested अनडाइजेस्टेड · haemoglobin हीमोग्लोबिन · stealthily स्टेल्थिली · vampirism वैम्पिरिज़्म · unspeakably अनस्पीकेबली`;
const wrong = EXPECTED.trim().split(/\n| · /).map((pair) => pair.split(' ')).filter(([word, spelling]) => book.get(word) !== spelling);
assert.deepEqual(wrong.map(([word, spelling]) => `${word}: ${book.get(word)}, not ${spelling}`), []);

// Every pronunciation is a readable string: no stray signs, doubled dots or joins to nothing.
const BROKEN = /(^|\s)[ा-्ं]|[अ-औ][ा-्]|्[ा-ौं]|[ा-ौ]{2,}|़़|््|्$|[^ऀ-ॿ-]/;
assert.deepEqual(entries.filter((e) => BROKEN.test(e.pronunciation_deva)).map((e) => `${e.normalized} ${e.pronunciation_deva}`), []);

const heteronyms = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'data/sources/heteronyms.json'), 'utf8'));
const say = speller({ cmu, heteronyms, words: new Set(book.keys()) });

// The hand-written words are the yardstick: the rules, not told about them, spell about 600 of 750 the very same way.
const byHand = entries.filter((e) => !/^Panna (machine|correction)/.test(e.source ?? '') && cmu[e.normalized]);
const same = byHand.filter((e) => say(e.normalized, e.pos) === e.pronunciation_deva).length;
assert.ok(same / byHand.length > 0.78, `only ${same} of ${byHand.length} hand-written spellings come out the same`);

// One spelling, two words: the part of speech picks the sounds.
assert.equal(say('wind', 'n.'), 'विंड');
assert.equal(say('wind', 'v. t.'), 'वाइंड');
assert.equal(say('windup', 'n.'), 'वाइंडअप');

// A word CMUdict doesn't have: from its parts if they fit the spelling on file, else that spelling tidied, else nothing.
assert.equal(say('zzword', 'n.'), null);
assert.equal(say('zzword', 'n.', 'ज-वर्ड'), 'ज़वर्ड');
assert.equal(say('milkbook', 'n.', 'मिल्क-बुक'), 'मिल्कबुक');
assert.equal(say('milkbook', 'n.', 'गोपाल'), 'गोपाल');

assert.equal(cmuToDevanagari('S K UW1 L', 'school'), 'स्कूल');
assert.deepEqual(Object.entries(HINDI_SPELLINGS).filter(([word, spelling]) => !/^[a-z-]+$/.test(word) || BROKEN.test(spelling)), []);
console.log(`Pronunciations: ${entries.length} well formed, ${same} of ${byHand.length} hand-written ones matched by the rules.`);
