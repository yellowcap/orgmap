// Partners outside the organisation: the list, and one partner with the roles
// that work with them.

import { useState } from "react";
import type { TreeID } from "loro-crdt";
import type { OrgDoc, OrgNode, OrgView, Partner } from "../model/org";
import { t, tp } from "../i18n";
import { TextField } from "./fields";

interface ListProps {
  org: OrgDoc;
  view: OrgView;
  readOnly: boolean;
  onOpen: (id: string) => void;
}

export function rolesOf(view: OrgView, partnerId: string): { node: OrgNode; note: string }[] {
  return [...view.nodes.values()].flatMap((node) => {
    const c = node.partners.find((x) => x.partnerId === partnerId);
    return c ? [{ node, note: c.note }] : [];
  });
}

export function connectionCount(view: OrgView, partnerId: string): string {
  const n = rolesOf(view, partnerId).length;
  return n ? tp("count.roles", n) : t("partner.noRoles");
}

export function PartnersPanel({ org, view, readOnly, onOpen }: ListProps) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const name = draft.trim();
    if (name) org.addPartner(name);
    setDraft("");
  };
  return (
    <div className="people">
      <p className="muted hint">{t("partners.hint")}</p>
      <ul>
        {view.partners.map((p) => (
          <li key={p.id}>
            <button className="person-entry" onClick={() => onOpen(p.id)}>
              <span className="person">{p.name}</span>
              <span className="muted">{connectionCount(view, p.id)}</span>
            </button>
          </li>
        ))}
      </ul>
      {!readOnly && (
        <div className="assign">
          <input
            value={draft}
            placeholder={t("partners.addPlaceholder")}
            aria-label={t("partners.addPlaceholder")}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                add();
              }
            }}
          />
          <button onClick={add} disabled={!draft.trim()}>
            {t("common.add")}
          </button>
        </div>
      )}
    </div>
  );
}

interface PageProps {
  org: OrgDoc;
  view: OrgView;
  partner: Partner;
  readOnly: boolean;
  onBack: () => void;
  onSelectNode: (id: TreeID) => void;
}

export function PartnerPage({ org, view, partner, readOnly, onBack, onSelectNode }: PageProps) {
  const connected = rolesOf(view, partner.id);
  const name = (n: OrgNode | undefined) => n?.name || t("common.untitled");
  const circle = (n: OrgNode) => name(n.parentId ? view.nodes.get(n.parentId) : undefined);
  const free = [...view.nodes.values()]
    .filter((n) => n.type === "role" && !connected.some((c) => c.node.id === n.id))
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="partner">
      <div className="crumbs">
        <button className="link" onClick={onBack}>
          {t("partner.back")}
        </button>
        {" / "}
        <strong>{t("vocab.partner")}</strong>
      </div>

      <label className="field">
        <span className="label">{t("common.name")}</span>
        <TextField className="title-input" value={partner.name} disabled={readOnly} onCommit={(v) => v && org.renamePartner(partner.id, v)} />
      </label>
      <label className="field">
        <span className="label">{t("partner.about")}</span>
        <TextField
          multiline
          value={partner.about}
          disabled={readOnly}
          placeholder={t("partner.aboutPlaceholder")}
          onCommit={(v) => org.setPartnerField(partner.id, "about", v)}
        />
      </label>
      <label className="field">
        <span className="label">{t("partner.contact")}</span>
        <TextField
          multiline
          value={partner.contact}
          disabled={readOnly}
          placeholder={t("partner.contactPlaceholder")}
          onCommit={(v) => org.setPartnerField(partner.id, "contact", v)}
        />
      </label>

      <span className="label">{t("partner.worksWith")}</span>
      <ul className="connections">
        {connected.map(({ node, note }) => (
          <li key={node.id}>
            <span>
              <button className="link" onClick={() => onSelectNode(node.id)}>
                {name(node)}
              </button>
              <span className="muted"> · {circle(node)}</span>
            </span>
            {!readOnly && (
              <button className="ghost icon" data-edit onClick={() => org.disconnectPartner(node.id, partner.id)} title={t("inspector.disconnect")}>
                ×
              </button>
            )}
            <TextField
              value={note}
              disabled={readOnly}
              placeholder={t("partner.note")}
              aria-label={t("partner.noteOf", { partner: partner.name, name: name(node) })}
              onCommit={(v) => org.setConnectionNote(node.id, partner.id, v)}
            />
          </li>
        ))}
      </ul>
      {!connected.length && <p className="muted hint">{t("partner.noRoles")}</p>}

      {!readOnly && (
        <>
          {free.length > 0 && (
            <select
              value=""
              aria-label={t("partner.connectRole")}
              onChange={(e) => e.target.value && org.connectPartner(e.target.value as TreeID, partner.id)}
            >
              <option value="">{t("partner.connectRole")}</option>
              {free.map((n) => (
                <option key={n.id} value={n.id}>
                  {name(n)} · {circle(n)}
                </option>
              ))}
            </select>
          )}
          <div className="actions">
            <button
              className="danger"
              data-edit
              onClick={() => {
                if (!confirm(t("partner.removeConfirm", { name: partner.name }))) return;
                onBack();
                org.removePartner(partner.id);
              }}
            >
              {t("partner.remove")}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
