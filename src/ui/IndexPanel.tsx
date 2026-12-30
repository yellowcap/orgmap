// Index of people, partners, circles, roles and responsibilities with a search
// field. It opens below its icon in the top bar, or with Ctrl+K.

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { flushSync } from "react-dom";
import type { TreeID } from "loro-crdt";
import type { OrgNode, OrgView } from "../model/org";
import { personAllocations } from "../model/allocation";
import { searchIndex } from "../model/search";
import { t } from "../i18n";
import { roleCounts } from "./Allocation";
import { SearchIcon } from "./icons";
import { connectionCount } from "./PartnersPanel";

const SEARCH_KEYS = /Mac|iP(hone|ad)/.test(navigator.platform) ? "⌘K" : "Ctrl+K";

interface Props {
  view: OrgView;
  personId: string | null;
  partnerId: string | null;
  selectedId: TreeID | null;
  onOpenPerson: (id: string) => void;
  onOpenPartner: (id: string) => void;
  onOpenNode: (id: TreeID) => void;
}

export function IndexSearch({ onOpenPerson, onOpenPartner, onOpenNode, ...rest }: Props) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const show = () => {
    // The file and share menus would lie on top of it.
    document.querySelectorAll(".menu[open]").forEach((menu) => menu.removeAttribute("open"));
    // Rendered at once: the field has to be visible before it can take the focus.
    flushSync(() => setOpen(true));
    inputRef.current?.focus();
    inputRef.current?.select();
  };

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "k") return;
      e.preventDefault();
      show();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    // Capturing, since the plan handles pointer events itself.
    window.addEventListener("pointerdown", onPointer, true);
    return () => window.removeEventListener("pointerdown", onPointer, true);
  }, [open]);

  /** Opens an entry and gets out of the way of what it shows. */
  const pick =
    <T,>(onOpen: (id: T) => void) =>
    (id: T) => {
      setOpen(false);
      onOpen(id);
    };

  return (
    <div
      className="index-menu"
      ref={rootRef}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        setOpen(false);
        buttonRef.current?.focus();
      }}
    >
      <button
        ref={buttonRef}
        className={`icon-button ${open ? "on" : ""}`}
        aria-label={t("index.search")}
        aria-expanded={open}
        title={`${t("index.search")} (${SEARCH_KEYS})`}
        onClick={() => (open ? setOpen(false) : show())}
      >
        <SearchIcon />
      </button>
      {/* Stays mounted to keep the search. */}
      <div className="index-popover" role="dialog" aria-label={t("index.title")} hidden={!open}>
        <IndexPanel {...rest} inputRef={inputRef} onOpenPerson={pick(onOpenPerson)} onOpenPartner={pick(onOpenPartner)} onOpenNode={pick(onOpenNode)} />
      </div>
    </div>
  );
}

function IndexPanel({
  view,
  inputRef,
  personId,
  partnerId,
  selectedId,
  onOpenPerson,
  onOpenPartner,
  onOpenNode,
}: Props & { inputRef: RefObject<HTMLInputElement | null> }) {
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
  };

  return (
    <div className="index" onKeyDown={onKeyDown}>
      <div className="index-search">
        <input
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
