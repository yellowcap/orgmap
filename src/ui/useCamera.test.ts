import { describe, expect, it } from "vitest";
import { panBy, zoomAt, type Cam } from "./useCamera";

const limits = { minW: 50, maxW: 1500, size: 1000 };
const cam: Cam = [500, 500, 1000];

describe("camera", () => {
  it("keeps the point under the cursor in place while zooming", () => {
    const at = ([x, , w]: Cam, sx: number) => x + (sx * w) / 800;
    expect(at(zoomAt(cam, 0.5, 200, 0, 800, limits), 200)).toBeCloseTo(at(cam, 200));
  });

  it("moves the plan with the pointer", () => {
    expect(panBy(cam, 80, -40, 800, limits)).toEqual([400, 550, 1000]);
  });

  it("respects the limits", () => {
    expect(zoomAt(cam, 0.001, 0, 0, 800, limits)[2]).toBe(50);
    expect(zoomAt(cam, 100, 0, 0, 800, limits)[2]).toBe(1500);
    expect(panBy(cam, 9999, -9999, 800, limits)).toEqual([0, 1000, 1000]);
  });
});
