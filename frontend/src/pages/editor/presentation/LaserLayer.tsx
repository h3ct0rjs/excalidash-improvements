import React, { useEffect, useRef } from "react";
import { prefersReducedMotion } from "./motion";

// Fork: the laser pointer of present mode. A red dot follows the mouse over
// the slide and leaves a short trail that fades out.

type LaserLayerProps = {
  /** The element the pointer is followed over; the layer covers it. */
  targetRef: React.RefObject<HTMLElement>;
};

type TrailPoint = { x: number; y: number; at: number };

const TRAIL_MS = 350;
const DOT_RADIUS = 6;
const COLOR = "255, 40, 40";

export const LaserLayer: React.FC<LaserLayerProps> = ({ targetRef }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const target = targetRef.current;
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!target || !canvas || !context) return;
    const still = prefersReducedMotion();
    let trail: TrailPoint[] = [];
    let frame: number | null = null;

    const resize = () => {
      const ratio = window.devicePixelRatio || 1;
      canvas.width = Math.round(canvas.clientWidth * ratio);
      canvas.height = Math.round(canvas.clientHeight * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
    };

    const draw = () => {
      frame = null;
      const now = performance.now();
      context.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
      const head = trail[trail.length - 1];
      if (!head) return;
      // The dot stays where the mouse is; only the trail behind it ages.
      trail = trail.filter(
        (point) => point === head || now - point.at < TRAIL_MS,
      );
      context.lineCap = "round";
      for (let i = 1; i < trail.length; i++) {
        const age = (now - trail[i].at) / TRAIL_MS;
        context.strokeStyle = `rgba(${COLOR}, ${0.6 * (1 - age)})`;
        context.lineWidth = DOT_RADIUS * 1.5 * (1 - age) + 1;
        context.beginPath();
        context.moveTo(trail[i - 1].x, trail[i - 1].y);
        context.lineTo(trail[i].x, trail[i].y);
        context.stroke();
      }
      context.shadowColor = `rgba(${COLOR}, 0.9)`;
      context.shadowBlur = 12;
      context.fillStyle = `rgb(${COLOR})`;
      context.beginPath();
      context.arc(head.x, head.y, DOT_RADIUS, 0, Math.PI * 2);
      context.fill();
      context.shadowBlur = 0;
      if (trail.length > 1) frame = requestAnimationFrame(draw);
    };
    const schedule = () => {
      if (frame === null) frame = requestAnimationFrame(draw);
    };

    const onMove = (event: PointerEvent) => {
      const box = canvas.getBoundingClientRect();
      const point = {
        x: event.clientX - box.left,
        y: event.clientY - box.top,
        at: performance.now(),
      };
      trail = still ? [point] : [...trail, point];
      schedule();
    };
    const onLeave = () => {
      trail = [];
      schedule();
    };
    const onResize = () => {
      resize();
      schedule();
    };

    resize();
    target.addEventListener("pointermove", onMove);
    target.addEventListener("pointerleave", onLeave);
    window.addEventListener("resize", onResize);
    return () => {
      target.removeEventListener("pointermove", onMove);
      target.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("resize", onResize);
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [targetRef]);

  return (
    <canvas
      ref={canvasRef}
      data-testid="laser-layer"
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-10 h-full w-full"
    />
  );
};
