// Edit the selected circle or role.

import { useState } from "react";
import type { TreeID } from "loro-crdt";
import type { ListField, NodeType, OrgDoc, OrgNode, OrgView } from "../model/org";
import { t, type MessageKey } from "../i18n";
import { errorMessage } from "../i18n/model";
import { ListEditor, TextField } from "./fields";
import { circleTotal, PercentField } from "./Allocation";
import { Notes } from "./Notes";

interface Props {
  org: OrgDoc;
  view: OrgView;
  node: OrgNode;
  readOnly: boolean;
  onSelect: (id: TreeID | null) => void;
  onOpenPerson: (id: string) => void;
}

export function Inspector({ org, view, node, readOnly, onSelect, onOpenPerson }: Props) {
  const [error, setError] = useState("");
  const isCircle = node.type === "circle";
  const isRoot = node.parentId === null;
  const parent = node.parentId ? view.nodes.get(node.parentId) : null;

  const attempt = (fn: () => void) => {
    try {
      fn();
      setError("");
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const list = (field: ListField, placeholder: string) => (
    <ListEditor
      label={t(`vocab.${field}` as MessageKey)}
      items={node[field]}
      placeholder={placeholder}
      onAdd={(t) => org.addListItem(node.id, field, t)}
      onUpdate={(i, t) => org.updateListItem(node.id, field, i, t)}
      onRemove={(i) => org.removeListItem(node.id, field, i)}
      onMove={(a, b) => org.moveListItem(node.id, field, a, b)}
    />
  );

  // Possible destinations for "Move to": any circle that is not this node or inside it.
  const destinations = [...view.nodes.values()].filter((n) => {
    if (n.type !== "circle" || n.id === node.parentId) return false;
    for (let c: OrgNode | undefined = n; c; c = c.parentId ? view.nodes.get(c.parentId) : undefined) {
      if (c.id === node.id) return false;
    }
    return true;
  });

  const assigned = new Set(node.fillers.map((f) => f.personId));
  const unassigned = view.people.filter((p) => !assigned.has(p.id));
  const personName = new Map(view.people.map((p) => [p.id, p.name]));

  return (
    <fieldset className="inspector" disabled={readOnly}>
      <div className="crumbs">
        {path(view, node).map((n, i, all) => (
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

      {list("accountabilities", t("inspector.accPlaceholder"))}

      {isCircle && circleTotal(node) && (
        <div className="field">
          <span className="label">{t("alloc.title")}</span>
          {circleTotal(node)}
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
          <AssignPerson
            options={unassigned}
            onAssign={(id) => org.assign(node.id, id)}
            onCreate={(name) =>
              org.batch({ key: "personAddAssign", values: { person: name, name: node.name } }, () => org.assign(node.id, org.addPerson(name)))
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

function AssignPerson({
  options,
  onAssign,
  onCreate,
}: {
  options: { id: string; name: string }[];
  onAssign: (id: string) => void;
  onCreate: (name: string) => void;
}) {
  const [draft, setDraft] = useState("");
  const submit = () => {
    const name = draft.trim();
    if (!name) return;
    const match = options.find((p) => p.name.toLowerCase() === name.toLowerCase());
    if (match) onAssign(match.id);
    else onCreate(name);
    setDraft("");
  };
  return (
    <div className="assign">
      <input
        list="people-options"
        value={draft}
        placeholder={t("inspector.assignPlaceholder")}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            submit();
          }
        }}
      />
      <datalist id="people-options">
        {options.map((p) => (
          <option key={p.id} value={p.name} />
        ))}
      </datalist>
      <button onClick={submit} disabled={!draft.trim()}>
        {t("inspector.assign")}
      </button>
    </div>
  );
}

function path(view: OrgView, node: OrgNode): OrgNode[] {
  const out: OrgNode[] = [];
  for (let n: OrgNode | undefined = node; n; n = n.parentId ? view.nodes.get(n.parentId) : undefined) out.unshift(n);
  return out;
}
