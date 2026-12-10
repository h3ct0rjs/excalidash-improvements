import { useCallback, useEffect, useRef, useState } from "react";
import type { MutableRefObject } from "react";
import { CaptureUpdateAction, newElementWith } from "@excalidraw/excalidraw";
import {
  duplicateSlideOrderChanges,
  getSlides,
  parsePresentationLink,
  slideNotes,
  slideOrderChanges,
  slideRevisions,
  withSlideNotes,
  withoutPresentationParams,
} from "./slides";
import { registerNotesSaver } from "./notesSaver";
import type { PresentationScene } from "./renderSlide";
import type { Slide } from "./slides";

type Presenting = {
  scene: PresentationScene;
  slides: Slide[];
  startIndex: number;
  /** Seconds per slide when the link asked to advance on its own. */
  autoAdvance: number | null;
};

// How long a `?present=1` link waits for the scene to have frames.
const LINK_START_WAIT_MS = 5000;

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
      const scene = getScene();
      if (!scene) return false;
      const deck = getSlides(scene.elements);
      if (deck.length === 0) return false;
      setIsPanelOpen(false);
      setPresenting({ scene, slides: deck, startIndex, autoAdvance });
      return true;
    },
    [getScene],
  );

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
  };
};
