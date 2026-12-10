import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import * as api from "../../api";
import type { DrawingSortField, SortDirection } from "../../api";
import type { Collection, DrawingSummary } from "../../types";
import { mergeUniqueDrawings } from "./pagination";
import { invalidateDrawingPreview } from "../../components/drawing-card/previewCache";
import { invalidatePrefetchedDrawing } from "../../utils/drawingPrefetch";
import { subscribeCollectionsChanged } from "../../components/sidebar/collectionEvents";
import { descendantCollectionIds } from "../../utils/collectionTree";
import {
  contentMatchIncludes,
  withContentSearchFallback,
} from "./searchContent";

type SelectedCollectionId = string | null | undefined;

type CachedListSnapshot = {
  collectionId: SelectedCollectionId;
  drawings: DrawingSummary[];
  totalCount: number;
  /** Fork: the server did not check every drawing that may contain the term. */
  contentSearchTruncated?: boolean;
  /** Fork: the server refused the content search; these are name matches. */
  contentSearchPaused?: boolean;
};

type ListParams = {
  selectedCollectionId: SelectedCollectionId;
  search: string;
  sortField: DrawingSortField;
  sortDirection: SortDirection;
  /**
   * Fork: subcollections whose drawings are shown with the collection's own;
   * empty unless "Include subcollections" is on and there are some.
   */
  subcollectionIds: string[];
  /** Fork: the search also looks inside drawings. */
  searchContent: boolean;
};

const NO_SUBCOLLECTIONS: string[] = [];

const MAX_CACHED_LISTS = 24;
const dashboardListCache = new Map<string, CachedListSnapshot>();
let cachedCollections: Collection[] = [];
let sessionGeneration = 0;
let listCacheRevision = 0;
let drawingMutationRevision = 0;
const pendingDrawingMutations = new Set<Promise<unknown>>();
const drawingMutationListeners = new Set<() => void>();

/** Runs `listener` after every drawing mutation settles, wherever it started. */
export const subscribeDrawingMutations = (listener: () => void) => {
  drawingMutationListeners.add(listener);
  return () => {
    drawingMutationListeners.delete(listener);
  };
};

const dashboardListCacheKey = ({
  selectedCollectionId,
  search,
  sortField,
  sortDirection,
  subcollectionIds,
  searchContent,
}: ListParams): string =>
  JSON.stringify([
    selectedCollectionId,
    selectedCollectionId === undefined,
    search,
    sortField,
    sortDirection,
    ...(subcollectionIds.length > 0 ? [subcollectionIds] : []),
    ...(searchContent ? ["content"] : []),
  ]);

const writeDashboardListCache = (
  key: string,
  snapshot: CachedListSnapshot,
): void => {
  dashboardListCache.delete(key);
  dashboardListCache.set(key, snapshot);
  if (dashboardListCache.size > MAX_CACHED_LISTS) {
    const oldestKey = dashboardListCache.keys().next().value;
    if (oldestKey !== undefined) dashboardListCache.delete(oldestKey);
  }
};

const invalidateDashboardLists = () => {
  listCacheRevision++;
  dashboardListCache.clear();
};

export const clearDashboardDataCache = (): void => {
  sessionGeneration++;
  invalidateDashboardLists();
  cachedCollections = [];
  pendingDrawingMutations.clear();
};

export const mutateDashboardDrawings = async <T>(
  mutate: () => Promise<T>,
  { changesExisting = true } = {},
): Promise<T> => {
  const session = sessionGeneration;
  invalidateDashboardLists();
  if (changesExisting) drawingMutationRevision++;
  const request = mutate();
  if (changesExisting) pendingDrawingMutations.add(request);
  try {
    return await request;
  } finally {
    pendingDrawingMutations.delete(request);
    if (session === sessionGeneration) invalidateDashboardLists();
    for (const listener of [...drawingMutationListeners]) listener();
  }
};

const isAccessDenied = (error: unknown) =>
  api.isAxiosError(error) &&
  [401, 403, 404].includes(error.response?.status ?? 0);

const evictDeniedDrawings = (
  drawings: DrawingSummary[],
  deniesList: (snapshot: CachedListSnapshot) => boolean,
) => {
  const ids = new Set(drawings.map((drawing) => drawing.id));
  for (const [key, snapshot] of dashboardListCache) {
    if (!deniesList(snapshot)) continue;
    dashboardListCache.delete(key);
    for (const drawing of snapshot.drawings) ids.add(drawing.id);
  }
  listCacheRevision++;
  for (const [key, snapshot] of dashboardListCache) {
    if (snapshot.drawings.some((drawing) => ids.has(drawing.id))) {
      dashboardListCache.delete(key);
    }
  }
  for (const id of ids) {
    invalidateDrawingPreview(id, true);
    invalidatePrefetchedDrawing(id);
  }
  return ids;
};

export const matchesDrawingSearch = (
  drawing: DrawingSummary,
  search: string,
  /** Fork: keep drawings the server found by the text inside them. */
  searchContent = false,
): boolean => {
  const term = search.trim().toLowerCase();
  return (
    !term ||
    drawing.name.toLowerCase().includes(term) ||
    (searchContent && contentMatchIncludes(drawing, term))
  );
};

const timeOf = (value: unknown) => new Date(value as string | number).getTime();

export const sortDrawings = (
  drawings: DrawingSummary[],
  field: DrawingSortField,
  direction: SortDirection,
): DrawingSummary[] => {
  const sign = direction === "asc" ? 1 : -1;
  return [...drawings].sort(
    (a, b) =>
      sign *
      (field === "name"
        ? a.name.localeCompare(b.name)
        : timeOf(a[field]) - timeOf(b[field])),
  );
};

/**
 * Best local guess at a list that has not been fetched yet, shown in the same
 * frame as the click while the server answers. Null when nothing useful is
 * known (shared/trash views, collections shared with the user).
 */
const derivePlaceholder = (
  current: DrawingSummary[],
  previous: ListParams,
  next: ListParams,
  collections: Collection[],
): DrawingSummary[] | null => {
  const target = next.selectedCollectionId;
  const allDrawings: ListParams = {
    ...next,
    selectedCollectionId: undefined,
    subcollectionIds: NO_SUBCOLLECTIONS,
    // What is known locally was found by name.
    searchContent: false,
  };
  const inTarget = (drawing: DrawingSummary) =>
    drawing.collectionId === target ||
    (drawing.collectionId !== null &&
      next.subcollectionIds.includes(drawing.collectionId));
  let source: DrawingSummary[] | undefined;
  if (target === previous.selectedCollectionId) {
    // Fork: turning "Include subcollections" off leaves the collection's own.
    source =
      previous.subcollectionIds.length > 0 ? current.filter(inTarget) : current;
  } else if (
    target === null ||
    collections.some((c) => c.id === target && c.isOwner !== false)
  ) {
    // The user's own collections are a subset of All Drawings.
    const all =
      previous.selectedCollectionId === undefined
        ? current
        : dashboardListCache.get(dashboardListCacheKey({ ...allDrawings }))
            ?.drawings;
    source = all?.filter(inTarget);
  } else if (target === undefined) {
    source = dashboardListCache.get(
      dashboardListCacheKey({ ...allDrawings }),
    )?.drawings;
  }
  if (!source) return null;
  return sortDrawings(
    source.filter((drawing) => matchesDrawingSearch(drawing, next.search)),
    next.sortField,
    next.sortDirection,
  );
};

const sameCollections = (a: Collection[], b: Collection[]) =>
  a === b || JSON.stringify(a) === JSON.stringify(b);

// Fork: the server lists one collection per request, so a collection shown
// with its subcollections is fetched whole, one collection at a time, and
// sorted here. 200 is the server's largest page.
const WHOLE_LIST_PAGE_SIZE = 200;
const WHOLE_LIST_CONCURRENCY = 4;

type WholeListOptions = {
  search?: string;
  sortField: DrawingSortField;
  sortDirection: SortDirection;
  /** Fork: search inside drawings too. */
  searchContent?: boolean;
  /** Called when the server could not check every candidate. */
  onContentSearchTruncated?: () => void;
  /** Called when the server refused to search inside drawings for now. */
  onContentSearchPaused?: () => void;
  /** Stops the requests still to be made and cancels the ones under way. */
  signal?: AbortSignal;
};

const abortError = () => new DOMException("Aborted", "AbortError");

const fetchWholeCollection = async (
  collectionId: string,
  {
    search,
    sortField,
    sortDirection,
    searchContent,
    onContentSearchTruncated,
    signal,
  }: WholeListOptions,
  // Shared by the requests of one listing: once the server has paused the
  // content search, the rest ask by name straight away.
  contentSearch: { paused: boolean; onPaused: () => void },
): Promise<DrawingSummary[]> => {
  let drawings: DrawingSummary[] = [];
  for (let offset = 0; ;) {
    if (signal?.aborted) throw abortError();
    const pageOffset = offset;
    const page = await withContentSearchFallback(
      !!searchContent && !contentSearch.paused,
      (inside) =>
        api.getDrawings(search, collectionId, {
          limit: WHOLE_LIST_PAGE_SIZE,
          offset: pageOffset,
          sortField,
          sortDirection,
          searchContent: inside,
          signal,
        }),
      contentSearch.onPaused,
    );
    if (page.contentSearchTruncated) onContentSearchTruncated?.();
    drawings = mergeUniqueDrawings(drawings, page.drawings);
    offset += page.drawings.length;
    if (page.drawings.length === 0 || offset >= page.totalCount) break;
  }
  return drawings;
};

/**
 * Every drawing of `collectionId` and of the given subcollections, in the
 * given order. A subcollection that has just been deleted or unshared is
 * skipped; a failure of the collection itself is thrown. With `signal`, an
 * abort rejects and no further request is made.
 */
export const fetchCollectionWithSubcollections = async (
  collectionId: string,
  subcollectionIds: readonly string[],
  options: WholeListOptions,
): Promise<DrawingSummary[]> => {
  const contentSearch = {
    paused: false,
    onPaused: () => {
      contentSearch.paused = true;
      options.onContentSearchPaused?.();
    },
  };
  let drawings = await fetchWholeCollection(
    collectionId,
    options,
    contentSearch,
  );
  for (let i = 0; i < subcollectionIds.length; i += WHOLE_LIST_CONCURRENCY) {
    if (options.signal?.aborted) throw abortError();
    const lists = await Promise.all(
      subcollectionIds.slice(i, i + WHOLE_LIST_CONCURRENCY).map((id) =>
        fetchWholeCollection(id, options, contentSearch).catch((error) => {
          if (isAccessDenied(error)) return [] as DrawingSummary[];
          throw error;
        }),
      ),
    );
    for (const list of lists) drawings = mergeUniqueDrawings(drawings, list);
  }
  return subcollectionIds.length > 0
    ? sortDrawings(drawings, options.sortField, options.sortDirection)
    : drawings;
};

/**
 * Fork: "Include subcollections". The merged list after a local change
 * (rename, move, trash, duplicate), from what the server answered: `changed`
 * are the drawings as they are now. A drawing that left the collection and
 * its subcollections is dropped, one that is new to them is added, and the
 * order is restored. Loading the list again would mean one request per
 * subcollection.
 */
export const mergeLocalDrawingChanges = (
  current: readonly DrawingSummary[],
  changed: readonly DrawingSummary[],
  view: {
    collectionId: string;
    subcollectionIds: readonly string[];
    sortField: DrawingSortField;
    sortDirection: SortDirection;
  },
): DrawingSummary[] => {
  const inView = (drawing: DrawingSummary) =>
    drawing.collectionId === view.collectionId ||
    (drawing.collectionId !== null &&
      view.subcollectionIds.includes(drawing.collectionId));
  const byId = new Map(changed.map((drawing) => [drawing.id, drawing]));
  const next: DrawingSummary[] = [];
  for (const drawing of current) {
    const update = byId.get(drawing.id);
    if (!update) {
      next.push(drawing);
      continue;
    }
    byId.delete(drawing.id);
    // Only what a rename or a move changes; the card keeps the rest.
    const merged: DrawingSummary = {
      ...drawing,
      name: update.name,
      collectionId: update.collectionId,
      updatedAt: update.updatedAt,
      version: update.version,
    };
    if (inView(merged)) next.push(merged);
  }
  for (const drawing of byId.values()) {
    if (!inView(drawing)) continue;
    // The server answers with the whole drawing; a list keeps the summary.
    const summary: DrawingSummary & Record<string, unknown> = { ...drawing };
    delete summary.elements;
    delete summary.appState;
    delete summary.files;
    delete summary.preview;
    next.push(summary);
  }
  return sortDrawings(next, view.sortField, view.sortDirection);
};

type UseDashboardDataOptions = {
  debouncedSearch: string;
  selectedCollectionId: SelectedCollectionId;
  sortField: DrawingSortField;
  sortDirection: SortDirection;
  pageSize: number;
  /** Fork: also list the drawings of the open collection's subcollections. */
  includeSubcollections?: boolean;
  /** Fork: the search also looks inside drawings (already checked for length). */
  searchContent?: boolean;
  onRefreshSuccess?: () => void;
};

export const useDashboardData = ({
  debouncedSearch,
  selectedCollectionId,
  sortField,
  sortDirection,
  pageSize,
  includeSubcollections = false,
  searchContent = false,
  onRefreshSuccess,
}: UseDashboardDataOptions) => {
  const [collections, setCollections] = useState<Collection[]>(
    () => cachedCollections,
  );
  // Fork: the subcollections of the open collection. Only the user's own
  // collections nest; the trash and shared views are not collections.
  const availableSubcollectionIds = useMemo(
    () =>
      typeof selectedCollectionId === "string" &&
      selectedCollectionId !== "trash" &&
      selectedCollectionId !== "shared"
        ? descendantCollectionIds(collections, selectedCollectionId).filter(
            (id) => id !== "trash",
          )
        : NO_SUBCOLLECTIONS,
    [collections, selectedCollectionId],
  );
  const subcollectionIds =
    includeSubcollections && availableSubcollectionIds.length > 0
      ? availableSubcollectionIds
      : NO_SUBCOLLECTIONS;
  const params: ListParams = {
    selectedCollectionId,
    search: debouncedSearch,
    sortField,
    sortDirection,
    subcollectionIds,
    searchContent,
  };
  const listKey = dashboardListCacheKey(params);
  const initialCached = dashboardListCache.get(listKey);
  const [drawings, setDrawings] = useState<DrawingSummary[]>(
    () => initialCached?.drawings ?? [],
  );
  const [totalCount, setTotalCount] = useState(
    () => initialCached?.totalCount ?? 0,
  );
  const [contentSearchTruncated, setContentSearchTruncated] = useState(
    () => initialCached?.contentSearchTruncated ?? false,
  );
  const [contentSearchPaused, setContentSearchPaused] = useState(
    () => initialCached?.contentSearchPaused ?? false,
  );
  const [isFetchingMore, setIsFetchingMore] = useState(false);
  const [isLoading, setIsLoading] = useState(() => !initialCached);
  const [shownList, setShownList] = useState({ key: listKey, params });
  const listRequestVersion = useRef(0);
  const collectionsRequestVersion = useRef(0);
  const nextOffset = useRef(initialCached?.drawings.length ?? 0);
  const pageRequestPending = useRef(false);
  const [session] = useState(() => sessionGeneration);
  const shownDrawings = useRef(drawings);
  const activeList = useRef<typeof shownList | null>(null);
  // Fork: "Include subcollections" makes one request per collection; they are
  // cancelled when the list on screen changes or the dashboard goes away.
  const mergedRequest = useRef<AbortController | null>(null);
  // True once the list on screen is the server's answer for it, with no load
  // under way: only then can a local change be merged into it.
  const listSettled = useRef(false);
  const contentSearchFlags = useRef({ truncated: false, paused: false });

  useLayoutEffect(() => {
    activeList.current = shownList;
    nextOffset.current =
      dashboardListCache.get(shownList.key)?.drawings.length ?? 0;
    pageRequestPending.current = false;
    listSettled.current = false;
    return () => {
      activeList.current = null;
      mergedRequest.current?.abort();
      mergedRequest.current = null;
    };
  }, [shownList]);

  useLayoutEffect(() => {
    shownDrawings.current = drawings;
  }, [drawings]);

  // Switch lists in the same render as the sidebar, sort or search change.
  if (shownList.key !== listKey) {
    const cached = dashboardListCache.get(listKey);
    const placeholder = cached
      ? null
      : derivePlaceholder(drawings, shownList.params, params, collections);
    setShownList({ key: listKey, params });
    setDrawings(cached?.drawings ?? placeholder ?? []);
    setTotalCount(cached?.totalCount ?? placeholder?.length ?? 0);
    setContentSearchTruncated(cached?.contentSearchTruncated ?? false);
    setContentSearchPaused(cached?.contentSearchPaused ?? false);
    setIsFetchingMore(false);
    setIsLoading(!cached);
  }

  const hasMore = drawings.length < totalCount;

  const clearShownDrawings = useCallback(() => {
    listRequestVersion.current++;
    shownDrawings.current = [];
    nextOffset.current = 0;
    pageRequestPending.current = false;
    setDrawings([]);
    setTotalCount(0);
    setIsFetchingMore(false);
    setIsLoading(false);
    onRefreshSuccess?.();
  }, [onRefreshSuccess]);

  const loadCollections = useCallback(async () => {
    if (session !== sessionGeneration || !activeList.current) return;
    const version = ++collectionsRequestVersion.current;
    const isCurrent = () =>
      session === sessionGeneration &&
      activeList.current &&
      version === collectionsRequestVersion.current;
    try {
      const next = await api.getCollections();
      if (!isCurrent()) return;
      cachedCollections = next;
      setCollections((current) =>
        sameCollections(current, next) ? current : next,
      );
    } catch (err) {
      if (!isCurrent()) return;
      if (isAccessDenied(err)) {
        cachedCollections = [];
        setCollections([]);
        evictDeniedDrawings(shownDrawings.current, () => true);
        clearShownDrawings();
      }
      console.error("Failed to fetch collections:", err);
    }
  }, [clearShownDrawings, session]);

  const loadList = useCallback(
    async (append: boolean) => {
      if (session !== sessionGeneration || activeList.current !== shownList)
        return;
      if (append && pageRequestPending.current) return;
      const version = ++listRequestVersion.current;
      const isCurrent = () =>
        session === sessionGeneration &&
        activeList.current === shownList &&
        version === listRequestVersion.current;

      pageRequestPending.current = true;
      listSettled.current = false;
      setIsFetchingMore(append);
      if (!append) setIsLoading(true);
      const requestDrawings = shownDrawings.current;
      try {
        // A switched view should fetch after any in-flight move, rename or delete.
        while (pendingDrawingMutations.size > 0) {
          await Promise.allSettled(pendingDrawingMutations);
          if (!isCurrent()) return;
        }
        const cacheRevision = listCacheRevision;
        const mutationRevision = drawingMutationRevision;
        const offset = append ? nextOffset.current : 0;
        const options = {
          limit: pageSize,
          offset,
          sortField,
          sortDirection,
          searchContent,
        };
        let result: {
          drawings: DrawingSummary[];
          totalCount: number;
          contentSearchTruncated?: boolean;
        };
        // Fork: the server paused content searches; names were searched.
        let paused = false;
        const merged = subcollectionIds.length > 0 && !!selectedCollectionId;
        if (merged && selectedCollectionId) {
          // Fork: the whole subtree in one go; there is no next page. A load
          // that this one replaces has nothing left to show: cancel it.
          mergedRequest.current?.abort();
          const controller = new AbortController();
          mergedRequest.current = controller;
          let wholeListTruncated = false;
          const all = await fetchCollectionWithSubcollections(
            selectedCollectionId,
            subcollectionIds,
            {
              search: debouncedSearch,
              sortField,
              sortDirection,
              searchContent,
              onContentSearchTruncated: () => {
                wholeListTruncated = true;
              },
              onContentSearchPaused: () => {
                paused = true;
              },
              signal: controller.signal,
            },
          );
          if (mergedRequest.current === controller) {
            mergedRequest.current = null;
          }
          result = {
            drawings: all,
            totalCount: all.length,
            contentSearchTruncated: wholeListTruncated,
          };
        } else {
          result = await withContentSearchFallback(
            searchContent,
            (inside) => {
              const listOptions = { ...options, searchContent: inside };
              return selectedCollectionId === "shared"
                ? api.getSharedDrawings(debouncedSearch, listOptions)
                : api.getDrawings(
                    debouncedSearch,
                    selectedCollectionId,
                    listOptions,
                  );
            },
            () => {
              paused = true;
            },
          );
        }
        if (!isCurrent() || mutationRevision !== drawingMutationRevision)
          return;
        const next = append
          ? mergeUniqueDrawings(shownDrawings.current, result.drawings)
          : result.drawings;
        const truncated = result.contentSearchTruncated === true;
        if (cacheRevision === listCacheRevision) {
          writeDashboardListCache(listKey, {
            drawings: next,
            totalCount: result.totalCount,
            collectionId: selectedCollectionId,
            contentSearchTruncated: truncated,
            contentSearchPaused: paused,
          });
        }
        shownDrawings.current = next;
        contentSearchFlags.current = { truncated, paused };
        listSettled.current = true;
        setDrawings(next);
        setTotalCount(result.totalCount);
        setContentSearchTruncated(truncated);
        setContentSearchPaused(paused);
        nextOffset.current = offset + result.drawings.length;
        if (!append) onRefreshSuccess?.();
      } catch (err) {
        if (session !== sessionGeneration) return;
        const current = isCurrent();
        const otherCollection =
          activeList.current?.params.selectedCollectionId !==
          selectedCollectionId;
        if (
          isAccessDenied(err) &&
          (current || otherCollection || !activeList.current)
        ) {
          const evictedIds = evictDeniedDrawings(
            current ? shownDrawings.current : requestDrawings,
            (snapshot) => snapshot.collectionId === selectedCollectionId,
          );
          if (current) {
            clearShownDrawings();
          } else if (activeList.current) {
            const visible = shownDrawings.current;
            const remaining = visible.filter(
              (drawing) => !evictedIds.has(drawing.id),
            );
            if (remaining.length < visible.length) {
              shownDrawings.current = remaining;
              setDrawings(remaining);
              setTotalCount(
                (count) => count - (visible.length - remaining.length),
              );
            }
          }
        }
        if (current) console.error("Failed to fetch drawings:", err);
      } finally {
        if (isCurrent()) {
          pageRequestPending.current = false;
          setIsFetchingMore(false);
          setIsLoading(false);
        }
      }
    },
    [
      shownList,
      session,
      listKey,
      debouncedSearch,
      selectedCollectionId,
      subcollectionIds,
      searchContent,
      pageSize,
      sortField,
      sortDirection,
      onRefreshSuccess,
      clearShownDrawings,
    ],
  );

  const refreshDrawings = useCallback(() => loadList(false), [loadList]);
  const currentLoader = useRef(refreshDrawings);
  useLayoutEffect(() => {
    currentLoader.current = refreshDrawings;
  }, [refreshDrawings]);

  const refreshCurrentDrawings = useCallback(() => currentLoader.current(), []);

  /**
   * Fork: "Include subcollections". Puts the server's answer to a local
   * change into the merged list on screen instead of loading every
   * subcollection again. False when that cannot be done (another kind of
   * list, a search, or a load under way): the caller then reloads, as the
   * other lists always do.
   */
  const applyLocalDrawingChanges = useCallback(
    (changed: DrawingSummary[]): boolean => {
      const list = activeList.current;
      if (!list || session !== sessionGeneration) return false;
      const { params } = list;
      if (
        params.subcollectionIds.length === 0 ||
        typeof params.selectedCollectionId !== "string" ||
        // What matches a search is for the server to say.
        params.search.trim() !== "" ||
        !listSettled.current ||
        pendingDrawingMutations.size > 0
      ) {
        return false;
      }
      const next = mergeLocalDrawingChanges(shownDrawings.current, changed, {
        collectionId: params.selectedCollectionId,
        subcollectionIds: params.subcollectionIds,
        sortField: params.sortField,
        sortDirection: params.sortDirection,
      });
      shownDrawings.current = next;
      setDrawings(next);
      setTotalCount(next.length);
      writeDashboardListCache(list.key, {
        drawings: next,
        totalCount: next.length,
        collectionId: params.selectedCollectionId,
        contentSearchTruncated: contentSearchFlags.current.truncated,
        contentSearchPaused: contentSearchFlags.current.paused,
      });
      // As after a reload of the list.
      onRefreshSuccess?.();
      return true;
    },
    [session, onRefreshSuccess],
  );
  const refreshData = useCallback(async () => {
    await Promise.all([refreshCurrentDrawings(), loadCollections()]);
  }, [loadCollections, refreshCurrentDrawings]);

  const fetchMore = useCallback(async () => {
    if (!hasMore || isLoading || pendingDrawingMutations.size > 0) return;
    await loadList(true);
  }, [hasMore, isLoading, loadList]);

  useEffect(() => {
    void loadCollections();
    // The sidebar creates and moves collections without going through here.
    return subscribeCollectionsChanged(() => void loadCollections());
  }, [loadCollections]);

  useEffect(() => {
    void refreshDrawings();
  }, [refreshDrawings]);

  return {
    listKey,
    drawings,
    setDrawings,
    collections,
    setCollections,
    availableSubcollectionIds,
    subcollectionIds,
    totalCount,
    setTotalCount,
    contentSearchTruncated,
    contentSearchPaused,
    applyLocalDrawingChanges,
    isFetchingMore,
    isLoading,
    hasMore,
    refreshData,
    refreshDrawings,
    refreshCurrentDrawings,
    fetchMore,
  };
};
