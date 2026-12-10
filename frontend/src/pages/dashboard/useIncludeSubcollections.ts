// Fork: whether a collection's list also shows the drawings of its
// subcollections. Kept in this browser: the server's preferences accept a
// fixed set of keys only.
import { useCallback, useState } from "react";

export const INCLUDE_SUBCOLLECTIONS_KEY =
  "excalidash-dashboard-include-subcollections";

const readStored = (): boolean => {
  try {
    return window.localStorage.getItem(INCLUDE_SUBCOLLECTIONS_KEY) === "true";
  } catch {
    return false;
  }
};

export const useIncludeSubcollections = () => {
  const [include, setInclude] = useState(readStored);
  const change = useCallback((next: boolean) => {
    setInclude(next);
    try {
      window.localStorage.setItem(INCLUDE_SUBCOLLECTIONS_KEY, String(next));
    } catch {
      // Private mode or a full store: the choice lasts until the page reloads.
    }
  }, []);
  return [include, change] as const;
};
