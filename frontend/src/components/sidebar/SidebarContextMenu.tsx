import React from "react";
import {
  Edit2,
  FolderInput,
  FolderPlus,
  Plus,
  Share2,
  Trash2,
} from "lucide-react";
import type { Collection } from "../../types";
import {
  buildCollectionTree,
  collectionSubtreeIds,
  flattenCollectionTree,
} from "../../utils/collectionTree";

export type SidebarContextMenuState = {
  x: number;
  y: number;
  type: "item" | "background";
  id?: string;
};

interface SidebarContextMenuProps {
  contextMenu: SidebarContextMenuState;
  collections: Collection[];
  onClose: () => void;
  onCreateCollection: () => void;
  onCreateSubcollection: (parentId: string) => void;
  onMoveCollection: (id: string, parentId: string | null) => void;
  onRenameCollection: (collection: Collection) => void;
  onShareCollection: (id: string) => void;
  onDeleteCollection: (id: string) => void;
}

export const SidebarContextMenu: React.FC<SidebarContextMenuProps> = ({
  contextMenu,
  collections,
  onClose,
  onCreateCollection,
  onCreateSubcollection,
  onMoveCollection,
  onRenameCollection,
  onShareCollection,
  onDeleteCollection,
}) => {
  const target = collections.find((c) => c.id === contextMenu.id);
  // A collection can go anywhere of the user's own except into itself or
  // something nested in it.
  const excluded = target
    ? collectionSubtreeIds(collections, target.id)
    : new Set<string>();
  const moveTargets = flattenCollectionTree(
    buildCollectionTree(
      collections.filter((c) => c.name !== "Trash" && c.isOwner !== false),
    ),
  ).filter((node) => !excluded.has(node.collection.id));
  const currentParentId = target?.parentId ?? null;

  return (
    <div
      className="fixed inset-0 z-50"
      onClick={onClose}
      onContextMenu={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div
        role="menu"
        className="ui-menu absolute w-56 animate-in fade-in zoom-in-95 duration-100"
        style={{
          top:
            contextMenu.type === "item"
              ? Math.max(8, Math.min(contextMenu.y, window.innerHeight - 400))
              : contextMenu.y,
          left: contextMenu.x,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {contextMenu.type === "item" && contextMenu.id ? (
          <>
            <button
              role="menuitem"
              onClick={() => {
                onShareCollection(contextMenu.id!);
                onClose();
              }}
              className="ui-menu-item"
            >
              <Share2 size={14} /> Share Collection
            </button>
            <button
              role="menuitem"
              onClick={() => {
                if (target) onRenameCollection(target);
                onClose();
              }}
              className="ui-menu-item"
            >
              <Edit2 size={14} /> Rename Collection
            </button>
            <button
              role="menuitem"
              onClick={() => {
                onCreateSubcollection(contextMenu.id!);
                onClose();
              }}
              className="ui-menu-item"
            >
              <FolderPlus size={14} /> New Subcollection
            </button>
            <div className="ui-menu-separator" />
            <div className="flex items-center gap-2 px-2.5 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400 dark:text-neutral-500">
              <FolderInput size={12} /> Move to
            </div>
            <div className="custom-scrollbar max-h-40 overflow-y-auto">
              <button
                role="menuitem"
                data-testid="collection-move-top"
                disabled={currentParentId === null}
                onClick={() => {
                  onMoveCollection(contextMenu.id!, null);
                  onClose();
                }}
                className="ui-menu-item disabled:opacity-50"
              >
                Top level
              </button>
              {moveTargets.map(({ collection, depth }) => (
                <button
                  key={collection.id}
                  role="menuitem"
                  data-testid={`collection-move-${collection.id}`}
                  disabled={collection.id === currentParentId}
                  onClick={() => {
                    onMoveCollection(contextMenu.id!, collection.id);
                    onClose();
                  }}
                  className="ui-menu-item disabled:opacity-50"
                  style={{ paddingLeft: 10 + depth * 12 }}
                >
                  <span className="truncate">{collection.name}</span>
                </button>
              ))}
            </div>
            <div className="ui-menu-separator" />
            <button
              role="menuitem"
              onClick={() => {
                onDeleteCollection(contextMenu.id!);
                onClose();
              }}
              className="ui-menu-item ui-menu-item-danger"
            >
              <Trash2 size={14} /> Delete Collection
            </button>
          </>
        ) : (
          <button
            role="menuitem"
            onClick={() => {
              onCreateCollection();
              onClose();
            }}
            className="ui-menu-item"
          >
            <Plus size={14} /> New Collection
          </button>
        )}
      </div>
    </div>
  );
};
