import React, { useEffect, useRef, useState } from "react";
import { renderSlideSvg } from "./renderSlide";
import type { PresentationScene } from "./renderSlide";
import type { RevealUnit } from "./reveal";

// Fork: a slide that is revealed step by step, as the audience sees it.
//
// The exported SVG has nothing that says which node belongs to which element
// (the library only marks them in its own tests), so the slide is not one
// picture with parts hidden. It is a stack of pictures of the same frame:
// one with the background and one per unit, each with nothing but that unit.
// A step puts one more picture on the stack. The ones already there are left
// alone, so their animations go on, and the new one starts its own.

type LayerProps = {
  getScene: () => PresentationScene | null;
  frameId: string;
  /** Redraws when this changes. */
  revision: string;
  dark: boolean;
  animated: boolean;
  /** Empty for the layer that only holds the background. */
  ids: readonly string[];
  background: boolean;
  onError: (message: string) => void;
};

const Layer: React.FC<LayerProps> = ({
  getScene,
  frameId,
  revision,
  dark,
  animated,
  ids,
  background,
  onError,
}) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const idsKey = ids.join("\n");
  useEffect(() => {
    const scene = getScene();
    if (!scene) return;
    let active = true;
    renderSlideSvg(scene, frameId, {
      dark,
      animated,
      only: idsKey === "" ? [] : idsKey.split("\n"),
      background,
    }).then(
      (svg) => {
        if (active) hostRef.current?.replaceChildren(svg);
      },
      (err: Error) => {
        if (active) onError(err.message || "Could not draw this slide");
      },
    );
    return () => {
      active = false;
    };
  }, [
    getScene,
    frameId,
    revision,
    dark,
    animated,
    idsKey,
    background,
    onError,
  ]);
  return <div ref={hostRef} className="absolute inset-0" />;
};

type RevealSlideProps = {
  getScene: () => PresentationScene | null;
  frameId: string;
  /** Changes when the frame itself does (size, place, background). */
  frameRevision: string;
  dark: boolean;
  animated: boolean;
  /** The slide's units in the order they are revealed. */
  units: readonly RevealUnit[];
  /** Units `0..step` are shown. */
  step: number;
  className?: string;
  label: string;
};

export const RevealSlide: React.FC<RevealSlideProps> = ({
  getScene,
  frameId,
  frameRevision,
  dark,
  animated,
  units,
  step,
  className,
  label,
}) => {
  const [error, setError] = useState<string | null>(null);
  // Stacked as on the canvas, whatever the order they appear in.
  const stacked = units
    .map((unit, order) => ({ unit, order }))
    .filter(({ order }) => order <= step)
    .sort((a, b) => a.unit.z - b.unit.z);

  return (
    <div className={className} role="img" aria-label={label}>
      {error ? (
        <p className="flex h-full items-center justify-center p-2 text-center text-xs text-red-600">
          {error}
        </p>
      ) : (
        <div className="relative h-full w-full">
          <Layer
            getScene={getScene}
            frameId={frameId}
            revision={frameRevision}
            dark={dark}
            animated={animated}
            ids={[]}
            background
            onError={setError}
          />
          {stacked.map(({ unit }) => (
            <Layer
              key={unit.key}
              getScene={getScene}
              frameId={frameId}
              revision={`${frameRevision}|${unit.revision}`}
              dark={dark}
              animated={animated}
              ids={unit.ids}
              background={false}
              onError={setError}
            />
          ))}
        </div>
      )}
    </div>
  );
};
