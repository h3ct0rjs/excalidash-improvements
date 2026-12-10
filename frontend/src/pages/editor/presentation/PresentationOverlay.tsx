import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  ChevronLeft,
  ChevronRight,
  Maximize,
  MonitorSpeaker,
  Pointer,
  X,
} from "lucide-react";
import clsx from "clsx";
import { LaserLayer } from "./LaserLayer";
import { prefersReducedMotion } from "./motion";
import { openPresenterWindow } from "./presenterPopup";
import { PresenterWindow } from "./PresenterWindow";
import {
  applyRevealMove,
  clampRevealPosition,
  followSlideIndex,
  isRevealEnd,
  isRevealSlide,
  revealStepCount,
  revealUnits,
  revealedIds,
} from "./reveal";
import { RevealSlide } from "./RevealSlide";
import { SlideSvg } from "./SlideSvg";
import { presentationKeyAction, slideRevisions } from "./slides";
import type { PresentationScene } from "./renderSlide";
import type { PresentationAction, Slide, SlideMove } from "./slides";

type PresentationOverlayProps = {
  /** The drawing being presented; a new one when a slide changed. */
  scene: PresentationScene;
  slides: Slide[];
  startIndex: number;
  /** Seconds each slide stays before the next; stops at the last slide. */
  autoAdvance?: number | null;
  dark: boolean;
  onExit: () => void;
  /** Gets the focus back when the presentation ends. */
  returnFocusRef?: React.RefObject<HTMLElement>;
};

const FADE_MS = 200;
const POPUP_BLOCKED = "Allow pop-ups to open the presenter view";
const NOTICE_MS = 6000;
// More steps than this are counted with numbers, not with dots.
const MAX_STEP_DOTS = 12;

/**
 * One showing of a slide: a new one each time, so it is drawn anew. `step`
 * is how far a slide that is revealed step by step has got.
 */
type Showing = { index: number; step: number; serial: number };
type View = Showing & { leaving: Showing | null };

/**
 * Fork: one layer of the cross-fade between slides. It fades in when it is
 * put on screen and out once it is the slide being left. The animation only
 * touches the opacity, so nothing waits for it.
 */
const SlideLayer: React.FC<{
  leaving: boolean;
  fade: boolean;
  children: React.ReactNode;
}> = ({ leaving, fade, children }) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = ref.current;
    if (!fade || !node?.animate) return;
    const animation = node.animate(
      leaving
        ? [{ opacity: 1 }, { opacity: 0 }]
        : [{ opacity: 0 }, { opacity: 1 }],
      { duration: FADE_MS, easing: "ease-in-out", fill: "forwards" },
    );
    return () => animation.cancel();
  }, [fade, leaving]);
  return (
    <div
      ref={ref}
      className="absolute inset-0"
      aria-hidden={leaving || undefined}
      data-slide-layer={leaving ? "leaving" : "current"}
    >
      {children}
    </div>
  );
};

/**
 * Present mode: one slide at a time over the whole screen. Each slide is
 * drawn anew when it is shown, so its animations start from the beginning.
 */
export const PresentationOverlay: React.FC<PresentationOverlayProps> = ({
  scene,
  slides,
  startIndex,
  autoAdvance = null,
  dark,
  onExit,
  returnFocusRef,
}) => {
  const [view, setView] = useState<View>(() => ({
    index: Math.min(Math.max(0, startIndex), slides.length - 1),
    step: 0,
    serial: 0,
    leaving: null,
  }));
  const [laser, setLaser] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  // Fork: the deck follows the drawing. The slides read the scene through a
  // function that stays the same, and each is drawn again only when its own
  // revision changes: an edit elsewhere does not restart its animations.
  // Set in a layout effect, which runs before the slides' own effects.
  const sceneRef = useRef(scene);
  useLayoutEffect(() => {
    sceneRef.current = scene;
  }, [scene]);
  const getScene = useCallback(() => sceneRef.current, []);

  // Per slide: its revision, and for a slide revealed step by step its units.
  const deck = useMemo(() => {
    const revisions = slideRevisions(scene.elements, slides);
    return slides.map((slide, at) => {
      const units = isRevealSlide(slide.frame)
        ? revealUnits(scene.elements, slide.id)
        : [];
      return {
        revision: revisions[at],
        units,
        steps: revealStepCount(slide.frame, units.length),
      };
    });
  }, [scene, slides]);
  // The same array while the numbers are the same, so the handlers below
  // (and the auto-advance timer) are not made anew by every edit.
  const countsKey = deck.map((entry) => entry.steps).join(",");
  const counts = useMemo(
    () => (countsKey === "" ? [] : countsKey.split(",").map(Number)),
    [countsKey],
  );

  // The deck changed: stay on the same frame wherever it is now. A slide
  // that was deleted gives way to the one that took its place.
  const [seenSlides, setSeenSlides] = useState(slides);
  if (slides !== seenSlides) {
    setSeenSlides(slides);
    const before = seenSlides.map((entry) => entry.id);
    const after = slides.map((entry) => entry.id);
    const nextIndex = followSlideIndex(before, after, view.index);
    const same = after[nextIndex] === before[view.index];
    if (nextIndex !== view.index || !same || view.leaving)
      setView({
        index: nextIndex,
        step: same ? view.step : 0,
        serial: same ? view.serial : view.serial + 1,
        leaving: null,
      });
  }
  // A step that no longer exists (its element was deleted) is the last one.
  const { slide: index, step } = clampRevealPosition(
    { slide: view.index, step: view.step },
    counts,
  );
  const steps = deck[index]?.steps ?? 1;
  const atEnd = isRevealEnd({ slide: index, step }, counts);

  // Fork: the presenter view, a second window for the speaker. It is opened
  // straight from the key or the click, which is what lets a browser allow
  // the pop-up. The ref is what event handlers read; the state draws it.
  const presenterRef = useRef<Window | null>(null);
  const [presenter, setPresenter] = useState<Window | null>(null);
  // Shown on the slide: toasts are not part of what is full screen.
  const [notice, setNotice] = useState<string | null>(null);

  const closePresenter = useCallback(() => {
    presenterRef.current?.close();
    presenterRef.current = null;
    setPresenter(null);
  }, []);

  const togglePresenter = useCallback(() => {
    if (presenterRef.current && !presenterRef.current.closed) {
      closePresenter();
      return;
    }
    const opened = openPresenterWindow();
    presenterRef.current = opened;
    setPresenter(opened);
    setNotice(opened ? null : POPUP_BLOCKED);
  }, [closePresenter]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  // Leaving present mode takes the presenter window with it.
  useEffect(
    () => () => {
      presenterRef.current?.close();
      presenterRef.current = null;
    },
    [],
  );

  // Fork: opening a window ends full screen in most browsers, so there is a
  // way back into it (F or the toolbar button).
  const toggleFullscreen = useCallback(() => {
    const root = rootRef.current;
    if (!root) return;
    if (document.fullscreenElement === root)
      document.exitFullscreen().catch(() => {});
    else root.requestFullscreen?.().catch(() => {});
  }, []);

  const run = useCallback(
    (action: PresentationAction) => {
      if (action === "exit") {
        onExit();
        return;
      }
      if (action === "laser") {
        setLaser((on) => !on);
        return;
      }
      if (action === "presenter") {
        togglePresenter();
        return;
      }
      if (action === "fullscreen") {
        toggleFullscreen();
        return;
      }
      // Under reduced motion the slide is simply replaced.
      const fade = !prefersReducedMotion();
      setView((current) => {
        const from = clampRevealPosition(
          { slide: current.index, step: current.step },
          counts,
        );
        const to = applyRevealMove(action, from, counts);
        // Fork: a step of the same slide adds to what is shown or takes
        // from it; the slide is not drawn anew.
        if (to.slide === current.index)
          return to.step === current.step
            ? current
            : { ...current, step: to.step };
        return {
          index: to.slide,
          step: to.step,
          serial: current.serial + 1,
          leaving: fade
            ? { index: current.index, step: from.step, serial: current.serial }
            : null,
        };
      });
    },
    [counts, onExit, toggleFullscreen, togglePresenter],
  );
  const move = useCallback((action: SlideMove) => run(action), [run]);

  // The slide being left is dropped when the fade is over. Moving on before
  // that replaces it at once, so quick key presses are never held back.
  useEffect(() => {
    if (!view.leaving) return;
    const serial = view.serial;
    const timer = setTimeout(
      () =>
        setView((current) =>
          current.serial === serial ? { ...current, leaving: null } : current,
        ),
      FADE_MS,
    );
    return () => clearTimeout(timer);
  }, [view.leaving, view.serial]);

  // Fork: `&auto=SECONDS` in a presentation link. Every slide, and every
  // step of a slide revealed step by step, gets its full time, also after
  // moving by hand, and the last one stays.
  useEffect(() => {
    if (!autoAdvance || atEnd) return;
    const timer = setTimeout(() => run("next"), autoAdvance * 1000);
    return () => clearTimeout(timer);
  }, [atEnd, autoAdvance, index, run, step]);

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
      else if (presenterRef.current) {
        // Fork: the presenter window took full screen away, or the speaker
        // left it with F; the presentation goes on, and Esc still ends it.
        entered = false;
      } else if (entered) onExit();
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
  const revealed = steps > 1 ? revealedIds(deck[index].units, step) : undefined;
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
        ref={stageRef}
        data-testid="presentation-stage"
        // Fork: "step/steps" on a slide that is revealed step by step.
        data-reveal-step={steps > 1 ? `${step + 1}/${steps}` : undefined}
        className={clsx("relative h-full w-full", laser && "cursor-none")}
        // With the laser on, a click points at something: it is not "next".
        onClick={() => {
          if (!laser) run("next");
        }}
      >
        {[view.leaving, view].map((showing) => {
          const shown = showing && slides[showing.index];
          const entry = showing && deck[showing.index];
          if (!showing || !shown || !entry) return null;
          return (
            <SlideLayer
              key={showing.serial}
              leaving={showing !== view}
              fade={view.leaving !== null}
            >
              {entry.steps > 1 ? (
                <RevealSlide
                  getScene={getScene}
                  frameId={shown.id}
                  frameRevision={`${shown.frame.version ?? 0}`}
                  dark={dark}
                  animated
                  units={entry.units}
                  step={
                    showing === view
                      ? step
                      : Math.min(showing.step, entry.steps - 1)
                  }
                  label={shown.title}
                  className="h-full w-full"
                />
              ) : (
                <SlideSvg
                  getScene={getScene}
                  frameId={shown.id}
                  revision={entry.revision}
                  dark={dark}
                  animated
                  label={shown.title}
                  className="h-full w-full"
                />
              )}
            </SlideLayer>
          );
        })}
        {laser ? <LaserLayer targetRef={stageRef} /> : null}
      </div>
      <p className="sr-only" aria-live="polite">
        Slide {index + 1} of {slides.length}: {slide.title}
        {steps > 1 ? `, step ${step + 1} of ${steps}` : ""}
      </p>
      {notice ? (
        <p
          role="alert"
          data-testid="presentation-notice"
          className="absolute left-1/2 top-4 z-20 -translate-x-1/2 rounded-lg bg-black/80 px-4 py-2 text-sm text-white"
        >
          {notice}
        </p>
      ) : null}
      {presenter ? (
        <PresenterWindow
          target={presenter}
          getScene={getScene}
          slides={slides}
          revisions={deck.map((entry) => entry.revision)}
          index={index}
          step={step}
          steps={steps}
          revealed={revealed}
          atEnd={atEnd}
          dark={dark}
          onMove={move}
          onExit={onExit}
          onClose={closePresenter}
        />
      ) : null}
      <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-xl bg-black/70 px-2 py-1.5 opacity-40 transition-opacity focus-within:opacity-100 hover:opacity-100 group-hover:opacity-100">
        <button
          type="button"
          className={button}
          onClick={() => run("previous")}
          disabled={index === 0 && step === 0}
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
        {steps > 1 ? (
          // Fork: how far the slide's step-by-step reveal has got.
          <span
            data-testid="reveal-steps"
            aria-hidden="true"
            title={`Step ${step + 1} of ${steps}`}
            className="flex items-center gap-1 px-1 font-mono text-xs text-white/80"
          >
            {steps > MAX_STEP_DOTS
              ? `${step + 1}/${steps}`
              : Array.from({ length: steps }, (_, at) => (
                  <span
                    key={at}
                    className={clsx(
                      "h-1.5 w-1.5 rounded-full",
                      at <= step ? "bg-white" : "bg-white/30",
                    )}
                  />
                ))}
          </span>
        ) : null}
        <button
          type="button"
          className={button}
          onClick={() => run("next")}
          disabled={atEnd}
          aria-label="Next slide"
        >
          <ChevronRight size={20} />
        </button>
        <span className="mx-1 h-5 w-px bg-white/30" />
        <button
          type="button"
          className={clsx(button, laser && "bg-white/25 text-red-400")}
          onClick={() => run("laser")}
          aria-pressed={laser}
          aria-label="Laser pointer"
          title="Laser pointer (L)"
        >
          <Pointer size={18} />
        </button>
        <button
          type="button"
          className={clsx(button, presenter && "bg-white/25")}
          onClick={() => run("presenter")}
          aria-pressed={presenter !== null}
          aria-label="Presenter view"
          title="Presenter view: next slide, notes and timer in a second window (P)"
        >
          <MonitorSpeaker size={18} />
        </button>
        <button
          type="button"
          className={button}
          onClick={() => run("fullscreen")}
          aria-label="Full screen"
          title="Full screen (F)"
        >
          <Maximize size={18} />
        </button>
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
