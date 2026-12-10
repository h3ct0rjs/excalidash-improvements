import { GIFEncoder } from "gifenc";
import { describe, expect, it, vi } from "vitest";
import {
  ALPHA_THRESHOLD,
  TRANSPARENT_INDEX,
  collectOpaquePixels,
  indexTransparentFrame,
  writeTransparentFrame,
} from "../src/pages/editor/animation-export/gifTransparency";

const pixels = (...rgba: number[][]) => new Uint8ClampedArray(rgba.flat());

const CLEAR = [0, 0, 0, 0];
const RED = [255, 0, 0, 255];
const BLUE = [0, 0, 255, 255];
// anti-aliased edge pixels: the stroke's colour at part of its coverage
const BLUE_MOSTLY = [0, 0, 255, ALPHA_THRESHOLD];
const BLUE_BARELY = [0, 0, 255, ALPHA_THRESHOLD - 1];

describe("transparent GIF frames", () => {
  it("keeps only the pixels at or above the alpha threshold, fully opaque", () => {
    expect(
      Array.from(
        collectOpaquePixels(pixels(CLEAR, RED, BLUE_BARELY, BLUE_MOSTLY)),
      ),
    ).toEqual([...RED, 0, 0, 255, 255]);
    expect(collectOpaquePixels(pixels(CLEAR, BLUE_BARELY))).toHaveLength(0);
  });

  it("gives transparent pixels the reserved index and the rest their colour", () => {
    const { palette, index } = indexTransparentFrame(
      pixels(CLEAR, RED, BLUE_BARELY, BLUE_MOSTLY, BLUE, CLEAR),
    );
    expect(Array.from(index, (i) => i === TRANSPARENT_INDEX)).toEqual([
      true,
      false,
      true,
      false,
      false,
      true,
    ]);
    expect(palette.length).toBeLessThanOrEqual(256);
    // an edge pixel keeps the full colour of its stroke: no dark fringe
    expect(palette[index[1]]).toEqual([255, 0, 0]);
    expect(palette[index[3]]).toEqual([0, 0, 255]);
    expect(index[3]).toBe(index[4]);
  });

  it("copes with a frame that has nothing to show", () => {
    const { palette, index } = indexTransparentFrame(pixels(CLEAR, CLEAR));
    expect(Array.from(index)).toEqual([TRANSPARENT_INDEX, TRANSPARENT_INDEX]);
    expect(palette).toEqual([[0, 0, 0]]);
  });

  it("never spends more than 255 colours on the opaque pixels", () => {
    const many = Array.from({ length: 64 * 64 }, (_, i) => [
      (i * 7) % 256,
      (i * 13) % 256,
      (i * 29) % 256,
      i % 5 === 0 ? 0 : 255,
    ]);
    const { palette, index } = indexTransparentFrame(pixels(...many));
    expect(palette.length).toBeLessThanOrEqual(256);
    many.forEach(([, , , alpha], i) =>
      expect(index[i] === TRANSPARENT_INDEX).toBe(alpha === 0),
    );
  });

  it("asks the encoder for a transparent index and a cleared frame", () => {
    const writeFrame = vi.fn();
    writeTransparentFrame({ writeFrame }, pixels(CLEAR, RED), 2, 1, 50);
    expect(writeFrame).toHaveBeenCalledTimes(1);
    const [index, width, height, options] = writeFrame.mock.calls[0];
    expect(Array.from(index as Uint8Array)).toEqual([TRANSPARENT_INDEX, 1]);
    expect([width, height]).toEqual([2, 1]);
    expect(options).toMatchObject({
      delay: 50,
      transparent: true,
      transparentIndex: TRANSPARENT_INDEX,
      dispose: 2,
    });
    expect(options.palette[TRANSPARENT_INDEX]).toEqual([0, 0, 0]);
  });

  it("produces a GIF whose frames are flagged transparent and disposed", () => {
    const gif = GIFEncoder();
    writeTransparentFrame(gif, pixels(CLEAR, RED), 2, 1, 50);
    writeTransparentFrame(gif, pixels(BLUE, CLEAR), 2, 1, 50);
    gif.finish();
    const bytes = gif.bytes();
    const controls: number[][] = [];
    for (let offset = 0; offset + 7 < bytes.length; offset++) {
      if (
        bytes[offset] === 0x21 &&
        bytes[offset + 1] === 0xf9 &&
        bytes[offset + 2] === 4
      ) {
        controls.push([bytes[offset + 3], bytes[offset + 6]]);
      }
    }
    // packed byte: disposal method 2 in bits 2-4, transparency flag in bit 0
    expect(controls).toEqual([
      [(2 << 2) | 1, TRANSPARENT_INDEX],
      [(2 << 2) | 1, TRANSPARENT_INDEX],
    ]);
  });
});
