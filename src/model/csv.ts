// CSV for editing the organisation in a spreadsheet or text editor: one row per
// circle or role. `toCSV` writes it, `readCSV` parses a file and `applyCSV`
// carries the edits over to the map.
//
// The ID column ties rows to circles and roles, so renaming and moving work. In
// the first row it holds the organisation's id and the version that was
// exported. The import compares the file with that version, so only what was
// edited in the file is applied and later changes to the map are kept.
//
// Headers and types follow the interface language; reading accepts any language.

import type { TreeID } from "loro-crdt";
import { parsePercent } from "./allocation";
import { OrgDoc, OrgError, type Connection, type Filler, type LogMessage, type NodeType, type OrgNode, type OrgView } from "./org";
import { getLang, inAllLanguages, t, type MessageKey } from "../i18n";

const COLUMNS = {
  name: "common.name",
  parent: "inspector.partOf",
  type: "csv.type",
  purpose: "vocab.purpose",
  accountabilities: "vocab.accountabilities",
  people: "csv.people",
  notes: "vocab.notes",
  partners: "vocab.partners",
  id: "csv.id",
} satisfies Record<string, MessageKey>;

type Column = keyof typeof COLUMNS;
const PATH = " / ";

// ---- writing ---------------------------------------------------------------

/** `version` is the `OrgDoc.versionTag` that `view` shows. */
export function toCSV(view: OrgView, version: string, delimiter = csvDelimiter()): string {
  const refs = parentRefs(view);
  const rows: string[][] = [Object.values(COLUMNS).map((key) => t(key))];
  const walk = (n: OrgNode) => {
    const cells = { ...cellsOf(view, n, refs), id: n.parentId ? n.id : `${view.id}/${version}` };
    rows.push((Object.keys(COLUMNS) as Column[]).map((c) => guard(cells[c])));
    n.children.forEach(walk);
  };
  if (view.root) walk(view.root);
  const quote = (s: string) => (/[",;\t\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return rows.map((r) => r.map(quote).join(delimiter)).join("\r\n") + "\r\n";
}

function cellsOf(view: OrgView, n: OrgNode, refs: Map<TreeID, string>): Record<Exclude<Column, "id">, string> {
  return {
    name: n.name,
    parent: refs.get(n.id) ?? "",
    type: t(n.type === "circle" ? "vocab.circle" : "vocab.role"),
    purpose: n.purpose,
    accountabilities: n.accountabilities.join("\n"),
    people: n.fillers.map((f) => fillerText(f, personName(view, f.personId))).join("\n"),
    notes: n.notes,
    partners: n.partners.map((c) => connectionText(c, partnerName(view, c.partnerId))).join("\n"),
  };
}

/**
 * Excel splits a CSV file at the list separator of the computer's region, which
 * is a semicolon in most places where our languages other than English are used.
 */
function csvDelimiter(): string {
  const region = globalThis.navigator?.language || "en";
  const decimalComma = new Intl.NumberFormat(region).format(1.5).includes(",");
  return getLang() !== "en" || decimalComma ? ";" : ",";
}

// Spreadsheets take cells that start like this for formulas, such as notes that
// begin with a Markdown list. An apostrophe marks them as text.
const guard = (s: string) => (/^'*[=+\-@]/.test(s) ? `'${s}` : s);
const unguard = (s: string) => (/^'+[=+\-@]/.test(s) ? s.slice(1) : s);

/** For each node, its parent's name, with as much of the path as makes it unique. */
function parentRefs(view: OrgView): Map<TreeID, string> {
  const suffixes = (n: OrgNode): string[] => {
    const out: string[] = [];
    let text = "";
    for (let at: OrgNode | undefined = n; at; at = at.parentId ? view.nodes.get(at.parentId) : undefined) {
      text = text ? at.name + PATH + text : at.name;
      out.push(text);
    }
    return out;
  };
  const count = new Map<string, number>();
  for (const n of view.nodes.values()) for (const s of suffixes(n)) count.set(fold(s), (count.get(fold(s)) ?? 0) + 1);
  const refs = new Map<TreeID, string>();
  for (const n of view.nodes.values()) {
    if (!n.children.length) continue;
    const all = suffixes(n);
    const ref = all.find((s) => count.get(fold(s)) === 1) ?? all[all.length - 1];
    n.children.forEach((c) => refs.set(c.id, ref));
  }
  return refs;
}

const personName = (view: OrgView, id: string) => view.people.find((p) => p.id === id)?.name ?? "?";

/** "Bea", "Bea (40%)", "Bea (Mondays)" or "Bea (40%, Mondays)". */
function fillerText(f: Filler, name: string): string {
  const detail = [f.percent === undefined ? "" : `${f.percent}%`, f.focus].filter(Boolean).join(", ");
  return detail ? `${name} (${detail})` : name;
}

const partnerName = (view: OrgView, id: string) => view.partners.find((p) => p.id === id)?.name ?? "?";

/** "Bank" or "Bank (Loan)". */
const connectionText = (c: Connection, name: string) => (c.note ? `${name} (${c.note.replace(/\s*\n\s*/g, " ")})` : name);

// ---- reading ---------------------------------------------------------------

interface CsvRow {
  /** Row number as a spreadsheet shows it. */
  line: number;
  /** Cells of the columns that the file has; undefined where a spreadsheet left an error. */
  cells: Partial<Record<Column, string>>;
}

export interface CsvFile {
  name: string;
  /** Organisation and version it was exported from; empty in files made by hand. */
  orgId: string;
  version: string;
  rows: CsvRow[];
  warnings: CsvWarning[];
}

export interface CsvWarning {
  key: "column" | "error" | "noName" | "type" | "typeInUse" | "parent" | "parentTwice" | "loop" | "percent" | "partners" | "gone" | "kept" | "version";
  line?: number;
  text?: string;
}

/** Excel saves "CSV" in the Windows encoding and "Unicode text" as UTF-16. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

export function readCSV(name: string, content: string): CsvFile {
  let text = content.replace(/^﻿/, "");
  let skipped = 0;
  // A first line that tells Excel the separator.
  const sep = text.match(/^"?sep=(.)"?\r?\n/i);
  if (sep) {
    text = text.slice(sep[0].length);
    skipped = 1;
  }
  const records = parseRecords(text, sep?.[1] ?? detectDelimiter(text));
  const first = records.findIndex((r) => r.some((c) => c.trim()));
  const header = (records[first] ?? []).map((h) => ({ text: h.trim(), column: columnOf(h) }));
  if (!header.some((h) => h.column === "name")) throw new OrgError("notOrgmapCsv");

  const file: CsvFile = { name, orgId: "", version: "", rows: [], warnings: [] };
  for (const h of header) if (h.text && !h.column) file.warnings.push({ key: "column", text: h.text });
  records.slice(first + 1).forEach((record, i) => {
    if (!record.some((c) => c.trim())) return;
    const line = first + i + 2 + skipped;
    const cells: CsvRow["cells"] = {};
    header.forEach(({ column }, at) => {
      if (!column || column in cells) return;
      const value = unguard(clean(record[at] ?? ""));
      if (/^#(NAME\?|REF!|VALUE!|N\/A|DIV\/0!|NUM!|NULL!|ERROR!|WERT!|BEZUG!|NV|NOM\s?\?|VALEUR!|NOME\?|VALORE!|RIF!|N\/D)$/i.test(value)) {
        file.warnings.push({ key: "error", line, text: value });
      } else cells[column] = column === "name" ? value.replace(/\s*\n\s*/g, " ") : value;
    });
    const origin = cells.id?.match(/^([^/@\s]+)\/([\d@+]*)$/);
    if (origin) {
      if (file.orgId) delete cells.id; // the first row copied to make a new one
      else [file.orgId, file.version] = [origin[1], origin[2]];
    }
    file.rows.push({ line, cells });
  });
  if (!file.rows.length) throw new OrgError("notOrgmapCsv");
  return file;
}

function parseRecords(text: string, delimiter: string): string[][] {
  const records: string[][] = [];
  let record: string[] = [];
  let cell = "";
  let quoted = false;
  const endRecord = () => {
    record.push(cell);
    records.push(record);
    record = [];
    cell = "";
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === delimiter) {
      record.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      endRecord();
    } else cell += c;
  }
  if (cell || record.length) endRecord();
  return records;
}

/** The separator that yields the most columns we know in the first line. */
function detectDelimiter(text: string): string {
  const line = text.trimStart().split(/[\r\n]/, 1)[0];
  const known = (d: string) => (parseRecords(line, d)[0] ?? []).filter(columnOf).length;
  return [",", ";", "\t"].reduce((best, d) => (known(d) > known(best) ? d : best));
}

function columnOf(header: string): Column | undefined {
  const h = fold(header);
  if (!h) return undefined;
  if (/^id\b/.test(h)) return "id";
  return (Object.keys(COLUMNS) as Column[]).find((c) => inAllLanguages(COLUMNS[c]).some((name) => fold(name) === h));
}

const clean = (s: string) => s.replace(/\r\n?/g, "\n").trim();
const fold = (s: string) => clean(s).replace(/\s+/g, " ").toLowerCase();

// ---- applying --------------------------------------------------------------

export interface CsvResult {
  changes: LogMessage[];
  warnings: CsvWarning[];
  /** Circles and roles that the export had and the file no longer has. */
  missing: string[];
}

/** A circle or role as it should be after the import. */
interface Slot {
  row?: CsvRow;
  /** The node now, and as it was when the file was exported. */
  cur?: OrgNode;
  base?: OrgNode;
  name: string;
  isRoot: boolean;
  parent: Slot | null;
  children: Slot[];
  /** Set for new nodes once they are created. */
  id?: TreeID;
}

/** What `applyCSV` would do, worked out on a copy. */
export function previewCSV(org: OrgDoc, file: CsvFile, removeMissing: boolean): CsvResult {
  return applyCSV(OrgDoc.fromBytes(org.exportBytes(), org.author), file, removeMissing);
}

/** Whether rows missing from the file can be taken as deleted on purpose. */
export function knowsVersion(org: OrgDoc, file: CsvFile): boolean {
  return !!file.version && !!org.viewAtTag(file.version);
}

/** Carries the edits in the file over to the organisation, as one change. */
export function applyCSV(org: OrgDoc, file: CsvFile, removeMissing: boolean): CsvResult {
  if (file.orgId && file.orgId !== org.id) throw new OrgError("otherOrg");
  return asOneChange(org, { key: "csvImported", values: { file: file.name } }, () => carryOver(org, file, removeMissing));
}

/**
 * Makes the map match a linked sheet, as one change. Unlike with `applyCSV`,
 * the sheet wins over anything changed in the map: it is loaded again and
 * again, so the version in its first row says nothing about what was edited
 * since the last time. What the sheet does not hold stays, such as workloads.
 */
export function applySheet(org: OrgDoc, file: CsvFile, removeMissing: boolean): CsvResult {
  if (file.orgId && file.orgId !== org.id) throw new OrgError("otherOrg");
  return asOneChange(org, { key: "sheetLoaded" }, () => {
    restoreNames(org, file);
    return carryOver(org, { ...file, version: "" }, removeMissing);
  });
}

/** What `applySheet` would do, worked out on a copy. */
export function previewSheet(org: OrgDoc, file: CsvFile, removeMissing: boolean): CsvResult {
  return applySheet(OrgDoc.fromBytes(org.exportBytes(), org.author), file, removeMissing);
}

/**
 * How many changes to the map were made since it was last the same as the
 * sheet: loaded from it, or exported to it. Null if that never happened.
 */
export function changesSinceSheet(org: OrgDoc, file: CsvFile): number | null {
  return org.changesSince(sheetVersions(org, file));
}

function sheetVersions(org: OrgDoc, file: CsvFile): string[] {
  const loaded = org.lastSheetLoad();
  return [loaded ? org.versionTag(loaded.frontiers) : "", file.version].filter(Boolean);
}

/**
 * People and partners who were renamed in the map get back the name the sheet
 * has. Otherwise they would be taken for new ones, without their workload or contact.
 */
function restoreNames(org: OrgDoc, file: CsvFile) {
  const inSheet = (column: "people" | "partners", name: string) =>
    file.rows.some(({ cells }) =>
      splitOutside(cells[column] ?? "", /[\n;]/).some((entry) => {
        const rest = fold(entry).startsWith(fold(name)) ? fold(entry).slice(fold(name).length) : null;
        return rest !== null && /^(\s*\(.*\)|[\s:,–-]+[\d.,]+\s*%)?$/.test(rest);
      }),
    );
  for (const tag of sheetVersions(org, file)) {
    const before = org.viewAtTag(tag);
    if (!before) continue;
    for (const column of ["people", "partners"] as const) {
      for (const { id, name } of before[column]) {
        const all = org.view()[column];
        const now = all.find((x) => x.id === id);
        if (!now || !name || all.some((x) => fold(x.name) === fold(name)) || !inSheet(column, name) || inSheet(column, now.name)) continue;
        if (column === "people") org.renamePerson(id, name);
        else org.renamePartner(id, name);
      }
    }
  }
}

function asOneChange(org: OrgDoc, message: LogMessage, fn: () => Omit<CsvResult, "changes">): CsvResult {
  let result!: Omit<CsvResult, "changes">;
  const changes = org.batch(message, () => {
    result = fn();
  });
  return { changes, ...result };
}

function carryOver(org: OrgDoc, file: CsvFile, removeMissing: boolean): Omit<CsvResult, "changes"> {
  const now = org.view();
  const exported = file.version ? org.viewAtTag(file.version) : null;
  const base = exported ?? now;
  const baseRefs = parentRefs(base);
  const warnings = [...file.warnings];
  const warn = (key: CsvWarning["key"], row?: CsvRow, text?: string) => warnings.push({ key, line: row?.line, text });
  if (file.version && !exported) warn("version");

  // 1. Which row is which node.
  const slots: Slot[] = [];
  const claimed = new Set<TreeID>();
  const add = (s: Omit<Slot, "parent" | "children" | "name">) => {
    const slot: Slot = { ...s, name: s.row?.cells.name || s.cur?.name || "", parent: null, children: [] };
    slots.push(slot);
    if (s.cur) claimed.add(s.cur.id);
    return slot;
  };
  const isRootRow = (r: CsvRow) =>
    file.orgId ? !!r.cells.id?.startsWith(`${file.orgId}/`) : !r.cells.parent && fold(r.cells.name ?? "") === fold(now.root!.name);
  const rootRow = file.rows.find(isRootRow);
  const root = add({ row: rootRow, cur: now.root!, base: base.root ?? now.root!, isRoot: true });

  // A row copied to make a new one has the same ID: the original is the one with the old name.
  const byId = new Map<string, CsvRow>();
  for (const row of file.rows) {
    const id = row.cells.id;
    if (!id || row === rootRow) continue;
    const other = byId.get(id);
    const name = base.nodes.get(id as TreeID)?.name;
    if (!other || (name !== undefined && other.cells.name !== clean(name) && row.cells.name === clean(name))) byId.set(id, row);
  }
  const loose: CsvRow[] = [];
  const recreated: { row: CsvRow; was: OrgNode }[] = [];
  for (const row of file.rows) {
    if (row === rootRow) continue;
    const id = row.cells.id as TreeID | undefined;
    const own = !!id && byId.get(id) === row;
    const cur = own ? now.nodes.get(id) : undefined;
    const was = own ? base.nodes.get(id) : undefined;
    if (cur) add({ row, cur, base: was ?? cur, isRoot: false });
    else if (was) recreated.push({ row, was });
    else loose.push(row);
  }
  const basePaths = namePaths(base);
  const nowPaths = namePaths(now);
  // Undoing a removal gives nodes new ids; the path still tells which one it was.
  for (const { row, was } of recreated) {
    const cur = [...now.nodes.values()].find((n) => !claimed.has(n.id) && !base.nodes.has(n.id) && nowPaths.get(n.id) === basePaths.get(was.id));
    if (cur) add({ row, cur, base: was, isRoot: false });
    else {
      const old = cellsOf(base, was, baseRefs);
      const edited = (["name", "parent", "purpose", "accountabilities", "people", "notes", "partners"] as const).some(
        (c) => row.cells[c] !== undefined && row.cells[c] !== clean(old[c]),
      );
      if (edited) warn("gone", row, was.name);
    }
  }
  // Rows without an ID are new, unless the map has the same one already (a file
  // that is applied again, or one without the ID column).
  // One whose "Part of" names nothing goes to the top level, so that is where it would be.
  const names = new Set([...file.rows.map((r) => r.cells.name ?? ""), ...[...now.nodes.values(), ...base.nodes.values()].map((n) => n.name)].map(fold));
  for (const row of loose) {
    const { name, parent } = row.cells;
    if (!name) {
      warn("noName", row);
      continue;
    }
    const cur = [...now.nodes.values()].find((n) => {
      if (claimed.has(n.id) || !n.parentId || fold(n.name) !== fold(name)) return false;
      if (!parent || !names.has(fold(parent.split(PATH).pop()!))) return n.parentId === now.root!.id;
      return [nowPaths.get(n.parentId), basePaths.get(n.parentId)].some((p) => p === fold(parent) || p?.endsWith(PATH + fold(parent)));
    });
    // Compared with an empty node if it was not in the export, so that blank cells keep what was added since.
    const blank = exported && cur && !base.nodes.has(cur.id);
    add({ row, cur, base: cur && (blank ? emptyLike(cur) : base.nodes.get(cur.id) ?? cur), isRoot: false });
  }
  const gone = new Set<Slot>();
  for (const n of now.nodes.values()) {
    if (claimed.has(n.id)) continue;
    const slot = add({ cur: n, isRoot: false });
    const wasExported = base.nodes.has(n.id) || [...basePaths].some(([id, p]) => !now.nodes.has(id) && p === nowPaths.get(n.id));
    if (wasExported) gone.add(slot);
  }
  const byNode = new Map(slots.filter((s) => s.cur).map((s) => [s.cur!.id, s]));

  // 2. What each one is part of.
  const currentParent = (s: Slot) => (s.cur?.parentId ? byNode.get(s.cur.parentId) ?? root : root);
  const resolving = new Set<Slot>();
  const resolved = new Map<Slot, Slot | null>();
  const parentOf = (s: Slot): Slot | null => {
    if (s.isRoot) return null;
    if (resolved.has(s)) return resolved.get(s)!;
    if (resolving.has(s)) return currentParent(s);
    resolving.add(s);
    const parent = findParent(s);
    resolving.delete(s);
    resolved.set(s, parent);
    return parent;
  };
  /** Whether `ref` is the name of `s`, or ends its path. */
  const matches = (s: Slot | null, ref: string): boolean => {
    if (!s) return false;
    const name = fold(s.name);
    if (ref === name) return true;
    return ref.endsWith(PATH + name) && matches(parentOf(s), ref.slice(0, -(PATH + name).length));
  };
  const matchesBefore = (s: Slot, ref: string) => {
    const path = s.cur && (basePaths.get(s.cur.id) ?? nowPaths.get(s.cur.id));
    return !!path && (path === ref || path.endsWith(PATH + ref));
  };
  const findParent = (s: Slot): Slot => {
    const cell = s.row?.cells.parent;
    if (cell === undefined) return currentParent(s);
    if (s.base && s.cur && fold(cell) === fold(baseRefs.get(s.base.id) ?? "\0")) return currentParent(s);
    if (!cell) return root;
    const ref = fold(cell);
    const others = slots.filter((o) => o !== s);
    // Names as they are in the file first, then as they were before a rename.
    let found = others.filter((o) => !gone.has(o) && matches(o, ref));
    if (!found.length) found = others.filter((o) => matchesBefore(o, ref));
    if (found.length > 1) {
      const circles = found.filter((o) => typeCell(o) === "circle" || (typeCell(o) === undefined && o.cur?.type === "circle"));
      if (circles.length) found = circles;
    }
    if (found.length === 1) return found[0];
    warn(found.length ? "parentTwice" : "parent", s.row, cell);
    return currentParent(s);
  };
  for (const s of slots) s.parent = parentOf(s);
  // Circles that ended up inside each other stay where they are.
  for (;;) {
    const loop = slots.map(loopFrom).find((l) => l.length);
    if (!loop) break;
    const moved = loop.find((s) => s.parent !== currentParent(s)) ?? loop[0];
    warn("loop", moved.row, moved.name);
    moved.parent = moved.parent === currentParent(moved) ? root : currentParent(moved);
  }
  for (const s of slots) s.parent?.children.push(s);

  // 3. What to remove: missing from the file, with nothing left inside.
  const removable = (s: Slot): boolean => gone.has(s) && s.children.every(removable);
  const missing = [...gone].map((s) => s.name);
  if (removeMissing) for (const s of gone) if (!removable(s)) warn("kept", undefined, s.name);
  const removed = (s: Slot) => removeMissing && removable(s);

  // 4. Carry it out, from the top down so that every parent exists and is in place.
  const people = new PeopleCells(org, base, (row, text) => warn("percent", row, text));
  const visit = (s: Slot) => {
    const { row, cur } = s;
    const wanted = row && typeCell(s);
    if (row?.cells.type && !wanted) warn("type", row, row.cells.type);
    const kids = s.children.filter((c) => !removed(c));
    if (cur) {
      s.id = cur.id;
      if (row?.cells.name === "" && cur.name) warn("noName", row, cur.name);
      else if (row?.cells.name && row.cells.name !== clean(s.base!.name)) org.rename(cur.id, row.cells.name);
      if (s.parent && s.parent.id !== cur.parentId) org.move(cur.id, s.parent.id!, placeIn(org, s.parent.id!, cur.type));
      if (kids.length || (wanted === "circle" && s.base!.type !== "circle")) org.setType(cur.id, "circle");
    } else {
      s.id = org.addNode(s.parent!.id!, kids.length || wanted === "circle" ? "circle" : "role", s.name);
    }
    if (row) {
      const { purpose, notes, accountabilities } = row.cells;
      if (purpose !== undefined && purpose !== clean(s.base?.purpose ?? "")) org.setPurpose(s.id, purpose);
      if (accountabilities !== undefined) applyList(org, s.id, s.base?.accountabilities ?? [], accountabilities);
      people.apply(s.id, s.base, row);
      if (notes !== undefined && notes !== clean(s.base?.notes ?? "")) org.setNotes(s.id, notes);
    }
    kids.forEach(visit);
  };
  visit(root);
  for (const s of slots) if (removed(s) && !(s.parent && removed(s.parent))) org.remove(s.cur!.id);
  for (const s of slots) {
    if (!s.cur || !s.row || s.isRoot || typeCell(s) !== "role" || s.base!.type === "role") continue;
    if (org.view().nodes.get(s.cur.id)!.children.length) warn("typeInUse", s.row, s.name);
    else org.setType(s.cur.id, "role");
  }
  // Last, because only roles can have partners and types are settled by now.
  for (const s of slots) if (s.row && s.id && !applyPartners(org, base, s.id, s.base, s.row)) warn("partners", s.row, s.name);
  warnings.sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
  return { warnings, missing };
}

/** A new organisation from a CSV file. */
export function fromCSV(file: CsvFile, author: string): { org: OrgDoc; warnings: CsvWarning[] } {
  const top = file.rows.filter((r) => !r.cells.parent && r.cells.name);
  const name = (top.length === 1 && top[0].cells.name) || file.name.replace(/\.[^.]*$/, "");
  const org = OrgDoc.create({ name, author });
  // The ids belong to the organisation it was exported from.
  const rows = file.rows.map((r) => ({ ...r, cells: { ...r.cells, id: undefined } }));
  const { warnings } = applyCSV(org, { ...file, orgId: "", version: "", rows }, false);
  return { org, warnings };
}

function typeCell(s: Slot): NodeType | undefined {
  const cell = fold(s.row?.cells.type ?? "");
  if (!cell) return undefined;
  if (inAllLanguages("vocab.circle").some((w) => fold(w) === cell)) return "circle";
  if (inAllLanguages("vocab.role").some((w) => fold(w) === cell)) return "role";
  return undefined;
}

function namePaths(view: OrgView): Map<TreeID, string> {
  const paths = new Map<TreeID, string>();
  const walk = (n: OrgNode, prefix: string) => {
    paths.set(n.id, prefix + fold(n.name));
    n.children.forEach((c) => walk(c, prefix + fold(n.name) + PATH));
  };
  if (view.root) walk(view.root, "");
  return paths;
}

function loopFrom(start: Slot): Slot[] {
  const seen: Slot[] = [];
  for (let s: Slot | null = start; s; s = s.parent) {
    if (seen.includes(s)) return seen.slice(seen.indexOf(s));
    seen.push(s);
  }
  return [];
}

const emptyLike = (n: OrgNode): OrgNode => ({ ...n, purpose: "", notes: "", accountabilities: [], fillers: [], partners: [] });

/** Roles are listed before sub-circles; otherwise at the end. */
function placeIn(org: OrgDoc, parentId: TreeID, type: NodeType): number | undefined {
  return type === "role" ? org.view().nodes.get(parentId)!.children.filter((c) => c.type === "role").length : undefined;
}

/** One item per line, with or without list bullets. */
function applyList(org: OrgDoc, id: TreeID, base: string[], cell: string) {
  if (cell === clean(base.join("\n"))) return;
  const current = () => org.view().nodes.get(id)!.accountabilities;
  const lines = cell.split("\n").map((l) => l.trim()).filter(Boolean);
  let target = lines.map((l) => (base.includes(l) || current().includes(l) ? l : l.replace(/^[-*•–]\s+/, "")));
  if (current().join("\n") !== base.join("\n")) {
    // Changed in the map since the export: keep that, and add and remove what the file did.
    const kept = current().filter((x) => !base.includes(x) || target.includes(x));
    target = [...kept, ...target.filter((x) => !base.includes(x) && !kept.includes(x))];
  }
  for (let i = 0; i < target.length; i++) {
    for (;;) {
      const list = current();
      if (list[i] === target[i]) break;
      const needed = i < list.length && target.indexOf(list[i], i) >= 0;
      const at = list.indexOf(target[i], i);
      if (at < 0 && (needed || i >= list.length)) org.addListItem(id, "accountabilities", target[i], i);
      else if (at < 0) org.updateListItem(id, "accountabilities", i, target[i]);
      else if (needed) org.moveListItem(id, "accountabilities", at, i);
      else org.removeListItem(id, "accountabilities", i);
    }
  }
  while (current().length > target.length) org.removeListItem(id, "accountabilities", current().length - 1);
}

/**
 * Connects and disconnects partners as the cell says, one per line, and adds
 * new ones. False if the cell was edited but belongs to a circle.
 */
function applyPartners(org: OrgDoc, base: OrgView, id: TreeID, was: OrgNode | undefined, row: CsvRow): boolean {
  const cell = row.cells.partners;
  const before = was?.partners ?? [];
  const nameOf = (partnerId: string) => base.partners.find((p) => p.id === partnerId)?.name ?? partnerName(org.view(), partnerId);
  const textOf = (c: Connection) => clean(connectionText(c, nameOf(c.partnerId)));
  if (cell === undefined || cell === clean(before.map(textOf).join("\n"))) return true;
  if (org.view().nodes.get(id)!.type !== "role") return !cell;

  const unused = [...before];
  const take = (test: (c: Connection) => boolean) => {
    const i = unused.findIndex(test);
    return i < 0 ? undefined : unused.splice(i, 1)[0];
  };
  const known = (text: string) => [...base.partners, ...org.view().partners].some((p) => fold(p.name) === fold(text));
  const entries = splitOutside(cell, /[\n;]/)
    .map((line) => line.replace(/^[-*•–]\s+/, ""))
    .map((text) => ({ text, same: take((c) => textOf(c) === text) }));
  for (const { text, same } of entries) {
    if (same) continue;
    const open = !known(text) && text.endsWith(")") ? openingBracket(text) : -1;
    const name = open > 0 ? text.slice(0, open).trim() : text;
    const note = open > 0 ? text.slice(open + 1, -1).trim() : "";
    const old = take((c) => fold(nameOf(c.partnerId)) === fold(name));
    const partners = org.view().partners;
    const partnerId =
      partners.find((p) => p.id === old?.partnerId)?.id ?? partners.find((p) => fold(p.name) === fold(name))?.id ?? org.addPartner(name);
    if (!org.view().nodes.get(id)!.partners.some((c) => c.partnerId === partnerId)) org.connectPartner(id, partnerId, note);
    else if (note !== (old?.note ?? "")) org.setConnectionNote(id, partnerId, note);
  }
  for (const c of unused) {
    if (org.view().nodes.get(id)!.partners.some((x) => x.partnerId === c.partnerId)) org.disconnectPartner(id, c.partnerId);
  }
  return true;
}

/** Reads the people cells and assigns, unassigns and adds people accordingly. */
class PeopleCells {
  constructor(
    private org: OrgDoc,
    private base: OrgView,
    private badPercent: (row: CsvRow, text: string) => void,
  ) {}

  apply(id: TreeID, was: OrgNode | undefined, row: CsvRow) {
    const cell = row.cells.people;
    const before = was?.fillers ?? [];
    const textOf = (f: Filler) => fillerText(f, this.name(f.personId));
    if (cell === undefined || cell === clean(before.map(textOf).join("\n"))) return;

    const unused = [...before];
    const take = (test: (f: Filler) => boolean) => {
      const i = unused.findIndex(test);
      return i < 0 ? undefined : unused.splice(i, 1)[0];
    };
    // Entries that are still as exported first, so that they keep their person.
    const entries = splitPeople(cell, (text) => this.known(text)).map((text) => ({ text, same: take((f) => clean(textOf(f)) === text) }));
    for (const { text, same } of entries) {
      if (same) continue;
      const { name, focus, percent, bad } = this.parse(text);
      if (!name) continue;
      if (bad) this.badPercent(row, text);
      const old = take((f) => fold(this.name(f.personId)) === fold(name));
      const people = this.org.view().people;
      const personId =
        people.find((p) => p.id === old?.personId)?.id ?? people.find((p) => fold(p.name) === fold(name))?.id ?? this.org.addPerson(name);
      const assigned = this.org.view().nodes.get(id)!.fillers.some((f) => f.personId === personId);
      if (!assigned) this.org.assign(id, personId, focus);
      else if (focus !== (old?.focus ?? "")) this.org.setFocus(id, personId, focus);
      if (!bad && (!assigned || percent !== old?.percent)) this.org.setPercent(id, personId, percent);
    }
    for (const f of unused) {
      if (this.org.view().nodes.get(id)!.fillers.some((x) => x.personId === f.personId)) this.org.unassign(id, f.personId);
    }
  }

  private name(personId: string): string {
    return this.base.people.find((p) => p.id === personId)?.name ?? personName(this.org.view(), personId);
  }

  private known(text: string): boolean {
    return [...this.base.people, ...this.org.view().people].some((p) => fold(p.name) === fold(text));
  }

  /** Also reads what people type: "Bea 40%", "Bea (40, Mondays)". */
  private parse(text: string): { name: string; focus: string; percent?: number; bad?: boolean } {
    if (this.known(text)) return { name: text, focus: "" };
    const plain = text.match(/^(.*?)[\s:,–-]+(\d+(?:[.,]\d+)?\s*%)$/);
    if (plain) return { name: plain[1].trim(), focus: "", ...share(plain[2]) };
    const open = text.endsWith(")") ? openingBracket(text) : -1;
    if (open <= 0) return { name: text, focus: "" };
    const name = text.slice(0, open).trim();
    const detail = text.slice(open + 1, -1).trim();
    const m = detail.match(/^(\d+(?:[.,]\d+)?\s*%|\d+(?:[.,]\d+)?(?=\s*(?:,|$)))\s*,?\s*([\s\S]*)$/);
    return m ? { name, focus: m[2].trim(), ...share(m[1]) } : { name, focus: detail };
  }
}

function share(text: string): { percent?: number; bad?: boolean } {
  const percent = parsePercent(text);
  return percent === undefined ? { bad: true } : { percent };
}

/** Where the bracket that closes at the end of the text opens. */
function openingBracket(text: string): number {
  let depth = 0;
  for (let i = text.length - 1; i >= 0; i--) {
    if (text[i] === ")") depth++;
    else if (text[i] === "(" && --depth === 0) return i;
  }
  return -1;
}

/** Splits at characters that match `at`, except inside brackets. */
function splitOutside(text: string, at: RegExp): string[] {
  const parts = [""];
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "(") depth++;
    else if (text[i] === ")") depth = Math.max(0, depth - 1);
    if (depth === 0 && at.test(text[i])) parts.push("");
    else parts[parts.length - 1] += text[i];
  }
  return parts.map((p) => p.trim()).filter(Boolean);
}

/** One person per line; semicolons and commas outside brackets also separate. */
function splitPeople(cell: string, known: (text: string) => boolean): string[] {
  return splitOutside(cell, /[\n;]/)
    .map((line) => line.replace(/^[-*•–]\s+/, ""))
    .flatMap((line) => {
      const open = line.endsWith(")") ? openingBracket(line) : -1;
      if (known(line) || (open > 0 && known(line.slice(0, open)))) return [line];
      const parts: string[] = [];
      for (const part of splitOutside(line, /,/)) {
        // "Bea, 40%" and the decimal comma in "Bea 12,5%".
        const prev = parts[parts.length - 1];
        if (prev && (/^\d+(\.\d+)?\s*%$/.test(part) || (/\d$/.test(prev) && /^\d+$/.test(part)))) parts[parts.length - 1] += `,${part}`;
        else parts.push(part);
      }
      return parts;
    });
}
