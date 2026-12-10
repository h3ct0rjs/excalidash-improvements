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
  const value = (drawing as { contentMatch?: unknown }).contentMatch;
  return typeof value === "string" && value.length > 0 ? value : undefined;
};

const normalize = (value: string) =>
  value.replace(/\s+/g, " ").trim().toLowerCase();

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

export type ContentMatchEntry = { id: string; name: string; snippet: string };

/** The drawings of a list that were found by their content, in list order. */
export const contentMatchEntries = (
  drawings: DrawingSummary[],
): ContentMatchEntry[] => {
  const entries: ContentMatchEntry[] = [];
  for (const drawing of drawings) {
    const snippet = contentMatchOf(drawing);
    if (snippet) entries.push({ id: drawing.id, name: drawing.name, snippet });
  }
  return entries;
};

export type SnippetPart = { text: string; match: boolean };

/** Splits a snippet so the searched term can be emphasised. */
export const splitSnippet = (snippet: string, term: string): SnippetPart[] => {
  const needle = term.trim().toLowerCase();
  if (!needle) return snippet ? [{ text: snippet, match: false }] : [];
  const parts: SnippetPart[] = [];
  const haystack = snippet.toLowerCase();
  // Lowercasing can change the length of a few characters; then the positions
  // would not line up, so the snippet is shown plain.
  if (haystack.length !== snippet.length) {
    return [{ text: snippet, match: false }];
  }
  let from = 0;
  for (;;) {
    const index = haystack.indexOf(needle, from);
    if (index < 0) break;
    if (index > from) {
      parts.push({ text: snippet.slice(from, index), match: false });
    }
    parts.push({
      text: snippet.slice(index, index + needle.length),
      match: true,
    });
    from = index + needle.length;
  }
  if (from < snippet.length) {
    parts.push({ text: snippet.slice(from), match: false });
  }
  return parts;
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
