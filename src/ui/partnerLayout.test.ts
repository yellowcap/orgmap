import { describe, expect, it } from "vitest";
import { labelDiscs, lineRouter, placePartners, type Disc } from "./partnerLayout";

const org: Disc = { x: 500, y: 500, r: 500 };
const angle = (d: Disc) => Math.atan2(d.y - org.y, d.x - org.x);

function overlaps(discs: Disc[]) {
  return discs.flatMap((a, i) => discs.slice(i + 1).filter((b) => Math.hypot(a.x - b.x, a.y - b.y) < a.r + b.r));
}

describe("placing partners", () => {
  it("puts a partner outside the organisation, on the side of its roles", () => {
    const [p] = placePartners(org, [[{ x: 800, y: 600 }, { x: 800, y: 400 }]]);
    expect(angle(p)).toBeCloseTo(0);
    expect(Math.hypot(p.x - 500, p.y - 500) - p.r).toBeGreaterThan(500);
  });

  it("keeps partners apart, however many there are and wherever they want to be", () => {
    for (const n of [2, 7, 20, 23, 60, 150]) {
      const same = Array.from({ length: n }, () => [{ x: 100, y: 500 }]);
      const mixed = Array.from({ length: n }, (_, i) => (i % 5 ? [{ x: 500 + 300 * Math.cos(i * i), y: 500 + 300 * Math.sin(i * i) }] : []));
      for (const roles of [same, mixed]) {
        const discs = placePartners(org, roles);
        expect(discs).toHaveLength(n);
        expect(overlaps(discs)).toEqual([]);
      }
    }
  });

  it("does not move partners that have room", () => {
    const discs = placePartners(org, [[{ x: 500, y: 100 }], [{ x: 500, y: 900 }], [{ x: 900, y: 500 }]]);
    expect(discs.map(angle).map((a) => a.toFixed(2).replace("-0.00", "0.00"))).toEqual(["-1.57", "1.57", "0.00"]);
  });
});

describe("lines", () => {
  const point = (path: string, t: number) => {
    const [x0, y0, x1, y1, x2, y2, x3, y3] = path.match(/-?[\d.]+/g)!.map(Number);
    const m = 1 - t;
    const at = (a: number, b: number, c: number, d: number) => m ** 3 * a + 3 * m * m * t * b + 3 * m * t * t * c + t ** 3 * d;
    return { x: at(x0, x1, x2, x3), y: at(y0, y1, y2, y3) };
  };

  it("run from edge to edge and go around a role in the way", () => {
    const from = { x: -114, y: 500, r: 70 };
    const inTheWay = { x: 300, y: 500, r: 90 };
    const to = { x: 700, y: 500, r: 90 };
    const path = lineRouter(org, [inTheWay, to], [])(from, to);
    const start = point(path, 0);
    const end = point(path, 1);
    expect(Math.hypot(start.x - from.x, start.y - from.y)).toBeCloseTo(70, 0);
    expect(Math.hypot(end.x - to.x, end.y - to.y)).toBeCloseTo(90, 0);
    for (let t = 0; t <= 1; t += 0.01) {
      const p = point(path, t);
      expect(Math.hypot(p.x - inTheWay.x, p.y - inTheWay.y)).toBeGreaterThan(90);
    }
  });

  it("has no label to avoid in a tiny circle", () => {
    expect(labelDiscs({ x: 0, y: 0, r: 10 }, "Tiny")).toEqual([]);
  });
});
