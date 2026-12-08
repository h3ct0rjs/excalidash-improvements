import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { Copy, FileText, PenTool, Star, Trash2 } from "lucide-react";
import type { Collection, DrawingSummary } from "../../types";
import * as api from "../../api";
import { useLocale } from "../../context/useLocale";
import {
  mutateDashboardDrawings,
  subscribeDrawingMutations,
} from "../../pages/dashboard/useDashboardData";
import { InlineEditInput } from "../InlineEditInput";
import { TREE_DRAWING_MIME } from "./treeDrag";
import { setDrawingFavorite } from "./drawingMarksStore";
import { CollectionMoveOptions } from "../drawing-card/CollectionMoveOptions";

const MAX_DRAWINGS = 100;

interface CollectionDrawingsProps {
  collectionId: string;
  /** Collections a drawing can be moved to. */
  collections: Collection[];
  /** False for collections the user can only view. */
  canManage: boolean;
  onShowAll: () => void;
  /** False when subcollections are listed above: "No drawings" would mislead. */
  showEmptyNote?: boolean;
  /** Starred drawings; undefined when the backend has no favorites. */
  favoriteIds?: ReadonlySet<string>;
  /** Called after this list changed a drawing. */
  onChanged?: () => void;
}

type State =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; drawings: DrawingSummary[]; totalCount: number };

type Menu = { x: number; y: number; drawing: DrawingSummary };

/** The drawings of one collection, listed under its sidebar entry. */
export const CollectionDrawings: React.FC<CollectionDrawingsProps> = ({
  collectionId,
  collections,
  canManage,
  onShowAll,
  showEmptyNote = true,
  favoriteIds,
  onChanged,
}) => {
  const { t } = useLocale();
  const [state, setState] = useState<State>({ status: "loading" });
  const [menu, setMenu] = useState<Menu | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const latestRequest = useRef(0);

  const load = useCallback(
    (isActive: () => boolean = () => true) => {
      const request = ++latestRequest.current;
      const isCurrent = () => request === latestRequest.current && isActive();
      api
        .getDrawings(undefined, collectionId, {
          limit: MAX_DRAWINGS,
          sortField: "name",
          sortDirection: "asc",
        })
        .then((result) => {
          if (!isCurrent()) return;
          setState({
            status: "ready",
            drawings: result.drawings,
            totalCount: result.totalCount,
          });
        })
        .catch(() => {
          if (isCurrent()) setState({ status: "error" });
        });
    },
    [collectionId],
  );

  useEffect(() => {
    let active = true;
    const reload = () => load(() => active);
    reload();
    // Moves, renames and deletes anywhere in the app can change this list.
    const unsubscribe = subscribeDrawingMutations(reload);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [load]);

  const change = async (mutate: () => Promise<unknown>) => {
    try {
      await mutateDashboardDrawings(mutate);
    } catch (error) {
      console.error("Failed to update drawing:", error);
      load();
    } finally {
      onChanged?.();
    }
  };

  const commitRename = () => {
    const id = renamingId;
    const name = renameValue.trim();
    setRenamingId(null);
    if (!id || !name || state.status !== "ready") return;
    if (state.drawings.find((drawing) => drawing.id === id)?.name === name) {
      return;
    }
    setState({
      ...state,
      drawings: state.drawings.map((drawing) =>
        drawing.id === id ? { ...drawing, name } : drawing,
      ),
    });
    void change(() => api.updateDrawing(id, { name }));
  };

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
        showEmptyNote &&
        note(t("sidebar.noDrawings"))}
      {state.status === "ready" &&
        state.drawings.map((drawing) =>
          renamingId === drawing.id ? (
            <div key={drawing.id} className="px-1 py-0.5">
              <InlineEditInput
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                onCommit={commitRename}
                onCancel={() => setRenamingId(null)}
                aria-label={t("sidebar.drawingName")}
                className="ui-input w-full py-1 text-sm"
              />
            </div>
          ) : (
            <Link
              key={drawing.id}
              to={`/editor/${drawing.id}`}
              state={{ drawingName: drawing.name }}
              title={drawing.name}
              data-testid={`tree-drawing-${drawing.id}`}
              draggable={canManage}
              onDragStart={(e) => {
                e.dataTransfer.setData(TREE_DRAWING_MIME, drawing.id);
                e.dataTransfer.effectAllowed = "move";
              }}
              onContextMenu={(e) => {
                if (!canManage && !favoriteIds) return;
                e.preventDefault();
                e.stopPropagation();
                setMenu({ x: e.clientX, y: e.clientY, drawing });
              }}
              className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
            >
              <FileText
                size={14}
                className="shrink-0 text-slate-400 dark:text-neutral-500"
              />
              <span className="min-w-0 flex-1 truncate">{drawing.name}</span>
              {favoriteIds?.has(drawing.id) && (
                <Star
                  size={12}
                  aria-label={t("sidebar.favorites")}
                  className="shrink-0 fill-amber-400 text-amber-500"
                />
              )}
            </Link>
          ),
        )}
      {state.status === "ready" && state.totalCount > state.drawings.length && (
        <button
          type="button"
          onClick={onShowAll}
          className="w-full rounded-lg px-3 py-1.5 text-left text-xs font-semibold text-indigo-600 hover:bg-slate-100 dark:text-indigo-300 dark:hover:bg-neutral-800"
        >
          {t("sidebar.showAllDrawings")} ({state.totalCount})
        </button>
      )}
      {/* A portal: the mobile sidebar is transformed, which would trap "fixed". */}
      {menu &&
        createPortal(
          <div
            className="fixed inset-0 z-50"
            onClick={() => setMenu(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setMenu(null);
            }}
          >
            <div
              role="menu"
              className="ui-menu absolute w-52"
              style={{
                top: Math.min(menu.y, window.innerHeight - 320),
                left: menu.x,
              }}
              onClick={(e) => e.stopPropagation()}
            >
              {favoriteIds && (
                <button
                  type="button"
                  role="menuitem"
                  className="ui-menu-item"
                  onClick={() => {
                    const { drawing } = menu;
                    setMenu(null);
                    void setDrawingFavorite(
                      drawing,
                      !favoriteIds.has(drawing.id),
                    );
                  }}
                >
                  <Star size={14} />{" "}
                  {t(
                    favoriteIds.has(menu.drawing.id)
                      ? "sidebar.removeFavorite"
                      : "sidebar.addFavorite",
                  )}
                </button>
              )}
              {canManage && (
                <>
                  {favoriteIds && <div className="ui-menu-separator" />}
                  <button
                    type="button"
                    role="menuitem"
                    className="ui-menu-item"
                    onClick={() => {
                      setRenameValue(menu.drawing.name);
                      setRenamingId(menu.drawing.id);
                      setMenu(null);
                    }}
                  >
                    <PenTool size={14} /> {t("sidebar.renameDrawing")}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="ui-menu-item"
                    onClick={() => {
                      const { id } = menu.drawing;
                      setMenu(null);
                      void change(() => api.duplicateDrawing(id));
                    }}
                  >
                    <Copy size={14} /> {t("sidebar.duplicateDrawing")}
                  </button>
                  <div className="ui-menu-separator" />
                  <div className="px-2.5 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400 dark:text-neutral-500">
                    {t("sidebar.moveDrawing")}
                  </div>
                  <div className="custom-scrollbar max-h-40 overflow-y-auto">
                    <CollectionMoveOptions
                      collections={collections}
                      currentCollectionId={menu.drawing.collectionId}
                      drawingId={menu.drawing.id}
                      onMoveToCollection={(id, target) => {
                        if (target !== menu.drawing.collectionId) {
                          void change(() =>
                            api.updateDrawing(id, { collectionId: target }),
                          );
                        }
                      }}
                      onDone={() => setMenu(null)}
                      optionClassName="ui-menu-item justify-between"
                      selectedClassName="ui-menu-item-selected"
                      unselectedClassName=""
                      checkSize={12}
                    />
                  </div>
                  <div className="ui-menu-separator" />
                  <button
                    type="button"
                    role="menuitem"
                    className="ui-menu-item ui-menu-item-danger"
                    onClick={() => {
                      const { id } = menu.drawing;
                      setMenu(null);
                      void change(() =>
                        api.updateDrawing(id, { collectionId: "trash" }),
                      );
                    }}
                  >
                    <Trash2 size={14} /> {t("sidebar.deleteDrawing")}
                  </button>
                </>
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
};
