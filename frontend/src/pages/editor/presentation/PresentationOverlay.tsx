import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { SlideSvg } from "./SlideSvg";
import { applyPresentationAction, presentationKeyAction } from "./slides";
import type { PresentationScene } from "./renderSlide";
import type { PresentationAction, Slide } from "./slides";

type PresentationOverlayProps = {
  /** The drawing as it was when the presentation started. */
  scene: PresentationScene;
  slides: Slide[];
  startIndex: number;
  dark: boolean;
  onExit: () => void;
  /** Gets the focus back when the presentation ends. */
  returnFocusRef?: React.RefObject<HTMLElement>;
};

/**
 * Present mode: one slide at a time over the whole screen. Each slide is
 * drawn anew when it is shown, so its animations start from the beginning.
 */
export const PresentationOverlay: React.FC<PresentationOverlayProps> = ({
  scene,
  slides,
  startIndex,
  dark,
  onExit,
  returnFocusRef,
}) => {
  const [index, setIndex] = useState(() =>
    Math.min(Math.max(0, startIndex), slides.length - 1),
  );
  const rootRef = useRef<HTMLDivElement>(null);
  const getScene = useCallback(() => scene, [scene]);

  const run = useCallback(
    (action: PresentationAction) => {
      if (action === "exit") {
        onExit();
        return;
      }
      setIndex((current) =>
        applyPresentationAction(action, current, slides.length),
      );
    },
    [onExit, slides.length],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const root = rootRef.current;
      // Browser shortcuts (reload, zoom, ...) keep working.
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === "Tab") {
        // Keep the focus on the presentation's own controls.
        const stops = root
          ? Array.from(root.querySelectorAll<HTMLElement>("button:enabled"))
          : [];
        if (stops.length === 0) return;
        const at = stops.indexOf(document.activeElement as HTMLElement);
        const next = event.shiftKey
          ? at <= 0
            ? stops.length - 1
            : at - 1
          : at === stops.length - 1
            ? 0
            : at + 1;
        event.preventDefault();
        stops[next].focus();
        return;
      }
      const onButton =
        event.target instanceof Element && !!event.target.closest("button");
      const action = presentationKeyAction(event.key, onButton);
      // The editor underneath must not see any key.
      event.stopPropagation();
      if (!action) return;
      event.preventDefault();
      run(action);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [run]);

  // Full screen is a nicety: the presentation works without it, for example
  // where the browser refuses the request.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    root.focus();
    let entered = false;
    const onChange = () => {
      if (document.fullscreenElement === root) entered = true;
      else if (entered) onExit();
    };
    document.addEventListener("fullscreenchange", onChange);
    root.requestFullscreen?.().catch(() => {});
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      if (document.fullscreenElement === root)
        document.exitFullscreen().catch(() => {});
    };
  }, [onExit]);

  useEffect(() => {
    const target = returnFocusRef?.current;
    return () => target?.focus();
  }, [returnFocusRef]);

  const slide = slides[index];
  if (!slide) return null;
  const button =
    "flex h-9 w-9 items-center justify-center rounded-lg text-white hover:bg-white/20 disabled:opacity-30 disabled:hover:bg-transparent";

  return createPortal(
    <div
      ref={rootRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label="Presentation"
      data-presenting=""
      className="group fixed inset-0 z-[300] flex items-center justify-center bg-black outline-none"
    >
      <div
        className="flex h-full w-full items-center justify-center"
        onClick={() => run("next")}
      >
        <SlideSvg
          key={slide.id}
          getScene={getScene}
          frameId={slide.id}
          revision=""
          dark={dark}
          animated
          label={slide.title}
          className="h-full w-full"
        />
      </div>
      <p className="sr-only" aria-live="polite">
        Slide {index + 1} of {slides.length}: {slide.title}
      </p>
      <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-xl bg-black/70 px-2 py-1.5 opacity-40 transition-opacity focus-within:opacity-100 hover:opacity-100 group-hover:opacity-100">
        <button
          type="button"
          className={button}
          onClick={() => run("previous")}
          disabled={index === 0}
          aria-label="Previous slide"
        >
          <ChevronLeft size={20} />
        </button>
        <span
          className="min-w-[4rem] text-center font-mono text-sm text-white"
          data-testid="slide-counter"
        >
          {index + 1} / {slides.length}
        </span>
        <button
          type="button"
          className={button}
          onClick={() => run("next")}
          disabled={index === slides.length - 1}
          aria-label="Next slide"
        >
          <ChevronRight size={20} />
        </button>
        <span className="mx-1 h-5 w-px bg-white/30" />
        <button
          type="button"
          className={button}
          onClick={onExit}
          aria-label="Exit presentation"
          title="Exit (Esc)"
        >
          <X size={18} />
        </button>
      </div>
    </div>,
    document.body,
  );
};
