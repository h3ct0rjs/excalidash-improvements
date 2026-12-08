import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  GRID,
  PALETTE,
  sprite,
  text,
  textWidth,
} from "../src/components/pixel/pixel";
import { scene404 } from "../src/components/pixel/scene-404";
import {
  BUBBLE_MAX_CHARS,
  sceneError,
} from "../src/components/pixel/scene-error";
import {
  faviconSvg,
  MARK_SIZE,
  WIZARD_MARK,
  wizardMark,
} from "../src/components/pixel/wizard-mark";

// Fork: the pixel-art wizard mark and error scenes.

const publicDir = path.resolve(__dirname, "../public");
const FAVICONS = ["favicon.svg", "favicon-light.svg", "favicon-dark.svg"];

describe("pixel sprites", () => {
  it("draws one path per colour from whole-pixel rectangles", () => {
    expect(sprite(["OO.", ".WW"], 2, 3)).toBe(
      `<path fill="${PALETTE.O}" d="M2 3h2v1h-2z"/>` +
        `<path fill="${PALETTE.W}" d="M3 4h2v1h-2z"/>`,
    );
  });

  it("rejects a colour that is not in the palette", () => {
    expect(() => sprite(["Z"])).toThrow(/unknown colour/);
  });

  it("measures and rejects text by the glyphs of its font", () => {
    expect(textWidth("LOST?")).toBe(19);
    expect(() => text("lost", 0, 0, "K")).toThrow(/no glyph/);
  });
});

describe("scenes", () => {
  // Everything is injected as markup, so it has to stay inert.
  const inert = (art: string) => {
    expect(art).not.toMatch(/<script|<text|style=|href=|url\(|on[a-z]+=/i);
    expect(art).toMatch(/^(<path |<g )/);
  };

  it("the 404 scene and the error scene are inert SVG", () => {
    inert(scene404());
    inert(sceneError(["ARE YOU", "LOST?"]));
    inert(wizardMark());
  });

  it("the error scene types each bubble line in as many steps as glyphs", () => {
    const art = sceneError(["ARE YOU", "LOST?"]);
    expect(art).toContain('class="type t1 n7"');
    expect(art).toContain('class="type t2 n5"');
  });

  it("refuses a bubble line that does not fit", () => {
    expect(() =>
      sceneError(["A".repeat(BUBBLE_MAX_CHARS + 1), "LOST?"]),
    ).toThrow(/must have 1 to/);
  });

  it("keeps the scene on its 64x40 grid", () => {
    expect(GRID).toEqual({ width: 64, height: 40 });
    expect(WIZARD_MARK).toHaveLength(MARK_SIZE);
    for (const row of WIZARD_MARK) expect(row).toHaveLength(MARK_SIZE);
  });
});

describe("favicons", () => {
  // UPDATE_FAVICON=1 npx vitest run tests/pixel.test.tsx rewrites them.
  it("are the wizard mark", () => {
    for (const name of FAVICONS) {
      const file = path.join(publicDir, name);
      if (process.env.UPDATE_FAVICON) writeFileSync(file, faviconSvg());
      expect(readFileSync(file, "utf8")).toBe(faviconSvg());
    }
  });
});
