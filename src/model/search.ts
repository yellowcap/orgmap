// The index: everything in the organisation that has a name or a text, grouped
// and sorted, narrowed down by what is typed.

import type { OrgNode, OrgView, Partner, Person } from "./org";

export interface NodeHit {
  node: OrgNode;
  /** The line of the purpose or notes that matches, when the name does not. */
  excerpt?: string;
}

export interface Index {
  people: Person[];
  /** `excerpt` is the line of the description or contact that matches, when the name does not. */
  partners: { partner: Partner; excerpt?: string }[];
  circles: NodeHit[];
  roles: NodeHit[];
  responsibilities: { node: OrgNode; text: string }[];
}

/** Lower case without accents, so "zurich" finds "Zürich". */
function fold(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replaceAll("ß", "ss");
}

/** Lower is better; undefined if not every word of the query is in the text. */
function rank(text: string, words: string[]): number | undefined {
  const s = fold(text);
  if (!words.every((w) => s.includes(w))) return undefined;
  if (!words.length || s.startsWith(words.join(" "))) return 0;
  const starts = s.split(/[^\p{L}\p{N}]+/u);
  return words.every((w) => starts.some((x) => x.startsWith(w))) ? 1 : 2;
}

const IN_TEXT = 3; // found in the purpose or notes: after all matches by name

const plain = (line: string) => line.replace(/^[\s#>*+-]+/, "").replace(/\*\*|__|`/g, "").trim();

/** An empty query lists everything. */
export function searchIndex(view: OrgView, query: string): Index {
  const words = fold(query).split(/\s+/).filter(Boolean);
  const people = new Hits<Person>();
  const partners = new Hits<Index["partners"][number]>();
  const circles = new Hits<NodeHit>();
  const roles = new Hits<NodeHit>();
  const responsibilities = new Hits<Index["responsibilities"][number]>();

  for (const p of view.people) people.add(p, p.name, rank(p.name, words));
  for (const partner of view.partners) {
    const byName = rank(partner.name, words);
    if (byName !== undefined) partners.add({ partner }, partner.name, byName);
    else {
      const line = [...partner.about.split("\n"), ...partner.contact.split("\n")].find((l) => rank(l, words) !== undefined);
      if (line) partners.add({ partner, excerpt: line.trim() }, partner.name, IN_TEXT);
    }
  }
  for (const node of view.nodes.values()) {
    const list = node.type === "circle" ? circles : roles;
    const byName = rank(node.name, words);
    if (byName !== undefined) list.add({ node }, node.name, byName);
    else {
      const line = [node.purpose, ...node.notes.split("\n")].find((l) => rank(l, words) !== undefined);
      if (line) list.add({ node, excerpt: plain(line) }, node.name, IN_TEXT);
    }
    for (const text of node.accountabilities) responsibilities.add({ node, text }, text, rank(text, words));
  }
  return {
    people: people.sorted(),
    partners: partners.sorted(),
    circles: circles.sorted(),
    roles: roles.sorted(),
    responsibilities: responsibilities.sorted(),
  };
}

class Hits<T> {
  private items: { item: T; text: string; rank: number }[] = [];

  add(item: T, text: string, rank: number | undefined) {
    if (rank !== undefined) this.items.push({ item, text, rank });
  }

  sorted(): T[] {
    return this.items
      .sort((a, b) => a.rank - b.rank || a.text.localeCompare(b.text, undefined, { sensitivity: "base", numeric: true }))
      .map((h) => h.item);
  }
}
