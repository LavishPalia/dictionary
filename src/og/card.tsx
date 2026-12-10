// The link-preview images (1200×630) in the book's look: warm paper, ink and crimson from src/styles/globals.css.
// next/og (Satori) draws them. It needs the font files themselves: IM Fell English for the English, and Tiro
// Devanagari Hindi for the Hindi, which src/og/deva.tsx shapes (both OFL, licences beside them in src/og/fonts),
// the same faces the app uses.
import { readFile } from 'fs/promises';
import path from 'path';
import { ImageResponse } from 'next/og';
import { Deva, shapeDeva } from './deva';

export const OG_SIZE = { width: 1200, height: 630 };
export const OG_CONTENT_TYPE = 'image/png';
export const OG_ALT = 'पन्ना · Panna, an English into Hindi pocket dictionary';

// Tokens from src/styles/globals.css (Day). Satori cannot read CSS variables, so the values are copied.
const PARCH = '#efe3c0';
const PARCH_3 = '#e2d2aa';
const INK = '#2a1e14';
const INK_SOFT = '#5e4a33';
const CRIMSON = '#7a2b22';
const BINDING = '#5b1f19';
const SEPIA = '#8a7452';
const RULE = '#b9a57c';

// The paper's inner width: the card less the binding (22 px a side) and the page's padding (64 px a side).
const TEXT_WIDTH = OG_SIZE.width - 2 * 22 - 2 * 64;

const FONT_DIR = path.join(process.cwd(), 'src', 'og', 'fonts');

type OgFont = { name: string; data: Buffer; weight: 400; style: 'normal' | 'italic' };
let fonts: Promise<OgFont[]> | null = null;

function ogFonts(): Promise<OgFont[]> {
  fonts ??= Promise.all([
    readFile(path.join(FONT_DIR, 'IMFeENrm28P.ttf')).then((data): OgFont => ({ name: 'Fell', data, weight: 400, style: 'normal' })),
    readFile(path.join(FONT_DIR, 'IMFeENit28P.ttf')).then((data): OgFont => ({ name: 'Fell', data, weight: 400, style: 'italic' })),
  ]);
  return fonts;
}

/** Sizes that keep a long headword or a long Hindi meaning on the card. */
function headwordSize(headword: string): number {
  const n = headword.length;
  return n <= 8 ? 150 : n <= 12 ? 120 : n <= 16 ? 96 : 80;
}
function meaningSize(meaning: string): number {
  const n = meaning.length;
  return n <= 20 ? 64 : n <= 36 ? 54 : 46;
}

function Page({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', background: BINDING, padding: 22 }}>
      <div
        style={{
          flex: 1, display: 'flex', flexDirection: 'column', padding: '44px 64px 36px',
          background: `linear-gradient(135deg, ${PARCH} 0%, ${PARCH_3} 100%)`, color: INK, fontFamily: 'Fell',
          border: `2px solid ${RULE}`,
        }}
      >
        {children}
      </div>
    </div>
  );
}

async function Footer({ left }: { left: string }) {
  const panna = await shapeDeva('पन्ना', 40);
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderTop: `2px solid ${RULE}`, paddingTop: 18, fontSize: 34, color: SEPIA }}>
      <div style={{ display: 'flex', fontStyle: 'italic' }}>{left}</div>
      <div style={{ display: 'flex', alignItems: 'center', color: CRIMSON }}>
        <Deva text={panna} fontSize={40} color={CRIMSON} />
        <span style={{ margin: '0 14px' }}>·</span>
        <span>Panna</span>
      </div>
    </div>
  );
}

export interface OgWord {
  headword: string;
  pos: string;
  pronunciation_deva: string;
  meaning_hi: string;
}

/** A word's preview: headword and part of speech, its Devanagari pronunciation, its Hindi meaning. */
export async function wordImage(entry: OgWord): Promise<ImageResponse> {
  const size = meaningSize(entry.meaning_hi);
  const [pronunciation, meaning, footer] = await Promise.all([
    shapeDeva(`(${entry.pronunciation_deva})`, 46, TEXT_WIDTH),
    shapeDeva(entry.meaning_hi, size, TEXT_WIDTH),
    Footer({ left: 'English → Hindi pocket dictionary' }),
  ]);
  return new ImageResponse(
    (
      <Page>
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
          {/* Satori's baseline alignment is unreliable across sizes, so the part of speech is lifted by hand. */}
          <div style={{ display: 'flex', alignItems: 'flex-end' }}>
            <span style={{ fontSize: headwordSize(entry.headword), lineHeight: 1.05, color: INK }}>{entry.headword}</span>
            <span style={{ fontSize: 44, lineHeight: 1, fontStyle: 'italic', color: INK_SOFT, marginLeft: 26, marginBottom: Math.round(headwordSize(entry.headword) * 0.2) }}>
              {entry.pos}
            </span>
          </div>
          <div style={{ display: 'flex', marginTop: 4 }}>
            <Deva text={pronunciation} fontSize={46} color={SEPIA} />
          </div>
          <div style={{ display: 'flex', marginTop: 22 }}>
            <Deva text={meaning} fontSize={size} color={CRIMSON} lineHeight={1.25} />
          </div>
        </div>
        {footer}
      </Page>
    ),
    { ...OG_SIZE, fonts: await ogFonts() },
  );
}

/** The site's preview, for the front page, /play and /learn. */
export async function siteImage(): Promise<ImageResponse> {
  const [panna, footer] = await Promise.all([shapeDeva('पन्ना', 170), Footer({ left: 'Every word with its Hindi meaning' })]);
  return new ImageResponse(
    (
      <Page>
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center' }}>
          <Deva text={panna} fontSize={170} color={CRIMSON} />
          <div style={{ display: 'flex', fontSize: 72, color: INK, marginTop: 4 }}>Panna</div>
          <div style={{ display: 'flex', fontSize: 40, fontStyle: 'italic', color: INK_SOFT, marginTop: 24 }}>
            A pocket dictionary, English into Hindi
          </div>
        </div>
        {footer}
      </Page>
    ),
    { ...OG_SIZE, fonts: await ogFonts() },
  );
}
