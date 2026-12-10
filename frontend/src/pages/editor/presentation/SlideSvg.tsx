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
  /**
   * Fork: only these elements of the slide (a step of a reveal). The caller
   * keeps the array the same while its content is, or changes `revision`.
   */
  only?: readonly string[];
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
  only,
}) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);

  // The list is compared by content: callers build it anew when they draw.
  const onlyKey = only ? only.join("\n") : null;
  useEffect(() => {
    const only = onlyKey === null ? undefined : onlyKey.split("\n");
    const scene = getScene();
    if (!scene) return;
    let active = true;
    setError(null);
    renderSlideSvg(scene, frameId, {
      dark,
      animated,
      inlineFonts,
      only,
    }).then(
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
  }, [getScene, frameId, revision, dark, animated, inlineFonts, onlyKey]);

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
