// Fork: presentations, revealing a slide step by step.
//
// A slide opts in with `customData.slideReveal` on its frame. Its content is
// split in units (a group, a shape with its label, an arrow, ...) and each
// "next" shows one more unit before the presentation moves to the next slide.

import { readingRow } from "./slides";
import type { SlideElement, SlideMove } from "./slides";

/** Whether the slide of this frame is revealed step by step. */
export const isRevealSlide = (frame: SlideElement) =>
  frame.customData?.slideReveal === true;

/** A frame's `customData` with the reveal turned on or off; the rest stays. */
export const withSlideReveal = (
  customData: Record<string, unknown> | null | undefined,
  on: boolean,
): Record<string, unknown> => {
  const { slideReveal: _previous, ...rest } = customData ?? {};
  return on ? { ...rest, slideReveal: true } : rest;
};

export type RevealUnit = {
  /** Stable name of the unit: its outermost group, or its element. */
  key: string;
  /** The elements shown together, in the order they are stacked. */
  ids: string[];
  /** Place of the unit in the stack: that of its lowest element. */
  z: number;
  /** Changes when an element of the unit changes. */
  revision: string;
};

const linkedLineId = (element: SlideElement) => {
  const dot = element.customData?.animationDot;
  const id =
    dot && typeof dot === "object"
      ? (dot as { arrowId?: unknown }).arrowId
      : null;
  return typeof id === "string" ? id : null;
};

const topLeft = (element: SlideElement) => {
  let x = element.x;
  let y = element.y;
  // A line's own position is its first point; the others may lie before it.
  for (const point of element.points ?? []) {
    if (Number.isFinite(point[0])) x = Math.min(x, element.x + point[0]);
    if (Number.isFinite(point[1])) y = Math.min(y, element.y + point[1]);
  }
  return { x, y };
};

/**
 * The units of a slide in the order they are revealed: rows top to bottom
 * (the rows the order of slides uses), then left to right.
 *
 * A unit is the outermost group of an element, or the element alone. A text
 * bound to a shape or an arrow goes with it, and so does a dot that the
 * Animate panel moves along a line.
 */
export const revealUnits = (
  elements: readonly SlideElement[],
  frameId: string,
): RevealUnit[] => {
  const inside = new Map<string, SlideElement>();
  for (const element of elements) {
    if (!element.isDeleted && element.frameId === frameId)
      inside.set(element.id, element);
  }
  const owner = (element: SlideElement) => {
    const hostId = element.containerId ?? linkedLineId(element);
    return (hostId ? inside.get(hostId) : undefined) ?? element;
  };
  const keyOf = (element: SlideElement) => {
    const host = owner(element);
    const groups = host.groupIds ?? [];
    return groups.length > 0 ? groups[groups.length - 1] : host.id;
  };

  type Draft = RevealUnit & { x: number; y: number; versions: string[] };
  const units = new Map<string, Draft>();
  let z = 0;
  for (const element of inside.values()) {
    const key = keyOf(element);
    const { x, y } = topLeft(element);
    const unit = units.get(key);
    const version = `${element.id}@${element.version ?? 0}`;
    if (unit) {
      unit.ids.push(element.id);
      unit.versions.push(version);
      unit.x = Math.min(unit.x, x);
      unit.y = Math.min(unit.y, y);
    } else {
      units.set(key, {
        key,
        ids: [element.id],
        z,
        revision: "",
        x,
        y,
        versions: [version],
      });
    }
    z += 1;
  }
  return [...units.values()]
    .sort((a, b) => {
      if (readingRow(a.y) !== readingRow(b.y))
        return readingRow(a.y) - readingRow(b.y);
      if (a.x !== b.x) return a.x - b.x;
      return a.z - b.z;
    })
    .map(({ key, ids, z: place, versions }) => ({
      key,
      ids,
      z: place,
      revision: versions.join(","),
    }));
};

/** How many "next" a slide takes: one, unless it reveals several units. */
export const revealStepCount = (frame: SlideElement, units: number) =>
  isRevealSlide(frame) ? Math.max(1, units) : 1;

/** The ids a reveal slide shows at a step: the first `step + 1` units. */
export const revealedIds = (units: readonly RevealUnit[], step: number) =>
  units.slice(0, Math.max(0, step) + 1).flatMap((unit) => unit.ids);

export type RevealPosition = { slide: number; step: number };

const countAt = (counts: readonly number[], slide: number) =>
  Math.max(1, counts[slide] ?? 1);

/** A position that exists in a deck with these step counts. */
export const clampRevealPosition = (
  position: RevealPosition,
  counts: readonly number[],
): RevealPosition => {
  const slide = Math.min(
    Math.max(0, position.slide),
    Math.max(0, counts.length - 1),
  );
  return {
    slide,
    step: Math.min(Math.max(0, position.step), countAt(counts, slide) - 1),
  };
};

/**
 * Where a move leads. `counts` has the number of steps of each slide (1 for
 * a slide without reveal). "next" shows one more step, then the next slide
 * from its first step; "previous" hides the last step, then goes to the
 * slide before with everything shown. "first" and "last" open that slide at
 * its first step.
 */
export const applyRevealMove = (
  action: SlideMove,
  position: RevealPosition,
  counts: readonly number[],
): RevealPosition => {
  const at = clampRevealPosition(position, counts);
  const last = Math.max(0, counts.length - 1);
  switch (action) {
    case "next":
      if (at.step < countAt(counts, at.slide) - 1)
        return { slide: at.slide, step: at.step + 1 };
      return at.slide < last ? { slide: at.slide + 1, step: 0 } : at;
    case "previous":
      if (at.step > 0) return { slide: at.slide, step: at.step - 1 };
      return at.slide > 0
        ? { slide: at.slide - 1, step: countAt(counts, at.slide - 1) - 1 }
        : at;
    case "first":
      return { slide: 0, step: 0 };
    case "last":
      return { slide: last, step: 0 };
  }
};

/** Whether "next" does nothing here: the last step of the last slide. */
export const isRevealEnd = (
  position: RevealPosition,
  counts: readonly number[],
) => {
  const at = clampRevealPosition(position, counts);
  return (
    at.slide >= counts.length - 1 && at.step >= countAt(counts, at.slide) - 1
  );
};

/**
 * The slide to show after the deck changed while presenting: the same frame
 * wherever it is now, or, when it is gone, the slide that took its place
 * (the last one if there is none there).
 */
export const followSlideIndex = (
  previousIds: readonly string[],
  nextIds: readonly string[],
  index: number,
) => {
  const at = nextIds.indexOf(previousIds[index]);
  if (at >= 0) return at;
  return Math.min(Math.max(0, index), Math.max(0, nextIds.length - 1));
};
