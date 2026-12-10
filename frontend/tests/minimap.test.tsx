import { afterEach, describe, expect, it, vi } from "vitest";
import {
  boxToMinimap,
  describeScene,
  elementBox,
  fitLayout,
  minimapToScene,
  sceneToMinimap,
  scrollToCentre,
  unionBoxes,
  viewportBox,
} from "../src/pages/editor/minimap/geometry";
import {
  MINIMAP_STORAGE_KEY,
  readMinimapShown,
  writeMinimapShown,
} from "../src/pages/editor/minimap/useMinimapToggle";

// Fork: the geometry of the editor's minimap.

const view = (
  scrollX: number,
  scrollY: number,
  zoom: number,
  width = 1000,
  height = 500,
) => ({ scrollX, scrollY, zoom: { value: zoom }, width, height });

const SIZE = { width: 200, height: 140 };

describe("element boxes", () => {
  it("is the element's own box", () => {
    expect(elementBox({ x: 10, y: 20, width: 30, height: 40 })).toEqual({
      x: 10,
      y: 20,
      width: 30,
      height: 40,
    });
  });

  it("turns a negative width or height around", () => {
    expect(elementBox({ x: 100, y: 50, width: -30, height: -20 })).toEqual({
      x: 70,
      y: 30,
      width: 30,
      height: 20,
    });
  });

  it("measures lines and arrows from their points", () => {
    expect(
      elementBox({
        type: "arrow",
        x: 100,
        y: 100,
        width: 50,
        height: 80,
        points: [
          [0, 0],
          [-50, 30],
          [0, -50],
        ],
      }),
    ).toEqual({ x: 50, y: 50, width: 50, height: 80 });
  });

  it("skips an element without usable numbers", () => {
    expect(elementBox({ x: NaN, y: 0, width: 1, height: 1 })).toBeNull();
    expect(
      elementBox({ x: 0, y: 0, width: undefined as never, height: 1 }),
    ).toBeNull();
  });

  it("joins boxes, and has nothing for none", () => {
    expect(unionBoxes([])).toBeNull();
    expect(
      unionBoxes([
        { x: 0, y: 0, width: 10, height: 10 },
        { x: -20, y: 5, width: 5, height: 100 },
      ]),
    ).toEqual({ x: -20, y: 0, width: 30, height: 105 });
  });
});

describe("viewport", () => {
  it("is the screen in scene coordinates", () => {
    expect(viewportBox(view(-100, 50, 2))).toEqual({
      x: 100,
      y: -50,
      width: 500,
      height: 250,
    });
  });

  it("treats a broken zoom as 100%", () => {
    expect(viewportBox(view(0, 0, 0)).width).toBe(1000);
    expect(viewportBox(view(0, 0, NaN)).height).toBe(500);
  });

  it("finds the scroll that centres a point, at any zoom", () => {
    for (const zoom of [0.5, 1, 3]) {
      const state = view(123, -45, zoom);
      const scroll = scrollToCentre(state, { x: 400, y: -300 });
      const moved = viewportBox({ ...state, ...scroll });
      expect(moved.x + moved.width / 2).toBeCloseTo(400);
      expect(moved.y + moved.height / 2).toBeCloseTo(-300);
    }
  });
});

describe("fitting the scene", () => {
  it("scales a wide scene to the width and centres it vertically", () => {
    const bounds = { x: -1000, y: 0, width: 4000, height: 1000 };
    const layout = fitLayout(bounds, SIZE);
    expect(layout.scale).toBeCloseTo(0.05);
    expect(boxToMinimap(layout, bounds)).toEqual({
      x: 0,
      y: 45,
      width: 200,
      height: 50,
    });
  });

  it("scales a tall scene to the height and centres it horizontally", () => {
    const bounds = { x: 0, y: 0, width: 140, height: 1400 };
    const mapped = boxToMinimap(fitLayout(bounds, SIZE), bounds);
    expect(mapped.height).toBeCloseTo(140);
    expect(mapped.x).toBeCloseTo(93);
    expect(mapped.width).toBeCloseTo(14);
  });

  it("keeps the padding free on every side", () => {
    const bounds = { x: 50, y: 50, width: 2000, height: 100 };
    const mapped = boxToMinimap(fitLayout(bounds, SIZE, 8), bounds);
    expect(mapped.x).toBeCloseTo(8);
    expect(mapped.x + mapped.width).toBeCloseTo(192);
    expect(mapped.y).toBeGreaterThanOrEqual(8);
    expect(mapped.y + mapped.height).toBeLessThanOrEqual(132);
  });

  it("copes with a scene that has no size", () => {
    const layout = fitLayout({ x: 5, y: 5, width: 0, height: 0 }, SIZE);
    expect(Number.isFinite(layout.scale)).toBe(true);
    expect(sceneToMinimap(layout, { x: 5, y: 5 })).toEqual({ x: 100, y: 70 });
  });

  it("converts points both ways", () => {
    const layout = fitLayout(
      { x: -300, y: 120, width: 900, height: 2000 },
      SIZE,
      8,
    );
    const point = { x: 17, y: 990 };
    const back = minimapToScene(layout, sceneToMinimap(layout, point));
    expect(back.x).toBeCloseTo(point.x);
    expect(back.y).toBeCloseTo(point.y);
    // The middle of the minimap is the middle of the bounds.
    const middle = minimapToScene(layout, { x: 100, y: 70 });
    expect(middle.x).toBeCloseTo(150);
    expect(middle.y).toBeCloseTo(1120);
  });
});

describe("the scene as the minimap draws it", () => {
  const elements = [
    { type: "frame", x: 0, y: 0, width: 800, height: 450 },
    { type: "rectangle", x: 100, y: 100, width: 300, height: 200 },
    { type: "ellipse", x: 5000, y: 0, width: 10, height: 10, isDeleted: true },
    { type: "rectangle", x: 3000, y: 900, width: -100, height: 100 },
  ];

  it("leaves deleted elements out and marks frames", () => {
    const scene = describeScene(elements, view(0, 0, 1));
    expect(scene.empty).toBe(false);
    expect(scene.boxes.map((entry) => entry.frame)).toEqual([
      true,
      false,
      false,
    ]);
    expect(scene.boxes[2].box).toEqual({
      x: 2900,
      y: 900,
      width: 100,
      height: 100,
    });
  });

  it("bounds the elements and the viewport together", () => {
    // The viewport is far to the left of every element.
    const scene = describeScene(elements, view(2000, 0, 1));
    expect(scene.viewport.x).toBe(-2000);
    expect(scene.bounds).toEqual({ x: -2000, y: 0, width: 5000, height: 1000 });
    // So the viewport is always inside the minimap.
    const mapped = boxToMinimap(fitLayout(scene.bounds, SIZE), scene.viewport);
    expect(mapped.x).toBeGreaterThanOrEqual(0);
    expect(mapped.x + mapped.width).toBeLessThanOrEqual(200);
  });

  it("is empty when every element is deleted", () => {
    const scene = describeScene(
      [{ x: 0, y: 0, width: 5, height: 5, isDeleted: true }],
      view(10, 10, 1),
    );
    expect(scene.empty).toBe(true);
    expect(scene.bounds).toEqual(scene.viewport);
  });

  it("a click on the far right moves the viewport to the right", () => {
    const state = view(0, 0, 1);
    const scene = describeScene(elements, state);
    const layout = fitLayout(scene.bounds, SIZE, 8);
    const scroll = scrollToCentre(
      state,
      minimapToScene(layout, { x: 190, y: 70 }),
    );
    expect(scroll.scrollX).toBeLessThan(state.scrollX);
  });
});

describe("remembering the minimap", () => {
  afterEach(() => vi.unstubAllGlobals());

  const stubStorage = () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    });
    return store;
  };

  it("is hidden until it is turned on", () => {
    const store = stubStorage();
    expect(readMinimapShown()).toBe(false);
    writeMinimapShown(true);
    expect(store.get(MINIMAP_STORAGE_KEY)).toBe("1");
    expect(readMinimapShown()).toBe(true);
    writeMinimapShown(false);
    expect(readMinimapShown()).toBe(false);
  });

  it("is hidden when the browser has no storage", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
    });
    expect(readMinimapShown()).toBe(false);
    expect(() => writeMinimapShown(true)).not.toThrow();
  });

  describe("minimap with a very long stroke", () => {
    it("measures a stroke of 300000 points", () => {
      const points = Array.from({ length: 300000 }, (_, index) => [
        index % 500,
        -(index % 300),
      ]);
      expect(elementBox({ x: 10, y: 20, points } as never)).toEqual({
        x: 10,
        y: -279,
        width: 499,
        height: 299,
      });
    });
  });
});
