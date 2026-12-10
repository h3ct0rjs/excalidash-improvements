// Fork: the geometry of the canvas minimap. Pure functions only: scene
// coordinates are Excalidraw's, minimap coordinates are CSS pixels from the
// top-left corner of the minimap.

export type Point = { x: number; y: number };
export type Box = { x: number; y: number; width: number; height: number };
export type Size = { width: number; height: number };

/** The parts of an element the minimap reads. */
export type MinimapElement = {
  x: number;
  y: number;
  width: number;
  height: number;
  type?: string;
  isDeleted?: boolean;
  points?: readonly (readonly [number, number])[];
};

/** The parts of Excalidraw's appState that say where the viewport is. */
export type ViewportState = {
  scrollX: number;
  scrollY: number;
  zoom: { value: number };
  width: number;
  height: number;
};

/** How a scene is fitted into the minimap. */
export type Layout = { scale: number; offsetX: number; offsetY: number };

const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

/**
 * The bounding box of an element, without its rotation. A negative width or
 * height (a shape dragged up or to the left) is turned around. Lines and
 * arrows are measured from their points, which may lie on either side of
 * the element's origin. Null when the element has no usable numbers.
 */
export const elementBox = (element: MinimapElement): Box | null => {
  if (!isNumber(element.x) || !isNumber(element.y)) return null;
  const points = element.points?.filter(
    (point) => isNumber(point?.[0]) && isNumber(point?.[1]),
  );
  if (points && points.length > 0) {
    // A loop, not Math.min(...xs): a long freehand stroke has more points
    // than a call can take as arguments.
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (const [px, py] of points) {
      if (px < left) left = px;
      if (px > right) right = px;
      if (py < top) top = py;
      if (py > bottom) bottom = py;
    }
    return {
      x: element.x + left,
      y: element.y + top,
      width: right - left,
      height: bottom - top,
    };
  }
  if (!isNumber(element.width) || !isNumber(element.height)) return null;
  return {
    x: Math.min(element.x, element.x + element.width),
    y: Math.min(element.y, element.y + element.height),
    width: Math.abs(element.width),
    height: Math.abs(element.height),
  };
};

/** The smallest box around all of them, or null when there are none. */
export const unionBoxes = (boxes: readonly Box[]): Box | null => {
  if (boxes.length === 0) return null;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const box of boxes) {
    left = Math.min(left, box.x);
    top = Math.min(top, box.y);
    right = Math.max(right, box.x + box.width);
    bottom = Math.max(bottom, box.y + box.height);
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
};

/** The part of the scene on screen, in scene coordinates. */
export const viewportBox = (state: ViewportState): Box => {
  const zoom =
    isNumber(state.zoom?.value) && state.zoom.value > 0 ? state.zoom.value : 1;
  return {
    // Subtracting, not negating, so that no scroll gives 0 and not -0.
    x: 0 - state.scrollX,
    y: 0 - state.scrollY,
    width: state.width / zoom,
    height: state.height / zoom,
  };
};

/**
 * Fits `bounds` into a minimap of `size`, keeping its proportions, centred,
 * with `padding` pixels free on every side.
 */
export const fitLayout = (bounds: Box, size: Size, padding = 0): Layout => {
  const innerWidth = Math.max(1, size.width - padding * 2);
  const innerHeight = Math.max(1, size.height - padding * 2);
  // A single point, or a perfectly flat scene, still needs a scale.
  const width = Math.max(bounds.width, 1);
  const height = Math.max(bounds.height, 1);
  const scale = Math.min(innerWidth / width, innerHeight / height);
  return {
    scale,
    offsetX:
      padding + (innerWidth - bounds.width * scale) / 2 - bounds.x * scale,
    offsetY:
      padding + (innerHeight - bounds.height * scale) / 2 - bounds.y * scale,
  };
};

export const sceneToMinimap = (layout: Layout, point: Point): Point => ({
  x: point.x * layout.scale + layout.offsetX,
  y: point.y * layout.scale + layout.offsetY,
});

export const minimapToScene = (layout: Layout, point: Point): Point => ({
  x: (point.x - layout.offsetX) / layout.scale,
  y: (point.y - layout.offsetY) / layout.scale,
});

export const boxToMinimap = (layout: Layout, box: Box): Box => ({
  ...sceneToMinimap(layout, box),
  width: box.width * layout.scale,
  height: box.height * layout.scale,
});

/** The scroll that puts `centre` (a scene point) in the middle of the screen. */
export const scrollToCentre = (
  state: ViewportState,
  centre: Point,
): { scrollX: number; scrollY: number } => {
  const view = viewportBox(state);
  return {
    scrollX: view.width / 2 - centre.x,
    scrollY: view.height / 2 - centre.y,
  };
};

export type MinimapScene = {
  /** One box per element that is not deleted, in drawing order. */
  boxes: { box: Box; frame: boolean }[];
  viewport: Box;
  /** The elements and the viewport together: what the minimap must show. */
  bounds: Box;
  /** True when the drawing has no elements. */
  empty: boolean;
};

const FRAME_TYPES = new Set(["frame", "magicframe"]);

/** Everything the minimap draws, from the scene as Excalidraw gives it. */
export const describeScene = (
  elements: readonly MinimapElement[],
  state: ViewportState,
): MinimapScene => {
  const boxes: MinimapScene["boxes"] = [];
  for (const element of elements) {
    if (element.isDeleted) continue;
    const box = elementBox(element);
    if (box) boxes.push({ box, frame: FRAME_TYPES.has(element.type ?? "") });
  }
  const viewport = viewportBox(state);
  return {
    boxes,
    viewport,
    bounds: unionBoxes([...boxes.map((entry) => entry.box), viewport])!,
    empty: boxes.length === 0,
  };
};
