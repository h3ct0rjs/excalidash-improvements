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
  /** Fork: read by the step-by-step reveal (`reveal.ts`). */
  groupIds?: readonly string[];
  containerId?: string | null;
  points?: readonly (readonly number[])[];
};

export type Slide = {
  id: string;
  title: string;
  /** Speaker notes; empty when the slide has none. */
  notes: string;
  frame: SlideElement;
};

// Fork: speaker notes live in the frame's `customData.slideNotes`, next to
// `slideOrder`, so they are saved and synced with the drawing too.
export const SLIDE_NOTES_MAX = 4000;

/** Notes as they are stored: Unix line ends, at most `SLIDE_NOTES_MAX`. */
export const normalizeSlideNotes = (text: string) =>
  text.replace(/\r\n?/g, "\n").slice(0, SLIDE_NOTES_MAX);

/** The notes of a frame; anything that is not text counts as none. */
export const slideNotes = (frame: SlideElement) => {
  const notes = frame.customData?.slideNotes;
  return typeof notes === "string" ? normalizeSlideNotes(notes) : "";
};

export const hasSlideNotes = (notes: string) => notes.trim() !== "";

/**
 * A frame's `customData` with these notes in it. The rest of the data is
 * kept; notes with nothing but white space remove the entry.
 */
export const withSlideNotes = (
  customData: Record<string, unknown> | null | undefined,
  notes: string,
): Record<string, unknown> => {
  const { slideNotes: _previous, ...rest } = customData ?? {};
  const next = normalizeSlideNotes(notes);
  return hasSlideNotes(next) ? { ...rest, slideNotes: next } : rest;
};

/**
 * Fork: what the notes field shows when the frame's notes change under it.
 * `dirty` says the user typed something the frame does not hold yet. A field
 * without such typing takes the new notes, focused or not; one with it keeps
 * its text, and is clean again once the frame holds that text.
 */
export const adoptStoredNotes = (
  field: { draft: string; dirty: boolean },
  stored: string,
) => {
  const written = hasSlideNotes(field.draft) ? field.draft : "";
  if (stored === written) return { draft: field.draft, dirty: false };
  return field.dirty ? field : { draft: stored, dirty: false };
};

/** Time since the presenter's timer started: `m:ss`, or `h:mm:ss`. */
export const formatElapsed = (milliseconds: number) => {
  const total = Math.max(0, Math.floor((milliseconds || 0) / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const two = (value: number) => String(value).padStart(2, "0");
  return hours > 0
    ? `${hours}:${two(minutes)}:${two(total % 60)}`
    : `${minutes}:${two(total % 60)}`;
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
/** The row a top edge falls in; shared with the order of reveal steps. */
export const readingRow = (y: number) => Math.round(y / ROW_HEIGHT);
const row = (frame: SlideElement) => readingRow(frame.y);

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
      notes: slideNotes(frame),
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

/**
 * Fork: the frames that hold a `slideOrder` another frame earlier in the deck
 * already has, which is what pasting a frame or adding a template leaves
 * behind. Returns the orders that renumber the deck 0..n-1 with the first
 * holder of each number where it was and the later ones (lower on the canvas,
 * then further right) at the end. Empty when no number is used twice.
 */
export const duplicateSlideOrderChanges = (
  elements: readonly SlideElement[],
) => {
  const seen = new Set<number>();
  const kept: string[] = [];
  const moved: string[] = [];
  for (const { id, frame } of getSlides(elements)) {
    const order = storedOrder(frame);
    if (order !== null && seen.has(order)) moved.push(id);
    else kept.push(id);
    if (order !== null) seen.add(order);
  }
  if (moved.length === 0) return new Map<string, number>();
  return slideOrderChanges(elements, [...kept, ...moved]);
};

// Fork: "Add slide" in the panel.
export const NEW_SLIDE_WIDTH = 1280;
export const NEW_SLIDE_HEIGHT = 720;
export const NEW_SLIDE_GAP = 80;

type Box = { x: number; y: number; width: number; height: number };
const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;

/**
 * Where a slide added from the panel goes: right of the last slide of the
 * deck, with its size (16:9 when the deck is empty, at `origin`). A frame
 * that is already there pushes it further right, so frames never overlap.
 */
export const nextSlidePlacement = (
  elements: readonly SlideElement[],
  origin: { x: number; y: number } = { x: 0, y: 0 },
): Box => {
  const frames = getSlides(elements).map((slide) => slide.frame);
  const last = frames[frames.length - 1];
  const size = (value: number | undefined, fallback: number) =>
    value !== undefined && Number.isFinite(value) && value > 0
      ? value
      : fallback;
  const box = {
    x: last ? last.x + size(last.width, 0) + NEW_SLIDE_GAP : origin.x,
    y: last ? last.y : origin.y,
    width: size(last?.width, NEW_SLIDE_WIDTH),
    height: size(last?.height, NEW_SLIDE_HEIGHT),
  };
  for (let pass = 0; pass <= frames.length; pass += 1) {
    const blocking = frames.filter((frame) => overlaps(box, frame));
    if (blocking.length === 0) break;
    box.x =
      Math.max(...blocking.map((frame) => frame.x + frame.width)) +
      NEW_SLIDE_GAP;
  }
  return box;
};

export type PresentationLink = {
  /** Index of the slide to start at; present mode clamps it to the deck. */
  startIndex: number;
  /** Seconds each slide stays before the next one, or null. */
  autoAdvance: number | null;
};

const PRESENTATION_PARAMS = ["present", "slide", "auto"];
const wholeNumber = (value: string | null) =>
  value !== null && /^\d{1,6}$/.test(value) ? Number(value) : null;

/**
 * Fork: reads `?present=1&slide=N&auto=SECONDS` from a URL's query string.
 * Null unless the link asks for present mode. `slide` counts from 1; `auto`
 * is a whole number of seconds from 2 to 120, and anything else is ignored.
 */
export const parsePresentationLink = (
  search: string,
): PresentationLink | null => {
  const params = new URLSearchParams(search);
  if (params.get("present") !== "1") return null;
  const slide = wholeNumber(params.get("slide"));
  const auto = wholeNumber(params.get("auto"));
  return {
    startIndex: slide !== null && slide >= 1 ? slide - 1 : 0,
    autoAdvance: auto !== null && auto >= 2 && auto <= 120 ? auto : null,
  };
};

/** The page's URL as a link that opens it in present mode. */
export const presentationLink = (href: string) => {
  const url = new URL(href);
  for (const name of PRESENTATION_PARAMS) url.searchParams.delete(name);
  url.searchParams.set("present", "1");
  return url.toString();
};

/** The page's URL without what `parsePresentationLink` reads. */
export const withoutPresentationParams = (href: string) => {
  const url = new URL(href);
  for (const name of PRESENTATION_PARAMS) url.searchParams.delete(name);
  return url.toString();
};

export type SlideMove = "next" | "previous" | "first" | "last";
export type PresentationAction =
  SlideMove | "exit" | "laser" | "presenter" | "fullscreen";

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
    case "l":
    case "L":
      return "laser";
    case "p":
    case "P":
      return "presenter";
    case "f":
    case "F":
      return "fullscreen";
    default:
      return null;
  }
};

/**
 * Fork: what a key does in the presenter window. It moves the presentation
 * in the main window or ends it; P closes the presenter window, and the keys
 * that only make sense on the audience's screen do nothing.
 */
export const presenterKeyAction = (
  key: string,
  onButton = false,
): SlideMove | "exit" | "presenter" | null => {
  const action = presentationKeyAction(key, onButton);
  return action === "laser" || action === "fullscreen" ? null : action;
};

export const applyPresentationAction = (
  action: SlideMove,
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
