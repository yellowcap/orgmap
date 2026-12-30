// Edit the selected circle or role.

import { useState } from "react";
import type { TreeID } from "loro-crdt";
import { pathTo, type NodeType, type OrgDoc, type OrgNode, type OrgView } from "../model/org";
import { t } from "../i18n";
import { errorMessage } from "../i18n/model";
import { AddField, ListEditor, TextField } from "./fields";
import { circleTotal, PercentField } from "./Allocation";
import { Notes } from "./Notes";

interface Props {
  org: OrgDoc;
  view: OrgView;
  node: OrgNode;
  readOnly: boolean;
  onSelect: (id: TreeID | null) => void;
  onOpenPerson: (id: string) => void;
  onOpenPartner: (id: string) => void;
}

export function Inspector({ org, view, node, readOnly, onSelect, onOpenPerson, onOpenPartner }: Props) {
  const [error, setError] = useState("");
  const isCircle = node.type === "circle";
  const isRoot = node.parentId === null;
  const allocated = isCircle && circleTotal(node);
  const parent = node.parentId ? view.nodes.get(node.parentId) : null;

  const attempt = (fn: () => void) => {
    try {
      fn();
      setError("");
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  // Possible destinations for "Move to": any circle that is not this node or inside it.
  const destinations = [...view.nodes.values()].filter((n) => n.type === "circle" && n.id !== node.parentId && !pathTo(view, n).includes(node));

  const partnerName = new Map(view.partners.map((p) => [p.id, p.name]));
  const personName = new Map(view.people.map((p) => [p.id, p.name]));

  return (
    <fieldset className="inspector" disabled={readOnly}>
      <div className="crumbs">
        {pathTo(view, node).map((n, i, all) => (
          <span key={n.id}>
            {i < all.length - 1 ? (
              <button className="link" onClick={() => onSelect(n.id)}>
                {n.name}
              </button>
            ) : (
              <strong>{t(isCircle ? "vocab.circle" : "vocab.role")}</strong>
            )}
            {i < all.length - 1 && " / "}
          </span>
        ))}
      </div>

      <label className="field">
        <span className="label">{t("common.name")}</span>
        <TextField className="title-input" value={node.name} onCommit={(v) => v && org.rename(node.id, v)} />
      </label>

      {!isRoot && (
        <div className="field-row">
          <label className="field">
            <span className="label">{t("inspector.type")}</span>
            <select value={node.type} onChange={(e) => attempt(() => org.setType(node.id, e.target.value as NodeType))}>
              <option value="role">{t("vocab.role")}</option>
              <option value="circle">{t("vocab.circle")}</option>
            </select>
          </label>
          <label className="field">
            <span className="label">{t("inspector.partOf")}</span>
            <select
              value=""
              onChange={(e) => e.target.value && attempt(() => org.move(node.id, e.target.value as TreeID))}
            >
              <option value="">{parent?.name ?? "—"}</option>
              {destinations.map((d) => (
                <option key={d.id} value={d.id}>
                  {t("inspector.moveTo", { name: d.name })}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      {error && <p className="error">{error}</p>}

      <label className="field">
        <span className="label">{t("vocab.purpose")}</span>
        <TextField
          multiline
          value={node.purpose}
          placeholder={t(isCircle ? "inspector.purposeCircle" : "inspector.purposeRole")}
          onCommit={(v) => org.setPurpose(node.id, v)}
        />
      </label>

      <ListEditor
        label={t("vocab.accountabilities")}
        items={node.accountabilities}
        placeholder={t("inspector.accPlaceholder")}
        onAdd={(text) => org.addListItem(node.id, text)}
        onUpdate={(i, text) => org.updateListItem(node.id, i, text)}
        onRemove={(i) => org.removeListItem(node.id, i)}
        onMove={(from, to) => org.moveListItem(node.id, from, to)}
      />

      {allocated && (
        <div className="field">
          <span className="label">{t("alloc.title")}</span>
          {allocated}
        </div>
      )}

      {!isCircle && (
        <div className="fillers">
          <span className="label">{t("inspector.people")}</span>
          <ul>
            {node.fillers.map((f) => (
              <li key={f.personId}>
                <button className="link person" title={t("profile.open")} onClick={() => onOpenPerson(f.personId)}>
                  {personName.get(f.personId) ?? "?"}
                </button>
                <TextField
                  value={f.focus}
                  placeholder={t("vocab.focus")}
                  aria-label={t("inspector.focusOf", { name: personName.get(f.personId) ?? "?" })}
                  onCommit={(v) => org.setFocus(node.id, f.personId, v)}
                />
                <PercentField
                  value={f.percent}
                  label={t("alloc.ofFullTime", { name: personName.get(f.personId) ?? "?" })}
                  onCommit={(v) => org.setPercent(node.id, f.personId, v)}
                />
                <button className="ghost icon" data-edit onClick={() => org.unassign(node.id, f.personId)} title={t("inspector.unassign")}>
                  ×
                </button>
              </li>
            ))}
          </ul>
          <Picker
            placeholder={t("inspector.assignPlaceholder")}
            action={t("inspector.assign")}
            options={view.people.filter((p) => !node.fillers.some((f) => f.personId === p.id))}
            onPick={(id) => org.assign(node.id, id)}
            onCreate={(name) =>
              org.batch({ key: "personAddAssign", values: { person: name, name: node.name } }, () => org.assign(node.id, org.addPerson(name)))
            }
          />
        </div>
      )}

      {!isCircle && (
        <div className="fillers partner-fillers">
          <span className="label">{t("vocab.partners")}</span>
          <ul>
            {node.partners.map((c) => (
              <li key={c.partnerId}>
                <button className="link person" title={t("partner.open")} onClick={() => onOpenPartner(c.partnerId)}>
                  {partnerName.get(c.partnerId)}
                </button>
                <TextField
                  value={c.note}
                  placeholder={t("partner.note")}
                  aria-label={t("partner.noteOf", { partner: partnerName.get(c.partnerId) ?? "?", name: node.name })}
                  onCommit={(v) => org.setConnectionNote(node.id, c.partnerId, v)}
                />
                <button className="ghost icon" data-edit onClick={() => org.disconnectPartner(node.id, c.partnerId)} title={t("inspector.disconnect")}>
                  ×
                </button>
              </li>
            ))}
          </ul>
          <Picker
            placeholder={t("inspector.connectPlaceholder")}
            action={t("inspector.connect")}
            options={view.partners.filter((p) => !node.partners.some((c) => c.partnerId === p.id))}
            onPick={(id) => org.connectPartner(node.id, id)}
            onCreate={(name) =>
              org.batch({ key: "partnerAddConnect", values: { partner: name, name: node.name } }, () => org.connectPartner(node.id, org.addPartner(name)))
            }
          />
        </div>
      )}

      <Notes value={node.notes} readOnly={readOnly} onCommit={(v) => org.setNotes(node.id, v)} />

      {!readOnly && (
        <div className="actions">
          {isCircle && (
            <>
              <button data-edit onClick={() => onSelect(org.addNode(node.id, "role", t("vocab.newRole")))}>+ {t("vocab.role")}</button>
              <button data-edit onClick={() => onSelect(org.addNode(node.id, "circle", t("vocab.newCircle")))}>+ {t("vocab.circle")}</button>
            </>
          )}
          {!isRoot && (
            <button
              className="danger"
              data-edit
              onClick={() => {
                const question = node.children.length ? "inspector.removeConfirmNested" : "inspector.removeConfirm";
                if (confirm(t(question, { name: node.name }))) {
                  org.remove(node.id);
                  onSelect(node.parentId);
                }
              }}
            >
              {t("common.remove")}
            </button>
          )}
        </div>
      )}
    </fieldset>
  );
}

interface PickerProps {
  placeholder: string;
  action: string;
  options: { id: string; name: string }[];
  onPick: (id: string) => void;
  onCreate: (name: string) => void;
}

/** Picks one of `options` by name, or creates a new one. */
function Picker({ placeholder, action, options, onPick, onCreate }: PickerProps) {
  const add = (name: string) => {
    const match = options.find((o) => o.name.toLowerCase() === name.toLowerCase());
    if (match) onPick(match.id);
    else onCreate(name);
  };
  return <AddField placeholder={placeholder} action={action} options={options.map((o) => o.name)} onAdd={add} />;
}
