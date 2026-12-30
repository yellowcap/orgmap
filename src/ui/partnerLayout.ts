// Where partners sit around the organisation's circle, and the curved lines
// from them to the roles they work with. Pure geometry, in plan units.

export interface Disc {
  x: number;
  y: number;
  r: number;
}

interface Point {
  x: number;
  y: number;
}

const MAX_R = 70;
const MIN_R = 24;
const RING_GAP = 44; // between the organisation's circle and the partners
const SPACING = 16; // between two partners
const FULL = 2 * Math.PI;

/**
 * Discs on a ring around `org`, one per partner, given the roles each works
 * with. Every partner sits as close to its roles as its neighbours allow.
 */
export function placePartners(org: Disc, partnerRoles: Point[][]): Disc[] {
  const n = partnerRoles.length;
  if (!n) return [];
  // Smaller partners when they would not all fit; past that, a wider ring.
  const inner = org.r + RING_GAP;
  const fits = (r: number) => n * (2 * r + SPACING) <= FULL * (inner + r);
  let r = MAX_R;
  while (r > MIN_R && !fits(r)) r -= 2;
  const ring = Math.max(inner + r, (n * (2 * r + SPACING)) / FULL);
  // The chord between two centres on the ring has to span both discs.
  const gap = Math.min(FULL / n, 2 * Math.asin(Math.min(1, (r + SPACING / 2) / ring)));

  const ideal = partnerRoles.map((roles, i) => {
    const x = roles.reduce((s, p) => s + p.x - org.x, 0);
    const y = roles.reduce((s, p) => s + p.y - org.y, 0);
    const angle = roles.length ? Math.atan2(y, x) : Math.PI / 2;
    return { i, angle: (angle + FULL) % FULL };
  });
  ideal.sort((a, b) => a.angle - b.angle || a.i - b.i);
  // Cut the ring open where it is emptiest and spread them along that line.
  let cut = 0;
  let widest = -1;
  ideal.forEach((p, k) => {
    const before = k ? ideal[k - 1].angle : ideal[n - 1].angle - FULL;
    if (p.angle - before > widest) {
      widest = p.angle - before;
      cut = k;
    }
  });
  const line = [...ideal.slice(cut), ...ideal.slice(0, cut).map((p) => ({ ...p, angle: p.angle + FULL }))];
  let angles = spread(line.map((p) => p.angle), gap);
  if (angles[n - 1] - angles[0] > FULL - gap + 1e-9) {
    // They meet around the back: too many for their ideal places.
    const start = angles[0];
    angles = angles.map((_, k) => start + (k * FULL) / n);
  }

  const out: Disc[] = [];
  line.forEach((p, k) => {
    out[p.i] = { x: org.x + ring * Math.cos(angles[k]), y: org.y + ring * Math.sin(angles[k]), r };
  });
  return out;
}

/** Closest positions (least squares) to sorted `values` that are at least `gap` apart. */
function spread(values: number[], gap: number): number[] {
  const blocks: { sum: number; n: number }[] = [];
  values.forEach((v, i) => {
    blocks.push({ sum: v - i * gap, n: 1 });
    while (blocks.length > 1) {
      const [a, b] = blocks.slice(-2);
      if (a.sum / a.n <= b.sum / b.n) break;
      blocks.splice(-2, 2, { sum: a.sum + b.sum, n: a.n + b.n });
    }
  });
  return blocks.flatMap((b) => Array<number>(b.n).fill(b.sum / b.n)).map((v, i) => v + i * gap);
}

/** The space a circle's name takes along the top of its circle, as small discs. */
export function labelDiscs({ x, y, r }: Disc, name: string): Disc[] {
  const inset = r - 20;
  if (inset <= 0) return [];
  const half = Math.min(name.length * 8, inset * 1.4) / inset;
  const steps = Math.max(1, Math.ceil((half * inset) / 12));
  return Array.from({ length: 2 * steps + 1 }, (_, i) => {
    const a = (half * (i - steps)) / steps;
    return { x: x + inset * Math.sin(a), y: y - inset * Math.cos(a), r: 14 };
  });
}

const STEPS = 24; // samples along a curve
const CLEARANCE = 9;
const WEIGHTS = Array.from({ length: STEPS }, (_, i) => {
  const t = (i + 1) / STEPS;
  const m = 1 - t;
  return [m * m * m, 3 * m * m * t, 3 * m * t * t, t * t * t] as const;
});
const LEAVE = [0, 0.3, -0.3, 0.7, -0.7];
const ARRIVE = Array.from({ length: 24 }, (_, i) => (i * FULL) / 24);
const REACH = [
  [0.3, 0.3],
  [0.5, 0.3],
  [0.5, 0.6],
  [0.7, 0.45],
] as const;

const CELL = 10;

/**
 * Draws lines one after the other. Each tries a set of curves and keeps the
 * calmest one that stays clear of other roles, circle names and earlier lines.
 * These are looked up in a grid over `org`, so many lines stay fast.
 */
export function lineRouter(org: Disc, roles: Disc[], labels: Disc[]) {
  const size = Math.ceil((2 * org.r) / CELL);
  const left = org.x - org.r;
  const top = org.y - org.r;
  const roleAt = new Int32Array(size * size); // index + 1; roles do not overlap
  const labelAt = new Uint8Array(size * size);
  const linesAt = new Uint16Array(size * size);

  const cell = (x: number, y: number) => {
    const col = Math.floor((x - left) / CELL);
    const row = Math.floor((y - top) / CELL);
    return col < 0 || row < 0 || col >= size || row >= size ? -1 : row * size + col;
  };
  const fill = (grid: Int32Array | Uint8Array, { x, y }: Disc, r: number, value: number) => {
    for (let cy = y - r; cy <= y + r + CELL; cy += CELL)
      for (let cx = x - r; cx <= x + r + CELL; cx += CELL) {
        const at = cell(cx, cy);
        if (at < 0) continue;
        const dx = left + ((at % size) + 0.5) * CELL - x;
        const dy = top + (Math.floor(at / size) + 0.5) * CELL - y;
        if (dx * dx + dy * dy < r * r) grid[at] = value;
      }
  };
  roles.forEach((d, i) => fill(roleAt, d, d.r + CLEARANCE, i + 1));
  labels.forEach((d) => fill(labelAt, d, d.r, 1));

  const xs = new Float64Array(STEPS);
  const ys = new Float64Array(STEPS);

  return (from: Disc, to: Disc): string => {
    const own = roles.indexOf(to) + 1;
    const inwards = Math.atan2(org.y - from.y, org.x - from.x);
    let limit = Infinity;
    let best: number[] = [];

    for (const turn of LEAVE) {
      const ux = Math.cos(inwards + turn);
      const uy = Math.sin(inwards + turn);
      const x0 = from.x + from.r * ux;
      const y0 = from.y + from.r * uy;
      for (const v of ARRIVE) {
        const vx = Math.cos(v);
        const vy = Math.sin(v);
        const x3 = to.x + to.r * vx;
        const y3 = to.y + to.r * vy;
        const d = Math.hypot(x3 - x0, y3 - y0) || 1;
        if (d >= limit) continue; // no curve is shorter than that
        for (const [near, far] of REACH) {
          const curve = [x0, y0, x0 + d * near * ux, y0 + d * near * uy, x3 + d * far * vx, y3 + d * far * vy, x3, y3];
          const cost = price(curve, d, own, limit);
          if (cost < limit) {
            limit = cost;
            best = curve;
          }
        }
      }
    }

    sample(best);
    const crossed = new Set<number>();
    for (let i = 0; i < STEPS; i++)
      for (const dy of [-CELL, 0, CELL]) for (const dx of [-CELL, 0, CELL]) crossed.add(cell(xs[i] + dx, ys[i] + dy));
    crossed.forEach((at) => at >= 0 && linesAt[at]++);
    const [x0, y0, x1, y1, x2, y2, x3, y3] = best.map((n) => n.toFixed(1));
    return `M ${x0} ${y0} C ${x1} ${y1} ${x2} ${y2} ${x3} ${y3}`;
  };

  function sample([x0, y0, x1, y1, x2, y2, x3, y3]: number[]) {
    for (let i = 0; i < STEPS; i++) {
      const [a, b, c, e] = WEIGHTS[i];
      xs[i] = a * x0 + b * x1 + c * x2 + e * x3;
      ys[i] = a * y0 + b * y1 + c * y2 + e * y3;
    }
  }

  function price(curve: number[], direct: number, own: number, limit: number): number {
    sample(curve);
    const [x0, y0] = curve;
    const ex = xs[STEPS - 1] - x0;
    const ey = ys[STEPS - 1] - y0;
    let length = 0;
    let turning = 0;
    let bow = 0;
    let px = 0; // the step before, as a vector
    let py = 0;
    for (let i = 0; i < STEPS; i++) {
      const dx = xs[i] - (i ? xs[i - 1] : x0);
      const dy = ys[i] - (i ? ys[i - 1] : y0);
      length += Math.sqrt(dx * dx + dy * dy);
      if (i) turning += Math.abs(Math.atan2(px * dy - py * dx, px * dx + py * dy));
      bow = Math.max(bow, Math.abs(ex * (y0 - ys[i]) - (x0 - xs[i]) * ey) / direct);
      px = dx;
      py = dy;
    }
    // Short and calm, but visibly curved.
    let cost = length + turning * 45 + Math.max(0, 0.15 - bow / direct) * 2200;
    for (let i = 0; i < STEPS && cost < limit; i++) {
      const at = cell(xs[i], ys[i]);
      if (at < 0) continue;
      if (roleAt[at]) {
        if (roleAt[at] !== own) cost += 700;
        // Through the role itself, to its far side.
        else if ((xs[i] - roles[own - 1].x) ** 2 + (ys[i] - roles[own - 1].y) ** 2 < roles[own - 1].r ** 2 - 1) cost += 700;
      }
      if (labelAt[at]) cost += 120;
      if (i > 2 && i < STEPS - 3) cost += linesAt[at] * 20; // lines may meet at their ends
    }
    return cost;
  }
}
