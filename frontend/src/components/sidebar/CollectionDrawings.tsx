import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { FileText } from "lucide-react";
import type { DrawingSummary } from "../../types";
import * as api from "../../api";
import { useLocale } from "../../context/useLocale";

const MAX_DRAWINGS = 100;

interface CollectionDrawingsProps {
  collectionId: string;
  onShowAll: () => void;
}

type State =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; drawings: DrawingSummary[]; totalCount: number };

/** The drawings of one collection, listed under its sidebar entry. */
export const CollectionDrawings: React.FC<CollectionDrawingsProps> = ({
  collectionId,
  onShowAll,
}) => {
  const { t } = useLocale();
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    api
      .getDrawings(undefined, collectionId, {
        limit: MAX_DRAWINGS,
        sortField: "name",
        sortDirection: "asc",
      })
      .then((result) => {
        if (cancelled) return;
        setState({
          status: "ready",
          drawings: result.drawings,
          totalCount: result.totalCount,
        });
      })
      .catch(() => {
        if (!cancelled) setState({ status: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [collectionId]);

  const note = (text: string) => (
    <div className="px-3 py-1 text-xs text-slate-400 dark:text-neutral-500">
      {text}
    </div>
  );

  return (
    <div
      className="ml-8 mr-2 border-l-2 border-slate-200 pl-1 dark:border-neutral-700"
      id={`collection-drawings-${collectionId}`}
      data-testid={`collection-drawings-${collectionId}`}
    >
      {state.status === "loading" && note(t("sidebar.loadingDrawings"))}
      {state.status === "error" && note(t("sidebar.drawingsLoadFailed"))}
      {state.status === "ready" &&
        state.drawings.length === 0 &&
        note(t("sidebar.noDrawings"))}
      {state.status === "ready" &&
        state.drawings.map((drawing) => (
          <Link
            key={drawing.id}
            to={`/editor/${drawing.id}`}
            title={drawing.name}
            className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
          >
            <FileText
              size={14}
              className="shrink-0 text-slate-400 dark:text-neutral-500"
            />
            <span className="min-w-0 flex-1 truncate">{drawing.name}</span>
          </Link>
        ))}
      {state.status === "ready" && state.totalCount > state.drawings.length && (
        <button
          type="button"
          onClick={onShowAll}
          className="w-full rounded-lg px-3 py-1.5 text-left text-xs font-semibold text-indigo-600 hover:bg-slate-100 dark:text-indigo-300 dark:hover:bg-neutral-800"
        >
          {t("sidebar.showAllDrawings")} ({state.totalCount})
        </button>
      )}
    </div>
  );
};
