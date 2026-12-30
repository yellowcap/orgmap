import { describe, expect, it } from "vitest";
import { OrgDoc } from "./org";
import { circleAllocation, parsePercent, personAllocations, rolesByCircle } from "./allocation";
import { toCSV } from "./csv";
import { fromJSON, toJSON } from "./export";

function sample() {
  const org = OrgDoc.create({ name: "Acme", author: "Ada" });
  const root = org.view().root!.id;
  const ops = org.addNode(root, "circle", "Operations");
  const books = org.addNode(ops, "role", "Bookkeeping");
  const events = org.addNode(root, "role", "Events");
  const bea = org.addPerson("Bea");
  org.assign(books, bea);
  org.assign(events, bea, "Mondays");
  const status = () => personAllocations(org.view()).get(bea)!;
  return { org, root, ops, books, events, bea, status };
}

describe("allocation", () => {
  it("reads typed percentages and rejects others", () => {
    expect(["40", "40 %", "12,5", "12.5%", "0", "100"].map(parsePercent)).toEqual([40, 40, 12.5, 12.5, 0, 100]);
    expect(["", "abc", "-5", "101", "1e1", "1.2.3"].map(parsePercent)).toEqual(Array(6).fill(undefined));
  });

  it("compares a person's roles with their workload", () => {
    const { org, books, events, bea, status } = sample();
    expect(status()).toMatchObject({ status: "none", unset: 2 });
    org.setPercent(books, bea, 50);
    expect(status()).toMatchObject({ status: "open", total: 50, unset: 1 });
    org.setPercent(events, bea, 40);
    expect(status()).toMatchObject({ status: "under", total: 90, difference: -10 });
    org.setWorkload(bea, 80);
    expect(status()).toMatchObject({ status: "over", difference: 10 });
    org.setWorkload(bea, 90);
    expect(status().status).toBe("full");
  });

  it("counts the circles a person has roles in", () => {
    const { org, root, ops, books, events, bea, status } = sample();
    expect(status()).toMatchObject({ circles: 2 });
    expect(rolesByCircle(org.view(), status().roles).map((g) => [g.circle.id, g.roles.map((r) => r.node.id)])).toEqual(
      expect.arrayContaining([[ops, [books]], [root, [events]]]),
    );
    org.move(events, ops);
    expect(status()).toMatchObject({ circles: 1 });
    org.setType(events, "circle"); // keeps its people
    expect(status()).toMatchObject({ circles: 2 });
    org.removePerson(bea);
    expect(personAllocations(org.view()).size).toBe(0);
  });

  it("tells 0% from not set and clears", () => {
    const { org, books, bea } = sample();
    const percent = () => org.view().nodes.get(books)!.fillers[0].percent;
    org.setPercent(books, bea, 0);
    expect(percent()).toBe(0);
    org.setPercent(books, bea, undefined);
    expect(percent()).toBeUndefined();
    org.undo();
    expect(percent()).toBe(0);
  });

  it("forgets the percentage with the assignment", () => {
    const { org, books, bea } = sample();
    org.setPercent(books, bea, 50);
    org.unassign(books, bea);
    org.assign(books, bea);
    expect(org.view().nodes.get(books)!.fillers).toEqual([{ personId: bea, focus: "" }]);
  });

  it("adds up circles including nested ones", () => {
    const { org, root, ops, books, events, bea } = sample();
    org.setPercent(books, bea, 50);
    expect(circleAllocation(org.view().nodes.get(root)!)).toEqual({ total: 50, assigned: 2, unset: 1 });
    org.setPercent(events, bea, 12.5);
    expect(circleAllocation(org.view().nodes.get(root)!).total).toBe(62.5);
    expect(circleAllocation(org.view().nodes.get(ops)!)).toEqual({ total: 50, assigned: 1, unset: 0 });
  });

  it("keeps the first percentages two people set at the same time", () => {
    const { org, books, bea } = sample();
    const cy = org.addPerson("Cy");
    org.assign(books, cy);
    const copy = OrgDoc.fromBytes(org.exportBytes(), "Bob");
    org.setPercent(books, bea, 30);
    copy.setPercent(books, cy, 20);
    org.merge(copy.exportBytes());
    expect(org.view().nodes.get(books)!.fillers.map((f) => f.percent).sort()).toEqual([20, 30]);
  });

  it("is part of the exports; bad values in files are ignored", () => {
    const { org, books, events, bea } = sample();
    org.setPercent(books, bea, 50);
    org.setPercent(events, bea, 40);
    org.setWorkload(bea, 80);
    expect(toCSV(org.view(), org.versionTag(), ",")).toContain('"Bea (40%, Mondays)"');
    const json = JSON.parse(JSON.stringify(toJSON(org.view())));
    const again = toJSON(fromJSON(json, "Cy").view());
    expect(again.people).toEqual([{ name: "Bea", workload: 80 }]);
    expect(again.structure).toEqual(json.structure);
    json.people[0].workload = "lots";
    expect(fromJSON(json, "Cy").view().people[0].workload).toBe(100);
  });
});
