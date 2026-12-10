import { readAnimation, sampleAnimation } from "./smil";

import type { AnimationSpec } from "./smil";

const SVG_NS = "http://www.w3.org/2000/svg";

type Track = {
  spec: AnimationSpec;
  target: Element;
  /** the attribute's value in the document, restored before it has begun */
  base: string | null;
  motionPath: SVGPathElement | null;
  motionLength: number;
};

export type PreparedAnimation = {
  svg: SVGSVGElement;
  width: number;
  height: number;
  /** one entry per animation, in ms */
  durations: number[];
  applyFrame: (timeMs: number) => void;
  dispose: () => void;
};

const round = (value: number) => Math.round(value * 1000) / 1000;

/**
 * Turns an animated SVG export into one whose animations are replayed by
 * `applyFrame`: the animation nodes are removed and their effect is written
 * into plain attributes, so every frame is an ordinary static SVG.
 */
export const prepareAnimation = (source: SVGSVGElement): PreparedAnimation => {
  const svg = source.cloneNode(true) as SVGSVGElement;
  const width = Number.parseFloat(svg.getAttribute("width") ?? "") || 0;
  const height = Number.parseFloat(svg.getAttribute("height") ?? "") || 0;

  // paths have to be in the document for their length to be measurable
  const measure = document.createElementNS(SVG_NS, "svg");
  measure.setAttribute("aria-hidden", "true");
  measure.setAttribute(
    "style",
    "position:fixed;left:-9999px;top:0;width:1px;height:1px;visibility:hidden",
  );
  document.body.appendChild(measure);

  const tracks: Track[] = [];
  for (const node of Array.from(
    svg.querySelectorAll("animate, animateMotion"),
  )) {
    const target = node.parentElement;
    const spec = readAnimation(node.tagName, (name) => node.getAttribute(name));
    node.remove();
    if (!target || !spec) {
      continue;
    }
    if (spec.kind === "motion") {
      if (!spec.path) {
        continue;
      }
      const motionPath = document.createElementNS(SVG_NS, "path");
      motionPath.setAttribute("d", spec.path);
      measure.appendChild(motionPath);
      tracks.push({
        spec,
        target,
        base: target.getAttribute("transform"),
        motionPath,
        motionLength: motionPath.getTotalLength(),
      });
    } else if (spec.attributeName) {
      tracks.push({
        spec,
        target,
        base: target.getAttribute(spec.attributeName),
        motionPath: null,
        motionLength: 0,
      });
    }
  }

  const setOrRemove = (target: Element, name: string, value: string | null) =>
    value === null
      ? target.removeAttribute(name)
      : target.setAttribute(name, value);

  return {
    svg,
    width,
    height,
    durations: tracks.map((track) => track.spec.dur),
    applyFrame: (timeMs) => {
      for (const { spec, target, base, motionPath, motionLength } of tracks) {
        const value = sampleAnimation(spec, timeMs);
        if (motionPath) {
          if (value === null) {
            setOrRemove(target, "transform", base);
            continue;
          }
          const point = motionPath.getPointAtLength(
            Math.min(Math.max(value, 0), 1) * motionLength,
          );
          // the motion is applied in the element's own coordinate system
          target.setAttribute(
            "transform",
            `${base ? `${base} ` : ""}translate(${round(point.x)} ${round(
              point.y,
            )})`,
          );
        } else {
          setOrRemove(
            target,
            spec.attributeName!,
            value === null ? base : String(round(value)),
          );
        }
      }
    },
    dispose: () => measure.remove(),
  };
};

/**
 * Draws the SVG as it currently is onto the canvas, scaled to fill it.
 * Fork: a null background leaves the canvas transparent around the drawing.
 */
export const drawSvg = async (
  svg: SVGSVGElement,
  context: CanvasRenderingContext2D,
  background: string | null,
) => {
  const { width, height } = context.canvas;
  const url = URL.createObjectURL(
    new Blob([new XMLSerializer().serializeToString(svg)], {
      type: "image/svg+xml;charset=utf-8",
    }),
  );
  try {
    const image = new Image();
    image.decoding = "sync";
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("Could not render a frame"));
      image.src = url;
    });
    if (background === null) {
      context.clearRect(0, 0, width, height);
    } else {
      context.fillStyle = background;
      context.fillRect(0, 0, width, height);
    }
    context.drawImage(image, 0, 0, width, height);
  } finally {
    URL.revokeObjectURL(url);
  }
};
