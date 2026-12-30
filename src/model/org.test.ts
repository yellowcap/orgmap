import { describe, expect, it } from "vitest";
import { OrgDoc } from "./org";
import { toCSV } from "./csv";
import { fromJSON, toJSON } from "./export";
import { setLang } from "../i18n";
import { formatLog } from "../i18n/model";

setLang("en", false);

function sample() {
  const org = OrgDoc.create({ name: "Acme", author: "Ada" });
  const root = org.view().root!.id;
  const ops = org.addNode(root, "circle", "Operations");
  const finance = org.addNode(root, "role", "Finance");
  return { org, root, ops, finance };
}

describe("OrgDoc structure", () => {
  it("creates an organisation with a root circle", () => {
    const { org } = sample();
    const v = org.view();
    expect(v.root?.name).toBe("Acme");
    expect(v.root?.type).toBe("circle");
    expect(v.root?.children.map((c) => c.name)).toEqual(["Finance", "Operations"]);
  });

  it("moves a role into another circle and rejects cycles", () => {
    const { org, root, ops, finance } = sample();
    org.move(finance, ops);
    expect(org.view().nodes.get(finance)?.parentId).toBe(ops);
    const sub = org.addNode(ops, "circle", "Sub");
    expect(() => org.move(ops, sub)).toThrow();
    expect(() => org.remove(root)).toThrow();
  });

  it("keeps roles as leaves", () => {
    const { org, root, ops, finance } = sample();
    const n = org.history().length;
    expect(() => org.addNode(finance, "role", "Bookkeeping")).toThrow("roleIsLeaf");
    expect(() => org.addNode(finance, "circle", "Accounts")).toThrow("roleIsLeaf");
    expect(() => org.move(ops, finance)).toThrow("roleIsLeaf");
    expect(org.view().nodes.get(finance)?.type).toBe("role");
    expect(org.view().nodes.get(ops)?.parentId).toBe(root);
    expect(org.history().length).toBe(n);
  });

  it("shows a role that gained children in a merge as a circle", () => {
    const { org, ops } = sample();
    const copy = OrgDoc.fromBytes(org.exportBytes(), "Bob");
    org.setType(ops, "role");
    copy.addNode(ops, "role", "Shipping");
    org.merge(copy.exportBytes());
    const merged = org.view().nodes.get(ops)!;
    expect(merged.type).toBe("circle");
    expect(merged.children.map((c) => c.name)).toEqual(["Shipping"]);
  });

  it("edits list fields", () => {
    const { org, finance } = sample();
    org.addListItem(finance, "Paying invoices");
    org.addListItem(finance, "Budgeting");
    org.updateListItem(finance, 0, "Paying bills");
    org.moveListItem(finance, 1, 0);
    expect(org.view().nodes.get(finance)?.accountabilities).toEqual(["Budgeting", "Paying bills"]);
    org.removeListItem(finance, 0);
    expect(org.view().nodes.get(finance)?.accountabilities).toEqual(["Paying bills"]);
  });

  it("keeps notes as Markdown, in the log and through undo", () => {
    const { org, finance } = sample();
    expect(org.view().nodes.get(finance)?.notes).toBe("");
    org.setNotes(finance, "Ask **Bob**");
    expect(org.view().nodes.get(finance)?.notes).toBe("Ask **Bob**");
    expect(formatLog(org.history()[0].message)).toBe("Edited notes of “Finance”");
    org.undo();
    expect(org.view().nodes.get(finance)?.notes).toBe("");
  });

  it("assigns people and cleans up when a person is removed", () => {
    const { org, finance } = sample();
    const bob = org.addPerson("Bob");
    org.assign(finance, bob, "20%");
    expect(org.view().nodes.get(finance)?.fillers).toEqual([{ personId: bob, focus: "20%" }]);
    org.removePerson(bob);
    expect(org.view().nodes.get(finance)?.fillers).toEqual([]);
    expect(org.view().people).toEqual([]);
  });
});

describe("OrgDoc history", () => {
  it("records one attributed entry per change, newest first", () => {
    const { org, finance } = sample();
    org.rename(finance, "Money");
    const h = org.history();
    expect(formatLog(h[0].message)).toBe("Renamed “Finance” to “Money”");
    expect(h[0].author).toBe("Ada");
    expect(h.map((e) => formatLog(e.message)).at(-1)).toBe("Created organisation “Acme”");
  });

  it("undoes and redoes with labelled log entries", () => {
    const { org, finance } = sample();
    org.rename(finance, "Money");
    expect(formatLog(org.undoLabel)).toBe("Renamed “Finance” to “Money”");
    org.undo();
    expect(org.view().nodes.get(finance)?.name).toBe("Finance");
    expect(formatLog(org.history()[0].message)).toBe("Undid: Renamed “Finance” to “Money”");
    org.redo();
    expect(org.view().nodes.get(finance)?.name).toBe("Money");
    expect(formatLog(org.history()[0].message)).toBe("Redid: Renamed “Finance” to “Money”");
  });

  it("undoes a removal including nested roles and assignments", () => {
    const { org, ops } = sample();
    const shipping = org.addNode(ops, "role", "Shipping");
    const bob = org.addPerson("Bob");
    org.assign(shipping, bob);
    org.remove(ops);
    org.undo();
    const back = org.view().root!.children.find((c) => c.name === "Operations");
    expect(back?.children[0].fillers).toEqual([{ personId: bob, focus: "" }]);
  });

  it("does not offer to undo the creation of the organisation", () => {
    const org = OrgDoc.create({ name: "Acme", author: "Ada" });
    expect(org.canUndo).toBe(false);
  });

  it("previews and restores an earlier version without losing history", () => {
    const { org, ops, finance } = sample();
    org.addNode(ops, "role", "Shipping");
    const before = org.history()[0];
    org.remove(ops);
    org.rename(finance, "Money");
    expect(org.viewAt(before).nodes.has(ops)).toBe(true);
    org.restore(before);
    const v = org.view();
    expect(v.nodes.get(finance)?.name).toBe("Finance");
    // Deleted nodes come back with their content under a new id (Loro tree semantics).
    const restored = v.root!.children.find((c) => c.name === "Operations");
    expect(restored?.children.map((c) => c.name)).toEqual(["Shipping"]);
    expect(formatLog(org.history()[0].message)).toMatch(/^Restored version from/);
    expect(org.history().length).toBeGreaterThan(5);
  });

  it("batches several mutations into one entry", () => {
    const { org, root } = sample();
    const n = org.history().length;
    org.batch({ key: "changeType", values: { name: "Marketing" } }, () => {
      const m = org.addNode(root, "circle", "Marketing");
      org.addNode(m, "role", "Social media");
    });
    expect(org.history().length).toBe(n + 1);
    org.undo();
    expect([...org.view().nodes.values()].some((x) => x.name === "Marketing")).toBe(false);
  });
});

describe("files", () => {
  it("round-trips through .orgmap bytes with history", () => {
    const { org, finance } = sample();
    org.rename(finance, "Money");
    const copy = OrgDoc.fromBytes(org.exportBytes(), "Bob");
    expect(copy.id).toBe(org.id);
    expect(copy.view().nodes.get(finance)?.name).toBe("Money");
    expect(copy.history()[0].author).toBe("Ada");
  });

  it("merges two copies edited separately", () => {
    const { org, finance, ops } = sample();
    const copy = OrgDoc.fromBytes(org.exportBytes(), "Bob");
    org.rename(finance, "Money");
    copy.addListItem(ops, "Running the warehouse");
    org.merge(copy.exportBytes());
    const v = org.view();
    expect(v.nodes.get(finance)?.name).toBe("Money");
    expect(v.nodes.get(ops)?.accountabilities).toEqual(["Running the warehouse"]);
    expect(org.history().some((e) => e.author === "Bob")).toBe(true);
  });

  it("refuses to merge a different organisation", () => {
    const a = OrgDoc.create({ name: "A", author: "x" });
    const b = OrgDoc.create({ name: "B", author: "x" });
    expect(() => a.merge(b.exportBytes())).toThrow();
  });

  it("round-trips the readable JSON export", () => {
    const { org, ops, finance } = sample();
    const bob = org.addPerson("Bob");
    org.assign(finance, bob, "Mondays");
    org.addNode(ops, "role", "Shipping");
    org.addListItem(finance, "Paying invoices");
    org.setNotes(finance, "## Bank\n\n- **IBAN** in the safe");
    const json = toJSON(org.view());
    const copy = fromJSON(JSON.parse(JSON.stringify(json)), "Cy");
    const again = toJSON(copy.view());
    expect({ ...again, exportedAt: "", organisation: { ...again.organisation, id: "" } }).toEqual({
      ...json,
      exportedAt: "",
      organisation: { ...json.organisation, id: "" },
    });
    expect(copy.id).not.toBe(org.id);
  });

  it("exports CSV with escaped multi-line cells", () => {
    const { org, finance } = sample();
    org.addListItem(finance, "Pay, on time");
    org.addListItem(finance, "Budget");
    const csv = toCSV(org.view(), org.versionTag(), ",");
    expect(csv.split("\r\n")[0]).toBe("Name,Part of,Type,Purpose,Responsibilities,People,Notes,Partners,ID (do not change)");
    expect(csv).toContain(`Finance,Acme,Role,,"Pay, on time\nBudget",,,,${finance}`);
  });
});

describe("partners", () => {
  function connected() {
    const s = sample();
    const bank = s.org.addPartner("Bank");
    s.org.setPartnerField(bank, "about", "Lends money");
    s.org.connectPartner(s.finance, bank, "Loan");
    return { ...s, bank };
  }
  const partnersOf = (org: OrgDoc, name: string) => [...org.view().nodes.values()].find((n) => n.name === name)!.partners;

  it("connects partners to roles, not to circles, and never twice", () => {
    const { org, ops, finance, bank } = connected();
    const n = org.history().length;
    org.connectPartner(finance, bank, "again");
    org.connectPartner(ops, bank);
    expect(org.history().length).toBe(n);
    expect(org.view().nodes.get(finance)!.partners).toEqual([{ partnerId: bank, note: "Loan" }]);
    expect(org.view().nodes.get(ops)!.partners).toEqual([]);
    org.setConnectionNote(finance, bank, "");
    expect(org.view().nodes.get(finance)!.partners).toEqual([{ partnerId: bank, note: "" }]);
    org.disconnectPartner(finance, bank);
    expect(org.view().nodes.get(finance)!.partners).toEqual([]);
  });

  it("removes a partner with its connections, and undo brings both back", () => {
    const { org, bank } = connected();
    org.removePartner(bank);
    expect(org.view().partners).toEqual([]);
    expect(partnersOf(org, "Finance")).toEqual([]);
    org.undo();
    expect(org.view().partners).toEqual([{ id: bank, name: "Bank", about: "Lends money", contact: "" }]);
    expect(partnersOf(org, "Finance")).toEqual([{ partnerId: bank, note: "Loan" }]);
  });

  it("keeps connections when a removed role comes back", () => {
    const { org, finance, bank } = connected();
    org.remove(finance);
    org.undo();
    expect(partnersOf(org, "Finance")).toEqual([{ partnerId: bank, note: "Loan" }]);
  });

  it("merges connections made at the same time, and drops those to a partner removed meanwhile", () => {
    const { org, finance, bank } = connected();
    const city = org.addPartner("City");
    const copy = OrgDoc.fromBytes(org.exportBytes(), "Bob");
    const auditor = copy.addPartner("Auditor");
    copy.connectPartner(finance, auditor);
    copy.connectPartner(finance, city);
    org.removePartner(city);
    org.setConnectionNote(finance, bank, "Mortgage");
    org.merge(copy.exportBytes());
    expect(partnersOf(org, "Finance")).toEqual([
      { partnerId: bank, note: "Mortgage" },
      { partnerId: auditor, note: "" },
    ]);
  });

  it("survives a JSON round trip and shows in CSV", () => {
    const { org, bank } = connected();
    org.setPartnerField(bank, "contact", "Sara");
    org.addPartner("City");
    const json = toJSON(org.view());
    const again = toJSON(fromJSON(JSON.parse(JSON.stringify(json)), "Bob").view());
    expect(again.partners).toEqual([{ name: "Bank", about: "Lends money", contact: "Sara" }, { name: "City" }]);
    expect(again.structure).toEqual(json.structure);
    expect(json.structure!.roles![0].partners).toEqual([{ name: "Bank", note: "Loan" }]);
    expect(toCSV(org.view(), org.versionTag())).toContain("Bank (Loan)");
  });
});

describe("people", () => {
  it("stay in the order they were added, also when an import adds many at once", () => {
    const org = OrgDoc.create({ name: "Acme", author: "Ada" });
    const names = Array.from({ length: 30 }, (_, i) => `Person ${i}`);
    org.batch({ key: "imported" }, () => names.forEach((name) => org.addPerson(name)));
    expect(org.view().people.map((p) => p.name)).toEqual(names);
  });
});

describe("files", () => {
  it("says so when a file is not an orgmap file", () => {
    expect(() => OrgDoc.fromBytes(new Uint8Array([1, 2, 3]), "Ada")).toThrow("notOrgmap");
  });

  it("does nothing when merging a copy with nothing new, and refuses another organisation", () => {
    const { org } = sample();
    const copy = org.exportBytes();
    org.addPerson("Bea");
    let changes = 0;
    org.subscribe(() => changes++);
    org.merge(copy);
    expect(changes).toBe(0);
    expect(() => org.merge(sample().org.exportBytes())).toThrow("otherOrg");
  });
});
