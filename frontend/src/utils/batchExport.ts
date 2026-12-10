// Fork: batch export. The pure parts of "Export selected" on the dashboard:
// file names, the .excalidraw document, the failure report, the loop over the
// drawings and the zip. Loading and rendering are passed in by the caller.
import type { Drawing } from "../types";
import type { ExportData } from "./exportUtils";

export type BatchExportFormat = "excalidraw" | "png" | "svg";

/** More than this is refused: every drawing is held in memory for the zip. */
export const BATCH_EXPORT_LIMIT = 200;

/**
 * The files are collected in memory before they are zipped, so the export
 * also stops at this many bytes of files. The drawings after that point are
 * left out and listed in `failed.txt`.
 */
export const BATCH_EXPORT_MAX_BYTES = 300 * 1024 * 1024;

export const FAILED_REPORT_NAME = "failed.txt";

// File systems limit a name to 255 bytes; this leaves room for " (12).excalidraw".
const MAX_BASE_NAME_BYTES = 200;
// "con" and "con.txt" are both the console device on Windows.
const RESERVED_WINDOWS_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i;

const utf8Length = (text: string) => new TextEncoder().encode(text).length;

/**
 * A drawing name made safe as a file name on Windows, macOS and Linux, without
 * the extension. Never empty.
 */
export const sanitizeFileName = (name: string): string => {
  let safe = name
    // Path separators, characters Windows refuses, and control characters.
    // eslint-disable-next-line no-control-regex
    .replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, "_")
    // Marks that change the direction of the text can disguise a name.
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (utf8Length(safe) > MAX_BASE_NAME_BYTES) {
    // Cut by whole characters, so a character is never split in two.
    let kept = "";
    for (const character of safe) {
      if (utf8Length(kept + character) > MAX_BASE_NAME_BYTES) break;
      kept += character;
    }
    safe = kept.trim();
  }
  // Windows drops trailing dots and spaces; a leading dot hides the file.
  safe = safe.replace(/[. ]+$/, "").replace(/^\.+/, "");
  if (!safe) return "Untitled";
  if (RESERVED_WINDOWS_NAMES.test(safe)) return `_${safe}`;
  return safe;
};

/**
 * Hands out file names for one zip. The second "Plan" becomes "Plan (2)", the
 * third "Plan (3)". Names that differ only in case count as the same, because
 * they are the same file on Windows and macOS.
 */
export const createFileNameAllocator = () => {
  const used = new Set<string>([FAILED_REPORT_NAME]);
  return (drawingName: string, extension: string): string => {
    const base = sanitizeFileName(drawingName);
    let fileName = `${base}.${extension}`;
    for (let copy = 2; used.has(fileName.toLowerCase()); copy++) {
      fileName = `${base} (${copy}).${extension}`;
    }
    used.add(fileName.toLowerCase());
    return fileName;
  };
};

const twoDigits = (value: number) => String(value).padStart(2, "0");

/** `excalidash-export-YYYY-MM-DD.zip`, with the date in local time. */
export const batchExportZipName = (date: Date): string =>
  `excalidash-export-${date.getFullYear()}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())}.zip`;

/** Ids of the image files the elements point at, deleted elements included. */
export const referencedFileIds = (
  elements: readonly any[] | null | undefined,
): Set<string> =>
  new Set(
    (elements ?? [])
      .filter(
        (element) =>
          element?.type === "image" && typeof element.fileId === "string",
      )
      .map((element) => element.fileId as string),
  );

/** The entries of `files` that some image element still points at. */
export const pickReferencedFiles = (
  elements: readonly any[] | null | undefined,
  files: Record<string, any> | null | undefined,
): Record<string, any> => {
  const ids = referencedFileIds(elements);
  return Object.fromEntries(
    Object.entries(files ?? {}).filter(([fileId]) => ids.has(fileId)),
  );
};

/**
 * The same document the single-drawing export writes: what Excalidraw and this
 * app's import read. `files` must already hold inline data URLs.
 */
export const buildExcalidrawDocument = (
  drawing: Pick<Drawing, "elements" | "appState">,
  files: Record<string, any>,
  source: string,
): ExportData => ({
  type: "excalidraw",
  version: 2,
  source,
  elements: Array.isArray(drawing.elements) ? drawing.elements : [],
  appState: {
    gridSize: drawing.appState?.gridSize ?? null,
    ...(drawing.appState?.gridStep != null && {
      gridStep: drawing.appState.gridStep,
    }),
    ...(drawing.appState?.gridModeEnabled != null && {
      gridModeEnabled: drawing.appState.gridModeEnabled,
    }),
    viewBackgroundColor: drawing.appState?.viewBackgroundColor ?? "#ffffff",
  },
  files,
});

export type BatchExportFailure = {
  id: string;
  name: string;
  reason: string;
  /** Not tried: the export had reached its size limit. */
  skipped?: boolean;
};

/** Bytes an entry takes in memory before it is zipped. */
export const entryByteLength = (data: string | Uint8Array): number =>
  typeof data === "string" ? utf8Length(data) : data.byteLength;

const megabytes = (bytes: number) => `${Math.round(bytes / (1024 * 1024))} MB`;

export const sizeLimitReason = (maxBytes: number): string =>
  `left out: the export reached its size limit of ${megabytes(maxBytes)}`;

/** The text of `failed.txt`: one line per drawing that is not in the zip. */
export const buildFailedReport = (
  failures: readonly BatchExportFailure[],
): string =>
  [
    `${failures.length} ${failures.length === 1 ? "drawing" : "drawings"} could not be exported:`,
    "",
    ...failures.map(
      (failure) =>
        `- ${failure.name.replace(/\s+/g, " ")} (${failure.id}): ${failure.reason.replace(/\s+/g, " ")}`,
    ),
    "",
  ].join("\n");

export type BatchExportEntry = { name: string; data: string | Uint8Array };

export type BatchExportTarget = { id: string; name: string };

export type BatchExportResult = {
  entries: BatchExportEntry[];
  /** Drawings that are not in the zip: failed, or skipped for the size limit. */
  failures: BatchExportFailure[];
  cancelled: boolean;
  /** Bytes of the drawings' files, without `failed.txt`. */
  totalBytes?: number;
  /** The size limit the export stopped at, when it did. */
  sizeLimitBytes?: number;
};

type CollectBatchExportOptions = {
  drawings: readonly BatchExportTarget[];
  format: BatchExportFormat;
  /** Loads one drawing and turns it into the bytes of its file. */
  exportDrawing: (
    target: BatchExportTarget,
    format: BatchExportFormat,
    signal: AbortSignal | undefined,
  ) => Promise<string | Uint8Array>;
  signal?: AbortSignal;
  /** Called before each drawing with the number already handled. */
  onProgress?: (done: number, total: number) => void;
  /** Defaults to BATCH_EXPORT_MAX_BYTES. */
  maxBytes?: number;
};

const failureReason = (error: unknown): string => {
  const status = (error as { response?: { status?: unknown } } | null)?.response
    ?.status;
  if (typeof status === "number") return `the server answered ${status}`;
  if (error instanceof Error && error.message) return error.message;
  return "unknown error";
};

/**
 * Exports the drawings one after the other. A drawing that fails is recorded
 * and the rest still run; `failed.txt` is added when there is at least one
 * failure and at least one file. Stops early when `signal` aborts.
 *
 * Once the files collected so far are larger than `maxBytes`, the remaining
 * drawings are not loaded: they are recorded as skipped. The drawing that
 * crosses the limit is kept, so a single large drawing can always be exported.
 */
export const collectBatchExport = async ({
  drawings,
  format,
  exportDrawing,
  signal,
  onProgress,
  maxBytes = BATCH_EXPORT_MAX_BYTES,
}: CollectBatchExportOptions): Promise<BatchExportResult> => {
  const allocate = createFileNameAllocator();
  const entries: BatchExportEntry[] = [];
  const failures: BatchExportFailure[] = [];
  const total = drawings.length;
  let totalBytes = 0;
  let sizeLimitBytes: number | undefined;
  for (let index = 0; index < total; index++) {
    if (signal?.aborted) return { entries, failures, cancelled: true };
    if (totalBytes > maxBytes) {
      sizeLimitBytes = maxBytes;
      for (const skipped of drawings.slice(index)) {
        failures.push({
          id: skipped.id,
          name: skipped.name,
          reason: sizeLimitReason(maxBytes),
          skipped: true,
        });
      }
      break;
    }
    onProgress?.(index, total);
    const target = drawings[index];
    try {
      const data = await exportDrawing(target, format, signal);
      if (signal?.aborted) return { entries, failures, cancelled: true };
      entries.push({ name: allocate(target.name, format), data });
      totalBytes += entryByteLength(data);
    } catch (error) {
      if (signal?.aborted) return { entries, failures, cancelled: true };
      failures.push({
        id: target.id,
        name: target.name,
        reason: failureReason(error),
      });
    }
  }
  onProgress?.(total, total);
  if (failures.length > 0 && entries.length > 0) {
    entries.push({
      name: FAILED_REPORT_NAME,
      data: buildFailedReport(failures),
    });
  }
  return { entries, failures, cancelled: false, totalBytes, sizeLimitBytes };
};

/** Packs the entries into one zip, in the given order. */
export const zipBatchExport = async (
  entries: readonly BatchExportEntry[],
): Promise<Uint8Array> => {
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();
  for (const entry of entries) zip.file(entry.name, entry.data);
  return zip.generateAsync({
    type: "uint8array",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });
};

/**
 * What to tell the user once an export has ended; null when there is nothing
 * to say (everything was exported).
 */
export const batchExportSummary = (
  result: BatchExportResult,
  total: number,
): string | null => {
  if (result.cancelled) return "Export cancelled";
  const skipped = result.failures.filter((failure) => failure.skipped);
  const failures = result.failures.filter((failure) => !failure.skipped);
  const failed = failures.length;
  if (failed === 0 && skipped.length === 0) return null;
  if (failed === total) {
    return total === 1
      ? `Could not export "${failures[0].name}"`
      : `Could not export any of the ${total} drawings`;
  }
  const exported = total - result.failures.length;
  const parts = [`Exported ${exported} of ${total} drawings.`];
  if (skipped.length > 0) {
    parts.push(
      `The export stopped at its size limit of ${megabytes(result.sizeLimitBytes ?? BATCH_EXPORT_MAX_BYTES)}: ${skipped.length} ${skipped.length === 1 ? "drawing was" : "drawings were"} left out. Export the rest separately.`,
    );
  }
  if (failed > 0) {
    const names = failures
      .slice(0, 3)
      .map((failure) => `"${failure.name}"`)
      .join(", ");
    const more = failed > 3 ? ` and ${failed - 3} more` : "";
    parts.push(`Failed: ${names}${more}.`);
  }
  // Without a file there is no zip, and so no report in it.
  if (exported > 0) parts.push(`See ${FAILED_REPORT_NAME} in the zip.`);
  return parts.join(" ");
};
