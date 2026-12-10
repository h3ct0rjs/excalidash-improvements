import { GIFEncoder, applyPalette, quantize } from "gifenc";

import { drawSvg, prepareAnimation } from "./frames";
import { writeTransparentFrame } from "./gifTransparency";

export type AnimationExportFormat = "gif" | "video";

export type AnimationExportOptions = {
  format: AnimationExportFormat;
  /** output pixels per drawing unit */
  scale: number;
  fps: number;
  durationMs: number;
  background: string;
  /** Fork: GIF only. Leaves out the background; the SVG must not paint one. */
  transparent?: boolean;
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
};

export type AnimationExportResult = { blob: Blob; extension: string };

/** Longest side of the output; larger exports are scaled down to fit. */
export const MAX_OUTPUT_SIDE = 2560;
export const MAX_FRAMES = 900;

const VIDEO_TYPES = [
  { mimeType: "video/mp4;codecs=avc1.42E01E", extension: "mp4" },
  { mimeType: "video/mp4", extension: "mp4" },
  { mimeType: "video/webm;codecs=vp9", extension: "webm" },
  { mimeType: "video/webm", extension: "webm" },
];

export const getVideoType = () =>
  typeof MediaRecorder === "undefined"
    ? null
    : (VIDEO_TYPES.find(({ mimeType }) =>
        MediaRecorder.isTypeSupported(mimeType),
      ) ?? null);

const aborted = () => new DOMException("Export cancelled", "AbortError");

const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** Output size in pixels; video encoders need even numbers. */
export const getOutputSize = (
  width: number,
  height: number,
  scale: number,
  format: AnimationExportFormat,
) => {
  const fit = Math.min(scale, MAX_OUTPUT_SIDE / Math.max(width, height, 1));
  const snap = (value: number) => {
    const pixels = Math.max(2, Math.round(value * fit));
    return format === "video" ? pixels - (pixels % 2) : pixels;
  };
  return { width: snap(width), height: snap(height) };
};

export const getFrameCount = (durationMs: number, fps: number) =>
  Math.min(MAX_FRAMES, Math.max(1, Math.round((durationMs / 1000) * fps)));

/**
 * Renders the animated SVG frame by frame into a GIF, or a video where the
 * browser can record one. A video is recorded in real time.
 */
export const exportAnimation = async (
  source: SVGSVGElement,
  options: AnimationExportOptions,
): Promise<AnimationExportResult> => {
  const { format, fps, durationMs, background, onProgress, signal } = options;
  const transparent = format === "gif" && options.transparent === true;
  const prepared = prepareAnimation(source);
  try {
    const size = getOutputSize(
      prepared.width,
      prepared.height,
      options.scale,
      format,
    );
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) {
      throw new Error("Canvas is not available");
    }
    const frameCount = getFrameCount(durationMs, fps);
    const frameMs = durationMs / frameCount;
    const renderFrame = async (index: number) => {
      if (signal?.aborted) {
        throw aborted();
      }
      prepared.applyFrame(index * frameMs);
      await drawSvg(prepared.svg, context, transparent ? null : background);
    };

    if (format === "gif") {
      const gif = GIFEncoder();
      for (let index = 0; index < frameCount; index++) {
        await renderFrame(index);
        const { data } = context.getImageData(0, 0, size.width, size.height);
        // GIF delays are whole hundredths of a second
        const delay = Math.max(20, Math.round(frameMs / 10) * 10);
        if (transparent) {
          writeTransparentFrame(gif, data, size.width, size.height, delay);
        } else {
          const palette = quantize(data, 256);
          gif.writeFrame(applyPalette(data, palette), size.width, size.height, {
            palette,
            delay,
          });
        }
        onProgress?.((index + 1) / frameCount);
        await nextTask();
      }
      gif.finish();
      return {
        blob: new Blob([new Uint8Array(gif.bytes())], { type: "image/gif" }),
        extension: "gif",
      };
    }

    const type = getVideoType();
    if (!type) {
      throw new Error("This browser cannot record video");
    }
    await renderFrame(0);
    const stream = canvas.captureStream(0);
    const track = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack;
    const recorder = new MediaRecorder(stream, {
      mimeType: type.mimeType,
      videoBitsPerSecond: 8_000_000,
    });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size) {
        chunks.push(event.data);
      }
    };
    const stopped = new Promise<void>((resolve, reject) => {
      recorder.onstop = () => resolve();
      recorder.onerror = () => reject(new Error("Video recording failed"));
    });
    try {
      recorder.start();
      const startedAt = performance.now();
      for (let index = 0; index < frameCount; index++) {
        if (index > 0) {
          await renderFrame(index);
        }
        track.requestFrame();
        onProgress?.((index + 1) / frameCount);
        // the recording runs on the wall clock: hold each frame for its slot
        const wait = startedAt + (index + 1) * frameMs - performance.now();
        await new Promise<void>((resolve) =>
          setTimeout(resolve, Math.max(0, wait)),
        );
      }
    } finally {
      if (recorder.state !== "inactive") {
        recorder.stop();
      }
      await stopped.catch(() => undefined);
      track.stop();
    }
    if (signal?.aborted) {
      throw aborted();
    }
    return {
      blob: new Blob(chunks, { type: type.mimeType.split(";")[0] }),
      extension: type.extension,
    };
  } finally {
    prepared.dispose();
  }
};
