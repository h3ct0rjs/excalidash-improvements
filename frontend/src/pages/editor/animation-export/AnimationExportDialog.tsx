import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Film, X } from "lucide-react";
import { toast } from "sonner";

import {
  exportAnimation,
  getFrameCount,
  getOutputSize,
  getVideoType,
} from "./exportAnimation";
import { getLoopDuration, parseClock } from "./smil";

import type { AnimationExportFormat } from "./exportAnimation";

export type AnimationExportScene = {
  elements: readonly any[];
  appState: Record<string, any>;
  files: Record<string, any>;
};

type Props = {
  isOpen: boolean;
  name: string;
  darkByDefault: boolean;
  getScene: () => AnimationExportScene | null;
  onClose: () => void;
};

/** longest clip offered as a seamless loop */
const MAX_LOOP_MS = 30_000;
const MAX_DURATION_S = 60;
const FPS_OPTIONS: Record<AnimationExportFormat, number[]> = {
  // GIF frame delays are whole hundredths of a second
  gif: [10, 20, 25],
  video: [30, 60],
};
const DEFAULT_FPS: Record<AnimationExportFormat, number> = {
  gif: 20,
  video: 30,
};

const formatBytes = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${(bytes / 1024).toFixed(0)} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

const saveBlob = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
};

export const AnimationExportDialog: React.FC<Props> = ({
  isOpen,
  name,
  darkByDefault,
  getScene,
  onClose,
}) => {
  const [svg, setSvg] = useState<SVGSVGElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dark, setDark] = useState(darkByDefault);
  const [format, setFormat] = useState<AnimationExportFormat>("gif");
  // Fork: only a GIF can leave the background out.
  const [transparent, setTransparent] = useState(false);
  const transparentGif = format === "gif" && transparent;
  const [scale, setScale] = useState(2);
  const [fps, setFps] = useState(DEFAULT_FPS.gif);
  const [seconds, setSeconds] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const videoType = useMemo(() => (isOpen ? getVideoType() : null), [isOpen]);

  useEffect(() => {
    if (isOpen) {
      setDark(darkByDefault);
    }
  }, [isOpen, darkByDefault]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const scene = getScene();
    if (!scene) {
      return;
    }
    let active = true;
    setSvg(null);
    setError(null);
    import("@excalidraw/excalidraw")
      .then(({ exportToSvg }) =>
        exportToSvg({
          elements: scene.elements as any,
          appState: {
            ...scene.appState,
            exportBackground: !transparentGif,
            exportEmbedScene: false,
            exportWithDarkMode: dark,
            viewBackgroundColor:
              scene.appState.viewBackgroundColor || "#ffffff",
          },
          files: scene.files,
          exportPadding: 16,
        }),
      )
      .then(
        (node) => active && setSvg(node),
        (err: Error) => active && setError(err.message),
      );
    return () => {
      active = false;
    };
  }, [isOpen, dark, transparentGif, getScene]);

  const loop = useMemo(() => {
    if (!svg) {
      return null;
    }
    const durations = Array.from(
      svg.querySelectorAll("animate, animateMotion"),
    ).flatMap((node) => parseClock(node.getAttribute("dur")) ?? []);
    return {
      count: durations.length,
      ...getLoopDuration(durations, MAX_LOOP_MS),
    };
  }, [svg]);

  useEffect(() => {
    if (loop?.count) {
      setSeconds(String(Math.round(loop.duration / 100) / 10));
    }
  }, [loop]);

  useEffect(() => () => abortRef.current?.abort(), []);

  if (!isOpen) return null;

  const busy = progress !== null;
  const durationMs = Math.round(
    Math.min(Math.max(Number(seconds) || 0, 0), MAX_DURATION_S) * 1000,
  );
  const size = svg
    ? getOutputSize(
        Number.parseFloat(svg.getAttribute("width") ?? "") || 0,
        Number.parseFloat(svg.getAttribute("height") ?? "") || 0,
        scale,
        format,
      )
    : null;
  const canExport = !!svg && !!loop?.count && durationMs >= 100 && !busy;

  const close = () => {
    abortRef.current?.abort();
    setProgress(null);
    onClose();
  };

  const changeFormat = (next: AnimationExportFormat) => {
    setFormat(next);
    setFps(DEFAULT_FPS[next]);
  };

  const runExport = async () => {
    if (!svg || !canExport) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setProgress(0);
    setError(null);
    try {
      const { blob, extension } = await exportAnimation(svg, {
        format,
        scale,
        fps,
        durationMs,
        background: "#ffffff",
        transparent: transparentGif,
        onProgress: setProgress,
        signal: controller.signal,
      });
      saveBlob(blob, `${name || "animation"}.${extension}`);
      toast.success(
        `Animation exported (${extension.toUpperCase()}, ${formatBytes(blob.size)})`,
      );
    } catch (err: any) {
      if (err?.name !== "AbortError") {
        console.error("Failed to export animation", err);
        setError(err?.message || "Export failed");
      }
    } finally {
      abortRef.current = null;
      setProgress(null);
    }
  };

  const field = "flex flex-col gap-1";
  const select = "ui-input py-1.5";

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-neutral-900/20 backdrop-blur-sm"
        onClick={close}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Export animation"
        className="relative flex max-h-full w-full max-w-2xl flex-col gap-4 overflow-auto rounded-2xl border-2 border-slate-800 bg-white p-6 shadow-[3px_3px_0px_0px_rgba(30,41,59,0.9)] dark:border-neutral-700 dark:bg-neutral-900 dark:shadow-[3px_3px_0px_0px_rgba(255,255,255,0.18)]"
      >
        <button
          onClick={close}
          className="ui-icon-button absolute right-4 top-4 h-8 w-8 border-transparent bg-transparent shadow-none dark:bg-transparent"
          aria-label="Close"
        >
          <X size={20} />
        </button>
        <div>
          <h3 className="flex items-center gap-2 text-xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
            <Film size={20} /> Export animation
          </h3>
          <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
            For tools that cannot play an animated SVG, such as Google Slides.
            Insert a GIF as an image; upload a video to Drive and insert it from
            there.
          </p>
        </div>

        <div
          data-testid="animation-export-preview"
          className="flex h-56 items-center justify-center overflow-hidden rounded-xl border-2 border-slate-200 bg-slate-50 text-sm text-neutral-500 dark:border-neutral-700 dark:bg-neutral-800 [&>svg]:h-full [&>svg]:max-h-full [&>svg]:w-full [&>svg]:max-w-full"
          // our own export output, not user-supplied markup
          {...(svg
            ? { dangerouslySetInnerHTML: { __html: svg.outerHTML } }
            : { children: error ? null : "Preparing preview…" })}
        />

        {loop && !loop.count ? (
          <p className="text-sm font-medium text-amber-700 dark:text-amber-300">
            This drawing has no animations yet. Add one to a line or arrow from
            the animation panel, then export it here.
          </p>
        ) : null}

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <label className={field}>
            <span className="ui-field-label">Format</span>
            <select
              className={select}
              value={format}
              disabled={busy}
              onChange={(event) =>
                changeFormat(event.target.value as AnimationExportFormat)
              }
            >
              <option value="gif">GIF</option>
              <option value="video" disabled={!videoType}>
                {videoType
                  ? `Video (${videoType.extension.toUpperCase()})`
                  : "Video (not supported here)"}
              </option>
            </select>
          </label>
          <label className={field}>
            <span className="ui-field-label">Size</span>
            <select
              className={select}
              value={scale}
              disabled={busy}
              onChange={(event) => setScale(Number(event.target.value))}
            >
              {[1, 2, 3].map((value) => (
                <option key={value} value={value}>
                  {value}×
                </option>
              ))}
            </select>
          </label>
          <label className={field}>
            <span className="ui-field-label">Frames per second</span>
            <select
              className={select}
              value={fps}
              disabled={busy}
              onChange={(event) => setFps(Number(event.target.value))}
            >
              {FPS_OPTIONS[format].map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </label>
          <label className={field}>
            <span className="ui-field-label">Length (seconds)</span>
            <input
              className={select}
              type="number"
              min={0.1}
              max={MAX_DURATION_S}
              step={0.1}
              value={seconds}
              disabled={busy}
              onChange={(event) => setSeconds(event.target.value)}
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-neutral-500 dark:text-neutral-400">
          <label className="flex items-center gap-1.5 font-medium">
            <input
              type="checkbox"
              checked={dark}
              disabled={busy}
              onChange={(event) => setDark(event.target.checked)}
            />
            Dark mode
          </label>
          {format === "gif" ? (
            <label className="flex items-center gap-1.5 font-medium">
              <input
                type="checkbox"
                checked={transparent}
                disabled={busy}
                onChange={(event) => setTransparent(event.target.checked)}
              />
              Transparent background
            </label>
          ) : null}
          {size && loop?.count ? (
            <span data-testid="animation-export-summary">
              {size.width} × {size.height} px · {getFrameCount(durationMs, fps)}{" "}
              frames
            </span>
          ) : null}
          {loop?.count ? (
            <span>
              {loop.seamless
                ? `Repeats without a jump every ${loop.duration / 1000} s.`
                : "The animations have cycles that never line up, so the loop will show a jump."}
            </span>
          ) : null}
          {format === "video" ? (
            <span>
              A video is recorded in real time; keep this tab visible.
            </span>
          ) : null}
        </div>

        {error ? (
          <p className="text-sm font-medium text-rose-600 dark:text-rose-300">
            {error}
          </p>
        ) : null}

        {busy ? (
          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress * 100)}
            className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-neutral-700"
          >
            <div
              className="h-full bg-indigo-500 transition-[width]"
              style={{ width: `${progress * 100}%` }}
            />
          </div>
        ) : null}

        <div className="flex justify-end gap-3">
          <button
            onClick={busy ? () => abortRef.current?.abort() : close}
            className="ui-button-secondary px-4 py-2.5"
          >
            Cancel
          </button>
          <button
            onClick={runExport}
            disabled={!canExport}
            className="ui-button-primary px-4 py-2.5"
          >
            {busy
              ? `Exporting… ${Math.round(progress * 100)}%`
              : `Export ${format === "gif" ? "GIF" : "video"}`}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
