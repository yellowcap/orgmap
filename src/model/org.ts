// The organisation document: a single Loro CRDT doc holding the whole org map.
//
// Every edit goes through a named mutation that ends in one commit with a
// message (see LogMessage) and the author's display name. That commit history
// is the change log: it powers version preview and restore, and attributes
// edits when documents sync peer-to-peer.

import { decodeImportBlobMeta, LoroDoc, LoroList, LoroMap, UndoManager, VersionVector, type Change, type Frontiers, type TreeID } from "loro-crdt";
import { FULL_TIME, toPercent } from "./allocation";

const SCHEMA_VERSION = 1;

export type NodeType = "circle" | "role";

export interface Filler {
  personId: string;
  focus: string;
  /** Share of a full-time position; undefined while not set. */
  percent?: number;
}

/** A role's connection to a partner outside the organisation. */
export interface Connection {
  partnerId: string;
  /** What the two work on together. */
  note: string;
}

export interface OrgNode {
  id: TreeID;
  parentId: TreeID | null;
  type: NodeType;
  name: string;
  purpose: string;
  /** Free-form Markdown. */
  notes: string;
  accountabilities: string[];
  fillers: Filler[];
  /** Always empty for circles. */
  partners: Connection[];
  children: OrgNode[];
}

export interface Person {
  id: string;
  name: string;
  /** How much this person works, in percent of a full-time position. */
  workload: number;
}

/** A person or organisation outside this one that roles work with. */
export interface Partner {
  id: string;
  name: string;
  /** What they do. */
  about: string;
  contact: string;
}
export type PartnerField = "about" | "contact";

export interface OrgView {
  id: string;
  createdAt: number;
  root: OrgNode | null;
  nodes: Map<TreeID, OrgNode>;
  people: Person[];
  partners: Partner[];
}

/**
 * A change-log message as a key and values rather than a sentence, so every
 * reader sees it in their own language (see src/i18n/model.ts).
 */
export interface LogMessage {
  key: string;
  values?: Record<string, LogValue>;
}
export type LogValue = string | number | LogMessage;

const msg = (key: string, values?: Record<string, LogValue>): LogMessage => ({ key, values });

/** An error the user can act on; `code` is translated by the UI. */
export class OrgError extends Error {
  constructor(readonly code: "notOrgmap" | "notOrgmapJson" | "notOrgmapCsv" | "roleHasChildren" | "roleIsLeaf" | "moveIntoSelf" | "removeRoot" | "otherOrg" | "sheetLink" | "sheetAccess" | "sheetContent" | "sheetOtherOrg") {
    super(code);
  }
}

export interface HistoryEntry {
  /** `${counter}@${peer}` of the change's last op; stable across peers. */
  key: string;
  peer: string;
  frontiers: Frontiers;
  lamport: number;
  /** Unix time in milliseconds. */
  time: number;
  author: string;
  message: LogMessage;
}

// Container names inside the Loro doc.
const META = "meta";
const STRUCTURE = "structure";
const PEOPLE = "people";
const PARTNERS = "partners";
/** Key in the meta map. */
const SHEET = "sheet";

/** Changes to what the CSV does not hold, so that loading a sheet leaves them alone. */
const NOT_IN_SHEET = new Set(["sheetLink", "sheetUnlink", "workload", "partnerEdit", "personAdd", "partnerAdd"]);

/** Key of the accountabilities in a tree node's data map. */
const ACCOUNTABILITIES = "acc";

type Listener = () => void;
type UpdateListener = (update: Uint8Array) => void;

function newId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

/** Commit messages carry the author so attribution survives reverts and merges. */
function encodeMessage(author: string, message: LogMessage): string {
  return JSON.stringify({ a: author, k: message.key, v: message.values });
}

export function decodeMessage(raw: string | undefined): { author: string; message: LogMessage } {
  if (!raw) return { author: "", message: msg("unnamed") };
  try {
    const v = JSON.parse(raw);
    if (v && typeof v.k === "string") return { author: String(v.a ?? ""), message: msg(v.k, v.v) };
    // Earlier versions stored an English sentence.
    if (v && typeof v.m === "string") return { author: String(v.a ?? ""), message: msg("text", { text: v.m }) };
  } catch {
    // Plain-text message from a foreign writer.
  }
  return { author: "", message: msg("text", { text: raw }) };
}

export class OrgDoc {
  readonly doc: LoroDoc;
  private undoManager: UndoManager;
  private listeners = new Set<Listener>();
  private mergeListeners = new Set<UpdateListener>();
  private cached: OrgView | null = null;
  private pushLabel: LogMessage = msg("unnamed");
  private depth = 0;
  /** Messages of the mutations inside the running batch. */
  private nested: LogMessage[] = [];
  author: string;

  private constructor(doc: LoroDoc, author: string) {
    this.doc = doc;
    this.author = author;
    doc.setRecordTimestamp(true);
    // Keep one Loro change per user action so each has its own log entry.
    doc.setChangeMergeInterval(0);
    doc.getTree(STRUCTURE).enableFractionalIndex(0);
    this.undoManager = new UndoManager(doc, {
      mergeInterval: 0,
      maxUndoSteps: 200,
      onPush: () => ({ value: JSON.stringify(this.pushLabel), cursors: [] }),
    });
    // Loro may deliver events after a microtask; mutations also invalidate
    // synchronously (see `changed`) so reads right after an edit are fresh.
    doc.subscribe(() => this.changed());
  }

  static create(opts: { name: string; author: string }): OrgDoc {
    const org = new OrgDoc(new LoroDoc(), opts.author);
    org.change(msg("created", { name: opts.name }), () => {
      const meta = org.doc.getMap(META);
      meta.set("id", newId());
      meta.set("createdAt", Date.now());
      meta.set("schemaVersion", SCHEMA_VERSION);
      const root = org.doc.getTree(STRUCTURE).createNode();
      initNode(root.data, "circle", opts.name);
    });
    // Creation is not something to undo.
    org.undoManager.clear();
    return org;
  }

  static fromBytes(bytes: Uint8Array, author: string): OrgDoc {
    const doc = new LoroDoc();
    try {
      doc.import(bytes);
    } catch {
      throw new OrgError("notOrgmap");
    }
    const org = new OrgDoc(doc, author);
    if (!org.id) throw new OrgError("notOrgmap");
    return org;
  }

  /** An empty document that is filled by syncing with peers (see src/sync). */
  static blank(author: string): OrgDoc {
    return new OrgDoc(new LoroDoc(), author);
  }

  // ---- reading -------------------------------------------------------------

  /** The organisation's id; empty while a blank document waits for its first sync. */
  get id(): string {
    return (this.doc.getMap(META).get("id") as string | undefined) ?? "";
  }

  get ready(): boolean {
    return this.id !== "" && this.doc.getTree(STRUCTURE).roots().length > 0;
  }

  view(): OrgView {
    if (!this.cached) this.cached = buildView(this.doc);
    return this.cached;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // ---- link to a Google Sheet (see src/model/sheet.ts) ----------------------

  /** Address of the sheet this map is linked to; empty if none. Can come from others, so parse it before use. */
  get sheetUrl(): string {
    const url = this.doc.getMap(META).get(SHEET);
    return typeof url === "string" ? url : "";
  }

  /** Empty unlinks. */
  setSheetUrl(url: string) {
    if (url === this.sheetUrl) return;
    this.change(msg(url ? "sheetLink" : "sheetUnlink"), () => this.putSheetUrl(url));
  }

  /** When the linked sheet was last loaded into the map. */
  lastSheetLoad(): HistoryEntry | undefined {
    const last = this.history().find((e) => e.message.key === "sheetLoaded" || e.message.key === "sheetLink");
    return last?.message.key === "sheetLoaded" ? last : undefined;
  }

  /**
   * How many changes to the map are in none of the given versions, leaving out
   * those a sheet cannot overwrite. Null if none of the versions is known.
   */
  changesSince(tags: string[]): number | null {
    const known = tags.flatMap((tag) => {
      const frontiers = this.parseTag(tag);
      return frontiers ? [this.doc.frontiersToVV(frontiers).toJSON()] : [];
    });
    if (!known.length) return null;
    return this.history().filter(({ peer, frontiers, message }) => {
      if (NOT_IN_SHEET.has(message.key)) return false;
      return !known.some((version) => frontiers[0].counter < (version.get(peer as `${number}`) ?? 0));
    }).length;
  }

  // ---- structure -----------------------------------------------------------

  addNode(parentId: TreeID, type: NodeType, name: string): TreeID {
    const parent = this.node(parentId);
    if (parent.type === "role") throw new OrgError("roleIsLeaf");
    let id!: TreeID;
    this.change(msg(type === "circle" ? "addCircle" : "addRole", { name, parent: parent.name }), () => {
      const tree = this.doc.getTree(STRUCTURE);
      // Roles are listed before sub-circles inside a circle.
      const siblings = parent.children;
      const index = type === "role" ? siblings.filter((c) => c.type === "role").length : siblings.length;
      const n = tree.createNode(parentId, index);
      initNode(n.data, type, name);
      id = n.id;
    });
    return id;
  }

  rename(id: TreeID, name: string) {
    const n = this.node(id);
    if (n.name === name) return;
    this.change(msg("rename", { from: n.name, to: name }), () => this.data(id).set("name", name));
  }

  setPurpose(id: TreeID, purpose: string) {
    const n = this.node(id);
    if (n.purpose === purpose) return;
    this.change(msg("purpose", { name: n.name }), () => this.data(id).set("purpose", purpose));
  }

  setNotes(id: TreeID, notes: string) {
    const n = this.node(id);
    if (n.notes === notes) return;
    this.change(msg("notes", { name: n.name }), () => this.data(id).set("notes", notes));
  }

  setType(id: TreeID, type: NodeType) {
    const n = this.node(id);
    if (n.type === type) return;
    if (type === "role" && n.children.length > 0) throw new OrgError("roleHasChildren");
    this.change(msg(type === "circle" ? "toCircle" : "toRole", { name: n.name }), () =>
      this.data(id).set("type", type),
    );
  }

  move(id: TreeID, newParentId: TreeID, index?: number) {
    const n = this.node(id);
    const target = this.node(newParentId);
    if (target.type === "role") throw new OrgError("roleIsLeaf");
    if (pathTo(this.view(), target).includes(n)) throw new OrgError("moveIntoSelf");
    const sameParent = n.parentId === newParentId;
    this.change(sameParent ? msg("reorder", { name: n.name }) : msg("move", { name: n.name, to: target.name }), () => {
      this.doc.getTree(STRUCTURE).move(id, newParentId, index);
    });
  }

  remove(id: TreeID) {
    const n = this.node(id);
    if (n.parentId === null) throw new OrgError("removeRoot");
    const message = n.children.length ? msg("removeNested", { name: n.name, n: countDescendants(n) }) : msg("remove", { name: n.name });
    this.change(message, () => this.doc.getTree(STRUCTURE).delete(id));
  }

  // ---- accountabilities ----------------------------------------------------

  addListItem(id: TreeID, text: string, index?: number) {
    const n = this.node(id);
    this.change(itemMsg("itemAdd", n, text), () => this.list(id).insert(index ?? n.accountabilities.length, text));
  }

  updateListItem(id: TreeID, index: number, text: string) {
    const n = this.node(id);
    if (n.accountabilities[index] === text) return;
    this.change(itemMsg("itemEdit", n, text), () => {
      const list = this.list(id);
      list.delete(index, 1);
      list.insert(index, text);
    });
  }

  removeListItem(id: TreeID, index: number) {
    const n = this.node(id);
    this.change(itemMsg("itemRemove", n, n.accountabilities[index]), () => this.list(id).delete(index, 1));
  }

  moveListItem(id: TreeID, from: number, to: number) {
    if (from === to) return;
    this.change(itemMsg("itemReorder", this.node(id)), () => {
      const list = this.list(id);
      const text = list.get(from) as string;
      list.delete(from, 1);
      list.insert(to, text);
    });
  }

  // ---- people and assignments ----------------------------------------------

  addPerson(name: string): string {
    return this.addNamed(PEOPLE, name, msg("personAdd", { name }));
  }

  renamePerson(id: string, name: string) {
    const p = this.person(id);
    if (p.name === name) return;
    this.change(msg("personRename", { from: p.name, to: name }), () => this.personMap(id).set("name", name));
  }

  removePerson(id: string) {
    const p = this.person(id);
    this.change(msg("personRemove", { name: p.name }), () => {
      for (const n of this.view().nodes.values()) {
        if (!n.fillers.some((f) => f.personId === id)) continue;
        this.fillers(n.id).delete(id);
        this.data(n.id).delete(percentKey(id));
      }
      this.doc.getMap(PEOPLE).delete(id);
    });
  }

  assign(roleId: TreeID, personId: string, focus = "") {
    const n = this.node(roleId);
    if (n.fillers.some((f) => f.personId === personId)) return;
    this.change(msg("assign", { person: this.person(personId).name, name: n.name }), () => {
      this.fillers(roleId).set(personId, focus);
      // Left behind if an earlier version of the app removed the assignment.
      const data = this.data(roleId);
      if (data.get(percentKey(personId)) !== undefined) data.delete(percentKey(personId));
    });
  }

  unassign(roleId: TreeID, personId: string) {
    const n = this.node(roleId);
    this.change(msg("unassign", { person: this.person(personId).name, name: n.name }), () => {
      this.fillers(roleId).delete(personId);
      this.data(roleId).delete(percentKey(personId));
    });
  }

  setFocus(roleId: TreeID, personId: string, focus: string) {
    const n = this.node(roleId);
    const current = n.fillers.find((f) => f.personId === personId);
    if (!current || current.focus === focus) return;
    this.change(msg("focus", { person: this.person(personId).name, name: n.name }), () =>
      this.fillers(roleId).set(personId, focus),
    );
  }

  /** Undefined clears the percentage. */
  setPercent(roleId: TreeID, personId: string, value: number | undefined) {
    const n = this.node(roleId);
    const current = n.fillers.find((f) => f.personId === personId);
    const percent = toPercent(value);
    if (!current || current.percent === percent) return;
    const values = { person: this.person(personId).name, name: n.name };
    this.change(percent === undefined ? msg("percentClear", values) : msg("percent", { ...values, percent }), () => {
      const data = this.data(roleId);
      if (percent === undefined) data.delete(percentKey(personId));
      else data.set(percentKey(personId), percent);
    });
  }

  setWorkload(personId: string, value: number) {
    const p = this.person(personId);
    const workload = toPercent(value);
    if (workload === undefined || p.workload === workload) return;
    this.change(msg("workload", { person: p.name, percent: workload }), () => this.personMap(personId).set("workload", workload));
  }

  // ---- partners and their connections to roles -----------------------------

  addPartner(name: string): string {
    return this.addNamed(PARTNERS, name, msg("partnerAdd", { name }));
  }

  renamePartner(id: string, name: string) {
    const p = this.partner(id);
    if (p.name === name) return;
    this.change(msg("partnerRename", { from: p.name, to: name }), () => this.partnerMap(id).set("name", name));
  }

  setPartnerField(id: string, field: PartnerField, value: string) {
    const p = this.partner(id);
    if (p[field] === value) return;
    this.change(msg("partnerEdit", { name: p.name }), () => this.partnerMap(id).set(field, value));
  }

  removePartner(id: string) {
    const p = this.partner(id);
    this.change(msg("partnerRemove", { name: p.name }), () => {
      for (const n of this.view().nodes.values()) {
        const data = this.data(n.id);
        // Also on circles that were a role before.
        if (data.get(partnerKey(id)) !== undefined) data.delete(partnerKey(id));
      }
      this.doc.getMap(PARTNERS).delete(id);
    });
  }

  connectPartner(roleId: TreeID, partnerId: string, note = "") {
    const n = this.node(roleId);
    if (n.type !== "role" || n.partners.some((c) => c.partnerId === partnerId)) return;
    this.change(msg("partnerConnect", { partner: this.partner(partnerId).name, name: n.name }), () =>
      this.data(roleId).set(partnerKey(partnerId), note),
    );
  }

  disconnectPartner(roleId: TreeID, partnerId: string) {
    const n = this.node(roleId);
    this.change(msg("partnerDisconnect", { partner: this.partner(partnerId).name, name: n.name }), () =>
      this.data(roleId).delete(partnerKey(partnerId)),
    );
  }

  setConnectionNote(roleId: TreeID, partnerId: string, note: string) {
    const n = this.node(roleId);
    const current = n.partners.find((c) => c.partnerId === partnerId);
    if (!current || current.note === note) return;
    this.change(msg("partnerNote", { partner: this.partner(partnerId).name, name: n.name }), () =>
      this.data(roleId).set(partnerKey(partnerId), note),
    );
  }

  // ---- history -------------------------------------------------------------

  get canUndo() {
    return this.undoManager.canUndo();
  }

  get canRedo() {
    return this.undoManager.canRedo();
  }

  get undoLabel(): LogMessage {
    return parseLabel(this.undoManager.topUndoValue());
  }

  get redoLabel(): LogMessage {
    return parseLabel(this.undoManager.topRedoValue());
  }

  undo() {
    this.step("undo", this.undoLabel);
  }

  redo() {
    this.step("redo", this.redoLabel);
  }

  private step(kind: "undo" | "redo", what: LogMessage) {
    this.pushLabel = what;
    this.doc.setNextCommitMessage(encodeMessage(this.author, msg(kind, { what })));
    this.undoManager[kind]();
    this.changed();
  }

  /** All changes, newest first. */
  history(): HistoryEntry[] {
    const changes: Change[] = [...this.doc.getAllChanges().values()].flat();
    return changes
      .map((c) => {
        const { author, message } = decodeMessage(c.message);
        const last = c.counter + c.length - 1;
        return {
          key: `${last}@${c.peer}`,
          peer: c.peer,
          frontiers: [{ peer: c.peer, counter: last }],
          lamport: c.lamport,
          time: c.timestamp * 1000,
          author,
          message,
        };
      })
      .sort((a, b) => b.lamport - a.lamport || b.peer.localeCompare(a.peer));
  }

  /** The organisation as it was right after the given change. */
  viewAt(entry: HistoryEntry): OrgView {
    return buildView(this.doc.forkAt(entry.frontiers));
  }

  /** The current version, as text that can be kept outside the document. */
  versionTag(frontiers: Frontiers = this.doc.oplogFrontiers()): string {
    return frontiers.map((f) => `${f.counter}@${f.peer}`).join("+");
  }

  /** The organisation at a `versionTag`; null if this copy does not contain that version. */
  viewAtTag(tag: string): OrgView | null {
    const frontiers = this.parseTag(tag);
    return frontiers && buildView(this.doc.forkAt(frontiers));
  }

  private parseTag(tag: string): Frontiers | null {
    const known = this.doc.oplogVersion().toJSON();
    const frontiers: Frontiers = [];
    for (const part of tag.split("+")) {
      const m = part.match(/^(\d+)@(\d+)$/);
      if (!m || Number(m[1]) >= (known.get(m[2] as `${number}`) ?? 0)) return null;
      frontiers.push({ peer: m[2] as `${number}`, counter: Number(m[1]) });
    }
    return frontiers;
  }

  /** Brings the org back to the state after `entry`, as a new change on top of history. */
  restore(entry: HistoryEntry) {
    this.change(msg("restore", { time: entry.time, what: entry.message }), () => {
      const sheet = this.sheetUrl;
      this.doc.revertTo(entry.frontiers);
      // The link says where the map is shared, whatever version of it is shown.
      if (this.sheetUrl !== sheet) this.putSheetUrl(sheet);
    });
  }

  // ---- files ---------------------------------------------------------------

  /** Full document including history; the `.orgmap` file format. */
  exportBytes(): Uint8Array {
    return this.doc.export({ mode: "snapshot" });
  }

  /** Merges another copy of the same organisation (e.g. a file someone edited offline). */
  merge(bytes: Uint8Array) {
    const before = this.doc.oplogVersion();
    const order = before.compare(decodeImportBlobMeta(bytes, false).partialEndVersionVector);
    if (order !== undefined && order >= 0) return; // nothing new in it
    const other = new LoroDoc();
    other.import(bytes);
    if (other.getMap(META).get("id") !== this.id) throw new OrgError("otherOrg");
    this.doc.import(bytes);
    const update = this.doc.export({ mode: "update", from: before });
    this.mergeListeners.forEach((l) => l(update));
    this.changed();
  }

  // ---- sync ----------------------------------------------------------------

  /** Compact description of what this copy contains, to send to a peer. */
  versionBytes(): Uint8Array {
    return this.doc.oplogVersion().encode();
  }

  /** Everything this copy has that a peer with `version` is missing. */
  updatesSince(version: Uint8Array): Uint8Array {
    return this.doc.export({ mode: "update", from: VersionVector.decode(version) });
  }

  /** Called with the encoded update of every local change (edits, undo, restore). */
  onLocalUpdate(listener: UpdateListener): () => void {
    return this.doc.subscribeLocalUpdates(listener);
  }

  /** Like `onLocalUpdate`, and also with what `merge` adds: all that peers do not get from others. */
  onOutgoing(listener: UpdateListener): () => void {
    const stop = this.onLocalUpdate(listener);
    this.mergeListeners.add(listener);
    return () => {
      stop();
      this.mergeListeners.delete(listener);
    };
  }

  /** Applies an update received from a peer. */
  applyRemote(update: Uint8Array) {
    this.doc.import(update);
    this.changed();
  }

  // ---- internals -----------------------------------------------------------

  /**
   * Groups several mutations into one change (one log entry, one undo step).
   * Returns the messages of the mutations it contains.
   */
  batch(message: LogMessage, fn: () => void): LogMessage[] {
    this.nested = [];
    this.change(message, fn);
    return this.nested;
  }

  private change(message: LogMessage, fn: () => void) {
    if (this.depth === 1) this.nested.push(message);
    this.depth++;
    try {
      fn();
    } finally {
      this.depth--;
      this.cached = null;
    }
    if (this.depth > 0) return;
    this.pushLabel = message;
    this.doc.commit({ message: encodeMessage(this.author, message) });
    this.changed();
  }

  private changed() {
    this.cached = null;
    this.listeners.forEach((l) => l());
  }

  private node(id: TreeID): OrgNode {
    const n = this.view().nodes.get(id);
    if (!n) throw new Error(`Unknown node ${id}`);
    return n;
  }

  private person(id: string): Person {
    const p = this.view().people.find((x) => x.id === id);
    if (!p) throw new Error(`Unknown person ${id}`);
    return p;
  }

  private partner(id: string): Partner {
    const p = this.view().partners.find((x) => x.id === id);
    if (!p) throw new Error(`Unknown partner ${id}`);
    return p;
  }

  private addNamed(map: typeof PEOPLE | typeof PARTNERS, name: string, message: LogMessage): string {
    const id = newId();
    const all = this.doc.getMap(map);
    // They are listed by this, and an import adds many within a millisecond.
    const last = Math.max(0, ...(Object.values(all.toJSON()) as { createdAt?: number }[]).map((x) => x.createdAt ?? 0));
    this.change(message, () => {
      const added = all.setContainer(id, new LoroMap());
      added.set("name", name);
      added.set("createdAt", Math.max(Date.now(), last + 1));
    });
    return id;
  }

  private putSheetUrl(url: string) {
    if (url) this.doc.getMap(META).set(SHEET, url);
    else this.doc.getMap(META).delete(SHEET);
  }

  private data(id: TreeID): LoroMap {
    const n = this.doc.getTree(STRUCTURE).getNodeByID(id);
    if (!n) throw new Error(`Unknown node ${id}`);
    return n.data;
  }

  private list(id: TreeID): LoroList {
    const data = this.data(id);
    const existing = data.get(ACCOUNTABILITIES);
    if (existing instanceof LoroList) return existing;
    return data.setContainer(ACCOUNTABILITIES, new LoroList());
  }

  private fillers(id: TreeID): LoroMap {
    const data = this.data(id);
    const existing = data.get("fillers");
    if (existing instanceof LoroMap) return existing;
    return data.setContainer("fillers", new LoroMap());
  }

  private personMap(id: string): LoroMap {
    const p = this.doc.getMap(PEOPLE).get(id);
    if (!(p instanceof LoroMap)) throw new Error(`Unknown person ${id}`);
    return p;
  }

  private partnerMap(id: string): LoroMap {
    const p = this.doc.getMap(PARTNERS).get(id);
    if (!(p instanceof LoroMap)) throw new Error(`Unknown partner ${id}`);
    return p;
  }
}

/** A circle or role and all circles around it, from the organisation down. */
export function pathTo(view: OrgView, node: OrgNode): OrgNode[] {
  const path: OrgNode[] = [];
  for (let n: OrgNode | undefined = node; n; n = n.parentId ? view.nodes.get(n.parentId) : undefined) path.unshift(n);
  return path;
}

function initNode(data: LoroMap, type: NodeType, name: string) {
  data.set("type", type);
  data.set("name", name);
  data.set("purpose", "");
}

// One key per person on the role itself rather than a nested map: two people
// setting the first percentages of a role at the same time would each create
// that map, and the merge would keep only one.
const percentKey = (personId: string) => `percent:${personId}`;

// Connections are kept on the role for the same reason; the value is the note.
const partnerKey = (partnerId: string) => `partner:${partnerId}`;

function itemMsg(key: string, n: OrgNode, text?: string): LogMessage {
  const values = { field: msg("field.accountabilities"), name: n.name };
  return msg(key, text === undefined ? values : { ...values, text });
}

function parseLabel(value: unknown): LogMessage {
  try {
    if (typeof value === "string") return JSON.parse(value) as LogMessage;
  } catch {
    // fall through
  }
  return msg("unnamed");
}

function countDescendants(n: OrgNode): number {
  return n.children.reduce((sum, c) => sum + 1 + countDescendants(c), 0);
}

interface TreeJSON {
  id: TreeID;
  parent: TreeID | null;
  meta: Record<string, unknown>;
  children: TreeJSON[];
}

function buildView(doc: LoroDoc): OrgView {
  const meta = doc.getMap(META);
  const nodes = new Map<TreeID, OrgNode>();

  const partnersJson = doc.getMap(PARTNERS).toJSON() as Record<string, { name: string; createdAt: number; about?: string; contact?: string }>;
  const partners: Partner[] = Object.entries(partnersJson)
    .sort(([, a], [, b]) => (a.createdAt ?? 0) - (b.createdAt ?? 0))
    .map(([id, p]) => ({ id, name: p.name, about: p.about ?? "", contact: p.contact ?? "" }));

  // Nodes from earlier versions may also hold `kind` (core roles), `dom`
  // (areas of authority) and `pol` (agreements); these are left alone and not shown.
  const toNode = (t: TreeJSON, parentId: TreeID | null): OrgNode => {
    const m = t.meta;
    const fillers = (m.fillers ?? {}) as Record<string, string>;
    // Roles are leaves. If one person turned a circle into a role while another
    // added something to it, the merged node has children and stays a circle.
    const type: NodeType = t.children.length ? "circle" : ((m.type as NodeType) ?? "role");
    const node: OrgNode = {
      id: t.id,
      parentId,
      type,
      name: (m.name as string) ?? "",
      purpose: (m.purpose as string) ?? "",
      notes: (m.notes as string) ?? "",
      accountabilities: (m[ACCOUNTABILITIES] as string[]) ?? [],
      fillers: Object.entries(fillers).map(([personId, focus]) => {
        const percent = toPercent(m[percentKey(personId)]);
        return { personId, focus, ...(percent === undefined ? {} : { percent }) };
      }),
      // From the list of partners, so one that somebody else removed is left out.
      partners: (type === "role" ? partners : []).flatMap(({ id }) => {
        const note = m[partnerKey(id)];
        return typeof note === "string" ? [{ partnerId: id, note }] : [];
      }),
      children: [],
    };
    nodes.set(node.id, node);
    node.children = t.children.map((c) => toNode(c, node.id));
    return node;
  };

  const roots = doc.getTree(STRUCTURE).toJSON() as TreeJSON[];
  const root = roots.length ? toNode(roots[0], null) : null;

  const peopleJson = doc.getMap(PEOPLE).toJSON() as Record<string, { name: string; createdAt: number; workload?: unknown }>;
  const people = Object.entries(peopleJson)
    .sort(([, a], [, b]) => (a.createdAt ?? 0) - (b.createdAt ?? 0))
    .map(([id, p]) => ({ id, name: p.name, workload: toPercent(p.workload) ?? FULL_TIME }));

  return {
    id: meta.get("id") as string,
    createdAt: (meta.get("createdAt") as number) ?? 0,
    root,
    nodes,
    people,
    partners,
  };
}
