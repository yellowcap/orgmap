// Links the map to a Google Sheet, and explains how to bring the map into it.
// Orgmap cannot write to the sheet; people import the CSV there themselves.

import { useEffect, useRef, useState } from "react";
import { fetchSheet, parseSheetLink } from "../model/sheet";
import type { CsvFile } from "../model/csv";
import { OrgError, type OrgDoc } from "../model/org";
import { formatDateTime, t } from "../i18n";
import { errorMessage } from "../i18n/model";

interface Props {
  org: OrgDoc;
  onExport: () => void;
  onRefresh: () => void;
  /** Called with what the sheet holds once it is linked. */
  onLinked: (file: CsvFile) => void;
  onClose: () => void;
}

export function SheetDialog({ org, onExport, onRefresh, onLinked, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const link = parseSheetLink(org.sheetUrl);
  const loaded = org.lastSheetLoad();

  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  const connect = async () => {
    setError("");
    setBusy(true);
    try {
      const wanted = parseSheetLink(text);
      if (!wanted) throw new OrgError("sheetLink");
      const file = await fetchSheet(wanted, org.id, t("sheet.name"));
      if (!ref.current) return; // closed meanwhile
      org.setSheetUrl(wanted.url);
      onLinked(file);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const importSteps = (
    <>
      <li>
        <button onClick={onExport}>{t("sheet.export")}</button>
      </li>
      <li>{t(link ? "sheet.import" : "sheet.importNew")}</li>
      <li>{t("sheet.importOptions")}</li>
    </>
  );

  return (
    <dialog
      ref={ref}
      className="csv-dialog sheet-dialog"
      aria-labelledby="sheet-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <h2 id="sheet-title">{t(link ? "sheet.name" : "sheet.linkTitle")}</h2>
      <div className="csv-body">
        {link ? (
          <>
            <p>
              <a href={link.url} target="_blank" rel="noreferrer">
                {t("sheet.open")}
              </a>
              {loaded && <span className="muted"> · {t("sheet.loadedAt", { time: formatDateTime(loaded.time) })}</span>}
            </p>
            <h3 className="label">{t("sheet.updateTitle")}</h3>
            <p>{t("sheet.updateWhy")}</p>
            <ol>{importSteps}</ol>
            <p className="sheet-warning">{t("sheet.updateWarning")}</p>
          </>
        ) : (
          <>
            <p>{t("sheet.intro")}</p>
            <ol>
              {importSteps}
              <li>{t("sheet.share")}</li>
              <li>
                <label htmlFor="sheet-link">{t("sheet.paste")}</label>
                <form
                  className="assign"
                  onSubmit={(e) => {
                    e.preventDefault();
                    // Through the button, which asks for a missing name first.
                    e.currentTarget.querySelector<HTMLButtonElement>("[data-edit]")!.click();
                  }}
                >
                  <input id="sheet-link" value={text} placeholder="https://docs.google.com/spreadsheets/d/…" onChange={(e) => setText(e.target.value)} />
                  <button type="button" className="primary" data-edit disabled={busy || !text.trim()} onClick={connect}>
                    {t(busy ? "sheet.reading" : "sheet.link")}
                  </button>
                </form>
                {error && (
                  <p className="error" role="alert">
                    {error}
                  </p>
                )}
              </li>
            </ol>
          </>
        )}
        <p className="sheet-warning">{t("sheet.public")}</p>
      </div>
      <div className="row">
        {link && (
          <>
            <button className="primary" onClick={onRefresh}>
              {t("sheet.refresh")}
            </button>
            <button data-edit title={t("sheet.unlinkHint")} onClick={() => org.setSheetUrl("")}>
              {t("sheet.unlink")}
            </button>
          </>
        )}
        <button onClick={onClose}>{t("sheet.close")}</button>
      </div>
    </dialog>
  );
}
