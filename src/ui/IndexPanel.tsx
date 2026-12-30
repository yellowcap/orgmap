// Index of people, partners, circles, roles and responsibilities with a search field.

import { useMemo, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import type { TreeID } from "loro-crdt";
import type { OrgNode, OrgView } from "../model/org";
import { personAllocations } from "../model/allocation";
import { searchIndex } from "../model/search";
import { t } from "../i18n";
import { roleCounts } from "./Allocation";
import { connectionCount } from "./PartnersPanel";

interface Props {
  view: OrgView;
  inputRef: RefObject<HTMLInputElement | null>;
  personId: string | null;
  partnerId: string | null;
  selectedId: TreeID | null;
  onOpenPerson: (id: string) => void;
  onOpenPartner: (id: string) => void;
  onOpenNode: (id: TreeID) => void;
}

export function IndexPanel({ view, inputRef, personId, partnerId, selectedId, onOpenPerson, onOpenPartner, onOpenNode }: Props) {
  const [query, setQuery] = useState("");
  const index = useMemo(() => searchIndex(view, query), [view, query]);
  const allocations = useMemo(() => personAllocations(view), [view]);

  const name = (n: OrgNode) => n.name || t("common.untitled");
  const parentName = (n: OrgNode) => {
    const parent = n.parentId && view.nodes.get(n.parentId);
    return parent ? name(parent) : "";
  };

  const groups: { title: string; items: ReactNode[] }[] = [
    {
      title: t("tb.people"),
      items: index.people.map((p) => (
        <Entry key={p.id} on={personId === p.id} text={p.name} detail={roleCounts(allocations.get(p.id)!)} onOpen={() => onOpenPerson(p.id)} />
      )),
    },
    {
      title: t("vocab.partners"),
      items: index.partners.map(({ partner: p, excerpt }) => (
        <Entry key={p.id} on={partnerId === p.id} text={p.name} detail={excerpt ?? connectionCount(view, p.id)} onOpen={() => onOpenPartner(p.id)} />
      )),
    },
    ...(["circles", "roles"] as const).map((key) => ({
      title: t(`vocab.${key}`),
      items: index[key].map(({ node, excerpt }) => (
        <Entry key={node.id} on={selectedId === node.id} text={name(node)} detail={excerpt ?? parentName(node)} onOpen={() => onOpenNode(node.id)} />
      )),
    })),
    {
      title: t("vocab.accountabilities"),
      items: index.responsibilities.map(({ node, text }, i) => (
        <Entry key={`${node.id}-${i}`} text={text} detail={name(node)} onOpen={() => onOpenNode(node.id)} />
      )),
    },
  ].filter((g) => g.items.length);

  // Arrow keys walk through the field and the entries; Enter in the field opens the first.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const entries = [...e.currentTarget.querySelectorAll<HTMLElement>("input, .index-entry")];
    const at = entries.indexOf(e.target as HTMLElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      entries[at + (e.key === "ArrowDown" ? 1 : -1)]?.focus();
    } else if (at === 0 && e.key === "Enter" && query.trim()) entries[1]?.click();
    else if (e.key === "Escape") {
      setQuery("");
      entries[0].focus();
    }
  };

  return (
    <div className="index" onKeyDown={onKeyDown}>
      <div className="index-search">
        <input
          data-no-edit
          ref={inputRef}
          type="search"
          value={query}
          placeholder={t("index.placeholder")}
          aria-label={t("index.search")}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {groups.map((g) => (
        <section key={g.title}>
          <h3 className="label">
            {g.title} <span className="muted">{g.items.length}</span>
          </h3>
          <ul>{g.items}</ul>
        </section>
      ))}
      <p className="muted hint index-empty" role="status">
        {groups.length ? "" : t("index.empty", { query: query.trim() })}
      </p>
    </div>
  );
}

function Entry({ text, detail, on, onOpen }: { text: string; detail: string; on?: boolean; onOpen: () => void }) {
  return (
    <li>
      <button className={`index-entry ${on ? "on" : ""}`} onClick={onOpen}>
        <span>{text}</span>
        {detail && <span className="muted">{detail}</span>}
      </button>
    </li>
  );
}
