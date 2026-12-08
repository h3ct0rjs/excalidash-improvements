// Building blocks of the pixel-art error scenes (404 and generic error).
//
// A scene is a 64x40 grid of "pixels". Sprites are written by hand as rows
// of characters, one character per pixel, and turned into SVG paths made of
// whole-pixel rectangles: no curves, no fractions, no inline styles (the
// site's Content-Security-Policy forbids them), so the art scales crisply
// and animates through classes only.

export const GRID = { width: 64, height: 40 } as const;

/** The whole palette. Both scenes draw from these twelve colours only. */
export const PALETTE = {
  K: "#0d1626", // night sky
  N: "#232f3e", // squid-ink navy (the site header)
  S: "#3d4d63", // slate
  G: "#9aa7b5", // grey
  W: "#f2f3f3", // white
  O: "#ff9900", // orange (the site brand accent)
  D: "#b85c00", // dark orange
  Y: "#ffd766", // yellow
  C: "#5fd4f4", // cyan
  R: "#ef5350", // red
  L: "#5fe08f", // green
  P: "#8f6fe8", // purple
} as const;

export type Colour = keyof typeof PALETTE;
export type Sprite = readonly string[];

/**
 * One <path> per colour. Each run of equal pixels in a row becomes one
 * rectangle sub-path. `.` and space are transparent. `as` repaints every
 * pixel in one colour; `scale` draws each pixel as a square of that size.
 */
export function sprite(
  rows: Sprite,
  x = 0,
  y = 0,
  opts: { scale?: number; as?: Colour } = {},
): string {
  const scale = opts.scale ?? 1;
  const paths = new Map<Colour, string>();
  rows.forEach((row, r) => {
    let c = 0;
    while (c < row.length) {
      const ch = row[c];
      let end = c + 1;
      while (end < row.length && row[end] === ch) end++;
      if (ch !== "." && ch !== " ") {
        const colour = opts.as ?? (ch as Colour);
        if (!(colour in PALETTE))
          throw new Error(`unknown colour "${ch}" in sprite row "${row}"`);
        const w = (end - c) * scale;
        const d = `M${x + c * scale} ${y + r * scale}h${w}v${scale}h-${w}z`;
        paths.set(colour, (paths.get(colour) ?? "") + d);
      }
      c = end;
    }
  });
  return [...paths]
    .map(([colour, d]) => `<path fill="${PALETTE[colour]}" d="${d}"/>`)
    .join("");
}

export function rect(
  x: number,
  y: number,
  w: number,
  h: number,
  colour: Colour,
): string {
  return `<path fill="${PALETTE[colour]}" d="M${x} ${y}h${w}v${h}h-${w}z"/>`;
}

export function group(cls: string, ...children: string[]): string {
  return `<g class="${cls}">${children.join("")}</g>`;
}

/** 3x5 pixel font: only the glyphs the scenes use, in English and in Spanish. */
const FONT: Record<string, Sprite> = {
  A: [".X.", "X.X", "XXX", "X.X", "X.X"],
  B: ["XX.", "X.X", "XX.", "X.X", "XX."],
  E: ["XXX", "X..", "XX.", "X..", "XXX"],
  I: ["XXX", ".X.", ".X.", ".X.", "XXX"],
  L: ["X..", "X..", "X..", "X..", "XXX"],
  M: ["X.X", "XXX", "XXX", "X.X", "X.X"],
  N: ["XX.", "X.X", "X.X", "X.X", "X.X"],
  O: ["XXX", "X.X", "X.X", "X.X", "XXX"],
  R: ["XX.", "X.X", "XX.", "X.X", "X.X"],
  S: ["XXX", "X..", "XXX", "..X", "XXX"],
  T: ["XXX", ".X.", ".X.", ".X.", ".X."],
  U: ["X.X", "X.X", "X.X", "X.X", "XXX"],
  Y: ["X.X", "X.X", ".X.", ".X.", ".X."],
  "?": ["XXX", "..X", ".X.", "...", ".X."],
  "¿": [".X.", "...", ".X.", "X..", "XXX"],
  "4": ["X.X", "X.X", "XXX", "..X", "..X"],
  "0": ["XXX", "X.X", "X.X", "X.X", "XXX"],
  " ": ["...", "...", "...", "...", "..."],
};

/** Width in pixels of `value` in the 3x5 font (one pixel between glyphs). */
export const textWidth = (value: string) => [...value].length * 4 - 1;

export function text(
  value: string,
  x: number,
  y: number,
  colour: Colour,
): string {
  const rows = [0, 1, 2, 3, 4].map((r) =>
    [...value]
      .map((ch) => {
        const glyph = FONT[ch];
        if (!glyph) throw new Error(`no glyph for "${ch}"`);
        return glyph[r];
      })
      .join("."),
  );
  return sprite(rows, x, y, { as: colour });
}

/** Chunky 5x7 digits for the big "404", drawn at double size. */
const BIG: Record<string, Sprite> = {
  "4": ["X...X", "X...X", "X...X", "XXXXX", "....X", "....X", "....X"],
  "0": [".XXX.", "X...X", "X...X", "X...X", "X...X", "X...X", ".XXX."],
};

export function bigDigits(
  value: string,
  x: number,
  y: number,
  colour: Colour,
  shadow: Colour,
): string {
  const glyphs = [...value].map((ch) => BIG[ch]);
  const draw = (dx: number, dy: number, c: Colour) =>
    glyphs
      .map((g, i) => sprite(g, x + dx + i * 12, y + dy, { scale: 2, as: c }))
      .join("");
  return draw(1, 1, shadow) + draw(0, 0, colour);
}

/** `[x, y, kind]`: kind 0 dim dot, 1 bright dot, 2 a five-pixel twinkle. */
export type Star = readonly [x: number, y: number, kind: 0 | 1 | 2];

export const SPARKLE: Sprite = [".Y.", "YWY", ".Y."];

export function stars(list: readonly Star[]): string {
  return list
    .map(([x, y, kind], i) => {
      const shape =
        kind === 2
          ? sprite(SPARKLE, x - 1, y - 1)
          : rect(x, y, 1, 1, kind === 1 ? "W" : "G");
      return group(`tw tw${(i % 3) + 1}`, shape);
    })
    .join("");
}

export const CLOUD: Sprite = [
  "......WWWW.........",
  "....WWWWWWW..WWW...",
  "...WWWWWWWWWWWWWW..",
  ".WWWWWWWWWWWWWWWWW.",
  "WWWWWWWWWWWWWWWWWWW",
  "WWWWWWWWGWWWWWWGWWW",
  "GGWWWGGGGGGWWGGGGGG",
  ".GGGGGGGGGGGGGGGGG.",
];

export const sky = () => rect(0, 0, GRID.width, GRID.height, "K");
