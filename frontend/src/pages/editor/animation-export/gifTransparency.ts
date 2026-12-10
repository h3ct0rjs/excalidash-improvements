import { applyPalette, quantize } from "gifenc";

import type { GifEncoder, GifPalette } from "gifenc";

// Fork: GIF frames with a transparent background. A GIF pixel is either
// fully transparent or fully opaque, so every pixel is pushed to one side.

/** Pixels with less alpha than this become transparent. */
export const ALPHA_THRESHOLD = 128;
/** The colour table entry kept for transparent pixels. */
export const TRANSPARENT_INDEX = 0;

export const isTransparentPixel = (alpha: number) => alpha < ALPHA_THRESHOLD;

/**
 * The opaque pixels of a canvas frame, packed one after another. Canvas image
 * data is not premultiplied, so a half-covered edge pixel still holds the
 * stroke's own colour: kept at full strength it leaves no dark fringe.
 */
export const collectOpaquePixels = (
  rgba: Uint8Array | Uint8ClampedArray,
): Uint8Array => {
  const opaque = new Uint8Array(rgba.length);
  let length = 0;
  for (let offset = 0; offset + 3 < rgba.length; offset += 4) {
    if (isTransparentPixel(rgba[offset + 3])) continue;
    opaque[length] = rgba[offset];
    opaque[length + 1] = rgba[offset + 1];
    opaque[length + 2] = rgba[offset + 2];
    opaque[length + 3] = 255;
    length += 4;
  }
  // gifenc reads the whole underlying buffer, so it has to be the exact size
  return opaque.slice(0, length);
};

/**
 * Colour table and pixel indices for one frame. Entry TRANSPARENT_INDEX is
 * reserved for the transparent pixels; the other 255 hold the colours of the
 * opaque ones, which are the only pixels that take part in choosing them.
 */
export const indexTransparentFrame = (
  rgba: Uint8Array | Uint8ClampedArray,
): { palette: GifPalette; index: Uint8Array } => {
  const opaque = collectOpaquePixels(rgba);
  const colours = opaque.length ? quantize(opaque, 255) : [];
  const palette: GifPalette = [[0, 0, 0], ...colours];
  const index = new Uint8Array(rgba.length >> 2);
  if (!colours.length) {
    return { palette, index };
  }
  const opaqueIndex = applyPalette(opaque, colours);
  let next = 0;
  for (let pixel = 0; pixel < index.length; pixel++) {
    index[pixel] = isTransparentPixel(rgba[pixel * 4 + 3])
      ? TRANSPARENT_INDEX
      : opaqueIndex[next++] + 1;
  }
  return { palette, index };
};

/**
 * Writes one frame with a transparent background. Disposal method 2 clears
 * the frame before the next one is drawn; without it the parts that move
 * would leave a trail, as a transparent pixel does not erase what is below.
 */
export const writeTransparentFrame = (
  gif: Pick<GifEncoder, "writeFrame">,
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  delay: number,
) => {
  const { palette, index } = indexTransparentFrame(rgba);
  gif.writeFrame(index, width, height, {
    palette,
    delay,
    transparent: true,
    transparentIndex: TRANSPARENT_INDEX,
    dispose: 2,
  });
};
