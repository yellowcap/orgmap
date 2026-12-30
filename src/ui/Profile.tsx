// One person: their roles by circle, the time each takes, and the total
// against their workload.

import type { TreeID } from "loro-crdt";
import type { OrgDoc, OrgView, Person } from "../model/org";
import { FULL_TIME, personAllocations, rolesByCircle } from "../model/allocation";
import { t } from "../i18n";
import { AllocationStatus, PercentField } from "./Allocation";
import { TextField } from "./fields";

interface Props {
  org: OrgDoc;
  view: OrgView;
  person: Person;
  readOnly: boolean;
  onBack: () => void;
  onSelectNode: (id: TreeID) => void;
}

export function Profile({ org, view, person, readOnly, onBack, onSelectNode }: Props) {
  const a = personAllocations(view).get(person.id)!;
  return (
    <div className="profile">
      <div className="crumbs">
        <button className="link" onClick={onBack}>
          {t("profile.back")}
        </button>
        {" / "}
        <strong>{t("profile.title")}</strong>
      </div>

      <label className="field">
        <span className="label">{t("common.name")}</span>
        <TextField className="title-input" value={person.name} disabled={readOnly} onCommit={(v) => v && org.renamePerson(person.id, v)} />
      </label>

      <div className="overview">
        <dl>
          <div>
            <dt className="label">{t("vocab.roles")}</dt>
            <dd>{a.roles.length}</dd>
          </div>
          <div>
            <dt className="label">{t("vocab.circles")}</dt>
            <dd>{a.circles}</dd>
          </div>
          <div>
            <dt className="label">{t("alloc.workload")}</dt>
            <dd>
              <PercentField
                value={person.workload}
                label={t("alloc.workloadOf", { name: person.name })}
                disabled={readOnly}
                onCommit={(v) => org.setWorkload(person.id, v ?? FULL_TIME)}
              />
            </dd>
          </div>
          <div>
            <dt className="label">{t("alloc.title")}</dt>
            <dd>{a.roles.length ? <AllocationStatus a={a} /> : "—"}</dd>
          </div>
        </dl>
      </div>

      {rolesByCircle(view, a.roles).map(({ circle, roles }) => (
        <section key={circle.id} className="profile-circle">
          <button className="link upper" onClick={() => onSelectNode(circle.id)}>
            {circle.name || t("common.untitled")}
          </button>
          <ul className="person-roles">
            {roles.map(({ node, focus, percent }) => (
              <li key={node.id}>
                <span>
                  <button className="link" onClick={() => onSelectNode(node.id)}>
                    {node.name || t("common.untitled")}
                  </button>
                  {focus && <span className="muted"> · {focus}</span>}
                </span>
                <PercentField
                  value={percent}
                  label={t("alloc.ofFullTime", { name: node.name })}
                  disabled={readOnly}
                  onCommit={(v) => org.setPercent(node.id, person.id, v)}
                />
              </li>
            ))}
          </ul>
        </section>
      ))}
      {!a.roles.length && <p className="muted hint">{t("profile.noRoles")}</p>}

      {!readOnly && (
        <div className="actions">
          <button
            className="danger"
            data-edit
            onClick={() => {
              if (!confirm(t("people.removeConfirm", { name: person.name }))) return;
              onBack();
              org.removePerson(person.id);
            }}
          >
            {t("people.remove")}
          </button>
        </div>
      )}
    </div>
  );
}
