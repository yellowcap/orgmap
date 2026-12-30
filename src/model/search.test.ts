import { describe, expect, it } from "vitest";
import { OrgDoc } from "./org";
import { searchIndex } from "./search";

function sample() {
  const org = OrgDoc.create({ name: "Acme", author: "Ada" });
  const root = org.view().root!.id;
  const finance = org.addNode(root, "circle", "Finance");
  const books = org.addNode(finance, "role", "Bookkeeping");
  org.addListItem(books, "accountabilities", "Paying invoices");
  const events = org.addNode(root, "role", "Events in Zürich");
  org.setPurpose(events, "A good yearly assembly");
  org.setNotes(events, "# Budget\n- **Ask** finance for money");
  org.setPartnerField(org.addPartner("City Bank"), "about", "Lends for Zürich projects");
  org.addPerson("René Fink");
  org.addPerson("Anna Finance");
  return org;
}

const find = (query: string) => {
  const r = searchIndex(sample().view(), query);
  return {
    people: r.people.map((p) => p.name),
    partners: r.partners.map((p) => (p.excerpt ? `${p.partner.name}: ${p.excerpt}` : p.partner.name)),
    circles: r.circles.map((c) => c.node.name),
    roles: r.roles.map((x) => (x.excerpt ? `${x.node.name}: ${x.excerpt}` : x.node.name)),
    responsibilities: r.responsibilities.map((x) => `${x.node.name}: ${x.text}`),
  };
};

describe("search index", () => {
  it("lists everything alphabetically without a query", () => {
    expect(find("  ")).toEqual({
      people: ["Anna Finance", "René Fink"],
      partners: ["City Bank"],
      circles: ["Acme", "Finance"],
      roles: ["Bookkeeping", "Events in Zürich"],
      responsibilities: ["Bookkeeping: Paying invoices"],
    });
  });

  it("ignores case, accents and word order", () => {
    expect(find("rene").people).toEqual(["René Fink"]);
    expect(find("ZURICH ev").roles).toEqual(["Events in Zürich"]);
    expect(find("invoices pay").responsibilities).toEqual(["Bookkeeping: Paying invoices"]);
    expect(find("invoices sell").responsibilities).toEqual([]);
  });

  it("finds partners by name and by what they do", () => {
    expect(find("bank").partners).toEqual(["City Bank"]);
    expect(find("lends zurich").partners).toEqual(["City Bank: Lends for Zürich projects"]);
  });

  it("finds purposes and notes, showing the line that matches", () => {
    expect(find("assembly").roles).toEqual(["Events in Zürich: A good yearly assembly"]);
    expect(find("ask").roles).toEqual(["Events in Zürich: Ask finance for money"]);
  });

  it("puts names that start with the query first", () => {
    const org = sample();
    org.addPerson("Finn");
    expect(searchIndex(org.view(), "fin").people.map((p) => p.name)).toEqual(["Finn", "Anna Finance", "René Fink"]);
  });
});
