import React from "react";
import { Link } from "react-router-dom";
import { Clock, Star } from "lucide-react";
import type { DrawingMark } from "../../types";
import { useLocale } from "../../context/useLocale";
import { setDrawingFavorite } from "./drawingMarksStore";

interface MarkedDrawingsProps {
  kind: "favorites" | "recents";
  drawings: DrawingMark[];
  favoriteIds: ReadonlySet<string>;
}

/** The starred or recently opened drawings, listed in the sidebar. */
export const MarkedDrawings: React.FC<MarkedDrawingsProps> = ({
  kind,
  drawings,
  favoriteIds,
}) => {
  const { t } = useLocale();
  if (drawings.length === 0) return null;
  const Icon = kind === "favorites" ? Star : Clock;

  return (
    <div className="space-y-1" data-testid={`sidebar-${kind}`}>
      <div className="px-6 pb-1 text-xs font-semibold text-slate-400 dark:text-neutral-500">
        {t(kind === "favorites" ? "sidebar.favorites" : "sidebar.recent")}
      </div>
      <div className="pl-3 pr-2">
        {drawings.map((drawing) => {
          const isFavorite = favoriteIds.has(drawing.id);
          const starLabel = t(
            isFavorite ? "sidebar.removeFavorite" : "sidebar.addFavorite",
          );
          return (
            <div
              key={drawing.id}
              className="group/mark relative flex items-center"
            >
              <Link
                to={`/editor/${drawing.id}`}
                state={{ drawingName: drawing.name }}
                title={drawing.name}
                data-testid={`${kind}-drawing-${drawing.id}`}
                className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-3 py-1.5 pr-8 text-sm text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
              >
                <Icon
                  size={14}
                  className={
                    kind === "favorites"
                      ? "shrink-0 fill-amber-400 text-amber-500"
                      : "shrink-0 text-slate-400 dark:text-neutral-500"
                  }
                />
                <span className="min-w-0 flex-1 truncate">{drawing.name}</span>
              </Link>
              <button
                type="button"
                aria-label={`${starLabel}: ${drawing.name}`}
                title={starLabel}
                aria-pressed={isFavorite}
                onClick={() => void setDrawingFavorite(drawing, !isFavorite)}
                className="absolute right-1.5 flex h-6 w-6 items-center justify-center rounded text-slate-400 opacity-0 hover:bg-slate-200 hover:text-slate-900 focus-visible:opacity-100 group-hover/mark:opacity-100 dark:text-neutral-500 dark:hover:bg-neutral-700 dark:hover:text-neutral-100"
              >
                <Star
                  size={13}
                  className={isFavorite ? "fill-amber-400 text-amber-500" : ""}
                />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};
