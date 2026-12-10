// Fork: "Search inside drawings". Each card shows the text that matched; what
// is said here, above the grid, is when the search could not be complete.
import { memo } from "react";
import { TextSearch } from "lucide-react";

type ContentSearchNotesProps = {
  /** The server searched its newest candidates only; older ones may be missing. */
  truncated: boolean;
  /** The server refused to search inside drawings for now; names were searched. */
  paused: boolean;
};

const noteClass =
  "flex items-start gap-1.5 px-1.5 py-1 text-xs text-amber-700 dark:text-amber-300";

export const ContentSearchNotes = memo(function ContentSearchNotes({
  truncated,
  paused,
}: ContentSearchNotesProps) {
  if (!truncated && !paused) return null;
  return (
    <section
      aria-label="Search inside drawings"
      data-testid="content-search-notes"
      className="mb-4 rounded-xl border-2 border-slate-200 bg-white/70 p-2 dark:border-neutral-700 dark:bg-neutral-900/60"
    >
      {paused && (
        <p
          role="status"
          data-testid="content-search-paused"
          className={noteClass}
        >
          <TextSearch size={14} strokeWidth={2.5} className="mt-px shrink-0" />
          Searching inside drawings is paused for a moment. These are the
          drawings whose name matches.
        </p>
      )}
      {truncated && (
        <p data-testid="content-matches-truncated" className={noteClass}>
          <TextSearch size={14} strokeWidth={2.5} className="mt-px shrink-0" />
          Too many drawings contain this text to check them all: only the most
          recently updated ones were searched. Type a longer term to narrow it
          down.
        </p>
      )}
    </section>
  );
});
