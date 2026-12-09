import { useCallback, useEffect, useState } from "react";
import type { MutableRefObject } from "react";
import { CaptureUpdateAction, newElementWith } from "@excalidraw/excalidraw";
import { getSlides, slideOrderChanges, slideRevisions } from "./slides";
import type { PresentationScene } from "./renderSlide";
import type { Slide } from "./slides";

type Presenting = {
  scene: PresentationScene;
  slides: Slide[];
  startIndex: number;
};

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

  useEffect(() => {
    const api = excalidrawAPIRef.current;
    if (!isPanelOpen || !isReady || !api) return;
    let last: string | null = null;
    const sync = (elements: readonly any[]) => {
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
    return api.onChange((elements: readonly any[]) => sync(elements));
  }, [excalidrawAPIRef, isPanelOpen, isReady]);

  const present = useCallback(
    (startIndex: number) => {
      const scene = getScene();
      if (!scene) return;
      const deck = getSlides(scene.elements);
      if (deck.length === 0) return;
      setIsPanelOpen(false);
      setPresenting({ scene, slides: deck, startIndex });
    },
    [getScene],
  );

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
      const elements: readonly any[] = api.getSceneElementsIncludingDeleted();
      const changes = slideOrderChanges(elements, orderedIds);
      if (changes.size === 0) return;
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
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
    },
    [canEdit, excalidrawAPIRef],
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
    stopPresenting: useCallback(() => setPresenting(null), []),
    goTo,
    reorder,
  };
};
