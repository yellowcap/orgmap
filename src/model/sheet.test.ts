import { afterAll, describe, expect, it } from "vitest";
import { applySheet, changesSinceSheet, previewSheet, readCSV, toCSV } from "./csv";
import { OrgDoc } from "./org";
import { fetchSheet, parseSheetLink } from "./sheet";
import { setLang } from "../i18n";
import { formatLog } from "../i18n/model";

setLang("en", false);
afterAll(() => setLang("en", false));

const URL_A = "https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=7";

function sample() {
  const org = OrgDoc.create({ name: "Acme", author: "Ada" });
  const root = org.view().root!.id;
  const finance = org.addNode(root, "role", "Finance");
  const ops = org.addNode(root, "circle", "Operations");
  const support = org.addNode(ops, "role", "Support");
  const bea = org.addPerson("Bea");
  const bank = org.addPartner("Bank");
  org.assign(finance, bea, "Mondays");
  org.setPercent(finance, bea, 40);
  org.setWorkload(bea, 60);
  org.connectPartner(finance, bank, "Loan");
  org.setPartnerField(bank, "contact", "Dee");
  org.addListItem(finance, "accountabilities", "Paying invoices");
  org.setNotes(finance, "- Keys");
  org.setSheetUrl(URL_A);
  return { org, root, finance, ops, support, bea, bank };
}

/** What Google serves after the CSV was imported: apostrophes that mark text are gone. */
const upload = (org: OrgDoc) => toCSV(org.view(), org.versionTag(), ",").replace(/(^|[,"\n])'(?=[=+\-@])/g, "$1");
const load = (org: OrgDoc, text: string) => applySheet(org, readCSV("Google Sheet", text), true);
const pending = (org: OrgDoc, text: string) => {
  const r = previewSheet(org, readCSV("Google Sheet", text), true);
  return { ...r, changes: r.changes.map(formatLog) };
};
const NOTHING = { changes: [], warnings: [], missing: [] };
/** Rows without the version, in a fixed order. */
const rows = (org: OrgDoc) => toCSV(org.view(), "", ",").split("\r\n").sort();

describe("Loading a linked sheet", () => {
  it("changes nothing right after the map was imported into the sheet", () => {
    const { org } = sample();
    expect(pending(org, upload(org))).toEqual(NOTHING);
  });

  it("follows the sheet over repeated refreshes, also for rows without an ID", () => {
    const { org, finance } = sample();
    const first = upload(org);
    load(org, first.replace("Paying invoices", "Payroll") + "Marketing,Acme,Role,Be seen,,Cy,,,\r\n");
    const find = (name: string) => [...org.view().nodes.values()].filter((n) => n.name === name);
    expect(find("Marketing")).toHaveLength(1);
    expect(org.view().nodes.get(finance)!.accountabilities).toEqual(["Payroll"]);
    // Put back in the sheet, and the new row renamed.
    load(org, first + "Press,Acme,Role,Be seen,,Cy,,,\r\n");
    expect(find("Marketing")).toHaveLength(0);
    expect(find("Press")).toHaveLength(1);
    expect(org.view().nodes.get(finance)!.accountabilities).toEqual(["Paying invoices"]);
    // Removed from the sheet.
    load(org, first);
    expect(find("Press")).toHaveLength(0);
    expect(pending(org, first)).toEqual(NOTHING);
  });

  it("overwrites every kind of local change, in one step that can be undone", () => {
    const { org, root, finance, ops, support, bea, bank } = sample();
    const text = upload(org);
    const before = rows(org);
    org.rename(ops, "Ops");
    org.move(finance, ops);
    org.setPurpose(root, "New");
    org.setNotes(finance, "");
    org.updateListItem(finance, "accountabilities", 0, "Other");
    org.setPercent(finance, bea, 90);
    org.setConnectionNote(finance, bank, "Mortgage");
    org.remove(support);
    org.addNode(ops, "circle", "Local");
    const local = rows(org);
    load(org, text);
    expect(rows(org).map((r) => r.replace(/,[^,]*$/, ""))).toEqual(before.map((r) => r.replace(/,[^,]*$/, "")));
    expect(pending(org, text)).toEqual(NOTHING);
    org.undo();
    expect(rows(org).map((r) => r.replace(/,[^,]*$/, ""))).toEqual(local.map((r) => r.replace(/,[^,]*$/, "")));
  });

  it("keeps what the sheet does not hold, also for people and partners renamed in the map", () => {
    const { org, bea, bank } = sample();
    const text = upload(org);
    const idle = org.addPerson("Idle");
    org.setWorkload(idle, 50);
    org.renamePerson(bea, "Beatrix");
    org.renamePartner(bank, "City Bank");
    load(org, text);
    const v = org.view();
    expect(v.people.map(({ id, name, workload }) => [id, name, workload])).toEqual([[bea, "Bea", 60], [idle, "Idle", 50]]);
    expect(v.partners).toEqual([{ id: bank, name: "Bank", about: "", contact: "Dee" }]);
  });

  it("counts the changes that are not in the sheet", () => {
    const { org, root, finance, bea } = sample();
    const count = (text: string) => changesSinceSheet(org, readCSV("s", text));
    expect(count("Name\r\nAcme\r\n")).toBe(null);
    const text = upload(org);
    expect(count(text)).toBe(0);
    org.setWorkload(bea, 80); // not in the sheet anyway
    expect(count(text)).toBe(0);
    org.setPurpose(finance, "Healthy books");
    org.addNode(root, "role", "Legal");
    expect(count(text)).toBe(2);
    expect(count(upload(org))).toBe(0);
    load(org, text);
    expect(count(text)).toBe(0);
    org.undo();
    expect(count(text)).toBe(1);
    // A load from another sheet does not count.
    org.setSheetUrl(URL_A.replace("7", "8"));
    expect(count("Name\r\nAcme\r\n")).toBe(null);
  });

  it("keeps the link in copies, and when an earlier version is restored", () => {
    const { org } = sample();
    const entries = org.history();
    expect(OrgDoc.fromBytes(org.exportBytes(), "x").sheetUrl).toBe(URL_A);
    org.restore(entries.at(-2)!);
    expect(org.view().nodes.size).toBe(2);
    expect(org.sheetUrl).toBe(URL_A);
    expect(org.history()).toHaveLength(entries.length + 1);
    org.undo();
    expect(org.sheetUrl).toBe(URL_A);
    org.setSheetUrl("");
    expect(org.sheetUrl).toBe("");
  });
});

describe("Reading a sheet", () => {
  const id = "1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms";

  it("understands the links Google gives out", () => {
    const base = `https://docs.google.com/spreadsheets/d/${id}`;
    expect(parseSheetLink(` ${base}/edit?gid=12#gid=12 `)).toEqual({
      url: `${base}/edit#gid=12`,
      csv: `${base}/export?format=csv&gid=12`,
      firstTab: `${base}/export?format=csv`,
    });
    expect(parseSheetLink(`docs.google.com/spreadsheets/d/${id}`)?.csv).toBe(`${base}/export?format=csv`);
    expect(parseSheetLink(`https://docs.google.com/spreadsheets/u/1/d/${id}/edit?usp=sharing`)?.csv).toBe(`${base}/export?format=csv`);
    expect(parseSheetLink("https://docs.google.com/spreadsheets/d/e/2PACX-1vAbc_d/pubhtml?gid=3&single=true")?.csv).toBe(
      "https://docs.google.com/spreadsheets/d/e/2PACX-1vAbc_d/pub?single=true&output=csv&gid=3",
    );
  });

  it("refuses everything else", () => {
    for (const bad of [
      "",
      "javascript:alert(1)",
      `https://evil.example/https://docs.google.com/spreadsheets/d/${id}`,
      `https://docs.google.com.evil.example/spreadsheets/d/${id}`,
      `https://docs.google.com/document/d/${id}/edit`,
    ])
      expect(parseSheetLink(bad)).toBe(null);
  });

  it("explains what is wrong with a sheet", async () => {
    const { org } = sample();
    const link = parseSheetLink(URL_A)!;
    const csv = (text: string) => new Response(text, { headers: { "content-type": "text/csv; charset=utf-8" } });
    const get = (answer: (url: string) => Response) => fetchSheet(link, org.id, "s", (async (url: string) => answer(url)) as typeof fetch);
    expect((await get(() => csv(upload(org)))).orgId).toBe(org.id);
    await expect(get(() => { throw new TypeError("Failed to fetch"); })).rejects.toThrow("sheetAccess");
    await expect(get(() => new Response("<html>", { headers: { "content-type": "text/html" } }))).rejects.toThrow("sheetAccess");
    await expect(get(() => csv("Date,Amount\r\n1,2\r\n"))).rejects.toThrow("sheetContent");
    await expect(get(() => csv(upload(sample().org)))).rejects.toThrow("sheetOtherOrg");
    // The tab is gone, but the first one is this map.
    const moved = (text: string) => get((url) => (url.includes("gid=") ? new Response("", { status: 400 }) : csv(text)));
    expect((await moved(upload(org))).orgId).toBe(org.id);
    await expect(moved("Name\r\nAcme\r\n")).rejects.toThrow("sheetAccess");
  });
});
