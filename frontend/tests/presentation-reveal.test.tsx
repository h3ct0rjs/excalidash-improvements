import { describe, expect, it } from "vitest";
import {
  applyRevealMove,
  clampRevealPosition,
  followSlideIndex,
  isRevealEnd,
  isRevealSlide,
  revealStepCount,
  revealUnits,
  revealedIds,
  withSlideReveal,
} from "../src/pages/editor/presentation/reveal";
import {
  adoptStoredNotes,
  getSlides,
  NEW_SLIDE_GAP,
  NEW_SLIDE_HEIGHT,
  NEW_SLIDE_WIDTH,
  nextSlidePlacement,
} from "../src/pages/editor/presentation/slides";
import type { SlideElement } from "../src/pages/editor/presentation/slides";

// Fork: presentations. Step-by-step reveal, following edits, "Add slide"
// and the notes field under changes by a collaborator.

const frame = (
  id: string,
  x = 0,
  y = 0,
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

const shape = (
  id: string,
  x: number,
  y: number,
  extra: Partial<SlideElement> = {},
): SlideElement => ({
  id,
  type: "rectangle",
  x,
  y,
  width: 100,
  height: 50,
  frameId: "f",
  version: 1,
  ...extra,
});

const keys = (elements: SlideElement[], frameId = "f") =>
  revealUnits(elements, frameId).map((unit) => unit.key);

describe("reveal flag", () => {
  it("is on only when the frame says so", () => {
    expect(isRevealSlide(frame("f"))).toBe(false);
    expect(
      isRevealSlide(frame("f", 0, 0, { customData: { slideReveal: true } })),
    ).toBe(true);
    expect(
      isRevealSlide(frame("f", 0, 0, { customData: { slideReveal: "yes" } })),
    ).toBe(false);
  });

  it("is written next to the rest of the frame's data", () => {
    const data = { slideOrder: 2, slideNotes: "Hi" };
    expect(withSlideReveal(data, true)).toEqual({ ...data, slideReveal: true });
    expect(withSlideReveal({ ...data, slideReveal: true }, false)).toEqual(
      data,
    );
    expect(withSlideReveal(null, false)).toEqual({});
    expect(data).toEqual({ slideOrder: 2, slideNotes: "Hi" });
  });
});

describe("revealUnits", () => {
  it("orders the units by rows, then left to right", () => {
    expect(
      keys([
        frame("f"),
        shape("bottom-left", 10, 300),
        shape("top-right", 400, 100),
        shape("top-left", 10, 110),
        shape("middle", 200, 200),
      ]),
    ).toEqual(["top-left", "top-right", "middle", "bottom-left"]);
  });

  it("only takes what is on the slide", () => {
    expect(
      keys([
        frame("f"),
        frame("g", 1000),
        shape("mine", 0, 0),
        shape("theirs", 0, 0, { frameId: "g" }),
        shape("loose", 0, 0, { frameId: null }),
        shape("gone", 0, 0, { isDeleted: true }),
      ]),
    ).toEqual(["mine"]);
    expect(revealUnits([frame("f")], "f")).toEqual([]);
  });

  it("counts a group as one unit, named by its outermost group", () => {
    const units = revealUnits(
      [
        frame("f"),
        shape("a", 300, 0, { groupIds: ["inner", "outer"] }),
        shape("b", 350, 60, { groupIds: ["outer"] }),
        shape("alone", 0, 0),
      ],
      "f",
    );
    expect(units.map((unit) => unit.key)).toEqual(["alone", "outer"]);
    expect(units[1].ids).toEqual(["a", "b"]);
  });

  it("places a group by its top left corner", () => {
    expect(
      keys([
        frame("f"),
        shape("single", 200, 0),
        shape("g1", 500, 0, { groupIds: ["g"] }),
        shape("g2", 20, 90, { groupIds: ["g"] }),
      ]),
    ).toEqual(["g", "single"]);
  });

  it("keeps a bound text with its container", () => {
    const units = revealUnits(
      [
        frame("f"),
        shape("box", 300, 0),
        shape("label", 310, 10, { type: "text", containerId: "box" }),
        shape("arrow", 0, 0, { type: "arrow" }),
        // The label of an arrow sits elsewhere than the arrow starts.
        shape("arrow-label", 600, 200, { type: "text", containerId: "arrow" }),
        // A container that is not on the slide does not hold the text.
        shape("orphan", 700, 0, { type: "text", containerId: "missing" }),
      ],
      "f",
    );
    expect(units.map((unit) => unit.ids)).toEqual([
      ["arrow", "arrow-label"],
      ["box", "label"],
      ["orphan"],
    ]);
  });

  it("puts a grouped container's text in the group", () => {
    const units = revealUnits(
      [
        frame("f"),
        shape("box", 0, 0, { groupIds: ["g"] }),
        shape("label", 5, 5, { type: "text", containerId: "box" }),
        shape("other", 200, 0, { groupIds: ["g"] }),
      ],
      "f",
    );
    expect(units).toHaveLength(1);
    expect(units[0].ids).toEqual(["box", "label", "other"]);
  });

  it("keeps an animated dot with the line it moves along", () => {
    const units = revealUnits(
      [
        frame("f"),
        shape("line", 0, 200, { type: "arrow" }),
        shape("dot", 500, 0, {
          type: "ellipse",
          customData: { animationDot: { arrowId: "line" } },
        }),
      ],
      "f",
    );
    expect(units.map((unit) => unit.ids)).toEqual([["line", "dot"]]);
  });

  it("makes each arrow its own unit, placed by its leftmost point", () => {
    expect(
      keys([
        frame("f"),
        shape("box", 100, 0),
        shape("arrow", 300, 0, {
          type: "arrow",
          points: [
            [0, 0],
            [-250, 5],
          ],
        }),
      ]),
    ).toEqual(["arrow", "box"]);
  });

  it("records the stacking order and a revision per unit", () => {
    const scene = [
      frame("f"),
      shape("under", 400, 0),
      shape("over", 0, 0, { version: 3 }),
    ];
    const units = revealUnits(scene, "f");
    expect(units.map((unit) => [unit.key, unit.z])).toEqual([
      ["over", 1],
      ["under", 0],
    ]);
    const edited = revealUnits(
      scene.map((element) =>
        element.id === "over" ? { ...element, version: 4 } : element,
      ),
      "f",
    );
    expect(edited[0].revision).not.toBe(units[0].revision);
    expect(edited[1].revision).toBe(units[1].revision);
  });

  it("gives the same order whatever order the scene lists them in", () => {
    const scene = [
      shape("a", 0, 0),
      shape("b", 200, 0),
      shape("c", 0, 200),
      frame("f"),
    ];
    expect(keys(scene)).toEqual(keys([...scene].reverse()));
  });
});

describe("reveal steps", () => {
  it("is one step unless the slide reveals several units", () => {
    const on = frame("f", 0, 0, { customData: { slideReveal: true } });
    expect(revealStepCount(frame("f"), 4)).toBe(1);
    expect(revealStepCount(on, 4)).toBe(4);
    expect(revealStepCount(on, 1)).toBe(1);
    expect(revealStepCount(on, 0)).toBe(1);
  });

  it("shows the first unit at step 0 and one more with each step", () => {
    const units = revealUnits(
      [frame("f"), shape("a", 0, 0), shape("b", 200, 0), shape("c", 400, 0)],
      "f",
    );
    expect(revealedIds(units, 0)).toEqual(["a"]);
    expect(revealedIds(units, 1)).toEqual(["a", "b"]);
    expect(revealedIds(units, 9)).toEqual(["a", "b", "c"]);
  });
});

describe("applyRevealMove", () => {
  // Slide 1 has three steps; the others are plain.
  const counts = [1, 3, 1];

  it("moves slide by slide in a deck without reveal", () => {
    const plain = [1, 1, 1];
    expect(applyRevealMove("next", { slide: 0, step: 0 }, plain)).toEqual({
      slide: 1,
      step: 0,
    });
    expect(applyRevealMove("previous", { slide: 1, step: 0 }, plain)).toEqual({
      slide: 0,
      step: 0,
    });
    expect(applyRevealMove("next", { slide: 2, step: 0 }, plain)).toEqual({
      slide: 2,
      step: 0,
    });
    expect(applyRevealMove("previous", { slide: 0, step: 0 }, plain)).toEqual({
      slide: 0,
      step: 0,
    });
  });

  it("walks through the steps before the next slide", () => {
    let at = { slide: 0, step: 0 };
    const seen = [];
    for (let press = 0; press < 5; press += 1) {
      at = applyRevealMove("next", at, counts);
      seen.push(`${at.slide}.${at.step}`);
    }
    expect(seen).toEqual(["1.0", "1.1", "1.2", "2.0", "2.0"]);
  });

  it("hides the last step, then enters the slide before fully revealed", () => {
    let at = { slide: 2, step: 0 };
    const seen = [];
    for (let press = 0; press < 5; press += 1) {
      at = applyRevealMove("previous", at, counts);
      seen.push(`${at.slide}.${at.step}`);
    }
    expect(seen).toEqual(["1.2", "1.1", "1.0", "0.0", "0.0"]);
  });

  it("opens the first and the last slide at their first step", () => {
    expect(applyRevealMove("first", { slide: 1, step: 2 }, [3, 3])).toEqual({
      slide: 0,
      step: 0,
    });
    expect(applyRevealMove("last", { slide: 0, step: 1 }, [3, 3])).toEqual({
      slide: 1,
      step: 0,
    });
  });

  it("starts from a real position when given one that is not", () => {
    expect(applyRevealMove("next", { slide: 1, step: 7 }, counts)).toEqual({
      slide: 2,
      step: 0,
    });
    expect(applyRevealMove("previous", { slide: 9, step: 0 }, counts)).toEqual({
      slide: 1,
      step: 2,
    });
    expect(applyRevealMove("next", { slide: 0, step: 0 }, [])).toEqual({
      slide: 0,
      step: 0,
    });
  });

  it("knows the end of the deck", () => {
    expect(isRevealEnd({ slide: 2, step: 0 }, counts)).toBe(true);
    expect(isRevealEnd({ slide: 1, step: 2 }, counts)).toBe(false);
    expect(isRevealEnd({ slide: 1, step: 1 }, [1, 3])).toBe(false);
    expect(isRevealEnd({ slide: 1, step: 2 }, [1, 3])).toBe(true);
  });
});

describe("following the drawing while presenting", () => {
  it("clamps a step that no longer exists", () => {
    expect(clampRevealPosition({ slide: 1, step: 2 }, [1, 2])).toEqual({
      slide: 1,
      step: 1,
    });
    expect(clampRevealPosition({ slide: 5, step: 2 }, [1, 2])).toEqual({
      slide: 1,
      step: 1,
    });
    expect(clampRevealPosition({ slide: -1, step: -1 }, [2])).toEqual({
      slide: 0,
      step: 0,
    });
  });

  it("stays on the same frame when slides are added or moved", () => {
    expect(followSlideIndex(["a", "b", "c"], ["x", "a", "b", "c"], 1)).toBe(2);
    expect(followSlideIndex(["a", "b", "c"], ["c", "b", "a"], 0)).toBe(2);
    expect(followSlideIndex(["a", "b"], ["a", "b", "c"], 1)).toBe(1);
  });

  it("goes to the nearest slide when the current one is deleted", () => {
    expect(followSlideIndex(["a", "b", "c"], ["a", "c"], 1)).toBe(1);
    expect(followSlideIndex(["a", "b", "c"], ["a", "b"], 2)).toBe(1);
    expect(followSlideIndex(["a"], [], 0)).toBe(0);
  });
});

describe("nextSlidePlacement", () => {
  it("is a 16:9 frame at the origin given for an empty deck", () => {
    expect(nextSlidePlacement([], { x: 40, y: 60 })).toEqual({
      x: 40,
      y: 60,
      width: NEW_SLIDE_WIDTH,
      height: NEW_SLIDE_HEIGHT,
    });
    expect(NEW_SLIDE_WIDTH / NEW_SLIDE_HEIGHT).toBeCloseTo(16 / 9);
  });

  it("goes right of the last slide, with its size", () => {
    expect(
      nextSlidePlacement([frame("a", 0, 0), frame("b", 1000, 20)]),
    ).toEqual({ x: 1800 + NEW_SLIDE_GAP, y: 20, width: 800, height: 450 });
  });

  it("follows the deck's order, not the canvas", () => {
    const scene = [
      frame("a", 0, 0, { customData: { slideOrder: 1 } }),
      frame("b", 0, 1000, { customData: { slideOrder: 0 } }),
    ];
    expect(getSlides(scene).map((slide) => slide.id)).toEqual(["b", "a"]);
    expect(nextSlidePlacement(scene)).toMatchObject({
      x: 800 + NEW_SLIDE_GAP,
      y: 0,
    });
  });

  it("moves past a frame that is already there", () => {
    const scene = [
      frame("last", 0, 0, { customData: { slideOrder: 2 } }),
      frame("first", 900, 0, { customData: { slideOrder: 0 } }),
      frame("second", 1800, 100, { customData: { slideOrder: 1 } }),
    ];
    const place = nextSlidePlacement(scene);
    expect(place).toMatchObject({ x: 2600 + NEW_SLIDE_GAP, y: 0 });
  });

  it("falls back to 16:9 when the last frame has no size", () => {
    expect(
      nextSlidePlacement([frame("a", 0, 0, { width: 0, height: 0 })]),
    ).toEqual({
      x: NEW_SLIDE_GAP,
      y: 0,
      width: NEW_SLIDE_WIDTH,
      height: NEW_SLIDE_HEIGHT,
    });
  });
});

describe("adoptStoredNotes", () => {
  it("takes a collaborator's notes when nothing unsaved was typed", () => {
    expect(adoptStoredNotes({ draft: "old", dirty: false }, "newer")).toEqual({
      draft: "newer",
      dirty: false,
    });
  });

  it("keeps what the user typed and has not been written yet", () => {
    const field = { draft: "mine", dirty: true };
    expect(adoptStoredNotes(field, "theirs")).toEqual(field);
  });

  it("is clean again once the frame holds what was typed", () => {
    expect(adoptStoredNotes({ draft: "mine", dirty: true }, "mine")).toEqual({
      draft: "mine",
      dirty: false,
    });
    // Then the next change by someone else is taken.
    expect(adoptStoredNotes({ draft: "mine", dirty: false }, "theirs")).toEqual(
      { draft: "theirs", dirty: false },
    );
  });

  it("treats notes of white space as the empty notes they are stored as", () => {
    expect(adoptStoredNotes({ draft: "  \n", dirty: true }, "")).toEqual({
      draft: "  \n",
      dirty: false,
    });
  });
});
