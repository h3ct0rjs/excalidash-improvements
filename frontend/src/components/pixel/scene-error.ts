// The generic error scene: a wizard above the clouds asks "Are you lost?"
// (or whatever the catalog of the page's language puts in the bubble).

import {
  CLOUD,
  SPARKLE,
  group,
  rect,
  sky,
  sprite,
  stars,
  text,
  textWidth,
  type Sprite,
  type Star,
} from "./pixel";

const STARS: readonly Star[] = [
  [6, 1, 0],
  [16, 2, 1],
  [27, 2, 0],
  [45, 1, 2],
  [62, 2, 0],
  [1, 22, 0],
  [33, 24, 1],
  [62, 22, 0],
  [4, 30, 0],
  [25, 7, 0],
  [44, 31, 0],
  [60, 29, 2],
];

const WIZARD: Sprite = [
  "...........PP........",
  "..........PPP........",
  ".........PPPP........",
  ".........PPPP........",
  "........PPPPP........",
  "........PPYPPP.......",
  ".......PPYYYPPP......",
  ".......PPPYPPPP......",
  "......PPPPPPPPPP.....",
  "......OOOOOOOOOO.....",
  "..PPPPPPPPPPPPPPPPP..",
  ".....YYWWYYYWWYY.....",
  ".....YYYKYYYKYYY.....",
  ".....YYYKYOYKYYY.....",
  "....WWWWWWOWWWWWW....",
  "....WWWWWWWWWWWWW....",
  "...PWWWWWWWWWWWWWP...",
  "..PPPWWWWWWWWWWWPPP..",
  "..PPPPWWWWWWWWWPPPP..",
  "..PPPPPWWWWWWWPPPPP..",
  "..PPPPPPWWWWWPPPPPP..",
  "..PPPNPPPWWWPPPNPPP..",
  "..PPPNPPPPWPPPPNPPP..",
  "...PPNPPPPPPPPPNPP...",
  "...PPPPPPPPPPPPPPP...",
  "..PPPPPPPPPPPPPPPPP..",
  "..PPPPPPPPPPPPPPPPP..",
  ".PPPPPPPPPPPPPPPPPPP.",
  ".OOOOOOOOOOOOOOOOOOO.",
];

const ORB: Sprite = [
  ".CCCC.",
  "CWWCCC",
  "CWCCCC",
  "CCCCCC",
  "CCCCCC",
  ".CCCC.",
];

const SIGNPOST: Sprite = [
  ".....DD......",
  "....ODDOOOO..",
  "....ODDOOOOO.",
  "....ODDOOOO..",
  ".....DD......",
  "..OOOODDO....",
  ".OOOOODDO....",
  "..OOOODDO....",
  ".....DD......",
  ".....DD......",
  ".....DD......",
];

/** Cloud floor: one 16-pixel bump pattern repeated across the scene. */
const FLOOR: Sprite = [
  "...WWWW.......WW",
  ".WWWWWWWW..WWWWW",
  "WWWWWWWWWWWWWWWW",
  "WWWWGWWWWWWWGWWW",
  "GGWWGGGWWGGGGGWW",
  "GGGGGGGGGGGGGGGG",
].map((row) => row.repeat(4));

/** Longest line the bubble holds, in glyphs of the 3x5 font. */
export const BUBBLE_MAX_CHARS = 7;

/**
 * `lines` is the speech (`error.bubble` in the i18n catalogs): two lines of
 * capitals. Each cover that types a line out carries `n<glyphs>`, which
 * PixelScene.astro turns into that many animation steps.
 */
export function sceneError(lines: readonly [string, string]): string {
  const wx = 8;
  const wy = 5;
  const bx = 32;
  const by = 4;
  const bw = 31;
  const bh = 17;
  const tx = bx + 2;
  const [line1, line2] = lines;
  for (const line of lines) {
    const glyphs = [...line].length;
    if (glyphs < 1 || glyphs > BUBBLE_MAX_CHARS)
      throw new Error(
        `bubble line "${line}" must have 1 to ${BUBBLE_MAX_CHARS} characters`,
      );
  }

  return [
    sky(),
    stars(STARS),
    group("drift far", sprite(CLOUD, 29, 25, { as: "S" })),

    sprite(SIGNPOST, 49, 23),
    sprite(FLOOR, 0, 34),

    sprite(WIZARD, wx, wy),
    // Eyelids, in the colour of the face.
    group(
      "lid",
      rect(wx + 8, wy + 12, 1, 2, "Y"),
      rect(wx + 12, wy + 12, 1, 2, "Y"),
    ),

    // Staff, orb and the hand that holds them move together.
    group(
      "bob",
      rect(wx, wy + 8, 2, 21, "D"),
      rect(wx - 1, wy + 7, 4, 1, "D"),
      sprite(ORB, wx - 2, wy + 1),
      rect(wx, wy + 20, 2, 2, "Y"),
      group(
        "glow",
        rect(wx, wy - 1, 2, 1, "W"),
        rect(wx - 4, wy + 3, 1, 2, "W"),
        rect(wx + 5, wy + 3, 1, 2, "W"),
      ),
    ),
    group("spark sp1", sprite(SPARKLE, wx - 7, wy - 3)),
    group("spark sp2", sprite(SPARKLE, wx + 5, wy - 4)),
    group("spark sp3", sprite(SPARKLE, wx - 6, wy + 9)),
    group("spark sp4", sprite(SPARKLE, wx - 8, wy + 3)),

    // Speech bubble: white box with clipped corners and a tail to the wizard.
    group(
      "bubble",
      rect(bx + 1, by, bw - 2, bh, "W"),
      rect(bx, by + 1, bw, bh - 2, "W"),
      sprite(["..W", ".WW", "WWW"], bx - 3, by + bh - 6),
      text(line1, tx, by + 3, "K"),
      text(line2, tx, by + 9, "K"),
      // Covers that shrink one glyph at a time: the typewriter. They are a
      // pixel larger than the text so no edge of a hidden glyph shows.
      group(
        `type t1 n${[...line1].length}`,
        rect(tx - 1, by + 2, textWidth(line1) + 2, 7, "W"),
      ),
      group(
        `type t2 n${[...line2].length}`,
        rect(tx - 1, by + 8, textWidth(line2) + 2, 7, "W"),
      ),
    ),
  ].join("");
}
