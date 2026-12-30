// Planned time per role, in percent of a full-time position, compared with
// each person's workload. No hours or dates: this is about the structure.

import type { OrgNode, OrgView, Person } from "./org";

export const FULL_TIME = 100;

const round = (n: number) => Math.round(n * 10) / 10;

/** A percentage from 0 to 100 with at most one decimal, or undefined if `v` is not one. */
export function toPercent(v: unknown): number | undefined {
  return typeof v === "number" && v >= 0 && v <= 100 ? round(v) : undefined;
}

/** Reads what people type: "40", "40 %", "12,5". */
export function parsePercent(text: string): number | undefined {
  const s = text.replace(/[%\s]/g, "").replace(",", ".");
  return /^\d+(\.\d*)?$/.test(s) ? toPercent(Number(s)) : undefined;
}

export interface PersonAllocation {
  roles: { node: OrgNode; focus: string; percent?: number }[];
  /** In how many circles those roles are, not counting the circles around them. */
  circles: number;
  total: number;
  /** Assignments without a percentage. */
  unset: number;
  /** Total minus workload; positive when over-allocated. */
  difference: number;
  /** "open": below the workload, but some roles have no percentage yet. */
  status: "none" | "open" | "under" | "full" | "over";
}

export function personAllocations(view: OrgView): Map<string, PersonAllocation> {
  const roles = new Map<string, PersonAllocation["roles"]>();
  for (const node of view.nodes.values()) {
    for (const { personId, focus, percent } of node.fillers) {
      roles.set(personId, [...(roles.get(personId) ?? []), { node, focus, percent }]);
    }
  }
  return new Map(view.people.map((p) => [p.id, allocation(view, p, roles.get(p.id) ?? [])]));
}

/** A person's roles grouped by the circle they are in. */
export function rolesByCircle(view: OrgView, roles: PersonAllocation["roles"]): { circle: OrgNode; roles: PersonAllocation["roles"] }[] {
  const groups = new Map<OrgNode, PersonAllocation["roles"]>();
  for (const r of roles) {
    // A role that was turned into a circle keeps its people.
    const circle = r.node.type === "circle" || !r.node.parentId ? r.node : view.nodes.get(r.node.parentId)!;
    groups.set(circle, [...(groups.get(circle) ?? []), r]);
  }
  return [...groups].map(([circle, roles]) => ({ circle, roles }));
}

function allocation(view: OrgView, person: Person, roles: PersonAllocation["roles"]): PersonAllocation {
  const total = round(roles.reduce((sum, r) => sum + (r.percent ?? 0), 0));
  const unset = roles.filter((r) => r.percent === undefined).length;
  const difference = round(total - person.workload);
  const status =
    unset === roles.length ? "none" : difference > 0 ? "over" : difference === 0 ? "full" : unset ? "open" : "under";
  return { roles, circles: rolesByCircle(view, roles).length, total, unset, difference, status };
}

/** Everything assigned in a circle and the circles inside it. */
export function circleAllocation(node: OrgNode): { total: number; assigned: number; unset: number } {
  const sum = { total: 0, assigned: node.fillers.length, unset: 0 };
  for (const f of node.fillers) {
    if (f.percent === undefined) sum.unset++;
    else sum.total += f.percent;
  }
  for (const c of node.children) {
    const s = circleAllocation(c);
    sum.total += s.total;
    sum.assigned += s.assigned;
    sum.unset += s.unset;
  }
  sum.total = round(sum.total);
  return sum;
}
