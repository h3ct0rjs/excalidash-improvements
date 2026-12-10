import React, { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  FileText,
  Folder,
  LayoutGrid,
  LayoutTemplate,
  Plus,
  Search,
  Settings as SettingsIcon,
  Trash2,
  User,
  Users,
} from "lucide-react";
import clsx from "clsx";
import * as api from "../../api";
import type { Collection, DrawingSummary } from "../../types";
import { useAuth } from "../../context/AuthContext";
import { useLocale } from "../../context/useLocale";
import { useDebounce } from "../../hooks/useDebounce";
import { mutateDashboardDrawings } from "../../pages/dashboard/useDashboardData";
import {
  MAX_TEMPLATES,
  collectionIdFromLocation,
  createDrawingFromTemplate,
  findTemplatesCollection,
  templateTargetFromScreen,
} from "../../utils/templates";
import { onOpenCommandPalette } from "./events";
import {
  buildPaletteSections,
  isEditorPath,
  isPaletteShortcut,
  type PaletteActionId,
  type PaletteItem,
} from "./items";

const MAX_DRAWINGS = 20;

const actionIcons: Record<PaletteActionId, React.ReactNode> = {
  "new-drawing": <Plus size={15} />,
  "all-drawings": <LayoutGrid size={15} />,
  shared: <Users size={15} />,
  trash: <Trash2 size={15} />,
  settings: <SettingsIcon size={15} />,
  profile: <User size={15} />,
};

const itemKey = (item: PaletteItem) => `${item.kind}:${item.id}`;

/** Listens for the shortcut and mounts the dialog only while it is open. */
export const CommandPalette: React.FC = () => {
  const { pathname } = useLocation();
  const { isAuthenticated, authEnabled, loading } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  // Fork: the dialog is gone by the time an entry fails, and not every page
  // has a toaster, so the palette shows its own short-lived message.
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!error) return;
    const timer = window.setTimeout(() => setError(null), 4000);
    return () => window.clearTimeout(timer);
  }, [error]);
  // Signed-out pages and public share links have nothing to search.
  const available =
    !loading &&
    (isAuthenticated || authEnabled === false) &&
    !pathname.startsWith("/shared/");

  useEffect(() => {
    if (!available) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!isPaletteShortcut(event, isEditorPath(pathname))) return;
      // Fork: a presentation covers the whole screen; the palette would open
      // behind it.
      if (document.querySelector("[data-presenting]")) return;
      event.preventDefault();
      event.stopPropagation();
      setIsOpen((open) => !open);
    };
    // Capture: the editor canvas handles keys before they bubble.
    window.addEventListener("keydown", handleKeyDown, true);
    const stopListening = onOpenCommandPalette(() => setIsOpen(true));
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
      stopListening();
    };
  }, [available, pathname]);

  if (!available) return null;
  return (
    <>
      {error && (
        <div
          role="alert"
          className="fixed bottom-6 left-1/2 z-[120] -translate-x-1/2 rounded-xl border-2 border-rose-300 bg-rose-50 px-4 py-2.5 text-sm font-medium text-rose-700 shadow-lg dark:border-rose-500/50 dark:bg-rose-950 dark:text-rose-200"
        >
          {error}
        </div>
      )}
      {isOpen && (
        <CommandPaletteDialog
          onClose={() => setIsOpen(false)}
          onError={setError}
        />
      )}
    </>
  );
};

const CommandPaletteDialog: React.FC<{
  onClose: () => void;
  onError: (message: string) => void;
}> = ({ onClose, onError }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useLocale();
  const { authEnabled } = useAuth();
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebounce(query, 150);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [result, setResult] = useState<{
    query: string;
    drawings: DrawingSummary[];
  } | null>(null);
  const [templates, setTemplates] = useState<DrawingSummary[]>([]);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .getCollections()
      .then((loaded) => {
        if (!cancelled) setCollections(loaded);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  // Fork: the drawings of the Templates collection, offered as "New from
  // template" entries. Nothing is requested when there is no such collection.
  const templatesCollectionId = useMemo(
    () => findTemplatesCollection(collections)?.id,
    [collections],
  );
  useEffect(() => {
    if (!templatesCollectionId) return;
    let cancelled = false;
    api
      .getDrawings(undefined, templatesCollectionId, {
        limit: MAX_TEMPLATES,
        sortField: "name",
        sortDirection: "asc",
      })
      .then(({ drawings }) => {
        if (!cancelled) setTemplates(drawings);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [templatesCollectionId]);

  useEffect(() => {
    let cancelled = false;
    const term = debouncedQuery.trim();
    api
      .getDrawings(term || undefined, undefined, {
        limit: MAX_DRAWINGS,
        // Best guess at "recent" without a query; by name once there is one.
        sortField: term ? "name" : "updatedAt",
        sortDirection: term ? "asc" : "desc",
      })
      .then(({ drawings }) => {
        if (!cancelled) setResult({ query: debouncedQuery, drawings });
      })
      .catch(() => {
        if (!cancelled) setResult({ query: debouncedQuery, drawings: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [debouncedQuery]);

  const isSearching = result === null || result.query !== query;

  const sections = useMemo(
    () =>
      buildPaletteSections({
        query,
        drawings: result?.drawings ?? [],
        collections,
        actions: [
          { id: "new-drawing", label: t("palette.newDrawing") },
          { id: "all-drawings", label: t("sidebar.allDrawings") },
          { id: "shared", label: t("sidebar.sharedWithMe") },
          { id: "trash", label: t("sidebar.trash") },
          { id: "settings", label: t("sidebar.settings") },
          ...(authEnabled
            ? [{ id: "profile" as const, label: t("sidebar.profile") }]
            : []),
        ],
        templates: templatesCollectionId ? templates : [],
      }),
    [
      query,
      result,
      collections,
      t,
      authEnabled,
      templates,
      templatesCollectionId,
    ],
  );
  const items = useMemo(
    () => sections.flatMap((section) => section.items),
    [sections],
  );
  const activeIndex = Math.max(
    0,
    items.findIndex((item) => itemKey(item) === activeKey),
  );
  const activeItem = items[activeIndex];

  useEffect(() => {
    listRef.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, items]);

  const run = async (item: PaletteItem) => {
    onClose();
    if (item.kind === "drawing") {
      navigate(`/editor/${item.id}`, { state: { drawingName: item.label } });
    } else if (item.kind === "collection") {
      navigate(`/collections?id=${item.id}`);
    } else if (item.kind === "template") {
      // Fork: same steps as the New Drawing menu on the dashboard. The copy
      // lands in the collection the dashboard has on screen, if any.
      if (!templatesCollectionId) return;
      try {
        const { id } = await mutateDashboardDrawings(
          () =>
            createDrawingFromTemplate(
              api,
              { id: item.id, name: item.name },
              templateTargetFromScreen(
                collectionIdFromLocation(location.pathname, location.search),
                collections,
                templatesCollectionId,
              ),
            ),
          { changesExisting: false },
        );
        navigate(`/editor/${id}`);
      } catch (error) {
        console.error("Failed to create a drawing from a template:", error);
        onError("Could not create a drawing from that template");
      }
    } else if (item.id === "new-drawing") {
      try {
        const { id } = await mutateDashboardDrawings(
          () => api.createDrawing("Untitled Drawing", null),
          { changesExisting: false },
        );
        navigate(`/editor/${id}`);
      } catch (error) {
        console.error("Failed to create drawing:", error);
      }
    } else {
      navigate(
        {
          "all-drawings": "/",
          shared: "/collections?id=shared",
          trash: "/collections?id=trash",
          settings: "/settings",
          profile: "/profile",
        }[item.id],
      );
    }
  };

  const move = (delta: number) => {
    if (items.length === 0) return;
    const next = (activeIndex + delta + items.length) % items.length;
    setActiveKey(itemKey(items[next]));
  };

  const sectionTitle = (id: (typeof sections)[number]["id"]) => {
    if (id === "collections") return t("palette.collections");
    if (id === "actions") return t("palette.actions");
    // Fork: no locale key for this one yet.
    if (id === "templates") return "Templates";
    return query.trim() ? t("palette.drawings") : t("palette.recentDrawings");
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-start justify-center bg-neutral-900/30 p-4 pt-[12vh] backdrop-blur-sm"
      onMouseDown={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("palette.title")}
        className="flex max-h-[70vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border-2 border-slate-800 bg-white shadow-[3px_3px_0px_0px_rgba(30,41,59,0.9)] dark:border-neutral-600 dark:bg-neutral-900 dark:shadow-[3px_3px_0px_0px_rgba(255,255,255,0.18)]"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b-2 border-slate-100 px-4 dark:border-neutral-800">
          <Search
            size={18}
            strokeWidth={2.5}
            className="shrink-0 text-slate-400 dark:text-neutral-500"
          />
          <input
            autoFocus
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="command-palette-list"
            aria-activedescendant={
              activeItem ? `palette-${itemKey(activeItem)}` : undefined
            }
            aria-label={t("palette.title")}
            placeholder={t("palette.placeholder")}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveKey(null);
            }}
            onKeyDown={(e) => {
              // Nothing typed here may reach the editor canvas underneath.
              e.stopPropagation();
              if (e.nativeEvent.isComposing) return;
              if (e.key === "ArrowDown") {
                e.preventDefault();
                move(1);
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                move(-1);
              } else if (e.key === "Enter") {
                e.preventDefault();
                if (activeItem) void run(activeItem);
              } else if (e.key === "Escape") {
                e.preventDefault();
                onClose();
              }
            }}
            className="w-full bg-transparent py-3.5 text-base text-slate-900 outline-none focus-visible:!shadow-none focus-visible:!outline-none focus-visible:!ring-0 placeholder:text-slate-400 dark:text-white dark:placeholder:text-neutral-500"
          />
        </div>
        <div
          ref={listRef}
          id="command-palette-list"
          role="listbox"
          aria-label={t("palette.title")}
          className="custom-scrollbar min-h-0 flex-1 overflow-y-auto p-2"
        >
          {items.length === 0 && (
            <div className="px-3 py-6 text-center text-sm text-slate-400 dark:text-neutral-500">
              {isSearching ? t("palette.searching") : t("palette.noResults")}
            </div>
          )}
          {sections.map((section) => (
            <div
              key={section.id}
              role="group"
              aria-label={sectionTitle(section.id)}
            >
              <div className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400 dark:text-neutral-500">
                {sectionTitle(section.id)}
              </div>
              {section.items.map((item) => {
                const isActive = item === activeItem;
                return (
                  <div
                    key={itemKey(item)}
                    id={`palette-${itemKey(item)}`}
                    role="option"
                    aria-selected={isActive}
                    onMouseMove={() => setActiveKey(itemKey(item))}
                    onClick={() => void run(item)}
                    className={clsx(
                      "flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm",
                      isActive
                        ? "bg-indigo-50 text-indigo-900 dark:bg-indigo-500/15 dark:text-indigo-100"
                        : "text-slate-600 dark:text-neutral-300",
                    )}
                  >
                    <span className="shrink-0 text-slate-400 dark:text-neutral-500">
                      {item.kind === "drawing" ? (
                        <FileText size={15} />
                      ) : item.kind === "collection" ? (
                        <Folder size={15} />
                      ) : item.kind === "template" ? (
                        <LayoutTemplate size={15} />
                      ) : (
                        actionIcons[item.id]
                      )}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-medium">
                      {item.label}
                    </span>
                    {item.kind === "drawing" && item.detail && (
                      <span className="max-w-[40%] shrink-0 truncate text-xs text-slate-400 dark:text-neutral-500">
                        {item.detail}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        <div className="border-t-2 border-slate-100 px-4 py-2 text-[11px] text-slate-400 dark:border-neutral-800 dark:text-neutral-500">
          {t("palette.hint")}
        </div>
      </div>
    </div>
  );
};
