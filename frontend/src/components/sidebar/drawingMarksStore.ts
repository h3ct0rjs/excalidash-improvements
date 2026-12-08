import { useEffect, useSyncExternalStore } from "react";
import * as api from "../../api";
import type { DrawingMark, DrawingMarks } from "../../types";
import { subscribeDrawingMutations } from "../../pages/dashboard/useDashboardData";

// Stars and recently opened drawings, shared by the sidebar, the dashboard
// cards and the editor so a change in one shows in the others.

export type DrawingMarksState = DrawingMarks & {
  /** False against a backend without the fork's marks routes. */
  supported: boolean;
  favoriteIds: ReadonlySet<string>;
};

const EMPTY: DrawingMarksState = {
  favorites: [],
  recents: [],
  supported: true,
  favoriteIds: new Set(),
};

let state = EMPTY;
let owner: string | null = null;
let latestLoad = 0;
const listeners = new Set<() => void>();

const setState = (next: Omit<DrawingMarksState, "favoriteIds">) => {
  state = {
    ...next,
    favoriteIds: new Set(next.favorites.map((drawing) => drawing.id)),
  };
  for (const listener of [...listeners]) listener();
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const loadDrawingMarks = async (): Promise<void> => {
  if (!state.supported) return;
  const load = ++latestLoad;
  try {
    const marks = await api.getDrawingMarks();
    if (load !== latestLoad) return;
    setState({
      favorites: Array.isArray(marks.favorites) ? marks.favorites : [],
      recents: Array.isArray(marks.recents) ? marks.recents : [],
      supported: true,
    });
  } catch (error) {
    if (load !== latestLoad) return;
    if (api.isAxiosError(error) && error.response?.status === 404) {
      setState({ favorites: [], recents: [], supported: false });
    }
  }
};

/** Stars or unstars a drawing, showing the change before the server answers. */
export const setDrawingFavorite = async (
  drawing: Pick<DrawingMark, "id" | "name"> & Partial<DrawingMark>,
  favorite: boolean,
): Promise<void> => {
  latestLoad++;
  const others = state.favorites.filter((entry) => entry.id !== drawing.id);
  setState({
    ...state,
    favorites: favorite
      ? [
          {
            collectionId: null,
            isOwner: true,
            updatedAt: Date.now(),
            lastOpenedAt: null,
            ...drawing,
            favoritedAt: Date.now(),
          },
          ...others,
        ]
      : others,
  });
  try {
    await api.setDrawingFavorite(drawing.id, favorite);
  } catch (error) {
    console.error("Failed to update favorite:", error);
  }
  // Also undoes the optimistic change when the request failed.
  await loadDrawingMarks();
};

/** Records that the user opened a drawing; failures only cost the entry. */
export const noteDrawingOpened = (id: string): void => {
  if (!state.supported) return;
  api
    .markDrawingOpened(id)
    // Nothing shows the list in the editor; reload only if something does.
    .then(() => (listeners.size > 0 ? loadDrawingMarks() : undefined))
    .catch(() => {});
};

/**
 * The current user's marks. `userKey` identifies the session: when it changes
 * the previous user's marks are dropped before the new ones load.
 */
export const useDrawingMarks = (userKey: string | null): DrawingMarksState => {
  const current = useSyncExternalStore(subscribe, () => state);
  useEffect(() => {
    if (owner !== userKey) {
      owner = userKey;
      latestLoad++;
      state = EMPTY;
      for (const listener of [...listeners]) listener();
    }
    void loadDrawingMarks();
    // Renames, moves to the trash and deletes change what the lists show.
    return subscribeDrawingMutations(() => void loadDrawingMarks());
  }, [userKey]);
  return current;
};

/**
 * Whether one drawing is starred, or null when the backend has no favorites.
 * Cheap enough for every card: a card re-renders only when its own star flips.
 */
export const useIsFavorite = (id: string): boolean | null =>
  useSyncExternalStore(subscribe, () =>
    state.supported ? state.favoriteIds.has(id) : null,
  );
