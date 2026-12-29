// The plan's camera: follows the focused circle until the user pans or zooms
// by hand, then stays where they put it until something else is focused.

import { useEffect, useRef, useState, type RefObject } from "react";

/** Centre x, centre y and width, in plan units; the width spans the box's shorter side. */
export type Cam = [number, number, number];

export interface CameraLimits {
  minW: number;
  maxW: number;
  /** The centre stays within 0…size, so the plan cannot be lost off screen. */
  size: number;
}

const DRAG_THRESHOLD = 4; // px before a press counts as a drag, not a click

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** Zooms so that the point (sx, sy), in px from the box's centre, stays put. */
export function zoomAt([x, y, w]: Cam, factor: number, sx: number, sy: number, px: number, l: CameraLimits): Cam {
  const nw = clamp(w * factor, l.minW, l.maxW);
  const shift = (w - nw) / px;
  return [clamp(x + sx * shift, 0, l.size), clamp(y + sy * shift, 0, l.size), nw];
}

export function panBy([x, y, w]: Cam, dx: number, dy: number, px: number, l: CameraLimits): Cam {
  return [clamp(x - (dx * w) / px, 0, l.size), clamp(y - (dy * w) / px, 0, l.size), w];
}

/** `focus` is compared by identity: a new object moves the camera to `target` again. */
export function useCamera(box: RefObject<HTMLDivElement | null>, target: Cam, focus: object, limits: CameraLimits) {
  const [cam, setCam] = useState(target);
  const current = useRef(cam);
  const goal = useRef(cam); // where a running animation ends
  const raf = useRef(0);
  const manual = useRef(false);
  const lastFocus = useRef(focus);
  const lim = useRef(limits);
  lim.current = limits;

  const jump = (c: Cam) => {
    cancelAnimationFrame(raf.current);
    current.current = goal.current = c;
    setCam(c);
  };

  const animate = (to: Cam, dur: number) => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return jump(to);
    cancelAnimationFrame(raf.current);
    goal.current = to;
    const from = current.current;
    const start = performance.now();
    const step = (now: number) => {
      const s = clamp((now - start) / dur, 0, 1);
      const e = s < 0.5 ? 4 * s * s * s : 1 - Math.pow(-2 * s + 2, 3) / 2;
      // Interpolate width geometrically so zooming feels even.
      current.current = [from[0] + (to[0] - from[0]) * e, from[1] + (to[1] - from[1]) * e, from[2] * Math.pow(to[2] / from[2], e)];
      setCam(current.current);
      if (s < 1) raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
  };

  const [tx, ty, tw] = target;
  useEffect(() => {
    if (lastFocus.current !== focus) {
      lastFocus.current = focus;
      manual.current = false;
    }
    // An edit changed the layout: do not pull the view away from the user.
    if (manual.current) return;
    const g = goal.current;
    if (g[0] !== tx || g[1] !== ty || g[2] !== tw) animate([tx, ty, tw], 550);
  }, [focus, tx, ty, tw]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const pointers = new Map<number, { x: number; y: number }>();
    let start = { x: 0, y: 0 };
    let dragging = false;

    const frame = () => {
      const r = el.getBoundingClientRect();
      return { px: Math.min(r.width, r.height) || 1, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
    };
    // Centre of the pressed pointers and their distance (for pinching).
    const gesture = () => {
      const [a, b] = [...pointers.values()];
      return b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 } : { ...a, d: 1 };
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const { px, cx, cy } = frame();
      const lines = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? px : 1;
      // Trackpad pinches arrive as small wheel steps with ctrlKey set.
      const delta = clamp(e.deltaY * lines * (e.ctrlKey ? 6 : 1), -200, 200);
      manual.current = true;
      jump(zoomAt(current.current, Math.exp(delta * 0.0018), e.clientX - cx, e.clientY - cy, px, lim.current));
    };
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      if (!pointers.size) {
        dragging = false;
        start = { x: e.clientX, y: e.clientY };
      }
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    };
    const onMove = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId)) return;
      if (e.buttons === 0) return onUp(e); // released outside the window
      if (!dragging) {
        if (pointers.size === 1 && Math.hypot(e.clientX - start.x, e.clientY - start.y) < DRAG_THRESHOLD) return;
        dragging = true;
        manual.current = true;
        el.classList.add("dragging");
      }
      // Capture only once dragging, so plain clicks still reach the circles.
      if (!el.hasPointerCapture(e.pointerId)) el.setPointerCapture(e.pointerId);
      const before = gesture();
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const after = gesture();
      const { px, cx, cy } = frame();
      const moved = panBy(current.current, after.x - before.x, after.y - before.y, px, lim.current);
      jump(before.d === after.d ? moved : zoomAt(moved, before.d / after.d, after.x - cx, after.y - cy, px, lim.current));
    };
    const onUp = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (!pointers.size) el.classList.remove("dragging");
    };
    // The click that ends a drag must not select or zoom.
    const onClick = (e: MouseEvent) => {
      if (dragging) e.stopPropagation();
      dragging = false;
    };

    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
    el.addEventListener("click", onClick, true);
    return () => {
      cancelAnimationFrame(raf.current);
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
      el.removeEventListener("click", onClick, true);
    };
  }, [box]);

  /** Zooms around the centre; below 1 zooms in. Repeated calls add up. */
  const zoomBy = (factor: number) => {
    manual.current = true;
    animate(zoomAt(goal.current, factor, 0, 0, 1, lim.current), 220);
  };

  return { cam, zoomBy };
}
