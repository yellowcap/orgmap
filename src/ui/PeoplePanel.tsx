// Everyone at a glance; a name opens the person's profile.

import type { OrgDoc, OrgView } from "../model/org";
import { personAllocations } from "../model/allocation";
import { t } from "../i18n";
import { AllocationStatus, roleCounts } from "./Allocation";
import { AddField } from "./fields";

interface Props {
  org: OrgDoc;
  view: OrgView;
  readOnly: boolean;
  onOpen: (id: string) => void;
}

export function PeoplePanel({ org, view, readOnly, onOpen }: Props) {
  const allocations = personAllocations(view);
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
      {!readOnly && <AddField placeholder={t("people.addPlaceholder")} onAdd={(name) => org.addPerson(name)} />}
    </div>
  );
}
