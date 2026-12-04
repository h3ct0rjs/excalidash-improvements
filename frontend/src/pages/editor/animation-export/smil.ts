/**
 * A small interpreter for the SMIL the animated editor writes into its SVG
 * export (`animate` and `animateMotion`, always repeating forever). It lets a
 * frame be computed for any point in time, which the browser's own SVG
 * timeline cannot do for an image drawn to a canvas.
 */

export type AnimationSpec = {
  kind: "attribute" | "motion";
  /** `animate` only */
  attributeName: string | null;
  /** attribute values, or `keyPoints` (0..1 along the path) for a motion */
  values: number[];
  keyTimes: number[];
  calcMode: "linear" | "spline" | "discrete";
  /** one cubic bezier (x1 y1 x2 y2) per interval, `spline` only */
  keySplines: number[][];
  /** ms */
  dur: number;
  /** ms, negative when the animation is already under way at time 0 */
  begin: number;
  /** `animateMotion` only */
  path: string | null;
};

export const parseClock = (value: string | null | undefined): number | null => {
  const match = /^\s*(-?\d*\.?\d+)\s*(ms|s|min|h)?\s*$/.exec(value ?? "");
  if (!match) {
    return null;
  }
  const scale = { ms: 1, s: 1000, min: 60_000, h: 3_600_000 }[
    (match[2] ?? "s") as "ms" | "s" | "min" | "h"
  ];
  return Number(match[1]) * scale;
};

const parseNumbers = (value: string | null) =>
  (value ?? "")
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean)
    .map(Number);

const evenKeyTimes = (count: number, discrete: boolean) =>
  Array.from({ length: count }, (_, index) =>
    discrete ? index / count : count === 1 ? 0 : index / (count - 1),
  );

/** Reads one animation node, or null when it is not one this module replays. */
export const readAnimation = (
  tagName: string,
  attribute: (name: string) => string | null,
): AnimationSpec | null => {
  const kind =
    tagName === "animate"
      ? "attribute"
      : tagName === "animateMotion"
        ? "motion"
        : null;
  const dur = parseClock(attribute("dur"));
  if (!kind || !dur || dur <= 0) {
    return null;
  }
  const rawMode = attribute("calcMode");
  const calcMode =
    rawMode === "spline" || rawMode === "discrete" ? rawMode : "linear";

  let values = parseNumbers(
    attribute(kind === "motion" ? "keyPoints" : "values"),
  );
  if (kind === "motion" && !values.length) {
    values = [0, 1];
  }
  if (!values.length || values.some(Number.isNaN)) {
    return null;
  }
  let keyTimes = parseNumbers(attribute("keyTimes"));
  if (keyTimes.length !== values.length || keyTimes.some(Number.isNaN)) {
    keyTimes = evenKeyTimes(values.length, calcMode === "discrete");
  }
  const keySplines = (attribute("keySplines") ?? "")
    .split(";")
    .map((part) =>
      part
        .trim()
        .split(/[\s,]+/)
        .map(Number),
    )
    .filter((spline) => spline.length === 4 && !spline.some(Number.isNaN));

  return {
    kind,
    attributeName: kind === "attribute" ? attribute("attributeName") : null,
    values,
    keyTimes,
    calcMode,
    keySplines,
    dur,
    begin: parseClock(attribute("begin")) ?? 0,
    path: kind === "motion" ? attribute("path") : null,
  };
};

/** Solves a CSS-style cubic bezier easing for `x`, returning `y`. */
const bezierEase = ([x1, y1, x2, y2]: number[], x: number) => {
  const curve = (a: number, b: number, t: number) =>
    3 * a * (1 - t) * (1 - t) * t + 3 * b * (1 - t) * t * t + t * t * t;
  let low = 0;
  let high = 1;
  let t = x;
  for (let step = 0; step < 24; step++) {
    const estimate = curve(x1, x2, t);
    if (Math.abs(estimate - x) < 1e-5) {
      break;
    }
    if (estimate < x) {
      low = t;
    } else {
      high = t;
    }
    t = (low + high) / 2;
  }
  return curve(y1, y2, t);
};

/**
 * The animated value at `timeMs`, or null while the animation has not begun
 * (the element then keeps the value it has in the document).
 */
export const sampleAnimation = (
  spec: AnimationSpec,
  timeMs: number,
): number | null => {
  const elapsed = timeMs - spec.begin;
  if (elapsed < 0) {
    return null;
  }
  const progress = (elapsed % spec.dur) / spec.dur;
  const { values, keyTimes } = spec;

  // last key at or before the progress; later of two keys sharing a time
  let index = 0;
  for (let i = 0; i < keyTimes.length; i++) {
    if (keyTimes[i] <= progress) {
      index = i;
    }
  }
  if (spec.calcMode === "discrete" || index >= values.length - 1) {
    return values[index];
  }
  const span = keyTimes[index + 1] - keyTimes[index];
  let local = span > 0 ? (progress - keyTimes[index]) / span : 0;
  if (spec.calcMode === "spline" && spec.keySplines[index]) {
    local = bezierEase(spec.keySplines[index], local);
  }
  return values[index] + (values[index + 1] - values[index]) * local;
};

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

/**
 * How long a clip has to be for every animation to end where it started, so
 * the clip repeats without a jump. When that is longer than `maxMs` the
 * longest single cycle is used instead and the loop is not seamless.
 */
export const getLoopDuration = (
  durations: number[],
  maxMs: number,
): { duration: number; seamless: boolean } => {
  const cycles = [...new Set(durations.map(Math.round))].filter((d) => d > 0);
  if (!cycles.length) {
    return { duration: 0, seamless: true };
  }
  let loop = 1;
  for (const cycle of cycles) {
    loop = (loop / gcd(loop, cycle)) * cycle;
    if (loop > maxMs) {
      return {
        duration: Math.min(Math.max(...cycles), maxMs),
        seamless: false,
      };
    }
  }
  return { duration: loop, seamless: true };
};
