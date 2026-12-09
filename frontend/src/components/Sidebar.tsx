import { APP_NAME } from "../utils/appName";
import React, { useState, useEffect } from "react";
import {
  LayoutGrid,
  Folder,
  Plus,
  Minus,
  Archive,
  FolderOpen,
  Search,
  Users,
} from "lucide-react";
import type { Collection } from "../types";
import clsx from "clsx";
import { toast } from "sonner";
import * as api from "../api";
import { getApiErrorMessage } from "../utils/getApiErrorMessage";
import {
  buildCollectionTree,
  collectionAncestorIds,
  type CollectionTreeNode,
} from "../utils/collectionTree";
import { ConfirmModal } from "./ConfirmModal";
import { ShareCollectionModal } from "./ShareCollectionModal";
import { Logo } from "./Logo";
import { useAuth } from "../context/AuthContext";
import { displayFontFamily } from "../utils/displayFont";
import { SidebarItem } from "./sidebar/SidebarItem";
import { CollectionDrawings } from "./sidebar/CollectionDrawings";
import {
  TREE_COLLECTION_MIME,
  TREE_DRAWING_MIME,
  moveTreeDrawing,
} from "./sidebar/treeDrag";
import { notifyCollectionsChanged } from "./sidebar/collectionEvents";
import { useDrawingMarks } from "./sidebar/drawingMarksStore";
import { MarkedDrawings } from "./sidebar/MarkedDrawings";
import {
  readExpandedCollections,
  writeExpandedCollections,
} from "./sidebar/expandedCollections";
import { openCommandPalette } from "./command-palette/events";
import { SidebarFooter } from "./sidebar/SidebarFooter";
import {
  SidebarContextMenu,
  type SidebarContextMenuState,
} from "./sidebar/SidebarContextMenu";
import { useLocale } from "../context/useLocale";

interface SidebarProps {
  collections: Collection[];
  selectedCollectionId: string | null | undefined;
  onSelectCollection: (id: string | null | undefined) => void;
  onCreateCollection: (name: string) => void;
  onEditCollection: (id: string, name: string) => void;
  onDeleteCollection: (id: string) => void;
  onDrop?: (e: React.DragEvent, collectionId: string | null) => void;
  /** Called after the sidebar tree changed a drawing, so lists can reload. */
  onDrawingsChanged?: () => void;
}

/** Pixels a collection is shifted right for each level it is nested. */
const INDENT = 14;
const RECENTS_SHOWN = 5;

export const Sidebar: React.FC<SidebarProps> = ({
  collections: pageCollections,
  selectedCollectionId,
  onSelectCollection,
  onCreateCollection,
  onEditCollection,
  onDeleteCollection,
  onDrop,
  onDrawingsChanged,
}) => {
  const { logout, user, authEnabled } = useAuth();
  const { t } = useLocale();
  // The page owns the list, but the sidebar also changes it on its own
  // (subcollections, moves) on pages that never reload it. It keeps a copy
  // that follows the page and that it can refresh itself.
  const [collections, setCollections] = useState(pageCollections);
  useEffect(() => setCollections(pageCollections), [pageCollections]);
  const reloadCollections = async () => {
    try {
      const next = await api.getCollections();
      setCollections(next.filter((c) => c.id !== "trash"));
    } catch (error) {
      console.error("Failed to reload collections:", error);
    }
    notifyCollectionsChanged();
  };
  const marks = useDrawingMarks(user?.id ?? null);
  const [isCreating, setIsCreating] = useState(false);
  // Set while the "new collection" field belongs to a subcollection.
  const [creatingParentId, setCreatingParentId] = useState<string | null>(null);
  const [newCollectionName, setNewCollectionName] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [contextMenu, setContextMenu] =
    useState<SidebarContextMenuState | null>(null);
  const [collectionToDelete, setCollectionToDelete] = useState<string | null>(
    null,
  );
  const [collectionToShare, setCollectionToShare] = useState<string | null>(
    null,
  );
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(
    readExpandedCollections,
  );
  const toggleExpanded = (id: string) => {
    const next = new Set(expandedIds);
    if (!next.delete(id)) next.add(id);
    setExpandedIds(next);
    writeExpandedCollections(next);
  };
  const expand = (ids: string[]) => {
    const next = new Set([...expandedIds, ...ids]);
    setExpandedIds(next);
    writeExpandedCollections(next);
  };
  const tree = buildCollectionTree(
    collections.filter((c) => c.name !== "Trash"),
  );
  const moveCollection = async (id: string, parentId: string | null) => {
    const current = collections.find((c) => c.id === id);
    if (!current || id === parentId) return;
    if ((current.parentId ?? null) === parentId) return;
    try {
      await api.moveCollection(id, parentId);
      if (parentId) {
        expand([parentId, ...collectionAncestorIds(collections, parentId)]);
      }
    } catch (error) {
      toast.error(getApiErrorMessage(error, t("sidebar.moveCollectionFailed")));
    }
    await reloadCollections();
  };
  const moveTargets = collections.filter(
    (c) => c.name !== "Trash" && c.isOwner !== false,
  );
  // Drawings dragged out of the tree are moved here; anything else (cards,
  // files) is the page's business.
  const handleDrop = (e: React.DragEvent, collectionId: string | null) => {
    const treeCollectionId = e.dataTransfer.getData(TREE_COLLECTION_MIME);
    if (treeCollectionId) {
      e.preventDefault();
      e.stopPropagation();
      // Only another collection takes a collection; Unorganized and Trash
      // hold drawings.
      const target = collections.find((c) => c.id === collectionId);
      if (target && target.isOwner !== false && target.name !== "Trash") {
        void moveCollection(treeCollectionId, target.id);
      }
      return;
    }
    const treeDrawingId = e.dataTransfer.getData(TREE_DRAWING_MIME);
    if (!treeDrawingId) {
      onDrop?.(e, collectionId);
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    moveTreeDrawing(treeDrawingId, collectionId)
      .catch((error) => console.error("Failed to move drawing:", error))
      .finally(() => onDrawingsChanged?.());
  };
  useEffect(() => {
    const handleClickOutside = () => setContextMenu(null);
    document.addEventListener("click", handleClickOutside);
    return () => document.removeEventListener("click", handleClickOutside);
  }, []);
  const closeCreate = () => {
    setNewCollectionName("");
    setIsCreating(false);
    setCreatingParentId(null);
  };
  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newCollectionName.trim();
    if (!name) return;
    const parentId = creatingParentId;
    closeCreate();
    if (!parentId) {
      onCreateCollection(name);
      return;
    }
    api
      .createCollection(name, parentId)
      .catch((error) =>
        toast.error(
          getApiErrorMessage(error, t("sidebar.createCollectionFailed")),
        ),
      )
      .finally(() => void reloadCollections());
  };
  const createForm = (placeholder: string) => (
    <form
      onSubmit={handleCreateSubmit}
      className="mb-2 pl-3 pr-2"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-1 dark:bg-neutral-800">
        <Folder
          size={18}
          className="shrink-0 text-slate-400 dark:text-neutral-500"
        />
        <input
          autoFocus
          type="text"
          value={newCollectionName}
          onChange={(e) => setNewCollectionName(e.target.value)}
          placeholder={placeholder}
          aria-label="Collection name"
          className="ui-input min-w-0 w-full py-1.5 font-medium"
          onBlur={() => !newCollectionName && closeCreate()}
          onKeyDown={(event) => {
            if (event.key === "Escape") closeCreate();
          }}
        />
      </div>
    </form>
  );
  const handleEditCommit = () => {
    const id = editingId;
    const trimmed = editName.trim();
    setEditingId(null);
    if (!id || !trimmed) return;
    const current = collections.find((c) => c.id === id);
    if (current && current.name === trimmed) return;
    onEditCollection(id, trimmed);
  };
  const handleItemContextMenu = (e: React.MouseEvent, id: string) => {
    e.preventDefault();
    e.stopPropagation();
    const collection = collections.find((c) => c.id === id);
    if (!collection?.isOwner && collection?.isOwner !== undefined) return;
    setContextMenu({ x: e.clientX, y: e.clientY, type: "item", id });
  };
  const handleBackgroundContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    setContextMenu({ x: e.clientX, y: e.clientY, type: "background" });
  };
  const renderCollection = (node: CollectionTreeNode): React.ReactNode => {
    const { collection, depth, children } = node;
    const isOwned = collection.isOwner !== false;
    const isExpanded = expandedIds.has(collection.id);
    const toggleLabel = t(
      isExpanded ? "sidebar.collapseCollection" : "sidebar.expandCollection",
    );
    const indent = { paddingLeft: depth * INDENT };
    return (
      <React.Fragment key={collection.id}>
        <div style={indent} data-testid={`collection-row-${collection.id}`}>
          <SidebarItem
            id={collection.id}
            leadingAction={
              <button
                type="button"
                aria-expanded={isExpanded}
                aria-label={toggleLabel}
                aria-controls={`collection-drawings-${collection.id}`}
                title={toggleLabel}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleExpanded(collection.id);
                }}
                onDoubleClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
                className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-slate-200 hover:text-slate-900 dark:text-neutral-500 dark:hover:bg-neutral-700 dark:hover:text-neutral-100"
              >
                {isExpanded ? (
                  <Minus size={13} strokeWidth={2.5} />
                ) : (
                  <Plus size={13} strokeWidth={2.5} />
                )}
              </button>
            }
            icon={
              selectedCollectionId === collection.id ? (
                <FolderOpen size={18} />
              ) : (
                <Folder size={18} />
              )
            }
            label={collection.name}
            isActive={selectedCollectionId === collection.id}
            onClick={() => onSelectCollection(collection.id)}
            onDoubleClick={() => {
              setEditingId(collection.id);
              setEditName(collection.name);
            }}
            onContextMenu={(e) => handleItemContextMenu(e, collection.id)}
            isEditing={editingId === collection.id}
            editValue={editName}
            onEditChange={setEditName}
            onEditCommit={handleEditCommit}
            onEditCancel={() => setEditingId(null)}
            onDrop={isOwned ? handleDrop : onDrop}
            onDragStart={
              isOwned
                ? (e) => {
                    e.dataTransfer.setData(TREE_COLLECTION_MIME, collection.id);
                    e.dataTransfer.effectAllowed = "move";
                  }
                : undefined
            }
            extraAction={
              <div className="flex items-center gap-1">
                {/* Shared indicator — only for owned collections that have been shared */}
                {isOwned && collection.isShared && (
                  <span className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-600 dark:border-emerald-800 dark:bg-emerald-900/20 dark:text-emerald-400">
                    {t("sidebar.shared")}
                  </span>
                )}
                {/* Only show roles for collections shared with this user. */}
                {!isOwned && (
                  <span
                    className={clsx(
                      "shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-semibold",
                      collection.sharedRole === "edit"
                        ? "bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800"
                        : "bg-amber-50 dark:bg-amber-900/20 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-800",
                    )}
                  >
                    {collection.sharedRole === "edit"
                      ? t("sidebar.editor")
                      : t("sidebar.viewer")}
                  </span>
                )}
              </div>
            }
          />
        </div>
        {isCreating && creatingParentId === collection.id && (
          <div style={{ paddingLeft: (depth + 1) * INDENT }}>
            {createForm(t("sidebar.subcollectionPlaceholder"))}
          </div>
        )}
        {isExpanded && (
          <>
            {children.map(renderCollection)}
            <div style={indent}>
              <CollectionDrawings
                collectionId={collection.id}
                collections={moveTargets}
                canManage={isOwned}
                showEmptyNote={children.length === 0}
                favoriteIds={marks.supported ? marks.favoriteIds : undefined}
                onChanged={onDrawingsChanged}
                onShowAll={() => onSelectCollection(collection.id)}
              />
            </div>
          </>
        )}
      </React.Fragment>
    );
  };
  return (
    <>
      <div className="w-full flex flex-col h-full bg-transparent">
        <div className="p-4 sm:p-5 pb-2">
          <h1
            className="text-2xl text-slate-900 dark:text-white flex items-center gap-3 tracking-tight"
            style={{ fontFamily: displayFontFamily }}
          >
            <Logo className="w-10 h-10" />
            <span className="mt-1">{APP_NAME}</span>
            <span className="mt-2 font-sans text-xs font-bold text-red-500">
              Beta
            </span>
          </h1>
          <button
            type="button"
            onClick={openCommandPalette}
            className="mt-3 flex w-full items-center gap-2 rounded-xl border-2 border-slate-200 px-3 py-1.5 text-sm font-medium text-slate-400 hover:border-slate-800 hover:text-slate-700 dark:border-neutral-700 dark:text-neutral-500 dark:hover:border-neutral-500 dark:hover:text-neutral-200"
          >
            <Search size={15} strokeWidth={2.5} />
            <span className="min-w-0 flex-1 truncate text-left">
              {t("sidebar.search")}
            </span>
            <kbd className="rounded-md border border-slate-200 bg-slate-50 px-1.5 font-sans text-[10px] font-semibold dark:border-neutral-700 dark:bg-neutral-800">
              ⌘K
            </kbd>
          </button>
        </div>
        <nav
          className="flex-1 overflow-y-auto py-3 sm:py-4 space-y-4 sm:space-y-8 custom-scrollbar"
          onContextMenu={handleBackgroundContextMenu}
        >
          <div className="space-y-1">
            <div className="px-6 pb-2 text-xs font-semibold text-slate-400 dark:text-neutral-500">
              {t("sidebar.library")}
            </div>
            <div className="pl-3 pr-2">
              <button
                onClick={() => onSelectCollection(undefined)}
                className={clsx(
                  "w-full flex items-center gap-3 px-3 py-2 text-sm font-semibold rounded-xl border-2",
                  selectedCollectionId === undefined
                    ? "bg-indigo-50 dark:bg-indigo-500/10 text-indigo-900 dark:text-indigo-100 border-slate-800 dark:border-neutral-600 shadow-[1.5px_1.5px_0px_0px_rgba(30,41,59,0.9)] dark:shadow-[1.5px_1.5px_0px_0px_rgba(255,255,255,0.18)]"
                    : "text-slate-600 dark:text-neutral-400 border-transparent hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-neutral-800 dark:hover:text-neutral-100",
                )}
              >
                <LayoutGrid
                  size={18}
                  className={clsx(
                    selectedCollectionId === undefined
                      ? "text-indigo-600 dark:text-indigo-300"
                      : "text-slate-400 dark:text-neutral-500",
                  )}
                />
                <span className="min-w-0 flex-1 text-left">
                  {t("sidebar.allDrawings")}
                </span>
              </button>
            </div>
            <SidebarItem
              id={"shared"}
              icon={<Users size={18} />}
              label={t("sidebar.sharedWithMe")}
              isActive={selectedCollectionId === "shared"}
              onClick={() => onSelectCollection("shared")}
            />
            <SidebarItem
              id={null}
              icon={<Archive size={18} />}
              label={t("sidebar.unorganized")}
              isActive={selectedCollectionId === null}
              onClick={() => onSelectCollection(null)}
              onDrop={handleDrop}
            />
          </div>
          <MarkedDrawings
            kind="favorites"
            drawings={marks.favorites}
            favoriteIds={marks.favoriteIds}
          />
          <MarkedDrawings
            kind="recents"
            drawings={marks.recents.slice(0, RECENTS_SHOWN)}
            favoriteIds={marks.favoriteIds}
          />
          <div className="space-y-1">
            <div
              className="flex items-center justify-between px-6 pb-2 group/header"
              data-testid="collections-header"
              onDragOver={(e) => {
                // Dropping a collection on the heading takes it to the top level.
                if (e.dataTransfer.types.includes(TREE_COLLECTION_MIME)) {
                  e.preventDefault();
                }
              }}
              onDrop={(e) => {
                const id = e.dataTransfer.getData(TREE_COLLECTION_MIME);
                if (!id) return;
                e.preventDefault();
                e.stopPropagation();
                void moveCollection(id, null);
              }}
            >
              <span className="text-xs font-semibold text-slate-400 dark:text-neutral-500">
                {t("sidebar.collections")}
              </span>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setCreatingParentId(null);
                  setIsCreating(true);
                }}
                className="ui-icon-button h-7 w-7 border-transparent bg-transparent text-slate-400 shadow-none opacity-70 hover:opacity-100 group-hover/header:opacity-100 dark:border-transparent dark:bg-transparent dark:text-neutral-500 dark:shadow-none"
                title={t("sidebar.newCollection")}
              >
                <Plus size={14} strokeWidth={2.5} />
              </button>
            </div>
            {isCreating &&
              !creatingParentId &&
              createForm(t("sidebar.newCollectionPlaceholder"))}
            {tree.map(renderCollection)}
          </div>
        </nav>
        <SidebarFooter
          selectedCollectionId={selectedCollectionId}
          authEnabled={authEnabled}
          user={user}
          onDrop={handleDrop}
          onLogout={logout}
        />
      </div>
      {contextMenu && (
        <SidebarContextMenu
          contextMenu={contextMenu}
          collections={collections}
          onClose={() => setContextMenu(null)}
          onCreateCollection={() => {
            setCreatingParentId(null);
            setIsCreating(true);
          }}
          onCreateSubcollection={(parentId) => {
            setNewCollectionName("");
            setCreatingParentId(parentId);
            setIsCreating(true);
          }}
          onMoveCollection={(id, parentId) => void moveCollection(id, parentId)}
          onRenameCollection={(collection) => {
            setEditingId(collection.id);
            setEditName(collection.name);
          }}
          onShareCollection={setCollectionToShare}
          onDeleteCollection={setCollectionToDelete}
        />
      )}
      <ConfirmModal
        isOpen={!!collectionToDelete}
        title={t("sidebar.deleteCollection")}
        message={t("sidebar.deleteCollectionMessage")}
        confirmText={t("sidebar.deleteCollection")}
        onConfirm={() => {
          if (collectionToDelete) {
            // The handlers are async; its subcollections move up on the
            // server, so the tree is read again once the delete is done.
            void Promise.resolve(onDeleteCollection(collectionToDelete))
              .catch(() => {})
              .finally(() => void reloadCollections());
            setCollectionToDelete(null);
          }
        }}
        onCancel={() => setCollectionToDelete(null)}
      />
      <ShareCollectionModal
        isOpen={!!collectionToShare}
        collectionId={collectionToShare ?? ""}
        collectionName={
          collections.find((c) => c.id === collectionToShare)?.name ?? ""
        }
        onClose={() => setCollectionToShare(null)}
      />
    </>
  );
};
