import React, { useMemo } from "react";
import { GRID } from "./pixel";
import { scene404 } from "./scene-404";
import { sceneError } from "./scene-error";
import "./pixel.css";

// Fork: one pixel-art scene in its game-screen frame. The art is a string of
// SVG paths built from this module's own sprite tables, never from user input.

type PixelSceneProps = {
  scene: "404" | "error";
  alt: string;
  /** The two lines of the wizard's speech bubble (error scene only). */
  bubble?: readonly [string, string];
};

const DEFAULT_BUBBLE = ["ARE YOU", "LOST?"] as const;

export const PixelScene: React.FC<PixelSceneProps> = ({
  scene,
  alt,
  bubble = DEFAULT_BUBBLE,
}) => {
  const art = useMemo(
    () => (scene === "404" ? scene404() : sceneError(bubble)),
    [scene, bubble],
  );
  return (
    <div className={`px-box px-box-${scene}`}>
      <div className="px-frame">
        <svg
          className={`px px-${scene}`}
          viewBox={`0 0 ${GRID.width} ${GRID.height}`}
          width={GRID.width * 10}
          height={GRID.height * 10}
          role="img"
          aria-label={alt}
          focusable="false"
          shapeRendering="crispEdges"
          dangerouslySetInnerHTML={{ __html: art }}
        />
      </div>
    </div>
  );
};
