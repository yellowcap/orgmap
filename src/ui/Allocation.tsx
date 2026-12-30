// Time allocation: percentage fields and summaries.

import { useState } from "react";
import { circleAllocation, FULL_TIME, parsePercent, type PersonAllocation } from "../model/allocation";
import type { OrgNode } from "../model/org";
import { formatNumber, t, tp } from "../i18n";
import { TextField } from "./fields";

interface PercentFieldProps {
  value: number | undefined;
  label: string;
  disabled?: boolean;
  /** Undefined when the field was emptied. */
  onCommit: (value: number | undefined) => void;
}

/** Accepts 0 to 100; anything else goes back to the previous value. */
export function PercentField({ value, label, disabled, onCommit }: PercentFieldProps) {
  const [edit, setEdit] = useState(0); // a new key resets the text, e.g. after "abc" or "40 %"
  return (
    <span className="percent" title={label}>
      <TextField
        key={edit}
        value={value === undefined ? "" : formatNumber(value)}
        placeholder="–"
        disabled={disabled}
        aria-label={label}
        onCommit={(text) => {
          const next = parsePercent(text);
          if ((!text || next !== undefined) && next !== value) onCommit(next);
          setEdit((n) => n + 1);
        }}
      />
      <span aria-hidden="true">%</span>
    </span>
  );
}

/** "90% · 10% over", or what is missing to say so. */
export function AllocationStatus({ a }: { a: PersonAllocation }) {
  if (!a.roles.length) return null;
  const parts: string[] = [];
  if (a.status === "full") parts.push(t("alloc.full"));
  else if (a.status !== "none") parts.push(t("alloc.total", { n: formatNumber(a.total) }));
  if (a.status === "over" || a.status === "under") parts.push(t(`alloc.${a.status}`, { n: formatNumber(Math.abs(a.difference)) }));
  if (a.unset) parts.push(tp("alloc.unset", a.unset));
  return <span className={`alloc-status ${a.status}`}>{parts.join("\u00a0· ")}</span>;
}

/** "3 roles · 2 circles" */
export function roleCounts(a: PersonAllocation): string {
  if (!a.roles.length) return t("profile.noRoles");
  return `${tp("count.roles", a.roles.length)} · ${tp("count.circles", a.circles)}`;
}

/** A circle's total in full-time positions; nothing while nobody is assigned. */
export function circleTotal(node: OrgNode): string | null {
  const { total, assigned, unset } = circleAllocation(node);
  if (!assigned) return null;
  const parts = unset === assigned ? [] : [tp("alloc.positions", total / FULL_TIME, { n: formatNumber(total / FULL_TIME) })];
  if (unset) parts.push(tp("alloc.unsetAssignments", unset));
  return parts.join(" · ");
}
