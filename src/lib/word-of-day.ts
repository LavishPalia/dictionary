// The word of the day, picked by hand: each card was read first (pronunciation, Hindi, meaning and example), and words for
// a festival or a season sit on their date. One a day, in this order. A newcomer's first card, Today's card and the word
// card tour all show it, so what is sent out as "today's word" is the word a reader then finds in Panna.
//
// To add words: put them at the end, before the last one's day (30 June 2027). That moves no word already on the list.
// After the last word the list starts again. scripts/test-word-of-day.ts checks each word against the book.

/** The day of the first word. */
export const FIRST_WORD_DAY = '2026-12-24';

export const WORDS_OF_THE_DAY: readonly string[] = [
  // December 2026, from the 24th: Christmas, the year's end.
  'yule', 'merry', 'serendipity', 'cosy', 'resilient', 'shawl', 'gratitude', 'farewell',
  // January 2027: New Year, Lohri (13), Makar Sankranti (14), Pongal (15), Republic Day (26).
  'resolution', 'aspire', 'ephemeral', 'punctual', 'procrastinate', 'shiver', 'candid', 'deadline', 'loot', 'twilight',
  'meticulous', 'zeal', 'bonfire', 'kite', 'harvest', 'labyrinth', 'lullaby', 'feedback', 'empathy', 'mist',
  'sarcasm', 'collaborate', 'valiant', 'courageous', 'unity', 'republic', 'insight', 'pragmatic', 'milestone', 'bungalow', 'serene',
  // February: Budget (1), Valentine's (14), board exams begin (15), Mother Language Day (21), Science Day (28).
  'frugal', 'persistent', 'whimsical', 'negotiate', 'feasible', 'juggernaut', 'blossom', 'quirky', 'inevitable', 'quaint',
  'ironic', 'prioritize', 'adore', 'affection', 'persevere', 'tenacious', 'scapegoat', 'luminous', 'concise', 'cashmere',
  'proverb', 'decisive', 'skeptical', 'ripple', 'bottleneck', 'optimistic', 'legend', 'curiosity',
  // March: Women's Day (8), Eid (about 10), Poetry Day (21), Holi (22), Shaheed Diwas (23), the financial year's end.
  'streamline', 'stubborn', 'horizon', 'tactful', 'invoice', 'mongoose', 'whisper', 'empower', 'crescent', 'generous',
  'ambiguous', 'consensus', 'hiccup', 'oasis', 'reluctant', 'ingenious', 'enchant', 'blunder', 'flexible', 'bliss',
  'verse', 'vibrant', 'tribute', 'compliance', 'breeze', 'tentative', 'jute', 'sparkle', 'obsolete', 'audit', 'liability',
  // April: April Fools' (1), Health Day (7), Baisakhi, Ambedkar Jayanti (14), Heritage Day (18), Earth Day (22), Book Day (23).
  'prank', 'appraisal', 'ethereal', 'stroll', 'versatile', 'gossip', 'longevity', 'loophole', 'incentive', 'haggle',
  'nectar', 'adaptable', 'jubilant', 'constitution', 'plausible', 'nimble', 'shimmer', 'heritage', 'trivial', 'assertive',
  'mesmerize', 'foliage', 'tome', 'dinghy', 'linger', 'backlog', 'courteous', 'fragile', 'redundant', 'outsource',
  // May: Labour Day (1), Laughter Day (2), Mother's Day (9), Technology Day (11), Nurses Day (12).
  'diligent', 'giggle', 'benchmark', 'clumsy', 'sublime', 'compromise', 'reimburse', 'cummerbund', 'cherish', 'hierarchy',
  'innovative', 'compassionate', 'hypocrite', 'postpone', 'hospitality', 'nostalgic', 'prudent', 'picky', 'cascade', 'setback',
  'reschedule', 'bamboo', 'tranquil', 'scarce', 'humble', 'meander', 'breakthrough', 'rapport', 'homesick', 'fragrance', 'candidate',
  // June: the monsoon reaches Kerala (1), Environment Day (5), Father's Day (20), Yoga Day (21).
  'monsoon', 'futile', 'entrepreneur', 'commute', 'thrive', 'melody', 'mandatory', 'grumpy', 'exquisite', 'rhetoric',
  'escalate', 'kiosk', 'dusk', 'novice', 'windfall', 'knack', 'apology', 'errand', 'crimson', 'mentor',
  'balance', 'bureaucracy', 'drizzle', 'drawback', 'refund', 'heirloom', 'elegant', 'amateur', 'lavish', 'epiphany',
];

/** Which word a date (YYYY-MM-DD, the reader's own) shows. The head script (first-visit-pre-paint.ts) works out the same. */
export function wordOfDayIndex(date: string): number {
  const days = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${FIRST_WORD_DAY}T00:00:00Z`)) / 864e5);
  const n = WORDS_OF_THE_DAY.length;
  return ((days % n) + n) % n;
}
