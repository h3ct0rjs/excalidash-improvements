import { describe, expect, it } from "vitest";
import {
  applyPresentationAction,
  getSlides,
  moveItem,
  presentationKeyAction,
  slideElements,
  slideOrderChanges,
  slidesSignature,
} from "../src/pages/editor/presentation/slides";
import type { SlideElement } from "../src/pages/editor/presentation/slides";

// Fork: presentations (frames as slides).

const frame = (
  id: string,
  x: number,
  y: number,
  extra: Partial<SlideElement> = {},
): SlideElement => ({
  id,
  type: "frame",
  x,
  y,
  width: 800,
  height: 450,
  version: 1,
  ...extra,
});

const shape = (id: string, frameId: string | null, version = 1) =>
  ({
    id,
    type: "rectangle",
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    frameId,
    version,
  }) satisfies SlideElement;

const ids = (elements: SlideElement[]) =>
  getSlides(elements).map((slide) => slide.id);

describe("getSlides", () => {
  it("reads frames top to bottom, then left to right", () => {
    expect(
      ids([
        frame("c", 0, 600),
        frame("b", 900, 10),
        frame("a", 0, 0),
        shape("r", "a"),
      ]),
    ).toEqual(["a", "b", "c"]);
  });

  it("puts ordered frames first, in their stored order", () => {
    expect(
      ids([
        frame("a", 0, 0),
        frame("b", 900, 0, { customData: { slideOrder: 1 } }),
        frame("c", 0, 600, { customData: { slideOrder: 0 } }),
      ]),
    ).toEqual(["c", "b", "a"]);
  });

  it("skips deleted frames and ignores a stored order that is not a number", () => {
    expect(
      ids([
        frame("a", 0, 0, { isDeleted: true }),
        frame("b", 900, 0, { customData: { slideOrder: "0" } }),
        frame("c", 0, 0),
      ]),
    ).toEqual(["c", "b"]);
  });

  it("names a slide after its frame, or by its position", () => {
    const slides = getSlides([
      frame("a", 0, 0, { name: "  Intro " }),
      frame("b", 900, 0, { name: null }),
    ]);
    expect(slides.map((slide) => slide.title)).toEqual(["Intro", "Slide 2"]);
  });
});

describe("default order", () => {
  it("is the same whatever order the frames come in", () => {
    // A staircase: each step is under a row high, the ends are not.
    const stairs = [frame("a", 200, 0), frame("b", 100, 30), frame("c", 0, 60)];
    const orders = [
      [0, 1, 2],
      [2, 1, 0],
      [1, 2, 0],
      [1, 0, 2],
    ].map((order) => ids(order.map((i) => stairs[i])).join());
    expect(new Set(orders).size).toBe(1);
  });
});

describe("slideElements", () => {
  it("is the frame and what it holds", () => {
    const scene = [
      frame("a", 0, 0),
      shape("in", "a"),
      shape("out", null),
      shape("other", "b"),
      { ...shape("gone", "a"), isDeleted: true },
    ];
    expect(slideElements(scene, "a").map((element) => element.id)).toEqual([
      "a",
      "in",
    ]);
  });
});

describe("slidesSignature", () => {
  const scene = [frame("a", 0, 0), shape("in", "a"), shape("out", null)];

  it("ignores changes outside the slides", () => {
    expect(slidesSignature([scene[0], scene[1], shape("out", null, 9)])).toBe(
      slidesSignature(scene),
    );
  });

  it("changes when a slide's content, name or order changes", () => {
    const before = slidesSignature(scene);
    expect(slidesSignature([scene[0], shape("in", "a", 2), scene[2]])).not.toBe(
      before,
    );
    expect(
      slidesSignature([frame("a", 0, 0, { name: "Intro" }), ...scene.slice(1)]),
    ).not.toBe(before);
    expect(slidesSignature([...scene, frame("b", 900, 0)])).not.toBe(before);
  });
});

describe("reordering", () => {
  it("moves one item and leaves the list alone for a bad index", () => {
    expect(moveItem(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    expect(moveItem(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(moveItem(["a", "b", "c"], 1, 5)).toEqual(["a", "b", "c"]);
  });

  it("returns only the frames whose order changes", () => {
    const scene = [
      frame("a", 0, 0, { customData: { slideOrder: 0 } }),
      frame("b", 900, 0, { customData: { slideOrder: 1 } }),
      frame("c", 0, 600),
    ];
    expect([...slideOrderChanges(scene, ["a", "c", "b"])]).toEqual([
      ["c", 1],
      ["b", 2],
    ]);
  });

  it("round-trips: applying the changes gives the requested order", () => {
    const scene = [frame("a", 0, 0), frame("b", 900, 0), frame("c", 0, 600)];
    const wanted = ["c", "a", "b"];
    const changes = slideOrderChanges(scene, wanted);
    const next = scene.map((element) =>
      changes.has(element.id)
        ? { ...element, customData: { slideOrder: changes.get(element.id) } }
        : element,
    );
    expect(ids(next)).toEqual(wanted);
  });
});

describe("presenting", () => {
  it("maps keys to actions", () => {
    expect(presentationKeyAction("ArrowRight")).toBe("next");
    expect(presentationKeyAction(" ")).toBe("next");
    expect(presentationKeyAction("PageUp")).toBe("previous");
    expect(presentationKeyAction("Home")).toBe("first");
    expect(presentationKeyAction("End")).toBe("last");
    expect(presentationKeyAction("Escape")).toBe("exit");
    expect(presentationKeyAction("a")).toBeNull();
    // On a focused button, Enter and Space press the button.
    expect(presentationKeyAction("Enter", true)).toBeNull();
    expect(presentationKeyAction(" ", true)).toBeNull();
    expect(presentationKeyAction("ArrowRight", true)).toBe("next");
  });

  it("stays within the deck", () => {
    expect(applyPresentationAction("next", 0, 3)).toBe(1);
    expect(applyPresentationAction("next", 2, 3)).toBe(2);
    expect(applyPresentationAction("previous", 0, 3)).toBe(0);
    expect(applyPresentationAction("last", 0, 3)).toBe(2);
    expect(applyPresentationAction("first", 2, 3)).toBe(0);
    expect(applyPresentationAction("next", 0, 0)).toBe(0);
  });
});
