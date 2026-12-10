// Fork: "Search inside drawings". The dashboard search matches drawing names;
// with this on, the server also looks at the text written in each drawing and
// at its frame names, and returns a snippet for the drawings found that way.
import { useCallback, useState } from "react";
import type { DrawingSummary } from "../../types";

export const SEARCH_CONTENT_KEY = "excalidash-dashboard-search-content";
/** The server ignores the option outside these lengths. */
export const SEARCH_CONTENT_MIN_TERM = 2;
export const SEARCH_CONTENT_MAX_TERM = 100;

/** True when a search for `term` should also look inside drawings. */
export const shouldSearchContent = (
  enabled: boolean,
  term: string,
): boolean => {
  const length = term.trim().length;
  return (
    enabled &&
    length >= SEARCH_CONTENT_MIN_TERM &&
    length <= SEARCH_CONTENT_MAX_TERM
  );
};

/** The snippet the server sent for a drawing found by its content. */
export const contentMatchOf = (drawing: DrawingSummary): string | undefined => {
  const value: unknown = drawing.contentMatch;
  return typeof value === "string" && value.length > 0 ? value : undefined;
};

// The same comparison the server makes: composed form, one space for any run
// of whitespace, case ignored.
const normalize = (value: string) =>
  value.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();

/**
 * Whether a drawing found by its content still fits a term the user has kept
 * typing: only the snippet is known here, so the drawing stays while the
 * snippet contains the term and comes back with the server's answer otherwise.
 */
export const contentMatchIncludes = (
  drawing: DrawingSummary,
  term: string,
): boolean => {
  const snippet = contentMatchOf(drawing);
  const needle = normalize(term);
  return (
    snippet !== undefined && !!needle && normalize(snippet).includes(needle)
  );
};

/** `code` of the server's 429 when its limit on content searches is hit. */
export const CONTENT_SEARCH_RATE_LIMITED_CODE = "CONTENT_SEARCH_RATE_LIMITED";

/**
 * True for the server's "too many searches inside drawings" answer. The
 * general rate limit also answers 429, without this code, and stays an error.
 */
export const isContentSearchRateLimited = (error: unknown): boolean => {
  const response = (
    error as { response?: { status?: unknown; data?: unknown } } | null
  )?.response;
  if (!response || response.status !== 429) return false;
  const data = response.data;
  return (
    typeof data === "object" &&
    data !== null &&
    (data as { code?: unknown }).code === CONTENT_SEARCH_RATE_LIMITED_CODE
  );
};

/**
 * Runs a list request that may search inside drawings. When the server has
 * paused content searches for this user, the same request is made again by
 * name only and `onPaused` is called, so the user still gets the name matches.
 */
export const withContentSearchFallback = async <T>(
  searchContent: boolean,
  request: (searchContent: boolean) => Promise<T>,
  onPaused: () => void,
): Promise<T> => {
  if (!searchContent) return request(false);
  try {
    return await request(true);
  } catch (error) {
    if (!isContentSearchRateLimited(error)) throw error;
    onPaused();
    return request(false);
  }
};

export const readStoredSearchContent = (
  storage: Pick<Storage, "getItem"> | undefined,
): boolean => {
  try {
    return storage?.getItem(SEARCH_CONTENT_KEY) === "true";
  } catch {
    return false;
  }
};

/** The toggle next to the search box, remembered in this browser. */
export const useSearchContent = () => {
  const [enabled, setEnabled] = useState(() =>
    readStoredSearchContent(
      typeof window === "undefined" ? undefined : window.localStorage,
    ),
  );
  const change = useCallback((next: boolean) => {
    setEnabled(next);
    try {
      window.localStorage.setItem(SEARCH_CONTENT_KEY, String(next));
    } catch {
      // Private mode or a full store: the choice lasts until the page reloads.
    }
  }, []);
  return [enabled, change] as const;
};
