// Key facts about the organisation: as an overview in the details panel while
// nothing is selected, and as the title block ("Plankopf") on printed plans.

import { useMemo } from "react";
import type { HistoryEntry, OrgDoc, OrgView } from "../model/org";
import { formatDate, t } from "../i18n";
import { circleTotal } from "./Allocation";

interface Props {
  org: OrgDoc;
  view: OrgView;
  live: OrgView;
  preview: HistoryEntry | null;
}

function useFacts({ org, view, live, preview }: Props): [string, string | number][] {
  const history = useMemo(() => org.history(), [org, live]);
  const shown = preview ?? history[0];
  const revision = preview ? history.length - history.findIndex((e) => e.key === preview.key) : history.length;
  const count = (type: string) => [...view.nodes.values()].filter((n) => n.type === type).length;
  return [
    [t("vocab.circles"), count("circle")],
    [t("vocab.roles"), count("role")],
    [t("tb.people"), view.people.length],
    [t("tb.revision"), preview ? `${revision} ${t("tb.preview")}` : revision],
    [t("tb.date"), shown ? formatDate(shown.time) : "—"],
    [t("tb.lastEdit"), shown?.author || "—"],
  ];
}

export function OrgOverview(props: Props) {
  const facts = useFacts(props);
  const root = props.view.root;
  const allocated = root && circleTotal(root);
  return (
    <div className="overview">
      <span className="label">{t("tb.organisation")}</span>
      <h2>{root?.name}</h2>
      {root?.purpose && <p>{root.purpose}</p>}
      <dl>
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt className="label">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
        {allocated && (
          <div className="wide">
            <dt className="label">{t("alloc.title")}</dt>
            <dd>{allocated}</dd>
          </div>
        )}
      </dl>
    </div>
  );
}

export function TitleBlock({ focusName, ...props }: Props & { focusName?: string }) {
  const facts = useFacts(props);
  return (
    <div className="title-block">
      <div className="tb-cell tb-wide">
        <span className="label">{t("tb.organisation")}</span>
        <strong>{props.view.root?.name}</strong>
      </div>
      <div className="tb-cell tb-wide">
        <span className="label">{t("tb.plan")}</span>
        <span>{focusName ? t("tb.detail", { name: focusName }) : t("tb.overall")}</span>
      </div>
      {facts.map(([label, value], i) => (
        <div key={label} className={`tb-cell ${i === facts.length - 1 ? "tb-wide" : ""}`}>
          <span className="label">{label}</span>
          <span>{value}</span>
        </div>
      ))}
    </div>
  );
}
