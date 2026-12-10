import { useCallback, useEffect, useRef, useState } from "react";
import type { MutableRefObject } from "react";
import {
  CaptureUpdateAction,
  convertToExcalidrawElements,
  newElementWith,
} from "@excalidraw/excalidraw";
import {
  duplicateSlideOrderChanges,
  getSlides,
  nextSlidePlacement,
  parsePresentationLink,
  slideNotes,
  slideOrderChanges,
  slideRevisions,
  withSlideNotes,
  withoutPresentationParams,
} from "./slides";
import {
  flushPendingNotes,
  registerNotesSaver,
  registerPanelActions,
} from "./notesSaver";
import { withSlideReveal } from "./reveal";
import type { PresentationScene } from "./renderSlide";
import type { Slide } from "./slides";

type Presenting = {
  /** The drawing as the deck last saw it; it follows the canvas. */
  scene: PresentationScene;
  slides: Slide[];
  /** `slideRevisions` of that deck: what a change is compared with. */
  signature: string;
  startIndex: number;
  /** Seconds per slide when the link asked to advance on its own. */
  autoAdvance: number | null;
};

// How long a `?present=1` link waits for the scene to have frames.
const LINK_START_WAIT_MS = 5000;
// Fork: how long after a change of the canvas the deck on screen follows it.
const FOLLOW_DELAY_MS = 300;

/**
 * State of the slides panel and of present mode. The list of slides follows
 * the canvas while the panel is open.
 */
export const usePresentation = (
  excalidrawAPIRef: MutableRefObject<any>,
  canEdit: boolean,
  isReady: boolean,
) => {
  const [isPanelOpen, setIsPanelOpen] = useState(false);
  const [slides, setSlides] = useState<Slide[]>([]);
  const [revisions, setRevisions] = useState<Record<string, string>>({});
  const [presenting, setPresenting] = useState<Presenting | null>(null);

  const getScene = useCallback((): PresentationScene | null => {
    const api = excalidrawAPIRef.current;
    if (!api) return null;
    return {
      elements: api.getSceneElements(),
      appState: api.getAppState(),
      files: api.getFiles() || {},
    };
  }, [excalidrawAPIRef]);

  const applyOrders = useCallback(
    (
      changes: Map<string, number>,
      captureUpdate: (typeof CaptureUpdateAction)[keyof typeof CaptureUpdateAction],
    ) => {
      const api = excalidrawAPIRef.current;
      if (!api || changes.size === 0) return;
      const elements: readonly any[] = api.getSceneElementsIncludingDeleted();
      api.updateScene({
        elements: elements.map((element) =>
          changes.has(element.id)
            ? newElementWith(element, {
                customData: {
                  ...element.customData,
                  slideOrder: changes.get(element.id),
                },
              })
            : element,
        ),
        captureUpdate,
      });
    },
    [excalidrawAPIRef],
  );

  useEffect(() => {
    const api = excalidrawAPIRef.current;
    if (!isPanelOpen || !isReady || !api) return;
    let last: string | null = null;
    let renumbering: ReturnType<typeof setTimeout> | null = null;
    // Fork: pasted and templated frames bring the order number they had. Two
    // frames with one number are renumbered, outside undo: it is a repair,
    // not something the user did. Done after the change that showed it.
    const renumberDuplicates = (elements: readonly any[]) => {
      if (!canEdit || renumbering !== null) return;
      if (duplicateSlideOrderChanges(elements).size === 0) return;
      renumbering = setTimeout(() => {
        renumbering = null;
        applyOrders(
          duplicateSlideOrderChanges(api.getSceneElementsIncludingDeleted()),
          CaptureUpdateAction.NEVER,
        );
      }, 0);
    };
    const sync = (elements: readonly any[]) => {
      renumberDuplicates(elements);
      const deck = getSlides(elements);
      const perSlide = slideRevisions(elements, deck);
      const signature = perSlide.join("|");
      if (signature === last) return;
      last = signature;
      setSlides(deck);
      setRevisions(
        Object.fromEntries(deck.map((slide, i) => [slide.id, perSlide[i]])),
      );
    };
    sync(api.getSceneElements());
    const unsubscribe = api.onChange((elements: readonly any[]) =>
      sync(elements),
    );
    return () => {
      unsubscribe();
      if (renumbering !== null) clearTimeout(renumbering);
    };
  }, [applyOrders, canEdit, excalidrawAPIRef, isPanelOpen, isReady]);

  const present = useCallback(
    (startIndex: number, autoAdvance: number | null = null) => {
      // Fork: notes still waiting for their timer are part of the deck.
      flushPendingNotes();
      const scene = getScene();
      if (!scene) return false;
      const deck = getSlides(scene.elements);
      if (deck.length === 0) return false;
      setIsPanelOpen(false);
      setPresenting({
        scene,
        slides: deck,
        signature: slideRevisions(scene.elements, deck).join("|"),
        startIndex,
        autoAdvance,
      });
      return true;
    },
    [getScene],
  );

  // Fork: the deck follows the drawing while it is presented. The canvas
  // reports every move of the pointer, so a change only starts a timer; when
  // it fires the slides are compared, and the deck is replaced only if a
  // frame or something on one changed. A drawing left without frames keeps
  // the deck it had.
  const isPresenting = presenting !== null;
  useEffect(() => {
    const api = excalidrawAPIRef.current;
    if (!isPresenting || !api) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const follow = () => {
      timer = null;
      const scene = getScene();
      if (!scene) return;
      const deck = getSlides(scene.elements);
      if (deck.length === 0) return;
      const signature = slideRevisions(scene.elements, deck).join("|");
      setPresenting((current) =>
        !current || current.signature === signature
          ? current
          : { ...current, scene, slides: deck, signature },
      );
    };
    const schedule = () => {
      if (timer === null) timer = setTimeout(follow, FOLLOW_DELAY_MS);
    };
    // Whatever changed between the start and this subscription.
    schedule();
    const unsubscribe = api.onChange(schedule);
    return () => {
      unsubscribe();
      if (timer !== null) clearTimeout(timer);
    };
  }, [excalidrawAPIRef, getScene, isPresenting]);

  // Fork: a link with `?present=1` starts the presentation by itself, once
  // the editor is up and the scene has frames. The address bar is read, not
  // the router: leaving present mode cleans it without the router knowing.
  const startedFromLinkRef = useRef(false);
  useEffect(() => {
    const api = excalidrawAPIRef.current;
    if (!isReady || !api || startedFromLinkRef.current) return;
    const link = parsePresentationLink(window.location.search);
    if (!link) return;
    let unsubscribe: (() => void) | null = null;
    const stop = () => {
      unsubscribe?.();
      unsubscribe = null;
      clearTimeout(giveUp);
    };
    const start = () => {
      if (startedFromLinkRef.current) return;
      if (!present(link.startIndex, link.autoAdvance)) return;
      startedFromLinkRef.current = true;
      stop();
    };
    const giveUp = setTimeout(stop, LINK_START_WAIT_MS);
    unsubscribe = api.onChange(start);
    const first = setTimeout(start, 0);
    return () => {
      clearTimeout(first);
      stop();
    };
  }, [excalidrawAPIRef, isReady, present]);

  const stopPresenting = useCallback(() => {
    setPresenting(null);
    const clean = withoutPresentationParams(window.location.href);
    if (clean !== window.location.href)
      window.history.replaceState(window.history.state, "", clean);
  }, []);

  const goTo = useCallback(
    (slideId: string) => {
      const api = excalidrawAPIRef.current;
      const frame = api
        ?.getSceneElements()
        .find((element: any) => element.id === slideId);
      if (frame)
        api.scrollToContent(frame, { fitToViewport: true, animate: true });
    },
    [excalidrawAPIRef],
  );

  const reorder = useCallback(
    (orderedIds: string[]) => {
      const api = excalidrawAPIRef.current;
      if (!api || !canEdit) return;
      applyOrders(
        slideOrderChanges(api.getSceneElementsIncludingDeleted(), orderedIds),
        CaptureUpdateAction.IMMEDIATELY,
      );
    },
    [applyOrders, canEdit, excalidrawAPIRef],
  );

  // Fork: speaker notes. Typing writes with EVENTUALLY, which leaves the
  // change out of undo until the next captured one; the write that ends an
  // edit (blur, closing the panel) is that captured one, so a whole edit of
  // the notes is a single undo step.
  const saveNotes = useCallback(
    (slideId: string, notes: string, commit: boolean) => {
      const api = excalidrawAPIRef.current;
      if (!api || !canEdit) return;
      const elements: readonly any[] = api.getSceneElementsIncludingDeleted();
      const frame = elements.find((element) => element.id === slideId);
      if (!frame || frame.type !== "frame" || frame.isDeleted) return;
      const customData = withSlideNotes(frame.customData, notes);
      if (!commit && slideNotes(frame) === slideNotes({ ...frame, customData }))
        return;
      api.updateScene({
        elements: elements.map((element) =>
          element.id === slideId
            ? newElementWith(element, { customData })
            : element,
        ),
        captureUpdate: commit
          ? CaptureUpdateAction.IMMEDIATELY
          : CaptureUpdateAction.EVENTUALLY,
      });
    },
    [canEdit, excalidrawAPIRef],
  );
  useEffect(
    () => registerNotesSaver(getScene, saveNotes),
    [getScene, saveNotes],
  );

  // Fork: "Reveal step by step" of a slide, kept in its frame like the notes.
  const setReveal = useCallback(
    (slideId: string, on: boolean) => {
      const api = excalidrawAPIRef.current;
      if (!api || !canEdit) return;
      const elements: readonly any[] = api.getSceneElementsIncludingDeleted();
      api.updateScene({
        elements: elements.map((element) =>
          element.id === slideId && element.type === "frame"
            ? newElementWith(element, {
                customData: withSlideReveal(element.customData, on),
              })
            : element,
        ),
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
    },
    [canEdit, excalidrawAPIRef],
  );

  // Fork: "Add slide". An empty frame after the last slide, last in the
  // deck, then shown on the canvas. One change, so one undo step.
  const addSlide = useCallback(() => {
    const api = excalidrawAPIRef.current;
    if (!api || !canEdit) return;
    const elements: readonly any[] = api.getSceneElementsIncludingDeleted();
    const state = api.getAppState();
    const zoom = state.zoom?.value || 1;
    const place = nextSlidePlacement(elements, {
      // An empty deck starts in the middle of what the canvas shows.
      x: Math.round((state.width || 0) / 2 / zoom - (state.scrollX || 0) - 640),
      y: Math.round(
        (state.height || 0) / 2 / zoom - (state.scrollY || 0) - 360,
      ),
    });
    const [made] = convertToExcalidrawElements([
      { type: "frame", children: [], ...place },
    ]);
    if (!made) return;
    // The frame's box is set again: the library works one out from the
    // frame's children, and this one has none.
    const frame = newElementWith(made as any, { ...place, name: null });
    const orders = slideOrderChanges(
      [...elements, frame],
      [...getSlides(elements).map((slide) => slide.id), frame.id],
    );
    api.updateScene({
      elements: [...elements, frame].map((element) =>
        orders.has(element.id)
          ? newElementWith(element, {
              customData: {
                ...element.customData,
                slideOrder: orders.get(element.id),
              },
            })
          : element,
      ),
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    api.scrollToContent(frame, { fitToViewport: true, animate: true });
  }, [canEdit, excalidrawAPIRef]);
  useEffect(
    () => registerPanelActions(getScene, { setReveal, addSlide }),
    [addSlide, getScene, setReveal],
  );

  return {
    isPanelOpen,
    openPanel: useCallback(() => setIsPanelOpen(true), []),
    closePanel: useCallback(() => setIsPanelOpen(false), []),
    slides,
    revisions,
    getScene,
    presenting,
    present,
    stopPresenting,
    goTo,
    reorder,
    saveNotes,
    setReveal,
    addSlide,
  };
};
