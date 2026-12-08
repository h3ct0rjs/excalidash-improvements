// The small wizard of the site header and the favicon: the head of the
// wizard on the error page (scene-error.ts), redrawn on a 12x12 grid in
// five colours. Orange is the hat band and the nose.

import { PALETTE, sprite, type Sprite } from "./pixel";

export const MARK_SIZE = 12;

export const WIZARD_MARK: Sprite = [
  "......PP....",
  ".....PPP....",
  "....PPPP....",
  "....PPPP....",
  "...PPPPPP...",
  "...OOOOOO...",
  ".PPPPPPPPPP.",
  "...YKYYKY...",
  "..WWWOOWWW..",
  "..WWWWWWWW..",
  "...WWWWWW...",
  "....WWWW....",
];

export const wizardMark = () => sprite(WIZARD_MARK);

/** `public/favicon.svg`: the mark on a navy tile, 16x16 so it is one art pixel per pixel in a tab. */
export function faviconSvg(): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">` +
    `<rect width="16" height="16" rx="3" fill="${PALETTE.N}"/>` +
    `<g shape-rendering="crispEdges">${sprite(WIZARD_MARK, 2, 2)}</g></svg>\n`
  );
}
