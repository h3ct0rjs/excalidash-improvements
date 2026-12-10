// Fork: search inside drawings. The dashboard search matches drawing names;
// with `searchContent=1` it also matches the text written in a drawing (text
// elements) and the names of its frames.
//
// There is no search index: `Drawing.elements` is one JSON string. The list
// routes first ask the database for drawings whose JSON contains the term (a
// coarse filter that also hits JSON keys, ids and colours), then the candidates
// are parsed here and only real text and frame names count as a match.
//
// What keeps one search cheap for everybody else:
// - a request parses at most CONTENT_SEARCH_MAX_CANDIDATES documents and at
//   most CONTENT_SEARCH_MAX_BYTES of JSON, and says so when it stopped early;
// - the scan gives the event loop back between documents;
// - requests that run a scan have their own rate limit
//   (contentSearchRateLimit.ts).
// The coarse filter cannot tell a text value from the rest of the JSON, so a
// term that is part of every document ("id", "type", "10") still makes every
// drawing in scope a candidate: the caps above are what bounds that case.

export const CONTENT_SEARCH_MIN_TERM = 2;
export const CONTENT_SEARCH_MAX_TERM = 100;
/** Candidates parsed per request, newest first. */
export const CONTENT_SEARCH_MAX_CANDIDATES = 300;
/** Bytes of `elements` JSON parsed per request. */
export const CONTENT_SEARCH_MAX_BYTES = 4 * 1024 * 1024;
export const CONTENT_SNIPPET_MAX = 120;
/** Candidates whose `elements` are held in memory at the same time. */
const SCAN_BATCH = 20;
/** The scan yields to the event loop after this much JSON or this many documents. */
const YIELD_EVERY_BYTES = 256 * 1024;
const YIELD_EVERY_DOCUMENTS = 10;

// What a LIKE pattern cannot hold as plain text (`%`, `_`, and `\`, which is
// the default escape character on PostgreSQL).
const LIKE_SPECIAL = /[%_\\]/g;

/**
 * The characters of the term that can be searched for: without LIKE wildcards
 * and with runs of whitespace as one space.
 */
const usableTerm = (term: string): string =>
  term.replace(LIKE_SPECIAL, "").replace(/\s+/g, " ").trim();

/**
 * The term to search inside drawings, or null when the request did not ask
 * for it or the term is outside the accepted length (the list then behaves
 * exactly as without the parameter). A term such as `__` or `%` that has
 * fewer than two searchable characters is refused too: it would make every
 * drawing a candidate.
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
  if (usableTerm(searchTerm).length < CONTENT_SEARCH_MIN_TERM) return null;
  return searchTerm;
};

/**
 * What to look for in the stored JSON to find candidates: the longest piece
 * of the term (at least two characters) that is certain to be stored exactly
 * as typed. The term is cut at:
 * - `%`, `_` and `\`: the ORM's `contains` does not escape LIKE wildcards and
 *   the databases disagree on the default escape character;
 * - quotes and control characters, which are stored JSON-escaped;
 * - whitespace: the text of a drawing may break the line where the term has a
 *   space, and the verification treats both the same;
 * - anything that is not ASCII: SQLite's LIKE ignores case for ASCII letters
 *   only, so "É" would not find "é", and a letter can be stored composed or
 *   decomposed. The verification compares Unicode-aware, so the filter must
 *   not be stricter than it.
 * Empty when the term has no such piece (for example "ñú" or "a b"): every
 * drawing in scope is then a candidate and only the caps limit the scan.
 *
 * On PostgreSQL `contains` is case-sensitive, as it is for drawing names.
 */
export const contentPrefilterFragment = (term: string): string => {
  let longest = "";
  for (const piece of term.split(/[^\x21-\x7e]+|[%_\\"]+/)) {
    if (piece.length > longest.length) longest = piece;
  }
  return longest.length >= CONTENT_SEARCH_MIN_TERM ? longest : "";
};

const collapseWhitespace = (value: string) => value.replace(/\s+/g, " ").trim();

/**
 * How text is compared: composed form, runs of whitespace (line breaks
 * included) as one space, and case folded for every script, not just ASCII.
 */
export const normalizeSearchText = (value: string): string =>
  collapseWhitespace(value.normalize("NFC")).toLowerCase();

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
 * contains `term`, or null. Case is ignored (Unicode-aware) and runs of
 * whitespace count as one space, so a term matches text that is split over
 * lines. JSON keys, ids and every other field are never looked at.
 */
export const findContentMatch = (
  elementsJson: string | null | undefined,
  term: string,
): string | null => {
  const needle = normalizeSearchText(term);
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
      const text = collapseWhitespace(value.normalize("NFC"));
      // Lowercasing changes the length of a few characters ("İ"); the index
      // is only used to centre the snippet, so being off by one is harmless.
      const index = text.toLowerCase().indexOf(needle);
      if (index >= 0) return buildContentSnippet(text, index, needle.length);
    }
  }
  return null;
};

export type ContentSearchResult = {
  /** Drawing id to snippet, for the candidates that really match. */
  matches: Map<string, string>;
  /**
   * True when not every candidate was parsed: there were more than the
   * document cap, or the byte cap was reached first.
   */
  truncated: boolean;
};

const yieldToEventLoop = () =>
  new Promise<void>((resolve) => setImmediate(resolve));

/**
 * Parses the candidates and keeps those that match.
 *
 * `listCandidateIds(take)` must return ids from the same access scope as the
 * listing, newest first; `loadElements` is only ever called with those ids.
 *
 * Parsing is synchronous, so the scan stops at `maxBytes` of JSON and lets
 * other requests run between documents. A single document larger than the
 * whole byte budget is never parsed.
 */
export const scanContentMatches = async (options: {
  term: string;
  listCandidateIds: (take: number) => Promise<string[]>;
  loadElements: (
    ids: string[],
  ) => Promise<{ id: string; elements: string | null }[]>;
  maxCandidates?: number;
  maxBytes?: number;
}): Promise<ContentSearchResult> => {
  const max = options.maxCandidates ?? CONTENT_SEARCH_MAX_CANDIDATES;
  const maxBytes = options.maxBytes ?? CONTENT_SEARCH_MAX_BYTES;
  const ids = await options.listCandidateIds(max + 1);
  let truncated = ids.length > max;
  const candidates = truncated ? ids.slice(0, max) : ids;
  const matches = new Map<string, string>();
  let scannedBytes = 0;
  let bytesSinceYield = 0;
  let documentsSinceYield = 0;
  scan: for (let i = 0; i < candidates.length; i += SCAN_BATCH) {
    const batch = candidates.slice(i, i + SCAN_BATCH);
    const rows = await options.loadElements(batch);
    // Newest first, as listed: what is left out by a cap is the oldest.
    const byId = new Map(rows.map((row) => [row.id, row]));
    for (const id of batch) {
      const row = byId.get(id);
      if (!row || !row.elements) continue;
      const bytes = Buffer.byteLength(row.elements);
      if (bytes > maxBytes) {
        // Could never fit: skip it instead of ending the search here.
        truncated = true;
        continue;
      }
      if (scannedBytes + bytes > maxBytes) {
        truncated = true;
        break scan;
      }
      scannedBytes += bytes;
      const snippet = findContentMatch(row.elements, options.term);
      if (snippet !== null) matches.set(row.id, snippet);
      bytesSinceYield += bytes;
      documentsSinceYield += 1;
      if (
        bytesSinceYield >= YIELD_EVERY_BYTES ||
        documentsSinceYield >= YIELD_EVERY_DOCUMENTS
      ) {
        bytesSinceYield = 0;
        documentsSinceYield = 0;
        await yieldToEventLoop();
      }
    }
  }
  return { matches, truncated };
};
