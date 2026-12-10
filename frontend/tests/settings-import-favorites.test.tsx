import React from "react";
import { act, create } from "react-test-renderer";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../src/api";
import { loadDrawingMarks } from "../src/components/sidebar/drawingMarksStore";
import { SettingsConfirmModals } from "../src/pages/settings/SettingsConfirmModals";

// Fork: stars restored by an account backup show up without a page reload.

vi.mock("../src/api", () => ({
  api: { post: vi.fn() },
  isAxiosError: (error: { isAxiosError?: boolean }) =>
    error?.isAxiosError === true,
}));
vi.mock("../src/components/sidebar/drawingMarksStore", () => ({
  loadDrawingMarks: vi.fn(async () => undefined),
}));
vi.mock("../src/components/ConfirmModal", () => ({
  ConfirmModal: (props: Record<string, unknown>) =>
    React.createElement("test-dialog", props),
}));

const closed = { isOpen: false, message: "" };

const renderModals = (overrides: Record<string, unknown> = {}) => {
  const props = {
    legacyDbImportConfirmation: { isOpen: false, file: null, info: null },
    setLegacyDbImportConfirmation: vi.fn(),
    importError: closed,
    setImportError: vi.fn(),
    importSuccess: closed,
    setImportSuccess: vi.fn(),
    authToggleConfirm: { isOpen: false, nextEnabled: null },
    setAuthToggleConfirm: vi.fn(),
    authDisableFinalConfirmOpen: false,
    setAuthDisableFinalConfirmOpen: vi.fn(),
    setAuthEnabled: vi.fn(async () => undefined),
    backupImportConfirmation: {
      isOpen: true,
      file: new File(["zip"], "backup.excalidash"),
      info: null,
    },
    setBackupImportConfirmation: vi.fn(),
    backupImportSuccess: false,
    setBackupImportSuccess: vi.fn(),
    backupExportDialog: { ...closed, canRecover: false, recovered: false },
    closeBackupExportDialog: vi.fn(),
    exportRecoveryCopy: vi.fn(),
    backupImportError: closed,
    setBackupImportError: vi.fn(),
    setBackupImportLoading: vi.fn(),
    ...overrides,
  };
  const renderer = create(
    <SettingsConfirmModals
      {...(props as unknown as React.ComponentProps<
        typeof SettingsConfirmModals
      >)}
    />,
  );
  const importDialog = renderer.root.findByProps({ title: "Import backup?" });
  return { props, importDialog };
};

describe("account backup import", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("reloads favorites and recents once the import succeeded", async () => {
    vi.mocked(api.api.post).mockResolvedValue({ data: {} });
    const { props, importDialog } = renderModals();
    await act(async () => {
      await importDialog.props.onConfirm();
    });
    expect(api.api.post).toHaveBeenCalledWith(
      "/import/excalidash",
      expect.any(FormData),
      expect.anything(),
    );
    expect(props.setBackupImportSuccess).toHaveBeenCalledWith(true);
    expect(loadDrawingMarks).toHaveBeenCalledTimes(1);
  });

  it("leaves them alone when the import failed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(api.api.post).mockRejectedValue(new Error("nope"));
    const { props, importDialog } = renderModals();
    await act(async () => {
      await importDialog.props.onConfirm();
    });
    expect(props.setBackupImportSuccess).not.toHaveBeenCalled();
    expect(props.setBackupImportError).toHaveBeenCalled();
    expect(loadDrawingMarks).not.toHaveBeenCalled();
  });

  it("does nothing without a file", async () => {
    const { importDialog } = renderModals({
      backupImportConfirmation: { isOpen: true, file: null, info: null },
    });
    await act(async () => {
      await importDialog.props.onConfirm();
    });
    expect(api.api.post).not.toHaveBeenCalled();
    expect(loadDrawingMarks).not.toHaveBeenCalled();
  });
});
