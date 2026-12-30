import { useState } from "react";
import type { TreeID } from "loro-crdt";
import type { OrgDoc, OrgView } from "../model/org";
import { FULL_TIME, personAllocations } from "../model/allocation";
import { t } from "../i18n";
import { AllocationStatus, PercentField } from "./Allocation";
import { TextField } from "./fields";

interface Props {
  org: OrgDoc;
  view: OrgView;
  readOnly: boolean;
  highlightPersonId: string | null;
  onHighlight: (id: string | null) => void;
  onSelectRole: (id: TreeID) => void;
}

export function PeoplePanel({ org, view, readOnly, highlightPersonId, onHighlight, onSelectRole }: Props) {
  const [draft, setDraft] = useState("");

  const allocations = personAllocations(view);

  const add = () => {
    const name = draft.trim();
    if (name) org.addPerson(name);
    setDraft("");
  };

  return (
    <div className="people">
      <p className="muted hint">{t("people.hint")}</p>
      <ul>
        {view.people.map((p) => {
          const a = allocations.get(p.id)!;
          const on = highlightPersonId === p.id;
          return (
            <li key={p.id} className={on ? "on" : ""}>
              <div className="person-row">
                <button
                  className={`ghost dot ${on ? "on" : ""}`}
                  onClick={() => onHighlight(on ? null : p.id)}
                  title={t(on ? "people.stopHighlight" : "people.highlight")}
                  aria-pressed={on}
                />
                <TextField value={p.name} disabled={readOnly} aria-label={t("common.name")} onCommit={(v) => v && org.renamePerson(p.id, v)} />
                {!readOnly && (
                  <button
                    className="ghost icon"
                    title={t("people.remove")}
                    onClick={() => {
                      if (confirm(t("people.removeConfirm", { name: p.name }))) {
                        if (on) onHighlight(null);
                        org.removePerson(p.id);
                      }
                    }}
                  >
                    ×
                  </button>
                )}
              </div>
              <div className="workload">
                <span className="muted">{t("alloc.workload")}</span>
                <PercentField
                  value={p.workload}
                  label={t("alloc.workloadOf", { name: p.name })}
                  disabled={readOnly}
                  onCommit={(v) => org.setWorkload(p.id, v ?? FULL_TIME)}
                />
                <AllocationStatus a={a} />
              </div>
              {a.roles.length > 0 && (
                <ul className="person-roles">
                  {a.roles.map(({ node, focus, percent }) => (
                    <li key={node.id}>
                      <span>
                        <button className="link" onClick={() => onSelectRole(node.id)}>
                          {node.name}
                        </button>
                        {focus && <span className="muted"> · {focus}</span>}
                      </span>
                      <PercentField
                        value={percent}
                        label={t("alloc.ofFullTime", { name: node.name })}
                        disabled={readOnly}
                        onCommit={(v) => org.setPercent(node.id, p.id, v)}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
      {!readOnly && (
        <div className="assign">
          <input
            value={draft}
            placeholder={t("people.addPlaceholder")}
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
