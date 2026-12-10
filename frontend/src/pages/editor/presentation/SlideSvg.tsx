import React, { useEffect, useRef, useState } from "react";
import { renderSlideSvg } from "./renderSlide";
import type { PresentationScene } from "./renderSlide";

type SlideSvgProps = {
  getScene: () => PresentationScene | null;
  frameId: string;
  /** Redraws when this changes. */
  revision: string;
  dark: boolean;
  animated: boolean;
  /** Fork: for a slide drawn in another window, which has no fonts loaded. */
  inlineFonts?: boolean;
  className?: string;
  label: string;
};

/** Draws one slide into a box. A new node each time, so animations restart. */
export const SlideSvg: React.FC<SlideSvgProps> = ({
  getScene,
  frameId,
  revision,
  dark,
  animated,
  inlineFonts = false,
  className,
  label,
}) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const scene = getScene();
    if (!scene) return;
    let active = true;
    setError(null);
    renderSlideSvg(scene, frameId, { dark, animated, inlineFonts }).then(
      (svg) => {
        if (active) hostRef.current?.replaceChildren(svg);
      },
      (err: Error) => {
        if (active) setError(err.message || "Could not draw this slide");
      },
    );
    return () => {
      active = false;
    };
  }, [getScene, frameId, revision, dark, animated, inlineFonts]);

  return (
    <div className={className} role="img" aria-label={label}>
      {error ? (
        <p className="flex h-full items-center justify-center p-2 text-center text-xs text-red-600">
          {error}
        </p>
      ) : (
        <div ref={hostRef} className="h-full w-full" />
      )}
    </div>
  );
};
