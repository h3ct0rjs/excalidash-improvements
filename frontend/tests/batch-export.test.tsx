import { describe, expect, it, vi } from "vitest";
import JSZip from "jszip";
import {
  BATCH_EXPORT_LIMIT,
  FAILED_REPORT_NAME,
  batchExportSummary,
  batchExportZipName,
  buildExcalidrawDocument,
  buildFailedReport,
  collectBatchExport,
  createFileNameAllocator,
  pickReferencedFiles,
  sanitizeFileName,
  zipBatchExport,
} from "../src/utils/batchExport";
import { extractDrawingData } from "../src/utils/importHelpers";

describe("batch export file names", () => {
  it("keeps ordinary names, accents and spaces", () => {
    expect(sanitizeFileName("Q3 roadmap")).toBe("Q3 roadmap");
    expect(sanitizeFileName("Diseño año 2026")).toBe("Diseño año 2026");
  });

  it("replaces what file systems refuse", () => {
    expect(sanitizeFileName('a/b\\c:d*e?f"g<h>i|j')).toBe(
      "a_b_c_d_e_f_g_h_i_j",
    );
    expect(sanitizeFileName("tab\there\nnewline")).toBe("tab_here_newline");
    expect(sanitizeFileName("  many   spaces  ")).toBe("many spaces");
  });

  it("never returns an empty, hidden or reserved name", () => {
    expect(sanitizeFileName("")).toBe("Untitled");
    expect(sanitizeFileName("   ")).toBe("Untitled");
    expect(sanitizeFileName("...")).toBe("Untitled");
    expect(sanitizeFileName(".env")).toBe("env");
    expect(sanitizeFileName("name. ")).toBe("name");
    expect(sanitizeFileName("CON")).toBe("_CON");
    expect(sanitizeFileName("lpt1")).toBe("_lpt1");
    expect(sanitizeFileName("../../etc/passwd")).toBe("_.._etc_passwd");
  });

  it("cuts very long names by bytes, never splitting a character", () => {
    expect(sanitizeFileName("x".repeat(500))).toHaveLength(200);
    const cjk = sanitizeFileName("图".repeat(200));
    expect(new TextEncoder().encode(cjk).length).toBeLessThanOrEqual(200);
    expect(cjk).toBe("图".repeat(66));
  });

  it("escapes Windows device names and drops direction marks", () => {
    expect(sanitizeFileName("con")).toBe("_con");
    expect(sanitizeFileName("CON.txt")).toBe("_CON.txt");
    expect(sanitizeFileName("console")).toBe("console");
    expect(sanitizeFileName("plan\u202Egnp.exe")).toBe("plangnp.exe");
  });

  it("numbers duplicates, ignoring case", () => {
    const allocate = createFileNameAllocator();
    expect(allocate("Plan", "png")).toBe("Plan.png");
    expect(allocate("Plan", "png")).toBe("Plan (2).png");
    expect(allocate("plan", "png")).toBe("plan (3).png");
    expect(allocate("Other", "png")).toBe("Other.png");
  });

  it("does not reuse a number a drawing already has in its name", () => {
    const allocate = createFileNameAllocator();
    expect(allocate("Plan (2)", "svg")).toBe("Plan (2).svg");
    expect(allocate("Plan", "svg")).toBe("Plan.svg");
    expect(allocate("Plan", "svg")).toBe("Plan (3).svg");
  });

  it("treats names that sanitise to the same text as duplicates", () => {
    const allocate = createFileNameAllocator();
    expect(allocate("a/b", "excalidraw")).toBe("a_b.excalidraw");
    expect(allocate("a:b", "excalidraw")).toBe("a_b (2).excalidraw");
  });

  it("names the zip after the local date", () => {
    expect(batchExportZipName(new Date(2026, 0, 5, 23, 59))).toBe(
      "excalidash-export-2026-01-05.zip",
    );
    expect(batchExportZipName(new Date(2026, 11, 10))).toBe(
      "excalidash-export-2026-12-10.zip",
    );
  });
});

describe("batch export documents", () => {
  const rectangle = { id: "r1", type: "rectangle", x: 0, y: 0 };
  const image = { id: "i1", type: "image", fileId: "f1" };
  const files = {
    f1: {
      id: "f1",
      mimeType: "image/png",
      dataURL: "data:image/png;base64,AA",
    },
    old: { id: "old", mimeType: "image/png", dataURL: "/api/files/d/old" },
  };

  it("builds an Excalidraw document with a small appState", () => {
    const document = buildExcalidrawDocument(
      {
        elements: [rectangle],
        appState: {
          viewBackgroundColor: "#fafafa",
          gridSize: 20,
          gridStep: 5,
          gridModeEnabled: true,
          zoom: { value: 3 },
          selectedElementIds: { r1: true },
          collaborators: {},
        },
      },
      { f1: files.f1 },
      "https://draw.example",
    );
    expect(document).toEqual({
      type: "excalidraw",
      version: 2,
      source: "https://draw.example",
      elements: [rectangle],
      appState: {
        gridSize: 20,
        gridStep: 5,
        gridModeEnabled: true,
        viewBackgroundColor: "#fafafa",
      },
      files: { f1: files.f1 },
    });
  });

  it("fills in defaults for a drawing without appState", () => {
    const document = buildExcalidrawDocument(
      { elements: null as never, appState: null },
      {},
      "origin",
    );
    expect(document.elements).toEqual([]);
    expect(document.appState).toEqual({
      gridSize: null,
      viewBackgroundColor: "#ffffff",
    });
  });

  it("is accepted by the app's own import", () => {
    const document = buildExcalidrawDocument(
      { elements: [rectangle, image], appState: {} },
      { f1: files.f1 },
      "origin",
    );
    const imported = extractDrawingData(JSON.parse(JSON.stringify(document)));
    expect(imported?.elements).toEqual([rectangle, image]);
    expect(imported?.files).toEqual({ f1: files.f1 });
    expect(imported?.appState.viewBackgroundColor).toBe("#ffffff");
  });

  it("keeps only the files an image element points at", () => {
    expect(pickReferencedFiles([rectangle, image], files)).toEqual({
      f1: files.f1,
    });
    expect(pickReferencedFiles([rectangle], files)).toEqual({});
    expect(pickReferencedFiles(null, null)).toEqual({});
  });
});

describe("batch export run", () => {
  const drawings = [
    { id: "1", name: "Plan" },
    { id: "2", name: "Plan" },
    { id: "3", name: "Broken" },
    { id: "4", name: "Notes" },
  ];

  it("exports in order, names each file and reports progress", async () => {
    const progress: string[] = [];
    const result = await collectBatchExport({
      drawings: drawings.filter((drawing) => drawing.id !== "3"),
      format: "excalidraw",
      exportDrawing: async (target) => `doc ${target.id}`,
      onProgress: (done, total) => progress.push(`${done}/${total}`),
    });
    expect(result.cancelled).toBe(false);
    expect(result.failures).toEqual([]);
    expect(result.entries).toEqual([
      { name: "Plan.excalidraw", data: "doc 1" },
      { name: "Plan (2).excalidraw", data: "doc 2" },
      { name: "Notes.excalidraw", data: "doc 4" },
    ]);
    expect(progress).toEqual(["0/3", "1/3", "2/3", "3/3"]);
  });

  it("keeps going after a failure and adds failed.txt", async () => {
    const result = await collectBatchExport({
      drawings,
      format: "png",
      exportDrawing: async (target) => {
        if (target.id === "3") throw new Error("Could not bundle 1 image");
        return new Uint8Array([Number(target.id)]);
      },
    });
    expect(result.entries.map((entry) => entry.name)).toEqual([
      "Plan.png",
      "Plan (2).png",
      "Notes.png",
      FAILED_REPORT_NAME,
    ]);
    expect(result.failures).toEqual([
      { id: "3", name: "Broken", reason: "Could not bundle 1 image" },
    ]);
    expect(result.entries.at(-1)?.data).toBe(
      "1 drawing could not be exported:\n\n- Broken (3): Could not bundle 1 image\n",
    );
    expect(batchExportSummary(result, drawings.length)).toBe(
      'Exported 3 of 4 drawings. Failed: "Broken" (listed in failed.txt)',
    );
  });

  it("describes a server error by its status", async () => {
    const result = await collectBatchExport({
      drawings: [drawings[0]],
      format: "svg",
      exportDrawing: async () => {
        throw Object.assign(new Error("Request failed"), {
          response: { status: 404 },
        });
      },
    });
    expect(result.entries).toEqual([]);
    expect(result.failures[0].reason).toBe("the server answered 404");
    expect(batchExportSummary(result, 1)).toBe('Could not export "Plan"');
  });

  it("stops when cancelled and keeps no report", async () => {
    const controller = new AbortController();
    const exportDrawing = vi.fn(async (target: { id: string }) => {
      if (target.id === "2") controller.abort();
      return "doc";
    });
    const result = await collectBatchExport({
      drawings,
      format: "svg",
      exportDrawing,
      signal: controller.signal,
    });
    expect(result.cancelled).toBe(true);
    expect(exportDrawing).toHaveBeenCalledTimes(2);
    expect(result.entries.map((entry) => entry.name)).toEqual(["Plan.svg"]);
    expect(batchExportSummary(result, drawings.length)).toBe(
      "Export cancelled",
    );
  });

  it("has nothing to say when everything was exported", async () => {
    const result = await collectBatchExport({
      drawings: [drawings[0]],
      format: "svg",
      exportDrawing: async () => "<svg/>",
    });
    expect(batchExportSummary(result, 1)).toBeNull();
  });

  it("lists every failure, one per line", () => {
    expect(
      buildFailedReport([
        { id: "a", name: "One\nline", reason: "x" },
        { id: "b", name: "Two", reason: "y\nz" },
      ]),
    ).toBe(
      "2 drawings could not be exported:\n\n- One line (a): x\n- Two (b): y z\n",
    );
  });

  it("caps an export at 200 drawings", () => {
    expect(BATCH_EXPORT_LIMIT).toBe(200);
  });
});

describe("batch export zip", () => {
  it("writes a zip that holds each entry under its name", async () => {
    const bytes = await zipBatchExport([
      { name: "Plan.excalidraw", data: '{"type":"excalidraw"}' },
      { name: "Año (2).png", data: new Uint8Array([137, 80, 78, 71]) },
      { name: FAILED_REPORT_NAME, data: "1 drawing could not be exported:\n" },
    ]);
    // Local file header signature: every zip with a file starts with it.
    expect(Array.from(bytes.slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);

    const zip = await JSZip.loadAsync(bytes);
    expect(Object.keys(zip.files)).toEqual([
      "Plan.excalidraw",
      "Año (2).png",
      FAILED_REPORT_NAME,
    ]);
    expect(await zip.file("Plan.excalidraw")!.async("string")).toBe(
      '{"type":"excalidraw"}',
    );
    expect(
      Array.from(await zip.file("Año (2).png")!.async("uint8array")),
    ).toEqual([137, 80, 78, 71]);
  });
});
