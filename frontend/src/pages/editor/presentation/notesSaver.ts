import type { PresentationScene } from "./renderSlide";

// Fork: how the Slides panel reaches the code that writes speaker notes.
// The panel is handed `getScene` by the editor page; `usePresentation`, which
// made that function, files the writer for the same editor under it. This
// keeps the notes working without another prop through the editor page.

/**
 * Writes the notes of a slide to its frame. While the user types, `commit`
 * is false and the change waits; the write with `commit` true makes one undo
 * step of everything since the last one.
 */
export type SaveSlideNotes = (
  slideId: string,
  notes: string,
  commit: boolean,
) => void;

type GetScene = () => PresentationScene | null;

const savers = new WeakMap<GetScene, SaveSlideNotes>();

export const registerNotesSaver = (
  getScene: GetScene,
  save: SaveSlideNotes,
) => {
  savers.set(getScene, save);
  return () => {
    if (savers.get(getScene) === save) savers.delete(getScene);
  };
};

export const notesSaverFor = (getScene: GetScene) =>
  savers.get(getScene) ?? null;

// Fork: the other things the panel does to the drawing reach the hook the
// same way: turning a slide's step-by-step reveal on or off, and adding a
// slide.
export type SlidePanelActions = {
  setReveal: (slideId: string, on: boolean) => void;
  addSlide: () => void;
};

const panelActions = new WeakMap<GetScene, SlidePanelActions>();

export const registerPanelActions = (
  getScene: GetScene,
  actions: SlidePanelActions,
) => {
  panelActions.set(getScene, actions);
  return () => {
    if (panelActions.get(getScene) === actions) panelActions.delete(getScene);
  };
};

export const panelActionsFor = (getScene: GetScene) =>
  panelActions.get(getScene) ?? null;

// Fork: notes typed a moment ago wait for a short timer before they are
// written. Whoever is about to read the drawing (Present, the print view)
// asks the open notes fields to write now.
const flushers = new Set<() => void>();

export const registerNotesFlusher = (flush: () => void) => {
  flushers.add(flush);
  return () => {
    flushers.delete(flush);
  };
};

export const flushPendingNotes = () => {
  for (const flush of [...flushers]) flush();
};
