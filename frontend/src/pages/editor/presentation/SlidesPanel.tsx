import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ChevronDown,
  ChevronUp,
  Link2,
  Play,
  Presentation,
  X,
} from "lucide-react";
import { toast } from "sonner";
import clsx from "clsx";
import { SlideSvg } from "./SlideSvg";
import { moveItem, presentationLink } from "./slides";
import type { PresentationScene } from "./renderSlide";
import type { Slide } from "./slides";

type SlidesPanelProps = {
  isOpen: boolean;
  anchorRef: React.RefObject<HTMLElement>;
  slides: Slide[];
  /** Per slide id: a thumbnail is redrawn when its entry changes. */
  revisions: Record<string, string>;
  canEdit: boolean;
  dark: boolean;
  getScene: () => PresentationScene | null;
  onClose: () => void;
  onGoTo: (slideId: string) => void;
  onPresent: (index: number) => void;
  onReorder: (orderedIds: string[]) => void;
};

const PANEL_WIDTH = 320;

const THUMBNAIL_BOX =
  "pointer-events-none aspect-video w-full overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-neutral-700 dark:bg-neutral-900";

/**
 * Fork: a slide's preview, drawn only once its row has been on screen (or
 * close to it) in the list, so a long deck does not draw every slide when the
 * panel opens. Until then it is an empty box of the same shape.
 */
const SlideThumbnail: React.FC<
  Omit<React.ComponentProps<typeof SlideSvg>, "animated" | "className">
> = (props) => {
  const boxRef = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(
    () => typeof IntersectionObserver === "undefined",
  );

  useEffect(() => {
    const box = boxRef.current;
    if (seen || !box) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setSeen(true);
      },
      { root: box.closest("[data-slides-list]"), rootMargin: "200px" },
    );
    observer.observe(box);
    return () => observer.disconnect();
  }, [seen]);

  return seen ? (
    <SlideSvg {...props} animated={false} className={THUMBNAIL_BOX} />
  ) : (
    <div
      ref={boxRef}
      className={THUMBNAIL_BOX}
      data-testid="slide-thumbnail-pending"
    />
  );
};

const copyPresentationLink = async () => {
  try {
    await navigator.clipboard.writeText(presentationLink(window.location.href));
    toast.success("Presentation link copied");
  } catch {
    toast.error("Could not copy the link");
  }
};

/** The slides of the drawing: jump to one, reorder them, start presenting. */
export const SlidesPanel: React.FC<SlidesPanelProps> = ({
  isOpen,
  anchorRef,
  slides,
  revisions,
  canEdit,
  dark,
  getScene,
  onClose,
  onGoTo,
  onPresent,
  onReorder,
}) => {
  const [position, setPosition] = useState({ left: 12, top: 76 });
  const [dragged, setDragged] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const update = () => {
      const rect = anchorRef.current?.getBoundingClientRect();
      if (!rect) return;
      setPosition({
        left: Math.max(
          12,
          Math.min(
            rect.right - PANEL_WIDTH,
            window.innerWidth - PANEL_WIDTH - 12,
          ),
        ),
        top: rect.bottom + 8,
      });
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [anchorRef, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const ids = slides.map((slide) => slide.id);
  const move = (from: number, to: number) => {
    if (to < 0 || to >= ids.length || from === to) return;
    onReorder(moveItem(ids, from, to));
  };
  const drop = (targetId: string) => {
    if (dragged) move(ids.indexOf(dragged), ids.indexOf(targetId));
    setDragged(null);
    setDropTarget(null);
  };

  return createPortal(
    <>
      <div
        className="fixed inset-0 z-[150] bg-transparent"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        className="ui-card fixed z-[160] flex max-h-[min(36rem,calc(100vh-5.75rem))] flex-col overflow-hidden"
        style={{
          ...position,
          width: `min(${PANEL_WIDTH}px, calc(100vw - 24px))`,
        }}
        role="dialog"
        aria-modal="false"
        aria-label="Slides"
      >
        <div className="flex items-center gap-3 border-b-2 border-slate-100 px-4 py-3 dark:border-neutral-800">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border-2 border-slate-800 bg-indigo-400 text-slate-900 dark:border-neutral-700 dark:text-black">
            <Presentation size={17} />
          </div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Slides
          </h2>
          <button
            type="button"
            className="ui-button-primary ml-auto px-3 py-1.5 text-sm"
            disabled={slides.length === 0}
            onClick={() => onPresent(0)}
          >
            <Play size={14} />
            Present
          </button>
          <button
            type="button"
            className="ui-icon-button h-8 w-8"
            disabled={slides.length === 0}
            onClick={() => void copyPresentationLink()}
            aria-label="Copy presentation link"
            title="Copy a link that opens this drawing in present mode"
          >
            <Link2 size={16} />
          </button>
          <button
            type="button"
            className="ui-icon-button h-8 w-8"
            onClick={onClose}
            aria-label="Close slides"
          >
            <X size={16} />
          </button>
        </div>
        {slides.length === 0 ? (
          <p className="px-4 py-6 text-sm text-slate-600 dark:text-neutral-300">
            No slides yet. Every frame of the drawing is a slide: pick the Frame
            tool (press <kbd className="font-mono font-semibold">F</kbd>) and
            draw one around each part you want to show.
          </p>
        ) : (
          <ol
            data-slides-list=""
            className="flex flex-col gap-2 overflow-y-auto p-3"
          >
            {slides.map((slide, index) => (
              <li
                key={slide.id}
                data-testid="slide-row"
                draggable={canEdit}
                onDragStart={(event) => {
                  setDragged(slide.id);
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/plain", slide.id);
                }}
                onDragOver={(event) => {
                  if (!dragged) return;
                  event.preventDefault();
                  setDropTarget(slide.id);
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  drop(slide.id);
                }}
                onDragEnd={() => {
                  setDragged(null);
                  setDropTarget(null);
                }}
                className={clsx(
                  "flex items-stretch gap-2 rounded-xl border-2 p-2",
                  dropTarget === slide.id && dragged !== slide.id
                    ? "border-indigo-500"
                    : "border-slate-200 dark:border-neutral-700",
                  dragged === slide.id && "opacity-50",
                  canEdit && "cursor-grab",
                )}
              >
                <button
                  type="button"
                  className="flex min-w-0 flex-1 flex-col gap-1.5 text-left"
                  onClick={() => onGoTo(slide.id)}
                  title="Show this slide on the canvas"
                >
                  <SlideThumbnail
                    getScene={getScene}
                    frameId={slide.id}
                    revision={revisions[slide.id] ?? ""}
                    dark={dark}
                    label={`Preview of ${slide.title}`}
                  />
                  <span className="flex items-baseline gap-2 text-sm">
                    <span className="font-mono text-xs text-slate-500 dark:text-neutral-400">
                      {index + 1}
                    </span>
                    <span className="truncate font-medium text-slate-900 dark:text-white">
                      {slide.title}
                    </span>
                  </span>
                </button>
                <div className="flex flex-col justify-between">
                  <button
                    type="button"
                    className="ui-icon-button h-7 w-7"
                    onClick={() => onPresent(index)}
                    aria-label={`Present from ${slide.title}`}
                    title="Present from this slide"
                  >
                    <Play size={13} />
                  </button>
                  {canEdit ? (
                    <>
                      <button
                        type="button"
                        className="ui-icon-button h-7 w-7"
                        disabled={index === 0}
                        onClick={() => move(index, index - 1)}
                        aria-label={`Move ${slide.title} up`}
                      >
                        <ChevronUp size={14} />
                      </button>
                      <button
                        type="button"
                        className="ui-icon-button h-7 w-7"
                        disabled={index === slides.length - 1}
                        onClick={() => move(index, index + 1)}
                        aria-label={`Move ${slide.title} down`}
                      >
                        <ChevronDown size={14} />
                      </button>
                    </>
                  ) : null}
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
    </>,
    document.body,
  );
};
