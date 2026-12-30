// Everyone at a glance; a name opens the person's profile.

import { useState } from "react";
import type { OrgDoc, OrgView } from "../model/org";
import { personAllocations } from "../model/allocation";
import { t } from "../i18n";
import { AllocationStatus, roleCounts } from "./Allocation";

interface Props {
  org: OrgDoc;
  view: OrgView;
  readOnly: boolean;
  onOpen: (id: string) => void;
}

export function PeoplePanel({ org, view, readOnly, onOpen }: Props) {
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
          return (
            <li key={p.id}>
              <button className="person-entry" onClick={() => onOpen(p.id)}>
                <span className="person">{p.name}</span>
                <AllocationStatus a={a} />
                <span className="muted">{roleCounts(a)}</span>
              </button>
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
