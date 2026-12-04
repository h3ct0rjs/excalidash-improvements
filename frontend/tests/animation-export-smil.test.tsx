import { describe, expect, it } from "vitest";

import {
  getFrameCount,
  getOutputSize,
} from "../src/pages/editor/animation-export/exportAnimation";
import {
  getLoopDuration,
  parseClock,
  readAnimation,
  sampleAnimation,
} from "../src/pages/editor/animation-export/smil";

const read = (tagName: string, attributes: Record<string, string>) =>
  readAnimation(tagName, (name) => attributes[name] ?? null)!;

describe("animation export: SMIL replay", () => {
  it("parses clock values", () => {
    expect(parseClock("1500ms")).toBe(1500);
    expect(parseClock("2s")).toBe(2000);
    expect(parseClock("0.5")).toBe(500);
    expect(parseClock("-250ms")).toBe(-250);
    expect(parseClock("indefinite")).toBeNull();
    expect(parseClock(null)).toBeNull();
  });

  it("ignores nodes it cannot replay", () => {
    expect(readAnimation("set", () => "1s")).toBeNull();
    expect(readAnimation("animate", () => null)).toBeNull();
    expect(
      readAnimation("animate", (name) =>
        name === "dur" ? "1s" : name === "values" ? "red;blue" : null,
      ),
    ).toBeNull();
  });

  it("replays a flowing dash offset and repeats it", () => {
    const flow = read("animate", {
      attributeName: "stroke-dashoffset",
      values: "0;-20",
      dur: "1000ms",
      calcMode: "linear",
    });
    expect(flow.attributeName).toBe("stroke-dashoffset");
    expect(sampleAnimation(flow, 0)).toBe(0);
    expect(sampleAnimation(flow, 250)).toBe(-5);
    expect(sampleAnimation(flow, 1000)).toBe(0);
    expect(sampleAnimation(flow, 1750)).toBe(-15);
  });

  it("honours key times, including a held value", () => {
    const draw = read("animate", {
      attributeName: "stroke-dashoffset",
      values: "1;0;0",
      keyTimes: "0;0.7;1",
      dur: "2000ms",
    });
    expect(sampleAnimation(draw, 700)).toBeCloseTo(0.5);
    expect(sampleAnimation(draw, 1400)).toBeCloseTo(0);
    expect(sampleAnimation(draw, 1900)).toBe(0);
  });

  it("eases spline animations and steps discrete ones", () => {
    const pulse = read("animate", {
      attributeName: "opacity",
      values: "1;0.25;1",
      keyTimes: "0;0.5;1",
      calcMode: "spline",
      keySplines: "0.4 0 0.6 1;0.4 0 0.6 1",
      dur: "1000ms",
    });
    expect(sampleAnimation(pulse, 0)).toBe(1);
    expect(sampleAnimation(pulse, 500)).toBeCloseTo(0.25);
    // symmetric ease: halfway through the interval is halfway in value
    expect(sampleAnimation(pulse, 250)).toBeCloseTo(0.625, 3);
    // but it starts slower than a straight line would
    expect(sampleAnimation(pulse, 50)!).toBeGreaterThan(1 - 0.75 * 0.1);

    const blink = read("animate", {
      attributeName: "opacity",
      calcMode: "discrete",
      values: "0;1;0",
      keyTimes: "0;0.25;0.75",
      dur: "1000ms",
    });
    expect(
      [100, 250, 600, 750, 999].map((t) => sampleAnimation(blink, t)),
    ).toEqual([0, 1, 1, 0, 0]);
  });

  it("replays a motion along its key points, already under way", () => {
    const dot = read("animateMotion", {
      path: "M0 0L100 0",
      keyPoints: "0;1;0",
      keyTimes: "0;0.5;1",
      dur: "2000ms",
      begin: "-500ms",
    });
    expect(dot.kind).toBe("motion");
    expect(dot.path).toBe("M0 0L100 0");
    expect(sampleAnimation(dot, 0)).toBeCloseTo(0.5);
    expect(sampleAnimation(dot, 500)).toBeCloseTo(1);
    expect(sampleAnimation(dot, 1000)).toBeCloseTo(0.5);
  });

  it("leaves an animation alone until it begins", () => {
    const late = read("animate", {
      attributeName: "opacity",
      values: "0;1",
      dur: "1s",
      begin: "400ms",
    });
    expect(sampleAnimation(late, 100)).toBeNull();
    expect(sampleAnimation(late, 900)).toBeCloseTo(0.5);
  });
});

describe("animation export: clip sizing", () => {
  it("finds the shortest clip that repeats without a jump", () => {
    expect(getLoopDuration([1000, 1500, 2000], 30_000)).toEqual({
      duration: 6000,
      seamless: true,
    });
    expect(getLoopDuration([2000, 2000], 30_000)).toEqual({
      duration: 2000,
      seamless: true,
    });
    expect(getLoopDuration([], 30_000).duration).toBe(0);
  });

  it("falls back to the longest cycle when the cycles never line up", () => {
    expect(getLoopDuration([1700, 1900, 2300], 30_000)).toEqual({
      duration: 2300,
      seamless: false,
    });
  });

  it("caps the output size and keeps video dimensions even", () => {
    expect(getOutputSize(301, 151, 1, "gif")).toEqual({
      width: 301,
      height: 151,
    });
    expect(getOutputSize(301, 151, 1, "video")).toEqual({
      width: 300,
      height: 150,
    });
    expect(getOutputSize(4000, 1000, 2, "gif")).toEqual({
      width: 2560,
      height: 640,
    });
  });

  it("derives the frame count from length and rate", () => {
    expect(getFrameCount(2000, 20)).toBe(40);
    expect(getFrameCount(10, 20)).toBe(1);
    expect(getFrameCount(60_000, 60)).toBe(900);
  });
});
