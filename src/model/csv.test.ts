import { afterAll, describe, expect, it } from "vitest";
import { applyCSV, decodeText, fromCSV, previewCSV, readCSV, toCSV } from "./csv";
import { OrgDoc, type OrgNode } from "./org";
import { setLang } from "../i18n";
import { formatLog } from "../i18n/model";

setLang("en", false);
afterAll(() => setLang("en", false));

function sample() {
  const org = OrgDoc.create({ name: "Acme", author: "Ada" });
  const root = org.view().root!.id;
  const finance = org.addNode(root, "role", "Finance");
  const ops = org.addNode(root, "circle", "Operations");
  const support = org.addNode(ops, "role", "Support");
  const sales = org.addNode(root, "circle", "Sales");
  const salesSupport = org.addNode(sales, "role", "Support");
  const bea = org.addPerson("Bea");
  const cy = org.addPerson("Cy");
  org.addListItem(finance, "accountabilities", "Paying invoices");
  org.addListItem(finance, "accountabilities", "Budget; yearly");
  org.setNotes(finance, '- **IBAN** in the "safe"\n- Keys, spare');
  org.assign(finance, bea, "Mondays (am)");
  org.setPercent(finance, bea, 40);
  org.assign(finance, cy);
  return { org, root, finance, ops, support, sales, salesSupport, bea, cy };
}

type Cells = string[][];
const [NAME, PARENT, TYPE, PURPOSE, ACC, PEOPLE, NOTES, PARTNERS, ID] = [0, 1, 2, 3, 4, 5, 6, 7, 8];

/** Exports, lets `edit` change the cells, and returns the file as read back. */
function edited(org: OrgDoc, edit: (rows: Cells, row: (name: string) => string[]) => Cells | void) {
  const quote = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const rows = parse(toCSV(org.view(), org.versionTag(), ","));
  const next = edit(rows, (name) => rows.find((r) => r[NAME] === name)!) ?? rows;
  return readCSV("edited.csv", next.map((r) => r.map(quote).join(",")).join("\r\n"));
}

/** A second, simple CSV reader, so the tests do not depend on the one they test. */
function parse(text: string): Cells {
  const cells = [...text.matchAll(/(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r\n)/g)];
  const rows: Cells = [[]];
  for (const m of cells) {
    rows.at(-1)!.push(m[1] !== undefined ? m[1].replace(/""/g, '"') : m[2]);
    if (m[3] !== ",") rows.push([]);
  }
  return rows.slice(0, -1);
}

const texts = (changes: Parameters<typeof formatLog>[0][]) => changes.map(formatLog);
const tree = (n: OrgNode): unknown => (n.children.length ? { [n.name]: n.children.map(tree) } : n.name);

describe("CSV round trip", () => {
  it("changes nothing when the file was not edited, in any language and separator", () => {
    const { org } = sample();
    for (const lang of ["en", "de", "fr", "it"] as const) {
      setLang(lang, false);
      for (const separator of [",", ";", "\t"]) {
        const text = toCSV(org.view(), org.versionTag(), separator);
        setLang("en", false);
        expect(previewCSV(org, readCSV("a.csv", "﻿" + text), true)).toEqual({ changes: [], warnings: [], missing: [] });
        setLang(lang, false);
      }
    }
    setLang("en", false);
  });

  it("names the parent by its path only where the name is not unique", () => {
    const { org, support, salesSupport } = sample();
    org.setType(support, "circle");
    org.setType(salesSupport, "circle");
    org.addNode(support, "role", "Desk");
    const rows = parse(toCSV(org.view(), org.versionTag(), ","));
    expect(rows.find((r) => r[NAME] === "Desk")![PARENT]).toBe("Operations / Support");
    expect(rows.find((r) => r[NAME] === "Finance")![PARENT]).toBe("Acme");
  });

  it("marks cells that a spreadsheet would take for a formula", () => {
    const { org } = sample();
    expect(toCSV(org.view(), org.versionTag(), ",")).toContain(`"'- **IBAN** in the ""safe""`);
  });

  it("reads files saved by Excel: Windows encoding, Unicode text, separator line", () => {
    const { org, finance } = sample();
    org.rename(finance, "Büro");
    const text = toCSV(org.view(), org.versionTag(), ";");
    const latin = Uint8Array.from(text, (c) => c.charCodeAt(0));
    expect(decodeText(latin)).toBe(text);
    const utf16 = new Uint8Array(new Uint16Array([0xfeff, ...Array.from(text, (c) => c.charCodeAt(0))]).buffer);
    expect(previewCSV(org, readCSV("a.csv", decodeText(utf16)), true).changes).toEqual([]);
    expect(previewCSV(org, readCSV("a.csv", "sep=;\r\n" + text), true).changes).toEqual([]);
  });

  it("refuses other files", () => {
    const { org } = sample();
    expect(() => readCSV("a.csv", "Date,Amount\r\n1,2\r\n")).toThrow("notOrgmapCsv");
    expect(() => readCSV("a.csv", "")).toThrow("notOrgmapCsv");
    expect(() => applyCSV(OrgDoc.create({ name: "B", author: "x" }), edited(org, () => {}), true)).toThrow("otherOrg");
  });
});

describe("Editing the CSV", () => {
  it("applies all edits as one change that can be undone", () => {
    const { org, finance, ops, support } = sample();
    const entries = org.history().length;
    const before = tree(org.view().root!);
    const file = edited(org, (rows, row) => {
      row("Finance")[NAME] = "Money";
      const money = rows.find((r) => r[NAME] === "Money")!;
      money[PURPOSE] = "Healthy books";
      money[PARENT] = "Operations";
      money[ACC] = "Budget; yearly\n- Annual accounts\nPaying invoices";
      row("Operations")[NAME] = "Ops";
      rows.push(["Marketing", "", "Circle"], ["Events", "Marketing", "", "", "", "Dee 20%"]);
    });
    const { changes, warnings } = applyCSV(org, file, true);
    expect(warnings).toEqual([]);
    expect(changes.length).toBeGreaterThan(5);
    const v = org.view();
    expect(tree(v.root!)).toEqual({ Acme: [{ Ops: ["Support", "Money"] }, { Sales: ["Support"] }, { Marketing: ["Events"] }] });
    expect(v.nodes.get(finance)).toMatchObject({ name: "Money", parentId: ops, purpose: "Healthy books" });
    expect(v.nodes.get(finance)!.accountabilities).toEqual(["Budget; yearly", "Annual accounts", "Paying invoices"]);
    expect(v.nodes.has(support)).toBe(true);
    expect(org.history().length).toBe(entries + 1);
    expect(formatLog(org.history()[0].message)).toBe("Applied changes from edited.csv");
    // Applying the same file again adds nothing.
    expect(texts(previewCSV(org, file, true).changes)).toEqual([]);
    org.undo();
    expect(tree(org.view().root!)).toEqual(before);
  });

  it("keeps changes made in the map since the export", () => {
    const { org, root, finance, sales, bea, cy } = sample();
    const file = edited(org, (_, row) => {
      row("Finance")[ACC] += "\nTaxes";
      row("Finance")[PEOPLE] = "Bea (50%, Mondays (am))\nCy";
    });
    org.setPurpose(sales, "Sell");
    org.addNode(root, "role", "Legal");
    org.unassign(finance, cy);
    org.removeListItem(finance, "accountabilities", 0);
    org.addListItem(finance, "accountabilities", "Payroll");
    applyCSV(org, file, true);
    const v = org.view();
    expect(v.nodes.get(sales)!.purpose).toBe("Sell");
    expect(v.root!.children.map((c) => c.name)).toContain("Legal");
    expect(v.nodes.get(finance)!.accountabilities).toEqual(["Budget; yearly", "Payroll", "Taxes"]);
    expect(v.nodes.get(finance)!.fillers).toEqual([{ personId: bea, focus: "Mondays (am)", percent: 50 }]);
  });

  it("removes what was deleted from the file, unless something in it stays", () => {
    const { org } = sample();
    const drop = (...names: string[]) => edited(org, (rows) => rows.filter((r) => !names.includes(r[NAME])));
    const both = previewCSV(org, drop("Support", "Sales"), true);
    expect(both.missing.sort()).toEqual(["Sales", "Support", "Support"]);
    expect(texts(both.changes).sort()).toEqual(["Removed “Sales” and 1 nested item", "Removed “Support”"]);
    expect(previewCSV(org, drop("Support", "Sales"), false).changes).toEqual([]);
    const outer = previewCSV(org, drop("Operations"), true);
    expect(outer.changes).toEqual([]);
    expect(outer.warnings).toMatchObject([{ key: "kept", text: "Operations" }]);
  });

  it("does not remove a circle that got something new since the export", () => {
    const { org, sales } = sample();
    const file = edited(org, (rows) => rows.filter((r) => r[NAME] !== "Sales" && r[PARENT] !== "Sales"));
    org.addNode(sales, "role", "Fairs");
    applyCSV(org, file, true);
    expect(org.view().nodes.get(sales)!.children.map((c) => c.name)).toEqual(["Fairs"]);
  });

  it("recognises circles that a removal and undo gave new ids", () => {
    const { org, ops } = sample();
    const file = edited(org, (_, row) => void (row("Operations")[PURPOSE] = "Keep it running"));
    org.remove(ops);
    expect(previewCSV(org, file, true)).toMatchObject({ changes: [], warnings: [{ key: "gone", text: "Operations" }] });
    org.undo();
    expect(org.view().nodes.has(ops)).toBe(false);
    expect(texts(previewCSV(org, file, true).changes)).toEqual(["Edited purpose of “Operations”"]);
  });

  it("treats a copied row as a new one", () => {
    const { org, finance } = sample();
    const file = edited(org, (rows, row) => {
      const copy = [...row("Finance")];
      copy[NAME] = "Payroll";
      rows.splice(1, 0, copy);
    });
    expect(texts(previewCSV(org, file, true).changes)[0]).toBe("Added role “Payroll” to “Acme”");
    applyCSV(org, file, true);
    expect(org.view().nodes.get(finance)!.name).toBe("Finance");
  });

  it("adds a row with an unknown parent only once", () => {
    const { org } = sample();
    const file = edited(org, (rows) => void rows.push(["Lost", "Nowhere"]));
    applyCSV(org, file, true);
    expect(previewCSV(org, file, true).changes).toEqual([]);
  });

  it("swaps circles around and refuses loops", () => {
    const { org, ops, sales } = sample();
    applyCSV(org, edited(org, (_, row) => void (row("Operations")[PARENT] = "Sales")), true);
    expect(org.view().nodes.get(ops)!.parentId).toBe(sales);
    applyCSV(
      org,
      edited(org, (_, row) => {
        row("Operations")[PARENT] = "Acme";
        row("Sales")[PARENT] = "Operations";
      }),
      true,
    );
    expect(org.view().nodes.get(sales)!.parentId).toBe(ops);
    const loop = previewCSV(org, edited(org, (_, row) => void (row("Operations")[PARENT] = "Sales")), true);
    expect(loop.changes).toEqual([]);
    expect(loop.warnings).toMatchObject([{ key: "loop" }]);
  });

  it("changes types where possible", () => {
    const { org, finance, ops, support } = sample();
    const file = edited(org, (_, row) => {
      row("Operations")[TYPE] = "Rolle";
      row("Support")[PARENT] = "Finance";
      row("Sales")[TYPE] = "role";
    });
    const { warnings } = applyCSV(org, file, true);
    expect(org.view().nodes.get(ops)!.type).toBe("role");
    expect(org.view().nodes.get(finance)!.type).toBe("circle");
    expect(org.view().nodes.get(support)!.parentId).toBe(finance);
    expect(warnings).toMatchObject([{ key: "typeInUse", text: "Sales" }]);
  });

  it("points out cells it cannot use, with the row number", () => {
    const { org } = sample();
    const file = edited(org, (rows, row) => {
      rows[0].push("Budget");
      row("Finance")[PARENT] = "Opps";
      row("Finance")[NOTES] = "#NAME?";
      row("Finance")[PEOPLE] = "Bea (140%, Mondays (am))\nCy";
      row("Operations")[TYPE] = "Team";
      row("Sales")[NAME] = "";
      rows.push(["Desk", "Support"]);
    });
    const { changes, warnings } = previewCSV(org, file, true);
    expect(warnings.map((w) => [w.line, w.key])).toEqual([
      [undefined, "column"],
      [3, "error"],
      [3, "parent"],
      [3, "percent"],
      [4, "type"],
      [6, "noName"],
      [8, "parentTwice"],
    ]);
    expect(texts(changes)).toEqual(["Added role “Desk” to “Acme”"]);
  });

  it("understands people the way they are typed", () => {
    const { org, finance } = sample();
    org.addPerson("Meier, Eva");
    const people = (cell: string) => {
      const copy = OrgDoc.fromBytes(org.exportBytes(), "x");
      applyCSV(copy, edited(copy, (_, row) => void (row("Finance")[PEOPLE] = cell)), true);
      const v = copy.view();
      return v.nodes
        .get(finance)!
        .fillers.map((f) => [v.people.find((p) => p.id === f.personId)!.name, f.percent, f.focus])
        .sort();
    };
    expect(people("bea, Cy")).toEqual([["Bea", undefined, ""], ["Cy", undefined, ""]]);
    expect(people("Bea 12,5%; Cy, 20 %")).toEqual([["Bea", 12.5, ""], ["Cy", 20, ""]]);
    expect(people("Bea (12,5%, Tuesdays)\nMeier, Eva (30)")).toEqual([["Bea", 12.5, "Tuesdays"], ["Meier, Eva", 30, ""]]);
    expect(people("Dee (3 days, remote)")).toEqual([["Dee", undefined, "3 days, remote"]]);
    expect(people("")).toEqual([]);
  });

  it("connects, edits and disconnects partners", () => {
    const { org, finance, support, sales, salesSupport } = sample();
    const bank = org.addPartner("Bank (Zürich)");
    const city = org.addPartner("City");
    org.connectPartner(finance, bank, "Loan; yearly review");
    org.connectPartner(finance, city);
    org.connectPartner(support, city, "Permits");
    expect(previewCSV(org, edited(org, () => {}), true)).toEqual({ changes: [], warnings: [], missing: [] });
    const file = edited(org, (rows, row) => {
      row("Finance")[PARTNERS] = "bank (zürich) (Mortgage)\nMeier, Frei & Co (Audit)";
      row("Support")[PARTNERS] = "";
      row("Operations")[PARTNERS] = "City";
      rows.push(["Events", "", "Role", "", "", "", "", "City; Meier, Frei & Co"]);
      // A circle that becomes a role gets its partners too.
      rows.splice(rows.findIndex((r) => r[ID] === salesSupport), 1);
      Object.assign(row("Sales"), { [TYPE]: "Role", [PARTNERS]: "City" });
    });
    org.disconnectPartner(finance, city);
    const later = org.addPartner("Press");
    org.connectPartner(finance, later); // since the export: stays
    const { warnings } = applyCSV(org, file, true);
    const v = org.view();
    const of = (id: string) => v.nodes.get(id as typeof finance)!.partners.map((c) => [v.partners.find((p) => p.id === c.partnerId)!.name, c.note]);
    expect(of(finance)).toEqual([["Bank (Zürich)", "Mortgage"], ["Press", ""], ["Meier, Frei & Co", "Audit"]]);
    expect(of(support)).toEqual([]);
    expect(of(sales)).toEqual([["City", ""]]);
    expect(of([...v.nodes.values()].find((n) => n.name === "Events")!.id)).toEqual([["City", ""], ["Meier, Frei & Co", ""]]);
    expect(v.partners).toHaveLength(4);
    expect(warnings).toMatchObject([{ key: "partners", text: "Operations" }]);
  });

  it("works without the ID column, by name and place", () => {
    const { org, finance } = sample();
    const file = edited(org, (rows, row) => {
      row("Finance")[PURPOSE] = "Healthy books";
      rows.push(["Legal", "Acme", "Role", "", "", "", "", "", ""]);
      return rows.map((r) => r.slice(0, ID));
    });
    expect(file.orgId).toBe("");
    expect(texts(previewCSV(org, file, false).changes).sort()).toEqual(["Added role “Legal” to “Acme”", "Edited purpose of “Finance”"]);
    applyCSV(org, file, false);
    expect(org.view().nodes.get(finance)!.purpose).toBe("Healthy books");
  });

  it("leaves alone what a missing column would hold", () => {
    const { org } = sample();
    const file = edited(org, (rows) => rows.map((r) => [r[NAME], r[ID]]));
    expect(previewCSV(org, file, true)).toEqual({ changes: [], warnings: [], missing: [] });
  });
});

describe("A new organisation from CSV", () => {
  it("copies an export", () => {
    const { org } = sample();
    const { org: copy, warnings } = fromCSV(edited(org, () => {}), "Cy");
    expect(warnings).toEqual([]);
    expect(copy.id).not.toBe(org.id);
    expect(tree(copy.view().root!)).toEqual(tree(org.view().root!));
    expect(copy.view().root!.children[0]).toMatchObject({ accountabilities: ["Paying invoices", "Budget; yearly"] });
  });

  it("reads a list written by hand", () => {
    const { org } = fromCSV(readCSV("Team Alpha.csv", "Name;Teil von;Personen\nDesign;;\nUX;Design;Bea, Cy\nShop;;Dee\n"), "Cy");
    expect(tree(org.view().root!)).toEqual({ "Team Alpha": ["Shop", { Design: ["UX"] }] });
    expect(org.view().people.map((p) => p.name).sort()).toEqual(["Bea", "Cy", "Dee"]);
  });
});
