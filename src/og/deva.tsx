// Hindi for the link-preview images. Satori (next/og) does not shape Devanagari: conjuncts fall apart into a
// visible virama (पन्ना drawn as पन्‌ना) and the ि matra lands after its consonant. So HarfBuzz shapes the text with
// the bundled Tiro Devanagari Hindi, and each line is drawn as SVG glyph outlines, which Satori renders as they are.
import { readFile } from 'fs/promises';
import path from 'path';
import type { Font } from 'harfbuzzjs';

const FONT_FILE = path.join(process.cwd(), 'src', 'og', 'fonts', 'TiroDevanagariHindi-Regular.ttf');

interface Shaper { font: Font; upem: number; ascender: number; descender: number; shape: (text: string) => Glyph[] }
interface Glyph { id: number; x: number; y: number; advance: number }

let shaper: Promise<Shaper> | null = null;

function loadShaper(): Promise<Shaper> {
  shaper ??= (async () => {
    const hb = await import('harfbuzzjs');
    const face = new hb.Face(new hb.Blob(new Uint8Array(await readFile(FONT_FILE))));
    const font = new hb.Font(face);
    const { ascender, descender } = font.hExtents();
    const shape = (text: string): Glyph[] => {
      const buffer = new hb.Buffer();
      buffer.addText(text);
      buffer.guessSegmentProperties();
      hb.shape(font, buffer);
      const infos = buffer.getGlyphInfos();
      const positions = buffer.getGlyphPositions();
      let x = 0;
      return infos.map((info, i) => {
        const p = positions[i];
        const glyph = { id: info.codepoint, x: x + p.xOffset, y: p.yOffset, advance: p.xAdvance };
        x += p.xAdvance;
        return glyph;
      });
    };
    return { font, upem: face.upem, ascender, descender, shape };
  })();
  return shaper;
}

/** A line of shaped text, in font units. */
interface Line { glyphs: Glyph[]; width: number }

function advanceOf(glyphs: Glyph[]): number {
  return glyphs.reduce((sum, g) => sum + g.advance, 0);
}

/** Breaks the text into lines at spaces so none is wider than maxWidth pixels (a word longer than that keeps its own line). */
function layout(s: Shaper, text: string, scale: number, maxWidth: number): Line[] {
  const space = advanceOf(s.shape(' '));
  const lines: Line[] = [];
  let current: Line | null = null;
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const glyphs = s.shape(word);
    const width = advanceOf(glyphs);
    if (current && (current.width + space + width) * scale <= maxWidth) {
      current.glyphs.push(...glyphs.map((g) => ({ ...g, x: g.x + current!.width + space })));
      current.width += space + width;
    } else {
      current = { glyphs, width };
      lines.push(current);
    }
  }
  return lines;
}

/**
 * Shaped lines in font units. top and bottom are the ink's extent above and below the baseline (at least the font's
 * ascender and descender: the ि and ी matras' hooks rise above the ascender), left and right each line's.
 */
export interface DevaText {
  lines: { paths: { d: string; x: number; y: number }[]; left: number; right: number }[];
  upem: number;
  top: number;
  bottom: number;
}

/** Shapes the text into glyph outlines, wrapped to maxWidth pixels at the given font size. */
export async function shapeDeva(text: string, fontSize: number, maxWidth = Infinity): Promise<DevaText> {
  const s = await loadShaper();
  const scale = fontSize / s.upem;
  const paths = new Map<number, string>();
  const pathOf = (id: number) => {
    if (!paths.has(id)) paths.set(id, s.font.glyphToPath(id));
    return paths.get(id)!;
  };
  let top = s.ascender;
  let bottom = s.descender;
  const lines = layout(s, text, scale, maxWidth).map((line) => {
    let left = 0;
    let right = line.width;
    for (const g of line.glyphs) {
      const e = s.font.glyphExtents(g.id);
      if (!e || !e.width) continue;
      left = Math.min(left, g.x + e.xBearing);
      right = Math.max(right, g.x + e.xBearing + e.width);
      top = Math.max(top, g.y + e.yBearing);
      bottom = Math.min(bottom, g.y + e.yBearing + e.height); // height is negative
    }
    return { left, right, paths: line.glyphs.map((g) => ({ d: pathOf(g.id), x: g.x, y: g.y })).filter((p) => p.d) };
  });
  return { upem: s.upem, top, bottom, lines };
}

/** Draws shaped Hindi as one SVG per line, sized for fontSize px, in the given colour. */
export function Deva({ text, fontSize, color, lineHeight = 1.3 }: { text: DevaText; fontSize: number; color: string; lineHeight?: number }) {
  const scale = fontSize / text.upem;
  const height = text.top - text.bottom; // bottom is negative
  const lineGap = Math.max(0, fontSize * lineHeight - height * scale);
  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      {text.lines.map((line, i) => (
        <div key={i} style={{ display: 'flex', marginTop: i ? lineGap : 0 }}>
          <svg
            width={Math.ceil((line.right - line.left) * scale)}
            height={Math.ceil(height * scale)}
            viewBox={`${line.left} 0 ${line.right - line.left} ${height}`}
          >
            {line.paths.map((p, j) => (
              <path key={j} d={p.d} fill={color} transform={`translate(${p.x} ${text.top - p.y}) scale(1 -1)`} />
            ))}
          </svg>
        </div>
      ))}
    </div>
  );
}
