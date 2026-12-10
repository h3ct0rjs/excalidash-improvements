// Fork: "Search inside drawings". The cards show names only, so the text
// that matched inside each drawing is listed above the grid.
import React, { memo } from "react";
import { TextSearch } from "lucide-react";
import { splitSnippet, type ContentMatchEntry } from "./searchContent";

type ContentMatchesProps = {
  entries: ContentMatchEntry[];
  term: string;
  /** The server searched its newest candidates only; older ones may be missing. */
  truncated: boolean;
  onOpen: (entry: ContentMatchEntry) => void;
};

export const ContentMatches = memo(function ContentMatches({
  entries,
  term,
  truncated,
  onOpen,
}: ContentMatchesProps) {
  if (entries.length === 0 && !truncated) return null;
  return (
    <section
      aria-label="Matches inside drawings"
      data-testid="content-matches"
      className="mb-4 rounded-xl border-2 border-slate-200 bg-white/70 p-2 dark:border-neutral-700 dark:bg-neutral-900/60"
    >
      <h2 className="flex items-center gap-1.5 px-1.5 py-1 text-xs font-bold text-slate-500 dark:text-neutral-400">
        <TextSearch size={14} strokeWidth={2.5} />
        Found inside drawings
        {entries.length > 0 && (
          <span className="tabular-nums">({entries.length})</span>
        )}
      </h2>
      {entries.length > 0 && (
        <ul className="custom-scrollbar max-h-44 overflow-y-auto">
          {entries.map((entry) => (
            <li key={entry.id}>
              <button
                type="button"
                onClick={() => onOpen(entry)}
                data-testid={`content-match-${entry.id}`}
                className="flex w-full min-w-0 items-baseline gap-2 rounded-lg px-1.5 py-1 text-left text-sm hover:bg-indigo-50 dark:hover:bg-neutral-800"
              >
                <span className="max-w-[40%] shrink-0 truncate font-bold text-slate-800 dark:text-neutral-100">
                  {entry.name}
                </span>
                <span className="min-w-0 flex-1 truncate text-slate-500 dark:text-neutral-400">
                  {splitSnippet(entry.snippet, term).map((part, index) =>
                    part.match ? (
                      <mark
                        key={index}
                        className="rounded bg-amber-200 px-0.5 text-slate-900 dark:bg-amber-400/40 dark:text-white"
                      >
                        {part.text}
                      </mark>
                    ) : (
                      <React.Fragment key={index}>{part.text}</React.Fragment>
                    ),
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {truncated && (
        <p
          data-testid="content-matches-truncated"
          className="px-1.5 py-1 text-xs text-amber-700 dark:text-amber-300"
        >
          Too many drawings contain this text to check them all: only the most
          recently updated ones were searched. Type a longer term to narrow it
          down.
        </p>
      )}
    </section>
  );
});
