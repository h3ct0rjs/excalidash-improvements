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
