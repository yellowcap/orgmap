// The organisation drawn as a plan: nested circles laid out with d3 circle
// packing, hairline strokes and annotation-style labels. Clicking a circle
// zooms into it; clicking empty space zooms back out. Dragging pans, the
// wheel, pinching and the buttons zoom.

import { forwardRef, useEffect, useMemo, useRef, useState } from "react";
import { hierarchy, pack, type HierarchyCircularNode } from "d3-hierarchy";
import type { TreeID } from "loro-crdt";
import type { OrgNode, OrgView } from "../model/org";
import { t } from "../i18n";
import type { Focus, PeerMarks } from "./Editor";
import { labelDiscs, lineRouter, placePartners, type Disc } from "./partnerLayout";
import { useCamera } from "./useCamera";

const SIZE = 1000;
const FIT = 2.2; // view width per circle radius: the circle plus a margin
const ZOOM_STEP = 1.5;

// Kept inside the <svg> so exported plans look the same as on screen.
const PLAN_CSS = `
.plan text { font-family: "IBM Plex Sans", system-ui, sans-serif; fill: #111; pointer-events: none; }
.plan .n { fill: transparent; stroke: #111; vector-effect: non-scaling-stroke; cursor: pointer; }
.plan .n:hover { stroke: #DF6236; }
.plan .circle { stroke-width: 1.1; }
.plan .circle.d0 { stroke-width: 1.8; }
.plan .circle.d1 { stroke-width: 1.4; }
.plan .role { stroke-width: 0.6; stroke: #333; fill: #fff; }
.plan .hl { fill: rgba(223, 98, 54, 0.14); }
.plan .sel { stroke: #DF6236; stroke-width: 2; }
.plan .clabel { text-transform: uppercase; font-weight: 500; letter-spacing: 0.1em; }
.plan .rlabel { font-weight: 400; }
.plan .meta { fill: #888; font-weight: 400; }
.plan .partner { stroke-width: 0.9; stroke: #333; stroke-dasharray: 5 3; fill: #fff; }
.plan .partner.sel { stroke: #DF6236; stroke-width: 2; }
.plan .link { fill: none; stroke: #999; stroke-width: 0.9; vector-effect: non-scaling-stroke; pointer-events: none; }
.plan .link.dim { stroke: #dadada; }
.plan .link.on { stroke: #DF6236; stroke-width: 1.4; }
.plan .peer { fill: none; stroke-width: 1.5; stroke-dasharray: 1 3; stroke-linecap: round; vector-effect: non-scaling-stroke; pointer-events: none; }
.plan .peer-name { font-weight: 500; }
`;

type PackNode = HierarchyCircularNode<OrgNode>;

interface Props {
  view: OrgView;
  selectedId: TreeID | null;
  focus: Focus;
  highlightPersonId: string | null;
  peerMarks: PeerMarks;
  showPartners: boolean;
  /** Their lines and roles stand out. */
  activePartnerId: string | null;
  activeRoleId: TreeID | null;
  onSelect: (id: TreeID | null) => void;
  onOpenPartner: (id: string) => void;
  onFocus: (id: TreeID | null) => void;
}

export const PlanView = forwardRef<SVGSVGElement, Props>(function PlanView(
  { view, selectedId, focus, highlightPersonId, peerMarks, showPartners, activePartnerId, activeRoleId, onSelect, onOpenPartner, onFocus },
  ref,
) {
  const layout = useMemo(() => {
    if (!view.root) return null;
    const h = hierarchy<OrgNode>(view.root, (n) => (n.type === "circle" && n.children.length ? n.children : undefined));
    h.sum((n) => (n.type === "circle" ? (n.children.length ? 0 : 3) : 1));
    return pack<OrgNode>()
      .size([SIZE, SIZE])
      .padding((d) => (d.depth === 0 ? 56 : 24))(h);
  }, [view.root]);

  const byId = useMemo(() => {
    const m = new Map<TreeID, PackNode>();
    layout?.each((d) => m.set(d.data.id, d));
    return m;
  }, [layout]);

  const partners = useMemo(() => {
    if (!layout || !showPartners) return null;
    const leaves = layout.leaves();
    const linked = view.partners.map((p) => leaves.filter((d) => d.data.partners.some((c) => c.partnerId === p.id)));
    const discs = placePartners(layout, linked);
    const labels = layout.descendants().flatMap((d) => (d.children ? labelDiscs(d, d.data.name) : []));
    const line = lineRouter(layout, leaves, labels);
    return {
      discs: view.partners.map((partner, i) => ({ partner, ...discs[i] })),
      lines: view.partners.flatMap((p, i) => linked[i].map((d) => ({ partnerId: p.id, roleId: d.data.id, path: line(discs[i], d) }))),
      // How far the outermost partner is from the centre.
      radius: Math.max(...discs.map((d) => Math.hypot(d.x - layout.x, d.y - layout.y) + d.r)),
    };
  }, [layout, view.partners, showPartners]);

  const people = useMemo(() => new Map(view.people.map((p) => [p.id, p.name])), [view.people]);

  // Zoom target: the focused circle (or the root).
  const target = (focus.id && byId.get(focus.id)) || layout;
  const wholeW = partners ? partners.radius * 2.14 : (SIZE / 2) * FIT;
  const targetW = target && (target === layout ? wholeW : target.r * FIT);
  const box = useRef<HTMLDivElement>(null);
  const limits = useMemo(() => {
    const smallest = Math.min(SIZE / 2, ...(layout?.descendants().map((d) => d.r) ?? []));
    return { minW: Math.min(smallest * FIT, SIZE / 8), maxW: wholeW * 1.5, size: SIZE };
  }, [layout, wholeW]);
  const { cam, zoomBy } = useCamera(box, target && targetW ? [target.x, target.y, targetW] : [SIZE / 2, SIZE / 2, SIZE], focus, limits);
  const [cx, cy, w] = cam;

  // Screen pixels per user unit, for label sizing and culling.
  const [px, setPx] = useState(600);
  useEffect(() => {
    if (!box.current) return;
    const ro = new ResizeObserver(([e]) => setPx(Math.min(e.contentRect.width, e.contentRect.height) || 600));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);
  const k = px / w;

  if (!layout) return <div className="plan-box" ref={box} />;

  const nodes = layout.descendants();
  const clabel = 11 / k; // circle label size in user units (11px on screen)
  const rlabel = 12 / k;

  const active = partners?.lines.filter((l) => l.partnerId === activePartnerId || l.roleId === activeRoleId) ?? [];

  const clickBackground = () => {
    onSelect(null);
    if (target?.parent) onFocus(target.parent.data.id);
  };

  const shape = (d: PackNode) => {
    const n = d.data;
    const isCircle = n.type === "circle";
    const hl =
      (highlightPersonId && n.fillers.some((f) => f.personId === highlightPersonId)) ||
      (activePartnerId && n.partners.some((c) => c.partnerId === activePartnerId));
    const cls = [
      "n",
      isCircle ? "circle" : "role",
      `d${Math.min(d.depth, 2)}`,
      hl ? "hl" : "",
      selectedId === n.id ? "sel" : "",
    ].join(" ");
    return (
      <circle
        key={n.id}
        className={cls}
        cx={d.x}
        cy={d.y}
        r={d.r}
        onClick={(e) => {
          e.stopPropagation();
          onSelect(n.id);
          // Not again for the circle already in focus, to keep a view set by hand.
          if (isCircle && n.children.length && d !== target) onFocus(n.id);
        }}
      >
        <title>{n.name}</title>
      </circle>
    );
  };

  return (
    <>
      <div className="plan-box" ref={box}>
        <svg
          ref={ref}
          className="plan"
          xmlns="http://www.w3.org/2000/svg"
          viewBox={`${cx - w / 2} ${cy - w / 2} ${w} ${w}`}
          preserveAspectRatio="xMidYMid meet"
          onClick={clickBackground}
          role="img"
          aria-label={`${t("tb.plan")}: ${view.root?.name}`}
        >
          <style>{PLAN_CSS}</style>
          <defs>
            {nodes
              .filter((d) => d.data.type === "circle")
              .map((d) => {
                const r = Math.max(d.r - clabel * 1.6, d.r * 0.5);
                return (
                  <path
                    key={d.data.id}
                    id={`arc-${d.data.id}`}
                    d={`M ${d.x - r} ${d.y} A ${r} ${r} 0 0 1 ${d.x + r} ${d.y}`}
                  />
                );
              })}
          </defs>

          {nodes.filter((d) => d.children).map(shape)}
          {partners?.lines.map((l) => (
            <path
              key={`${l.partnerId}-${l.roleId}`}
              className={`link ${active.includes(l) ? "on" : active.length ? "dim" : ""}`}
              d={l.path}
            />
          ))}
          {nodes.filter((d) => !d.children).map(shape)}

          {partners?.discs.map(({ partner, x, y, r }) => (
            <circle
              key={partner.id}
              className={`n partner ${partner.id === activePartnerId ? "sel" : ""}`}
              cx={x}
              cy={y}
              r={r}
              onClick={(e) => {
                e.stopPropagation();
                onOpenPartner(partner.id);
              }}
            >
              <title>{partner.name}</title>
            </circle>
          ))}

          {nodes.flatMap((d) =>
            (peerMarks.get(d.data.id) ?? []).map((p, i) => (
              <g key={`p-${d.data.id}-${i}`}>
                <circle className="peer" cx={d.x} cy={d.y} r={d.r + (4 + i * 4) / k} stroke={p.colour} />
                <text
                  className="peer-name"
                  x={d.x}
                  y={d.y + d.r + (16 + i * 11) / k}
                  fontSize={9 / k}
                  textAnchor="middle"
                  style={{ fill: p.colour }}
                >
                  {p.name}
                </text>
              </g>
            )),
          )}

          {nodes.map((d) => {
            const n = d.data;
            const screenR = d.r * k;
            if (n.type === "circle" && n.children.length) {
              if (screenR < 40) return null;
              return (
                <text key={`l-${n.id}`} className="clabel" fontSize={clabel}>
                  <textPath href={`#arc-${n.id}`} startOffset="50%" textAnchor="middle">
                    {n.name}
                  </textPath>
                </text>
              );
            }
            if (screenR < 16) return null;
            return (
              <RoleLabel
                key={`l-${n.id}`}
                d={d}
                name={n.name}
                isCircle={n.type === "circle"}
                k={k}
                size={rlabel}
                people={n.fillers.map((f) => people.get(f.personId) ?? "?")}
              />
            );
          })}
          {partners?.discs.map((d) =>
            d.r * k < 16 ? null : <RoleLabel key={d.partner.id} d={d} name={d.partner.name} isCircle={false} k={k} size={rlabel} people={[]} />,
          )}
        </svg>
      </div>
      <div className="zoom-controls">
        <button onClick={() => zoomBy(1 / ZOOM_STEP)} title={t("plan.zoomIn")} aria-label={t("plan.zoomIn")}>
          +
        </button>
        <button onClick={() => zoomBy(ZOOM_STEP)} title={t("plan.zoomOut")} aria-label={t("plan.zoomOut")}>
          −
        </button>
        <button onClick={() => onFocus(null)} title={t("editor.wholeOrg")} aria-label={t("editor.wholeOrg")}>
          ⤢
        </button>
      </div>
    </>
  );
});

function RoleLabel({ d, name, isCircle, k, size, people }: { d: Disc; name: string; isCircle: boolean; k: number; size: number; people: string[] }) {
  // Average character width in em for IBM Plex Sans;
  // circle names are tracked capitals. Shrink (down to 8px on screen)
  // so the longest word fits, then wrap and truncate what still does not.
  const charW = isCircle ? 0.72 : 0.5;
  const longest = Math.max(...name.split(/\s+/).map((w) => w.length), 1);
  size = Math.max(Math.min(size, (d.r * 1.7) / (longest * charW)), Math.min(size, 8 / k));
  const maxChars = Math.max(4, Math.floor((d.r * 1.7) / (size * charW)));
  const lines = wrap(isCircle ? name.toUpperCase() : name, maxChars, 3);
  const meta = people.length && d.r * k > 34 ? initials(people) : "";
  const lineH = size * 1.25;
  const top = d.y - ((lines.length + (meta ? 1 : 0)) * lineH) / 2 + size * 0.85;
  return (
    <g>
      {lines.map((l, i) => (
        <text
          key={i}
          className={isCircle ? "clabel" : "rlabel"}
          x={d.x}
          y={top + lineH * i}
          fontSize={isCircle ? size * 0.9 : size}
          textAnchor="middle"
        >
          {l}
        </text>
      ))}
      {meta && (
        <text className="meta" x={d.x} y={top + lineH * lines.length} fontSize={size * 0.8} textAnchor="middle">
          {meta}
        </text>
      )}
    </g>
  );
}

function wrap(text: string, max: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    if (!line) line = word;
    else if ((line + " " + word).length <= max) line += " " + word;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  const out = lines.slice(0, maxLines).map((l) => (l.length > max ? l.slice(0, max - 1) + "…" : l));
  if (lines.length > maxLines) out[maxLines - 1] = out[maxLines - 1].slice(0, max - 1) + "…";
  return out.length ? out : ["—"];
}

function initials(names: string[]): string {
  const short = names.map((n) =>
    n
      .split(/\s+/)
      .filter(Boolean)
      .map((p) => p[0]?.toUpperCase())
      .join("")
      .slice(0, 3),
  );
  return short.length > 4 ? `${short.slice(0, 4).join(" ")} +${short.length - 4}` : short.join(" ");
}
