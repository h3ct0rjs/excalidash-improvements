import React, { useEffect, useRef, useState } from "react";
import { CaptureUpdateAction } from "@excalidraw/excalidraw";
import clsx from "clsx";
import {
  boxToMinimap,
  describeScene,
  fitLayout,
  minimapToScene,
  scrollToCentre,
  type Layout,
} from "./geometry";

// Fork: a small overview of the whole drawing in the bottom-right corner of
// the editor, with the part on screen marked. Clicking or dragging in it
// moves the canvas there. Elements are drawn as their bounding boxes.

export const MINIMAP_WIDTH = 200;
export const MINIMAP_HEIGHT = 140;
const PADDING = 8;

const COLORS = {
  light: {
    element: "rgba(100, 116, 139, 0.55)",
    frame: "rgba(100, 116, 139, 0.9)",
    viewFill: "rgba(79, 70, 229, 0.12)",
    viewStroke: "#4f46e5",
  },
  dark: {
    element: "rgba(212, 212, 212, 0.5)",
    frame: "rgba(212, 212, 212, 0.85)",
    viewFill: "rgba(165, 180, 252, 0.16)",
    viewStroke: "#a5b4fc",
  },
};

type MinimapProps = {
  /** The ref that holds Excalidraw's imperative API once it has mounted. */
  excalidrawAPIRef: React.RefObject<any>;
  /** True once the scene is loaded and the API can be asked for it. */
  isReady: boolean;
  dark: boolean;
};

export const Minimap: React.FC<MinimapProps> = ({
  excalidrawAPIRef,
  isReady,
  dark,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // How the scene was fitted in the last drawing; pointer positions are
  // turned into scene points with it.
  const layoutRef = useRef<Layout | null>(null);
  // While dragging, the fit stays as it was when the drag began. Otherwise
  // the map would rescale under the pointer as the viewport moves.
  const dragLayoutRef = useRef<Layout | null>(null);
  const redrawRef = useRef<() => void>(() => {});
  const [isEmpty, setIsEmpty] = useState(false);
  // An open sidebar (Animate, library) takes this corner of the editor.
  const [isCovered, setIsCovered] = useState(false);

  useEffect(() => {
    const api = excalidrawAPIRef.current;
    if (!isReady || !api) return;
    let frame = 0;

    const draw = () => {
      frame = 0;
      const canvas = canvasRef.current;
      const appState = api.getAppState?.();
      if (!canvas || !appState) return;
      const scene = describeScene(api.getSceneElements?.() ?? [], appState);
      setIsEmpty(scene.empty);
      setIsCovered(Boolean(appState.openSidebar));

      const ratio = window.devicePixelRatio || 1;
      if (canvas.width !== MINIMAP_WIDTH * ratio) {
        canvas.width = MINIMAP_WIDTH * ratio;
        canvas.height = MINIMAP_HEIGHT * ratio;
      }
      const context = canvas.getContext("2d");
      if (!context) return;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, MINIMAP_WIDTH, MINIMAP_HEIGHT);
      const layout =
        dragLayoutRef.current ??
        fitLayout(
          scene.bounds,
          { width: MINIMAP_WIDTH, height: MINIMAP_HEIGHT },
          PADDING,
        );
      layoutRef.current = layout;
      if (scene.empty) return;

      const colors = dark ? COLORS.dark : COLORS.light;
      context.lineWidth = 1;
      for (const { box, frame: isFrame } of scene.boxes) {
        const mapped = boxToMinimap(layout, box);
        // Small or flat elements (a line, a dot) still get a visible mark.
        const width = Math.max(mapped.width, 1.5);
        const height = Math.max(mapped.height, 1.5);
        if (isFrame) {
          context.strokeStyle = colors.frame;
          context.strokeRect(mapped.x + 0.5, mapped.y + 0.5, width, height);
        } else {
          context.fillStyle = colors.element;
          context.fillRect(mapped.x, mapped.y, width, height);
        }
      }
      const view = boxToMinimap(layout, scene.viewport);
      context.fillStyle = colors.viewFill;
      context.fillRect(view.x, view.y, view.width, view.height);
      context.strokeStyle = colors.viewStroke;
      context.lineWidth = 1.5;
      context.strokeRect(view.x, view.y, view.width, view.height);
    };

    // Scene changes and scrolling arrive in bursts: draw once per frame.
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(draw);
    };
    redrawRef.current = schedule;
    const unsubscribers: (() => void)[] = [];
    if (typeof api.onChange === "function")
      unsubscribers.push(api.onChange(schedule));
    if (typeof api.onScrollChange === "function")
      unsubscribers.push(api.onScrollChange(schedule));
    window.addEventListener("resize", schedule);
    schedule();
    return () => {
      redrawRef.current = () => {};
      for (const unsubscribe of unsubscribers) unsubscribe?.();
      window.removeEventListener("resize", schedule);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [excalidrawAPIRef, isReady, dark]);

  /** Centres the canvas on the scene point under the pointer. */
  const moveTo = (event: React.PointerEvent<HTMLDivElement>) => {
    const api = excalidrawAPIRef.current;
    const layout = dragLayoutRef.current ?? layoutRef.current;
    const appState = api?.getAppState?.();
    if (!layout || !appState || typeof api.updateScene !== "function") return;
    const rect = event.currentTarget.getBoundingClientRect();
    const centre = minimapToScene(layout, {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    });
    api.updateScene({
      appState: scrollToCentre(appState, centre),
      // Moving around is not something to undo.
      captureUpdate: CaptureUpdateAction.NEVER,
    });
    redrawRef.current();
  };

  const endDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragLayoutRef.current) return;
    dragLayoutRef.current = null;
    if (event.currentTarget.hasPointerCapture?.(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
    // Fit again, now that the viewport has settled.
    redrawRef.current();
  };

  return (
    <div
      data-testid="editor-minimap"
      role="group"
      aria-label="Drawing overview"
      title="Click or drag to move the canvas"
      className={clsx(
        "absolute bottom-16 right-4 z-10 cursor-crosshair select-none overflow-hidden rounded-lg border shadow-md",
        "touch-none max-sm:hidden",
        dark
          ? "border-neutral-700 bg-neutral-900/95"
          : "border-gray-200 bg-white/95",
        isCovered && "hidden",
      )}
      style={{ width: MINIMAP_WIDTH, height: MINIMAP_HEIGHT }}
      onPointerDown={(event) => {
        if (event.button !== 0 || isEmpty) return;
        event.preventDefault();
        dragLayoutRef.current = layoutRef.current;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        moveTo(event);
      }}
      onPointerMove={(event) => {
        if (dragLayoutRef.current) moveTo(event);
      }}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
    >
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="block"
        style={{ width: MINIMAP_WIDTH, height: MINIMAP_HEIGHT }}
      />
      {isEmpty ? (
        <p
          className={clsx(
            "absolute inset-0 flex items-center justify-center px-3 text-center text-xs",
            dark ? "text-neutral-400" : "text-gray-500",
          )}
        >
          Nothing to show yet
        </p>
      ) : null}
    </div>
  );
};
