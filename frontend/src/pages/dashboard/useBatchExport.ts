// Fork: batch export. Runs "Export selected" / "Export collection": loads each
// drawing, turns it into a file and downloads one zip.
import { useCallback, useEffect, useRef, useState } from "react";
import * as api from "../../api";
import { rehydrateFilesForExport } from "../../utils/rehydrateFiles";
import {
  BATCH_EXPORT_LIMIT,
  batchExportSummary,
  batchExportZipName,
  buildExcalidrawDocument,
  collectBatchExport,
  pickReferencedFiles,
  zipBatchExport,
  type BatchExportFormat,
  type BatchExportTarget,
} from "../../utils/batchExport";

export type BatchExportProgress = { done: number; total: number };

const MESSAGE_DURATION_MS = 6000;
const EXPORT_PADDING = 16;
// Twice the scene size reads well on high-density screens; very large scenes
// are scaled down so the canvas stays within what browsers can allocate.
const PNG_SCALE = 2;
const PNG_MAX_SIDE = 8192;

const pngDimensions = (width: number, height: number) => {
  const scale = Math.min(PNG_SCALE, PNG_MAX_SIDE / Math.max(width, height, 1));
  return { width: width * scale, height: height * scale, scale };
};

// Cancel has to take effect inside one drawing too: a drawing with many
// images is several requests and a render.
const throwIfAborted = (signal: AbortSignal | undefined) => {
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
};

const exportOneDrawing = async (
  target: BatchExportTarget,
  format: BatchExportFormat,
  signal: AbortSignal | undefined,
): Promise<string | Uint8Array> => {
  const drawing = await api.getDrawing(target.id, {
    omitPreview: true,
    signal,
  });
  throwIfAborted(signal);
  // Images are stored as references in S3 mode; a file needs them inline.
  // The image loader takes no abort signal, so the images of this drawing
  // finish loading; nothing is done with them after a cancel.
  const files = await rehydrateFilesForExport(
    pickReferencedFiles(drawing.elements, drawing.files),
    drawing.id,
  );
  throwIfAborted(signal);
  if (format === "excalidraw") {
    // Compact: indentation adds a good part to a file that nobody reads.
    return JSON.stringify(
      buildExcalidrawDocument(drawing, files, window.location.origin),
    );
  }
  const { exportToBlob, exportToSvg } = await import("@excalidraw/excalidraw");
  throwIfAborted(signal);
  const scene = {
    elements: drawing.elements.filter((element) => !element?.isDeleted),
    appState: {
      ...drawing.appState,
      exportBackground: true,
      exportEmbedScene: false,
      exportWithDarkMode: false,
      viewBackgroundColor: drawing.appState?.viewBackgroundColor || "#ffffff",
    },
    files,
    exportPadding: EXPORT_PADDING,
  };
  if (format === "svg") {
    const svg = await exportToSvg(scene);
    throwIfAborted(signal);
    return new XMLSerializer().serializeToString(svg);
  }
  const blob = await exportToBlob({
    ...scene,
    mimeType: "image/png",
    getDimensions: pngDimensions,
  });
  throwIfAborted(signal);
  return new Uint8Array(await blob.arrayBuffer());
};

const downloadBytes = (bytes: Uint8Array, fileName: string) => {
  const url = URL.createObjectURL(
    new Blob([bytes as BlobPart], { type: "application/zip" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  // Revoking in the same task can cancel the download in some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const useBatchExport = () => {
  const [progress, setProgress] = useState<BatchExportProgress | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const messageTimerRef = useRef<number | null>(null);

  const showMessage = useCallback((text: string) => {
    if (messageTimerRef.current !== null) {
      window.clearTimeout(messageTimerRef.current);
    }
    setMessage(text);
    messageTimerRef.current = window.setTimeout(() => {
      messageTimerRef.current = null;
      setMessage(null);
    }, MESSAGE_DURATION_MS);
  }, []);

  useEffect(
    () => () => {
      controllerRef.current?.abort();
      if (messageTimerRef.current !== null) {
        window.clearTimeout(messageTimerRef.current);
      }
    },
    [],
  );

  /**
   * `loadTargets` gives the drawings to export, in the order they should be
   * named; it may fetch them (a whole collection) and gets the abort signal.
   */
  const startExport = useCallback(
    async (
      format: BatchExportFormat,
      loadTargets: (
        signal: AbortSignal,
      ) => Promise<BatchExportTarget[]> | BatchExportTarget[],
    ) => {
      if (controllerRef.current) return;
      const controller = new AbortController();
      controllerRef.current = controller;
      const { signal } = controller;
      setProgress({ done: 0, total: 0 });
      try {
        const targets = await loadTargets(signal);
        if (signal.aborted) {
          showMessage("Export cancelled");
          return;
        }
        if (targets.length === 0) {
          showMessage("There are no drawings to export");
          return;
        }
        if (targets.length > BATCH_EXPORT_LIMIT) {
          showMessage(
            `You can export up to ${BATCH_EXPORT_LIMIT} drawings at a time (${targets.length} chosen). Export fewer, or use the account backup for everything.`,
          );
          return;
        }
        setProgress({ done: 0, total: targets.length });
        const result = await collectBatchExport({
          drawings: targets,
          format,
          exportDrawing: exportOneDrawing,
          signal,
          onProgress: (done, total) => setProgress({ done, total }),
        });
        if (!result.cancelled && result.entries.length > 0) {
          const bytes = await zipBatchExport(result.entries);
          if (signal.aborted) {
            showMessage("Export cancelled");
            return;
          }
          downloadBytes(bytes, batchExportZipName(new Date()));
        }
        const summary = batchExportSummary(result, targets.length);
        if (summary) showMessage(summary);
      } catch (error) {
        console.error("Batch export failed:", error);
        showMessage(
          signal.aborted
            ? "Export cancelled"
            : "Export failed. Please try again.",
        );
      } finally {
        controllerRef.current = null;
        setProgress(null);
      }
    },
    [showMessage],
  );

  const cancelExport = useCallback(() => controllerRef.current?.abort(), []);

  return { progress, message, startExport, cancelExport };
};
