import { useCallback, useState } from "react";

// Fork: whether the editor's minimap is shown. Off until someone turns it
// on; the choice stays in this browser.

export const MINIMAP_STORAGE_KEY = "excalidash-editor-minimap";

export const readMinimapShown = (): boolean => {
  try {
    return localStorage.getItem(MINIMAP_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
};

export const writeMinimapShown = (shown: boolean): void => {
  try {
    localStorage.setItem(MINIMAP_STORAGE_KEY, shown ? "1" : "0");
  } catch {
    // Without storage the choice lasts until the page is closed.
  }
};

export const useMinimapToggle = (): [boolean, () => void] => {
  const [shown, setShown] = useState(readMinimapShown);
  const toggle = useCallback(() => {
    setShown((previous) => {
      writeMinimapShown(!previous);
      return !previous;
    });
  }, []);
  return [shown, toggle];
};
