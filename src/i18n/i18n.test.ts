import { afterAll, describe, expect, it } from "vitest";
import { de } from "./de";
import { en } from "./en";
import { fr } from "./fr";
import { it as itMessages } from "./it";
import { detectLang, setLang, t } from "./index";
import { formatLog } from "./model";
import { OrgDoc, decodeMessage } from "../model/org";
import { toCSV } from "../model/csv";
import { fromJSON, toJSON, type ExportedOrg } from "../model/export";

afterAll(() => setLang("en", false));

describe("i18n", () => {
  it("picks the first supported browser language, else English", () => {
    expect(detectLang(["de-CH", "en"])).toBe("de");
    expect(detectLang(["es-ES", "fr-FR"])).toBe("fr");
    expect(detectLang(["it"])).toBe("it");
    expect(detectLang(["es", "pt-BR"])).toBe("en");
    expect(detectLang([])).toBe("en");
  });

  it("has every message in every language, with the same placeholders", () => {
    const names = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const messages of [de, fr, itMessages]) {
      expect(Object.keys(messages).sort()).toEqual(Object.keys(en).sort());
      for (const key of Object.keys(en) as (keyof typeof en)[]) {
        expect([key, names(messages[key])]).toEqual([key, names(en[key])]);
      }
    }
  });

  it("shows the change log in the reader's language", () => {
    const org = OrgDoc.create({ name: "Acme", author: "Ada" });
    const root = org.view().root!.id;
    const id = org.addNode(root, "role", "Finance");
    org.addListItem(id, "accountabilities", "Paying invoices");
    org.undo();
    const [undo, item] = org.history();
    setLang("de", false);
    expect(formatLog(item.message)).toBe("Verantwortlichkeit zu „Finance“ hinzugefügt: „Paying invoices“");
    expect(formatLog(undo.message)).toBe("Rückgängig: Verantwortlichkeit zu „Finance“ hinzugefügt: „Paying invoices“");
    setLang("fr", false);
    expect(formatLog(item.message)).toBe("Ajout à « Finance » (responsabilité) : « Paying invoices »");
    setLang("en", false);
    expect(formatLog(item.message)).toBe("Added responsibility to “Finance”: “Paying invoices”");
  });

  it("uses plural forms", () => {
    const org = OrgDoc.create({ name: "Acme", author: "Ada" });
    const root = org.view().root!.id;
    const circle = org.addNode(root, "circle", "Ops");
    org.addNode(circle, "role", "A");
    org.remove(circle);
    setLang("it", false);
    expect(formatLog(org.history()[0].message)).toBe("Rimosso «Ops» e 1 elemento contenuto");
    setLang("en", false);
  });

  it("still shows entries written as English sentences by earlier versions", () => {
    const { message } = decodeMessage(JSON.stringify({ a: "Ada", m: "Renamed “A” to “B”" }));
    setLang("de", false);
    expect(formatLog(message)).toBe("Renamed “A” to “B”");
    setLang("en", false);
  });

  it("opens JSON exported by earlier versions, with teams, core roles and more lists", () => {
    const node = { purpose: "", accountabilities: [], people: [] };
    const core = { kind: "lead", kindLabel: "Lead" }; // core roles, since removed
    const lists = { domains: ["Budget"], policies: ["Two signatures"] }; // areas of authority, agreements: also removed
    const old: ExportedOrg = {
      format: "orgmap/v1",
      exportedAt: "2026-11-01T00:00:00.000Z",
      organisation: { id: "x", name: "Acme", vocabulary: { circle: "Team", role: "Role" } },
      people: [],
      structure: {
        ...node,
        name: "Acme",
        type: "circle",
        roles: [{ ...node, ...lists, name: "Ops", type: "circle", roles: [{ ...node, name: "Support", type: "role" }, { ...node, ...core, name: "Lead", type: "role" }] }],
      },
    };
    const out = toJSON(fromJSON(old, "Ada").view());
    const ops = out.structure!.roles![0];
    expect(ops.type).toBe("circle");
    expect(ops).not.toHaveProperty("domains");
    expect(ops).not.toHaveProperty("policies");
    expect(ops.roles).toEqual([{ ...node, notes: "", name: "Support", type: "role" }, { ...node, notes: "", name: "Lead", type: "role" }]);
    expect(out.organisation.vocabulary.circle).toBe("Circle");
  });

  it("translates CSV headers", () => {
    const org = OrgDoc.create({ name: "Acme", author: "Ada" });
    setLang("fr", false);
    expect(toCSV(org.view(), org.versionTag()).split("\r\n")[0]).toBe(
      "Nom;Fait partie de;Type;Raison d'être;Responsabilités;Personnes;Notes;Partenaires;ID (ne pas modifier)",
    );
    expect(t("vocab.circle")).toBe("Cercle");
    setLang("en", false);
  });
});
