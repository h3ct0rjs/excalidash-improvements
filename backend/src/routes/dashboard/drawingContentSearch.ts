// Fork: search inside drawings. The dashboard search matches drawing names;
// with `searchContent=1` it also matches the text written in a drawing (text
// elements) and the names of its frames.
//
// There is no search index: `Drawing.elements` is one JSON string. The list
// routes first ask the database for drawings whose JSON contains the term (a
// coarse filter that also hits JSON keys, ids and colours), then the candidates
// are parsed here and only real text and frame names count as a match.

export const CONTENT_SEARCH_MIN_TERM = 2;
export const CONTENT_SEARCH_MAX_TERM = 100;
/** Candidates parsed per request, newest first. */
export const CONTENT_SEARCH_MAX_CANDIDATES = 300;
export const CONTENT_SNIPPET_MAX = 120;
/** Candidates whose `elements` are held in memory at the same time. */
const SCAN_BATCH = 20;

/**
 * The term to search inside drawings, or null when the request did not ask
 * for it or the term is outside the accepted length (the list then behaves
 * exactly as without the parameter).
 */
export const resolveContentSearchTerm = (
  searchContent: unknown,
  searchTerm: string | undefined,
): string | null => {
  if (searchContent !== "1" && searchContent !== "true") return null;
  if (!searchTerm) return null;
  if (
    searchTerm.length < CONTENT_SEARCH_MIN_TERM ||
    searchTerm.length > CONTENT_SEARCH_MAX_TERM
  ) {
    return null;
  }
  return searchTerm;
};

/**
 * What to look for in the stored JSON to find candidates. The ORM's `contains`
 * does not escape LIKE wildcards and the databases disagree on the default
 * escape character, so the longest piece of the term without `%`, `_` or `\`
 * is used. Empty when the term has no such piece: every drawing in scope is
 * then a candidate.
 */
export const contentPrefilterFragment = (term: string): string => {
  // Text is stored JSON-encoded: a quote in the term is `\"` in the column.
  const encoded = JSON.stringify(term).slice(1, -1);
  let longest = "";
  for (const piece of encoded.split(/[%_\\]+/)) {
    if (piece.length > longest.length) longest = piece;
  }
  return longest;
};

const collapseWhitespace = (value: string) => value.replace(/\s+/g, " ").trim();

/** At most CONTENT_SNIPPET_MAX characters of `text` around the match. */
export const buildContentSnippet = (
  text: string,
  matchIndex: number,
  matchLength: number,
): string => {
  if (text.length <= CONTENT_SNIPPET_MAX) return text;
  // One character is kept for each ellipsis.
  const room = CONTENT_SNIPPET_MAX - 2;
  const before = Math.max(0, Math.floor((room - matchLength) / 2));
  let start = Math.max(0, matchIndex - before);
  if (start + room > text.length) start = Math.max(0, text.length - room);
  const end = Math.min(text.length, start + room);
  return (
    (start > 0 ? "…" : "") +
    text.slice(start, end).trim() +
    (end < text.length ? "…" : "")
  );
};

const searchableStrings = (element: unknown): unknown[] => {
  if (typeof element !== "object" || element === null) return [];
  const { type, isDeleted, text, originalText, name } = element as Record<
    string,
    unknown
  >;
  if (isDeleted === true) return [];
  if (type === "text") return [text, originalText];
  if (type === "frame" || type === "magicframe") return [name];
  return [];
};

/**
 * The snippet for the first text element or frame name of `elementsJson` that
 * contains `term` (case-insensitive, runs of whitespace count as one space),
 * or null. JSON keys, ids and every other field are never looked at.
 */
export const findContentMatch = (
  elementsJson: string | null | undefined,
  term: string,
): string | null => {
  const needle = collapseWhitespace(term).toLowerCase();
  if (!needle || !elementsJson) return null;
  let elements: unknown;
  try {
    elements = JSON.parse(elementsJson);
  } catch {
    return null;
  }
  if (!Array.isArray(elements)) return null;
  for (const element of elements) {
    for (const value of searchableStrings(element)) {
      if (typeof value !== "string" || value.length === 0) continue;
      const text = collapseWhitespace(value);
      const index = text.toLowerCase().indexOf(needle);
      if (index >= 0) return buildContentSnippet(text, index, needle.length);
    }
  }
  return null;
};

export type ContentSearchResult = {
  /** Drawing id to snippet, for the candidates that really match. */
  matches: Map<string, string>;
  /** True when there were more candidates than were parsed. */
  truncated: boolean;
};

/**
 * Parses the candidates and keeps those that match.
 *
 * `listCandidateIds(take)` must return ids from the same access scope as the
 * listing, newest first; `loadElements` is only ever called with those ids.
 */
export const scanContentMatches = async (options: {
  term: string;
  listCandidateIds: (take: number) => Promise<string[]>;
  loadElements: (
    ids: string[],
  ) => Promise<{ id: string; elements: string | null }[]>;
  maxCandidates?: number;
}): Promise<ContentSearchResult> => {
  const max = options.maxCandidates ?? CONTENT_SEARCH_MAX_CANDIDATES;
  const ids = await options.listCandidateIds(max + 1);
  const truncated = ids.length > max;
  const candidates = truncated ? ids.slice(0, max) : ids;
  const matches = new Map<string, string>();
  for (let i = 0; i < candidates.length; i += SCAN_BATCH) {
    const rows = await options.loadElements(
      candidates.slice(i, i + SCAN_BATCH),
    );
    for (const row of rows) {
      const snippet = findContentMatch(row.elements, options.term);
      if (snippet !== null) matches.set(row.id, snippet);
    }
  }
  return { matches, truncated };
};
