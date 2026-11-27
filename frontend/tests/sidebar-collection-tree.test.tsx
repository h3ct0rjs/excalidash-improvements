import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Sidebar } from "../src/components/Sidebar";
import { getDrawings } from "../src/api";
import { translate } from "../src/i18n";

vi.mock("../src/context/AuthContext", () => ({
  useAuth: () => ({ logout: vi.fn(), user: null, authEnabled: false }),
}));
vi.mock("../src/context/useLocale", () => ({
  useLocale: () => ({
    locale: "en",
    language: "en",
    setLanguage: vi.fn(),
    t: (key: never) => translate("en", key),
  }),
}));
vi.mock("../src/api", () => ({ getDrawings: vi.fn() }));
vi.mock("react-router-dom", () => ({
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => (
    <a href={to}>{children}</a>
  ),
}));
vi.mock("../src/components/sidebar/SidebarFooter", () => ({
  SidebarFooter: () => null,
}));
vi.mock("../src/components/ShareCollectionModal", () => ({
  ShareCollectionModal: () => null,
}));
vi.mock("../src/components/ConfirmModal", () => ({ ConfirmModal: () => null }));
vi.mock("../src/components/Logo", () => ({ Logo: () => null }));

const collections = [
  { id: "c1", name: "Architecture", createdAt: 1 },
  { id: "c2", name: "Notes", createdAt: 2 },
];

let renderer: ReactTestRenderer;
const onSelectCollection = vi.fn();

const toggle = (collectionId: string) =>
  renderer.root.findByProps({
    "aria-controls": `collection-drawings-${collectionId}`,
  });
const links = () => renderer.root.findAllByType("a").map((a) => a.props.href);
const click = async (collectionId: string) =>
  act(async () =>
    toggle(collectionId).props.onClick({ stopPropagation: vi.fn() }),
  );

describe("sidebar collection tree", () => {
  beforeEach(async () => {
    vi.mocked(getDrawings).mockReset();
    onSelectCollection.mockReset();
    // The suite runs without a DOM; the sidebar only needs these two.
    vi.stubGlobal("document", {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    await act(async () => {
      renderer = create(
        <Sidebar
          collections={collections}
          selectedCollectionId={undefined}
          onSelectCollection={onSelectCollection}
          onCreateCollection={vi.fn()}
          onEditCollection={vi.fn()}
          onDeleteCollection={vi.fn()}
        />,
      );
    });
  });
  afterEach(async () => {
    await act(async () => renderer.unmount());
    vi.unstubAllGlobals();
  });

  it("lists a collection's drawings when expanded and hides them again", async () => {
    vi.mocked(getDrawings).mockResolvedValue({
      drawings: [
        { id: "d1", name: "Cluster map", collectionId: "c1" },
        { id: "d2", name: "Network", collectionId: "c1" },
      ],
      totalCount: 2,
    } as never);

    expect(getDrawings).not.toHaveBeenCalled();
    expect(links()).toEqual([]);

    await click("c1");

    expect(getDrawings).toHaveBeenCalledWith(
      undefined,
      "c1",
      expect.objectContaining({ sortField: "name" }),
    );
    expect(links()).toEqual(["/editor/d1", "/editor/d2"]);
    expect(toggle("c1").props["aria-label"]).toBe("Hide drawings");
    expect(toggle("c1").props["aria-expanded"]).toBe(true);
    // Expanding must not also select the collection.
    expect(onSelectCollection).not.toHaveBeenCalled();

    await click("c1");
    expect(links()).toEqual([]);
  });

  it("says so when a collection is empty", async () => {
    vi.mocked(getDrawings).mockResolvedValue({
      drawings: [],
      totalCount: 0,
    } as never);
    await click("c2");
    expect(JSON.stringify(renderer.toJSON())).toContain("No drawings");
  });

  it("offers the full collection when the list is truncated", async () => {
    vi.mocked(getDrawings).mockResolvedValue({
      drawings: [{ id: "d1", name: "One", collectionId: "c2" }],
      totalCount: 250,
    } as never);
    await click("c2");
    const showAll = renderer.root
      .findAllByType("button")
      .find(
        (b) =>
          Array.isArray(b.props.children) && b.props.children[0] === "Show all",
      );
    await act(async () => showAll!.props.onClick());
    expect(onSelectCollection).toHaveBeenCalledWith("c2");
  });
});
