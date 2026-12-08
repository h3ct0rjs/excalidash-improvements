import React from "react";
import { PALETTE, sprite } from "./pixel/pixel";
import { WIZARD_MARK } from "./pixel/wizard-mark";
import "./pixel/pixel.css";

// Fork: the app's mark is the pixel-art wizard of the error page, drawn on a
// 12x12 grid, on the same navy tile as the favicon so the white beard shows
// on a light page. Decorative: the name next to it is what names the app.
const mark =
  `<rect width="16" height="16" rx="3" fill="${PALETTE.N}"/>` +
  sprite(WIZARD_MARK, 2, 2);

export const Logo: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    viewBox="0 0 16 16"
    className={`wizard-mark ${className ?? ""}`}
    aria-hidden="true"
    focusable="false"
    shapeRendering="crispEdges"
    dangerouslySetInnerHTML={{ __html: mark }}
  />
);
