import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { SlideSvg } from "./SlideSvg";
import { formatElapsed, hasSlideNotes, presenterKeyAction } from "./slides";
import type { PresentationScene } from "./renderSlide";
import type { Slide, SlideMove } from "./slides";

// Fork: the presenter view. A second window, for the speaker's own screen,
// with the current slide, the next one, the notes and a timer, while the
// main window keeps showing the audience nothing but the slide.

// The window starts as an empty document without the app's style sheet, so
// the few rules it needs are written into it. Nothing here depends on how
// the app's CSS is built or served.
const STYLES = `
*, *::before, *::after { box-sizing: border-box; }
html, body { height: 100%; margin: 0; }
body { background: #111827; color: #f3f4f6; font: 15px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
#presenter-root { height: 100%; }
.pv { display: flex; flex-direction: column; height: 100%; }
.pv-bar { display: flex; align-items: center; gap: 12px; padding: 10px 16px; background: #1f2937; border-bottom: 1px solid #374151; }
.pv-counter { font: 600 20px/1 ui-monospace, SFMono-Regular, Menlo, monospace; min-width: 5ch; }
.pv-step { font-size: 13px; color: #9ca3af; }
.pv-timer { font: 600 20px/1 ui-monospace, SFMono-Regular, Menlo, monospace; margin-left: auto; font-variant-numeric: tabular-nums; }
.pv button { font: inherit; color: inherit; background: #374151; border: 1px solid #4b5563; border-radius: 8px; padding: 6px 12px; cursor: pointer; }
.pv button:hover:not(:disabled) { background: #4b5563; }
.pv button:focus-visible { outline: 2px solid #818cf8; outline-offset: 2px; }
.pv button:disabled { opacity: 0.4; cursor: default; }
.pv-main { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); gap: 16px; padding: 16px; }
.pv-column { display: flex; flex-direction: column; gap: 8px; min-width: 0; min-height: 0; }
.pv-label { margin: 0; font-size: 12px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: #9ca3af; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pv-slide { aspect-ratio: 16 / 9; width: 100%; background: #000; border: 1px solid #374151; border-radius: 8px; overflow: hidden; flex: none; }
.pv-slide > div { width: 100%; height: 100%; }
.pv-slide p { margin: 0; padding: 8px; color: #fca5a5; font-size: 12px; }
.pv-next { width: 60%; }
.pv-end { display: flex; align-items: center; justify-content: center; color: #9ca3af; }
.pv-notes { flex: 1; min-height: 0; margin: 0; padding: 12px; overflow-y: auto; white-space: pre-wrap; overflow-wrap: anywhere; background: #1f2937; border: 1px solid #374151; border-radius: 8px; font-size: 17px; }
.pv-notes-empty { color: #9ca3af; font-size: 14px; }
@media (max-width: 640px) { .pv-main { grid-template-columns: minmax(0, 1fr); overflow-y: auto; } }
`;

const DOCUMENT = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Presenter view</title><style>${STYLES}</style></head><body><div id="presenter-root"></div></body></html>`;

type PresenterWindowProps = {
  /** The window `openPresenterWindow` returned. */
  target: Window;
  /** Reads the drawing being presented; the same function throughout. */
  getScene: () => PresentationScene | null;
  slides: Slide[];
  /** Per slide: it is drawn again when its entry changes. */
  revisions: readonly string[];
  index: number;
  /** Fork: the step of a slide that is revealed step by step. */
  step: number;
  steps: number;
  /** The elements shown at that step; all of them when undefined. */
  revealed?: readonly string[];
  /** Nothing comes after this: the last step of the last slide. */
  atEnd: boolean;
  dark: boolean;
  onMove: (move: SlideMove) => void;
  onExit: () => void;
  /** The window is gone, or the speaker asked to close it. */
  onClose: () => void;
};

export const PresenterWindow: React.FC<PresenterWindowProps> = ({
  target,
  getScene,
  slides,
  revisions,
  index,
  step,
  steps,
  revealed,
  atEnd,
  dark,
  onMove,
  onExit,
  onClose,
}) => {
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const [startedAt, setStartedAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());

  // The window's document is written anew: a window of this name left over
  // from an earlier presentation is reused by the browser as it was.
  useEffect(() => {
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      onClose();
    };
    try {
      target.document.open();
      target.document.write(DOCUMENT);
      target.document.close();
    } catch {
      close();
      return;
    }
    setRoot(target.document.getElementById("presenter-root"));
    // Closed, reloaded or sent elsewhere: either way the view is gone.
    target.addEventListener("pagehide", close);
    const poll = setInterval(() => {
      if (target.closed) close();
    }, 500);
    // The presenter window does not outlive the page it belongs to.
    const closeTarget = () => target.close();
    window.addEventListener("pagehide", closeTarget);
    return () => {
      closed = true;
      clearInterval(poll);
      window.removeEventListener("pagehide", closeTarget);
      try {
        target.removeEventListener("pagehide", close);
      } catch {
        // The window was taken to another site; there is nothing to undo.
      }
      // The window itself is closed by present mode, which opened it.
      setRoot(null);
    };
  }, [onClose, target]);

  // The keys of present mode work in this window too.
  useEffect(() => {
    if (!root) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      // An element of the other window is not an `Element` of this one.
      const element = event.target as Element | null;
      const onButton = !!element?.closest?.("button");
      const action = presenterKeyAction(event.key, onButton);
      if (!action) return;
      event.preventDefault();
      if (action === "exit") onExit();
      else if (action === "presenter") onClose();
      else onMove(action);
    };
    target.addEventListener("keydown", onKey);
    return () => {
      try {
        target.removeEventListener("keydown", onKey);
      } catch {
        // See above.
      }
    };
  }, [onClose, onExit, onMove, root, target]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);

  if (!root) return null;
  const slide = slides[index];
  if (!slide) return null;
  const next = slides[index + 1];

  return createPortal(
    <div className="pv" data-testid="presenter-view">
      <header className="pv-bar">
        <button
          type="button"
          onClick={() => onMove("previous")}
          disabled={index === 0 && step === 0}
        >
          Previous
        </button>
        <span className="pv-counter" data-testid="presenter-counter">
          {index + 1} / {slides.length}
        </span>
        {steps > 1 ? (
          <span className="pv-step" data-testid="presenter-step">
            step {step + 1} of {steps}
          </span>
        ) : null}
        <button type="button" onClick={() => onMove("next")} disabled={atEnd}>
          Next
        </button>
        <span
          className="pv-timer"
          data-testid="presenter-timer"
          role="timer"
          aria-label="Time elapsed"
        >
          {formatElapsed(now - startedAt)}
        </span>
        <button
          type="button"
          onClick={() => {
            const time = Date.now();
            setStartedAt(time);
            setNow(time);
          }}
        >
          Reset timer
        </button>
      </header>
      <main className="pv-main">
        <section className="pv-column">
          <h2 className="pv-label">Now: {slide.title}</h2>
          <SlideSvg
            getScene={getScene}
            frameId={slide.id}
            revision={revisions[index] ?? ""}
            only={revealed}
            dark={dark}
            animated={false}
            inlineFonts
            label={slide.title}
            className="pv-slide"
          />
        </section>
        <section className="pv-column">
          <h2 className="pv-label">{next ? `Next: ${next.title}` : "Next"}</h2>
          {next ? (
            <SlideSvg
              getScene={getScene}
              frameId={next.id}
              revision={revisions[index + 1] ?? ""}
              dark={dark}
              animated={false}
              inlineFonts
              label={`Next: ${next.title}`}
              className="pv-slide pv-next"
            />
          ) : (
            <div className="pv-slide pv-next pv-end">End of the slides</div>
          )}
          <h2 className="pv-label">Notes</h2>
          {/* Text, never markup: React escapes it and the CSS keeps its lines. */}
          {hasSlideNotes(slide.notes) ? (
            <p className="pv-notes" data-testid="presenter-notes">
              {slide.notes}
            </p>
          ) : (
            <p
              className="pv-notes pv-notes-empty"
              data-testid="presenter-notes"
            >
              No notes for this slide.
            </p>
          )}
        </section>
      </main>
    </div>,
    root,
  );
};
