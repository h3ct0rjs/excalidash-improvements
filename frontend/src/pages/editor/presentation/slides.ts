// Fork: presentations. Every frame of a drawing is a slide.
//
// The order of the slides is stored in each frame's `customData.slideOrder`,
// so it travels with the drawing (saves, live collaboration, backups, exports)
// and the backend needs to know nothing about it. Frames that have no order
// yet come after the ordered ones, in reading order: top to bottom, then left
// to right.

export type SlideElement = {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  isDeleted?: boolean;
  name?: string | null;
  frameId?: string | null;
  version?: number;
  customData?: Record<string, unknown> | null;
};

export type Slide = {
  id: string;
  title: string;
  frame: SlideElement;
};

const storedOrder = (frame: SlideElement) => {
  const order = frame.customData?.slideOrder;
  return typeof order === "number" && Number.isFinite(order) ? order : null;
};

/**
 * Height of a row of frames. Frames are put in rows by their top edge, so the
 * order stays a proper one (comparing tops pairwise with a tolerance is not).
 */
const ROW_HEIGHT = 40;
const row = (frame: SlideElement) => Math.round(frame.y / ROW_HEIGHT);

const compareFrames = (a: SlideElement, b: SlideElement) => {
  const orderA = storedOrder(a);
  const orderB = storedOrder(b);
  if (orderA !== null && orderB !== null && orderA !== orderB)
    return orderA - orderB;
  if ((orderA === null) !== (orderB === null)) return orderA === null ? 1 : -1;
  if (row(a) !== row(b)) return row(a) - row(b);
  if (a.x !== b.x) return a.x - b.x;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
};

export const slideTitle = (frame: SlideElement, index: number) =>
  frame.name?.trim() || `Slide ${index + 1}`;

/** The slides of a scene, in presentation order. */
export const getSlides = (elements: readonly SlideElement[]): Slide[] =>
  elements
    .filter((element) => element.type === "frame" && !element.isDeleted)
    .sort(compareFrames)
    .map((frame, index) => ({
      id: frame.id,
      title: slideTitle(frame, index),
      frame,
    }));

/** The frame and everything inside it: what one slide shows. */
export const slideElements = <T extends SlideElement>(
  elements: readonly T[],
  frameId: string,
): T[] =>
  elements.filter(
    (element) =>
      !element.isDeleted &&
      (element.id === frameId || element.frameId === frameId),
  );

/**
 * One entry per slide, in order: it changes when the slide's frame or anything
 * drawn on it changes, and is stable otherwise, so a thumbnail is only redrawn
 * when its own slide changed.
 */
export const slideRevisions = (
  elements: readonly SlideElement[],
  slides: readonly Slide[] = getSlides(elements),
) => {
  const versions = new Map<string, number>(
    slides.map((slide) => [slide.id, slide.frame.version ?? 0]),
  );
  for (const element of elements) {
    if (element.isDeleted || !element.frameId) continue;
    const sum = versions.get(element.frameId);
    if (sum !== undefined)
      versions.set(element.frameId, sum + (element.version ?? 0) + 1);
  }
  return slides.map(
    (slide) => `${slide.id}:${slide.title}:${versions.get(slide.id)}`,
  );
};

/** Changes when the list of slides, their order or any of them changes. */
export const slidesSignature = (elements: readonly SlideElement[]) =>
  slideRevisions(elements).join("|");

export const moveItem = <T>(items: readonly T[], from: number, to: number) => {
  const next = [...items];
  if (
    from === to ||
    from < 0 ||
    to < 0 ||
    from >= next.length ||
    to >= next.length
  )
    return next;
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
};

/**
 * The `slideOrder` each frame must get so the slides follow `orderedIds`.
 * Only frames whose stored value changes are returned.
 */
export const slideOrderChanges = (
  elements: readonly SlideElement[],
  orderedIds: readonly string[],
) => {
  const byId = new Map(
    elements
      .filter((element) => element.type === "frame" && !element.isDeleted)
      .map((frame) => [frame.id, frame]),
  );
  const changes = new Map<string, number>();
  orderedIds.forEach((id, index) => {
    const frame = byId.get(id);
    if (frame && storedOrder(frame) !== index) changes.set(id, index);
  });
  return changes;
};

export type PresentationAction =
  "next" | "previous" | "first" | "last" | "exit";

/**
 * What a key does while presenting; null leaves the key alone. With the focus
 * on a button, Enter and Space press that button instead.
 */
export const presentationKeyAction = (
  key: string,
  onButton = false,
): PresentationAction | null => {
  if (onButton && (key === " " || key === "Enter")) return null;
  switch (key) {
    case "ArrowRight":
    case "ArrowDown":
    case "PageDown":
    case " ":
    case "Enter":
      return "next";
    case "ArrowLeft":
    case "ArrowUp":
    case "PageUp":
    case "Backspace":
      return "previous";
    case "Home":
      return "first";
    case "End":
      return "last";
    case "Escape":
      return "exit";
    default:
      return null;
  }
};

export const applyPresentationAction = (
  action: Exclude<PresentationAction, "exit">,
  index: number,
  count: number,
) => {
  const last = Math.max(0, count - 1);
  switch (action) {
    case "next":
      return Math.min(last, index + 1);
    case "previous":
      return Math.max(0, index - 1);
    case "first":
      return 0;
    case "last":
      return last;
  }
};
