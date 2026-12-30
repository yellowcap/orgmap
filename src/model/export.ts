// Portable exports. The `.orgmap` file (see OrgDoc.exportBytes) is the
// lossless format; JSON is a readable hand-off for other tools with fixed keys.
// CSV, which can also be edited and read back, is in csv.ts.

import type { TreeID } from "loro-crdt";
import { OrgDoc, OrgError, type OrgNode, type OrgView } from "./org";
import { t } from "../i18n";

export const JSON_FORMAT = "orgmap/v1";

export interface ExportedRole {
  name: string;
  type: "circle" | "role";
  purpose: string;
  accountabilities: string[];
  /** Free-form Markdown; missing in files from earlier versions. */
  notes?: string;
  /** `percent` is the share of a full-time position. */
  people: { name: string; focus?: string; percent?: number }[];
  /** Partners this role works with, and on what; missing if there are none. */
  partners?: { name: string; note?: string }[];
  roles?: ExportedRole[];
}

export interface ExportedOrg {
  format: typeof JSON_FORMAT;
  exportedAt: string;
  organisation: {
    id: string;
    name: string;
    vocabulary: Record<string, string>;
  };
  /** `workload` is in percent of a full-time position; 100 if missing. */
  people: { name: string; workload?: number }[];
  /** People and organisations outside this one; missing in files from earlier versions. */
  partners?: { name: string; about?: string; contact?: string }[];
  structure: ExportedRole | null;
}

export function toJSON(view: OrgView): ExportedOrg {
  const names = new Map(view.people.map((p) => [p.id, p.name]));
  const partnerNames = new Map(view.partners.map((p) => [p.id, p.name]));
  const convert = (n: OrgNode): ExportedRole => {
    const out: ExportedRole = {
      name: n.name,
      type: n.type,
      purpose: n.purpose,
      accountabilities: n.accountabilities,
      notes: n.notes,
      people: n.fillers.map((f) => ({ name: names.get(f.personId) ?? "?", ...(f.focus ? { focus: f.focus } : {}), ...(f.percent === undefined ? {} : { percent: f.percent }) })),
    };
    if (n.partners.length) out.partners = n.partners.map((c) => ({ name: partnerNames.get(c.partnerId)!, ...(c.note ? { note: c.note } : {}) }));
    if (n.type === "circle") out.roles = n.children.map(convert);
    return out;
  };
  return {
    format: JSON_FORMAT,
    exportedAt: new Date().toISOString(),
    organisation: {
      id: view.id,
      name: view.root?.name ?? "",
      vocabulary: vocabulary(),
    },
    people: view.people.map((p) => ({ name: p.name, workload: p.workload })),
    partners: view.partners.map(({ name, about, contact }) => ({ name, ...(about ? { about } : {}), ...(contact ? { contact } : {}) })),
    structure: view.root ? convert(view.root) : null,
  };
}

function vocabulary() {
  return {
    circle: t("vocab.circle"),
    role: t("vocab.role"),
    purpose: t("vocab.purpose"),
    accountabilities: t("vocab.accountabilities"),
    notes: t("vocab.notes"),
    focus: t("vocab.focus"),
  };
}

export function fileBaseName(view: OrgView): string {
  const name = (view.root?.name ?? "organisation")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase();
  const date = new Date().toISOString().slice(0, 10);
  return `${name || "organisation"}-${date}`;
}

/** Builds a new organisation from an `orgmap/v1` JSON export or template, as one change. */
export function fromJSON(data: ExportedOrg, author: string): OrgDoc {
  if (data?.format !== JSON_FORMAT || !data.structure) throw new OrgError("notOrgmapJson");
  const org = OrgDoc.create({ name: data.structure.name, author });
  const root = org.view().root!;
  org.batch({ key: "imported", values: { name: data.structure.name } }, () => {
    const people = new Map<string, string>();
    const personId = (name: string) => {
      if (!people.has(name)) people.set(name, org.addPerson(name));
      return people.get(name)!;
    };
    data.people?.forEach((p) => {
      const id = personId(p.name);
      if (p.workload !== undefined) org.setWorkload(id, p.workload);
    });
    const partners = new Map<string, string>();
    const partnerId = (name: string) => {
      if (!partners.has(name)) partners.set(name, org.addPartner(name));
      return partners.get(name)!;
    };
    data.partners?.forEach((p) => {
      const id = partnerId(p.name);
      if (p.about) org.setPartnerField(id, "about", p.about);
      if (p.contact) org.setPartnerField(id, "contact", p.contact);
    });
    const fill = (id: TreeID, r: ExportedRole) => {
      if (r.purpose) org.setPurpose(id, r.purpose);
      if (r.notes) org.setNotes(id, r.notes);
      r.accountabilities?.forEach((text) => org.addListItem(id, "accountabilities", text));
      r.people?.forEach((p) => {
        org.assign(id, personId(p.name), p.focus ?? "");
        org.setPercent(id, personId(p.name), p.percent);
      });
      r.partners?.forEach((p) => org.connectPartner(id, partnerId(p.name), p.note));
      r.roles?.forEach((child) => {
        const childId = org.addNode(id, child.type === "circle" || child.roles?.length ? "circle" : "role", child.name);
        fill(childId, child);
      });
    };
    fill(root.id, data.structure!);
  });
  return org;
}
