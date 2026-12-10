import { describe, expect, it } from "vitest";
import {
  applyPresentationAction,
  duplicateSlideOrderChanges,
  formatElapsed,
  getSlides,
  hasSlideNotes,
  moveItem,
  normalizeSlideNotes,
  parsePresentationLink,
  presentationKeyAction,
  presentationLink,
  presenterKeyAction,
  SLIDE_NOTES_MAX,
  slideElements,
  slideNotes,
  slideOrderChanges,
  slidesSignature,
  withSlideNotes,
  withoutPresentationParams,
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

describe("duplicateSlideOrderChanges", () => {
  const ordered = (id: string, x: number, y: number, slideOrder: number) =>
    frame(id, x, y, { customData: { slideOrder } });
  const apply = (scene: SlideElement[]) => {
    const changes = duplicateSlideOrderChanges(scene);
    return scene.map((element) =>
      changes.has(element.id)
        ? {
            ...element,
            customData: {
              ...element.customData,
              slideOrder: changes.get(element.id),
            },
          }
        : element,
    );
  };

  it("leaves a deck alone when no order is used twice", () => {
    expect(
      duplicateSlideOrderChanges([
        ordered("a", 0, 0, 0),
        // Gaps are fine: only the relative order matters.
        ordered("b", 900, 0, 5),
        frame("c", 0, 600),
        shape("r", "a"),
      ]).size,
    ).toBe(0);
    expect(duplicateSlideOrderChanges([]).size).toBe(0);
  });

  it("moves the later holder of a number to the end", () => {
    const scene = [
      ordered("a", 0, 0, 0),
      ordered("b", 900, 0, 1),
      ordered("c", 1800, 0, 2),
      // A pasted copy of "a": lower on the canvas, same number.
      ordered("pasted", 0, 600, 0),
    ];
    expect([...duplicateSlideOrderChanges(scene)]).toEqual([["pasted", 3]]);
    expect(ids(apply(scene))).toEqual(["a", "b", "c", "pasted"]);
  });

  it("keeps the first holder by position, then by id", () => {
    const scene = [
      ordered("z", 0, 600, 0),
      ordered("y", 900, 0, 0),
      ordered("x", 0, 0, 0),
      ordered("w", 0, 0, 0),
      ordered("last", 0, 0, 1),
    ];
    const next = apply(scene);
    // "w" and "x" share a place and "w" has the lower id; the others follow
    // in reading order, after every slide that kept its number.
    expect(ids(next)).toEqual(["w", "last", "x", "y", "z"]);
    expect(
      getSlides(next).map((slide) => slide.frame.customData?.slideOrder),
    ).toEqual([0, 1, 2, 3, 4]);
    expect(duplicateSlideOrderChanges(next).size).toBe(0);
  });

  it("puts duplicates after frames that have no order yet", () => {
    const scene = [
      ordered("a", 0, 0, 0),
      ordered("copy", 0, 600, 0),
      frame("new", 900, 0),
    ];
    expect(ids(apply(scene))).toEqual(["a", "new", "copy"]);
  });

  it("ignores deleted frames", () => {
    expect(
      duplicateSlideOrderChanges([
        ordered("a", 0, 0, 0),
        { ...ordered("gone", 0, 600, 0), isDeleted: true },
      ]).size,
    ).toBe(0);
  });
});

describe("presentation links", () => {
  it("is null unless the link asks for present mode", () => {
    expect(parsePresentationLink("")).toBeNull();
    expect(parsePresentationLink("?slide=2&auto=5")).toBeNull();
    expect(parsePresentationLink("?present=0")).toBeNull();
    expect(parsePresentationLink("?present=yes")).toBeNull();
  });

  it("reads the slide, counted from 1, and the seconds per slide", () => {
    expect(parsePresentationLink("?present=1")).toEqual({
      startIndex: 0,
      autoAdvance: null,
    });
    expect(parsePresentationLink("?present=1&slide=3&auto=10")).toEqual({
      startIndex: 2,
      autoAdvance: 10,
    });
    expect(parsePresentationLink("present=1&slide=1")?.startIndex).toBe(0);
  });

  it("ignores values it cannot use", () => {
    for (const slide of ["0", "-2", "2.5", "two", "", "1e3"])
      expect(
        parsePresentationLink(`?present=1&slide=${slide}`)?.startIndex,
      ).toBe(0);
    for (const auto of ["1", "121", "0", "-5", "2.5", "fast", ""])
      expect(
        parsePresentationLink(`?present=1&auto=${auto}`)?.autoAdvance,
      ).toBeNull();
    expect(parsePresentationLink("?present=1&auto=2")?.autoAdvance).toBe(2);
    expect(parsePresentationLink("?present=1&auto=120")?.autoAdvance).toBe(120);
  });

  it("builds the link from the page's URL", () => {
    expect(presentationLink("https://draw.test/editor/abc")).toBe(
      "https://draw.test/editor/abc?present=1",
    );
    // Other parameters and the hash stay; an old slide or pace does not.
    expect(
      presentationLink(
        "https://draw.test/shared/abc?token=t&present=1&slide=4&auto=9#k",
      ),
    ).toBe("https://draw.test/shared/abc?token=t&present=1#k");
  });

  it("takes its own parameters off a URL and nothing else", () => {
    expect(
      withoutPresentationParams(
        "https://draw.test/editor/abc?present=1&slide=2&auto=5",
      ),
    ).toBe("https://draw.test/editor/abc");
    expect(
      withoutPresentationParams(
        "https://draw.test/shared/abc?token=t&present=1#k",
      ),
    ).toBe("https://draw.test/shared/abc?token=t#k");
    expect(withoutPresentationParams("https://draw.test/editor/abc?a=1")).toBe(
      "https://draw.test/editor/abc?a=1",
    );
  });

  it("round-trips through the parser", () => {
    const link = presentationLink("https://draw.test/editor/abc?slide=7");
    expect(parsePresentationLink(new URL(link).search)).toEqual({
      startIndex: 0,
      autoAdvance: null,
    });
  });
});

describe("laser pointer", () => {
  it("is toggled with L, also from a focused button", () => {
    expect(presentationKeyAction("l")).toBe("laser");
    expect(presentationKeyAction("L")).toBe("laser");
    expect(presentationKeyAction("l", true)).toBe("laser");
  });
});

describe("speaker notes", () => {
  it("reads the notes of a frame, and none from anything that is not text", () => {
    expect(
      slideNotes(frame("a", 0, 0, { customData: { slideNotes: "Hi" } })),
    ).toBe("Hi");
    expect(slideNotes(frame("a", 0, 0))).toBe("");
    for (const value of [null, 7, ["x"], { text: "x" }, true])
      expect(
        slideNotes(frame("a", 0, 0, { customData: { slideNotes: value } })),
      ).toBe("");
  });

  it("puts them on the slides, so a deck carries its notes", () => {
    const slides = getSlides([
      frame("a", 0, 0, { customData: { slideOrder: 0, slideNotes: "One" } }),
      frame("b", 900, 0),
    ]);
    expect(slides.map((slide) => slide.notes)).toEqual(["One", ""]);
  });

  it("caps the length and uses one kind of line end", () => {
    expect(normalizeSlideNotes("a\r\nb\rc\nd")).toBe("a\nb\nc\nd");
    const long = "x".repeat(SLIDE_NOTES_MAX + 50);
    expect(normalizeSlideNotes(long)).toHaveLength(SLIDE_NOTES_MAX);
    expect(
      slideNotes(frame("a", 0, 0, { customData: { slideNotes: long } })),
    ).toHaveLength(SLIDE_NOTES_MAX);
    expect(withSlideNotes(null, long).slideNotes).toHaveLength(SLIDE_NOTES_MAX);
  });

  it("keeps the rest of the frame's data when notes are written", () => {
    const data = { slideOrder: 2, animation: { type: "pulse" } };
    expect(withSlideNotes(data, "Say hello\nthen wait")).toEqual({
      ...data,
      slideNotes: "Say hello\nthen wait",
    });
    // The data it was given is left alone.
    expect(data).toEqual({ slideOrder: 2, animation: { type: "pulse" } });
    expect(withSlideNotes(undefined, "x")).toEqual({ slideNotes: "x" });
  });

  it("removes the entry when the notes are emptied", () => {
    const data = { slideOrder: 1, slideNotes: "old" };
    expect(withSlideNotes(data, "")).toEqual({ slideOrder: 1 });
    expect(withSlideNotes(data, "  \n ")).toEqual({ slideOrder: 1 });
    expect(withSlideNotes(null, "")).toEqual({});
  });

  it("knows which slides have notes", () => {
    expect(hasSlideNotes("x")).toBe(true);
    expect(hasSlideNotes("")).toBe(false);
    expect(hasSlideNotes(" \n\t")).toBe(false);
  });

  it("keeps markup in notes as the text it is", () => {
    const text = '<img src=x onerror="alert(1)">';
    expect(withSlideNotes(null, text).slideNotes).toBe(text);
  });
});

describe("presenter view", () => {
  it("is toggled with P and full screen with F", () => {
    expect(presentationKeyAction("p")).toBe("presenter");
    expect(presentationKeyAction("P")).toBe("presenter");
    expect(presentationKeyAction("f")).toBe("fullscreen");
    expect(presentationKeyAction("F")).toBe("fullscreen");
  });

  it("drives the presentation with the same keys from its own window", () => {
    for (const key of ["ArrowRight", "ArrowDown", "PageDown", " ", "Enter"])
      expect(presenterKeyAction(key)).toBe("next");
    for (const key of ["ArrowLeft", "ArrowUp", "PageUp"])
      expect(presenterKeyAction(key)).toBe("previous");
    expect(presenterKeyAction("Home")).toBe("first");
    expect(presenterKeyAction("End")).toBe("last");
    expect(presenterKeyAction("Escape")).toBe("exit");
    expect(presenterKeyAction("p")).toBe("presenter");
  });

  it("leaves alone the keys that belong to the audience's screen", () => {
    expect(presenterKeyAction("l")).toBeNull();
    expect(presenterKeyAction("f")).toBeNull();
    expect(presenterKeyAction("x")).toBeNull();
    // A focused button is pressed by Space and Enter.
    expect(presenterKeyAction(" ", true)).toBeNull();
    expect(presenterKeyAction("Enter", true)).toBeNull();
    expect(presenterKeyAction("ArrowRight", true)).toBe("next");
  });

  it("formats the elapsed time", () => {
    expect(formatElapsed(0)).toBe("0:00");
    expect(formatElapsed(999)).toBe("0:00");
    expect(formatElapsed(65_000)).toBe("1:05");
    expect(formatElapsed(59 * 60_000 + 59_000)).toBe("59:59");
    expect(formatElapsed(3_600_000)).toBe("1:00:00");
    expect(formatElapsed(3_600_000 + 125_000)).toBe("1:02:05");
    expect(formatElapsed(-5)).toBe("0:00");
    expect(formatElapsed(Number.NaN)).toBe("0:00");
  });
});
