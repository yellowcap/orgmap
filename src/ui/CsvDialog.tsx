// What an edited CSV file or the linked Google Sheet changes, to check before it is applied.

import { useEffect, useMemo, useRef, useState } from "react";
import { applyCSV, applySheet, changesSinceSheet, knowsVersion, previewCSV, previewSheet, type CsvFile, type CsvWarning } from "../model/csv";
import type { OrgDoc, OrgView } from "../model/org";
import { t, tp } from "../i18n";
import { formatLog } from "../i18n/model";

interface Props {
  org: OrgDoc;
  /** The current state; the changes are worked out again when others edit the map meanwhile. */
  live: OrgView;
  file: CsvFile;
  /** The file is the linked sheet, which overwrites the map. */
  sheet?: boolean;
  onClose: (applied: boolean) => void;
}

export function CsvDialog({ org, live, file, sheet, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [removeMissing, setRemoveMissing] = useState(() => sheet || knowsVersion(org, file));
  const { changes, warnings, missing } = useMemo(
    () => (sheet ? previewSheet : previewCSV)(org, file, removeMissing),
    [org, live, file, sheet, removeMissing],
  );
  const unsaved = useMemo(() => (sheet ? changesSinceSheet(org, file) : 0), [org, live, file, sheet]);

  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  const apply = () => {
    (sheet ? applySheet : applyCSV)(org, file, removeMissing);
    onClose(true);
  };

  return (
    <dialog
      ref={ref}
      className="csv-dialog"
      aria-labelledby="csv-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose(false);
      }}
    >
      <h2 id="csv-title">{sheet ? t("sheet.changesTitle") : t("csv.title", { file: file.name })}</h2>
      {changes.length > 0 && unsaved !== 0 && (
        <p className="sheet-warning" role="alert">
          {unsaved === null ? t("sheet.overwriteFirst") : tp("sheet.overwrite", unsaved)}
        </p>
      )}
      <div className="csv-body">
        {changes.length ? (
          <ul className="csv-changes">
            {changes.map((c, i) => (
              <li key={i}>{formatLog(c)}</li>
            ))}
          </ul>
        ) : (
          <p className="muted">{t(sheet ? "sheet.same" : "csv.none")}</p>
        )}
        {warnings.length > 0 && (
          <>
            <h3 className="label">{t("csv.check")}</h3>
            <ul className="csv-warnings">
              {warnings.map((w, i) => (
                <li key={i}>{warningText(w)}</li>
              ))}
            </ul>
          </>
        )}
      </div>
      {missing.length > 0 && (
        <label className="csv-missing" title={missing.join(", ")}>
          <input type="checkbox" checked={removeMissing} onChange={(e) => setRemoveMissing(e.target.checked)} />
          <span>{tp(sheet ? "sheet.missing" : "csv.missing", missing.length)}</span>
        </label>
      )}
      <div className="row">
        <button className="primary" data-edit disabled={!changes.length} onClick={apply}>
          {sheet && unsaved !== 0 ? t("sheet.overwriteApply") : tp("csv.apply", changes.length)}
        </button>
        <button onClick={() => onClose(false)}>{t("common.cancel")}</button>
      </div>
    </dialog>
  );
}

function warningText(w: CsvWarning): string {
  const text = t(`csv.warn.${w.key}`, {
    text: w.text ?? "",
    circle: t("vocab.circle"),
    role: t("vocab.role"),
    example: `… / ${w.text ?? ""}`,
  });
  return w.line ? t("csv.row", { line: w.line }) + text : text;
}
