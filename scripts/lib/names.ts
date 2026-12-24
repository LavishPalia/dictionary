// Names are printed with their capitals. The machine-written layer (hindi-glosses.jsonl) came back in lower case, headword,
// definition and all: "christmas", "an african mammal". The build puts the capitals back from these lists; the ordinary
// words that look the same (polish, turkey, mosaic, lent) stay as they are unless a phrase or an entry settles them.

const NAMES = `
Adolf Adventist Afghan Afghanistan Africa African Africans Alaska Alaskan Albania Albanian Algeria Algerian Algonquian Alsatian Altair America American
Americanism Americans Americas Amish Antarctic Antares Antichrist Apache Appaloosa April Aquila Arab Arabia Arabian Arabic Arabs Aramaic Argentina
Argentine Arizona Armenia Armenian Aryan Asia Asian Asians Asiatic Athenian Athens Atlantic ATM Aussie Australia Australian Australians Austria Austrian
Ayurveda Aztec Babylon Babylonian Bali Balinese Baltic Bantu Baptist Barbary Basque Bavaria Bavarian Bedouin Belgian Belgium Benadryl Berber Bible Bigfoot
Bluebeard Bluetooth BMW Boer Bolivia Bolivian Bolshevik Bolsheviks Bolshevism Bonaparte Bordeaux Brahma Brazil Brazilian Britain British Britisher Buddha
Buddhism Buddhist Buddhists Bulgaria Bulgarian Burberry Burmese Cajun California Californian Callisto Cambodia Cambodian Cambrian Canada Canadian Cantonese
Canuck Caribbean Carl Carnivora Castanea Castilian Catalan Catalonia Catholic Catholicism Catholics Caucasian Celt Celtic Celts Cenozoic Cherokee Chevrolet
Chicano Chile Chilean China Chinese Choctaw Christ Christendom Christian Christianity Christians Christmas Christopher CIA Colombia Colombian Colosseum
Columbian Columbus Constantinople Copernican Cornish Cornishman Cornwall Cossack CPU Cree Cretaceous Croatia Croatian Cuba Cuban Cygnus Cyrillic Czech
Czechoslovakian Dane Danish Darwin Darwinian Darwinism December Delhi Demerol Denmark Deuteronomy Dictaphone Dilantin Diwali DJ DNA Dominican Dramamine
Dutch Dutchman Easter Egypt Egyptian Egyptians Egyptology Eid Elizabethan England English Englishman Englishwoman Ephesian Ephesus Episcopalian Eskimo
Esperanto Estonia Estonian Ethiopia Ethiopian Etruscan Eucharist Eurasia Eurasian Europe European Europeans FBI February Filipino Finland Finn Finnish
Flemish Florence Florentine Florida Formica France Franciscan Freemason Freemasonry Freemasons French Frenchman Frenchwoman Freon Freud Freudian Friday
Frisbee Gaelic Galilean Gemini Georgian German Germanic Germans Germany GPS Grecian Greece Greek Greeks Greenland Guatemala Guatemalan Haiti Haitian
Halloween Hanukkah Hasidic Hasidim Hawaii Hawaiian Hebe Hebrew Hebrews Hesperus Highlander Himalayan Hindi Hindu Hinduism Hindus Hindustani Hippocrates
Hippocratic Hispanic Hitler Hittite Holi Holstein Hoosier Hopi Hungarian Hungary Iberia Iceland Icelandic India Indian Indiana Indians Interpol IQ Iran
Iraq Iraqi Ireland Irish Irishman Islam Islamic Israel Israeli Israelites Italian Italians Italy Jamaica Jamaican January Japan Japanese Java Javanese
Jeffersonian Jesuit Jesus Jew Jewess Jewish Jews Judaism July June Jung Jungian Junker Karl Kenya Kenyan Kleenex Koran Korea Korean Laos Laotian Latin
Latino Latvia Latvian Lebanese Lebanon Leviticus Libya Libyan Lithuania Lithuanian London Londoner Louisiana Lucite Luddite Luther Lutheran Madagascar Magi
Magyar Malay Malayan Malaysia Malaysian Malta Maltese Manchurian Maori Maquis Martian Marx Marxism Marxist Masonic Mayan Mediterranean Mercurochrome
Merovingian Mesozoic Methodist Mexican Mexico Micmac Minotaur Monday Mongol Mongolia Mongolian Moonie Moorish Moors Mormon Mormons Moroccan Morse Mountie
Muhammad Muslim Muslims Myanmar Naples Napoleon Napoleonic Nazi Nazis Nazism Neapolitan Nepal Netherlands Nicaragua Nicaraguan Nigeria Nigerian Nordic
Norse Norway Norwegian November Novocain Nubia Nubian October Olympic Olympics Ouija Pacific Paiute Pakistan Pakistani Paleozoic Palestinian Panama
Panamanian Parcheesi Paris Parisian Parmesan Passover Pekingese Pentecostal Pentothal Persian Peru Peruvian Philippine Philippines Pithecanthropus Pleiades
Poland Pollux Polynesia Polynesian Pomeranian Portugal Portuguese Protestant Protestants Prussia Prussian Purim Pygmalion Pyrenees Quaker Ramadan
Rastafarian RNA Rockies Roman Romania Romanian Romans Rome Rorschach Rottweiler Rubicon Rumanian Russia Russian Russians Sabbath Sahara Samaritan Samoan
Saracen Satan Satanism Satanist Saturday Saxon Saxons Scandinavia Scandinavian Scientology Scorpius Scot Scotchman Scotland Scots Scotsman Scottish Seder
Seminole Semitic Senegal Senegalese September Serbia Serbian Shakespearean Sheetrock Sherpa Shia Shinto Shiraz Siamese Siberia Siberian Sicilian Sigmund
Sikh Sikhs Sioux Slavic Socrates Socratic SOS Soviet Soviets Spain Spaniard Spanish Stygian Styrofoam Sudan Sudanese Sumerian Sunday Svengali Swahili
Sweden Swedish Swiss Switzerland Syrian Tahitian Taiwan Taiwanese Taoist Tasmanian Taurus Teflon Tellus Templar Teutonic Teutons Texan Texas Thai Thailand
Thanatos Thermidor Thursday Tiber Tibet Tibetan TNT Tory Trappist Trojan Troy Tuareg Tuesday Turk Turkish Tuscan TV UFO Ukraine Ukrainian Unitarian Unix
USA Valium Valkyrie Venetian Venezuela Venezuelan Venice Victorian Vienna Viennese Vietnam Vietnamese Viking VIP Virginia Virginian Wales Wednesday Welsh
Welshman Whig Xmas Yankee Yiddish Yugoslav Yugoslavia Yugoslavian Yuletide Zealand Zulu
`.trim().split(/\s+/);

const PHRASES = `
Afro-American · All Saints' Day · Atlantic Ocean · the Catholic Church · Central America · Central and South America · Church of England ·
Church of Jesus Christ of Latter-day Saints · Dominican Republic · Episcopal Church · European Union · Great Britain · House of Representatives ·
Latin America · Latin American · Martin Luther · Mediterranean Sea · Middle Ages · Middle East · Middle Eastern · Middle-Eastern · Mosaic laws ·
Native American · Native Americans · New Testament · New World · New York · New Zealand · North America · North American · North Atlantic ·
Old Testament · Old World · Ottoman court · Pacific Ocean · Pilgrim Fathers · planet Mars · Roman Catholic Church · Roman Empire · Royal Canadian Mounted Police ·
Russian Revolution · Second World War · Sierra Leone · Society of Friends · South Africa · South African · South America · South American ·
South Asia · Soviet Union · Unification Church · United Kingdom · United States of America · United States · US government · US state · Women's Army Corps
`.trim().split(/\s*·\s*/);

/** Ordinary words that are a name in just these entries. */
const ONLY_IN: Record<string, string[]> = { turkey: ['turk', 'turkish'], polish: ['kielbasa', 'mazurka'] };

/** Headwords printed as a name or in capitals, though the same letters mean something else inside a sentence ("he led her"). */
const HEADWORDS = `
AC Anglo August Brit CC CD Chevy Corinthian Cr Cu CV DOS ESE ESP FM Gothic GP Guinea HP HQ ID Ido Jr KO LAN LED Lent LP Mayflower MC MD MP Mr Mrs Ms OK PAC PC pH Porte PR PS
ROM Scotch STD SW TB Thanksgiving VD WAC Yahoo
`.trim().split(/\s+/);

const lookup = (list: string[]) => new Map(list.map((name) => [name.toLowerCase(), name]));
const names = lookup(NAMES), headwords = lookup(HEADWORDS);
const phrases = [...PHRASES].sort((a, b) => b.length - a.length).map((p) => [new RegExp(`\\b${p}\\b`, 'gi'), p] as const);

/** A headword as it is printed: "Christmas", "GPS", "cat". */
export function headwordWithCapitals(word: string): string {
  return headwords.get(word) ?? names.get(word) ?? word;
}

/** An entry's definition or example with its names in capitals. Only the case changes, never the length. */
export function withCapitals(text: string, entry: string): string {
  const spelled = phrases.reduce((t, [re, p]) => t.replace(re, p), text);
  return spelled.replace(/\b[a-z]+\b/g, (w) => {
    if (w === entry) return headwordWithCapitals(w);
    return names.get(w) ?? (ONLY_IN[w]?.includes(entry) ? w[0].toUpperCase() + w.slice(1) : w);
  });
}

/** Whether a word is always written with a capital. */
export const isName = (word: string): boolean => names.get(word.toLowerCase()) === word;
