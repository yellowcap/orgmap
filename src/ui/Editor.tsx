import { useEffect, useMemo, useRef, useState } from "react";
import type { TreeID } from "loro-crdt";
import { OrgError, type HistoryEntry, type OrgDoc, type OrgView } from "../model/org";
import { formatDateTime, t } from "../i18n";
import { errorMessage, formatLog } from "../i18n/model";
import { LanguagePicker } from "./LanguagePicker";
import { previewSheet, toCSV, type CsvFile } from "../model/csv";
import { fileBaseName, toJSON } from "../model/export";
import { fetchSheet, parseSheetLink } from "../model/sheet";
import { download, pickFile } from "./files";
import { CsvDialog } from "./CsvDialog";
import { SheetDialog } from "./SheetDialog";
import { autosave, importFile, isCsv, readCsvFile } from "./io";
import { GitHubIcon, HistoryIcon, RedoIcon, RefreshIcon, SaveIcon, UndoIcon } from "./icons";
import { TextField } from "./fields";
import { SOURCE_URL } from "./links";
import { PlanView } from "./PlanView";
import { IndexSearch } from "./IndexPanel";
import { Outline } from "./Outline";
import { Inspector } from "./Inspector";
import { PeoplePanel } from "./PeoplePanel";
import { PartnerPage, PartnersPanel } from "./PartnersPanel";
import { Profile } from "./Profile";
import { HistoryPanel } from "./HistoryPanel";
import { OrgOverview, TitleBlock } from "./TitleBlock";
import { TopbarMenu } from "./TopbarMenu";
import { LivePanel } from "./LivePanel";
import { editCapture, useNameGate } from "./NameGate";
import { useOrgView, useSessionState, useStoredFlag } from "./hooks";
import type { SyncSession } from "../sync/session";

/** Who else has a node selected, for markers on the plan and in the outline. */
export type PeerMarks = Map<TreeID, { name: string; colour: string }[]>;

/** The circle the plan zooms to; null is the whole organisation. A new object zooms there again. */
export interface Focus {
  id: TreeID | null;
}

/** What the editor starts with when an organisation was opened from a file. */
export interface Arrival {
  /** An edited CSV file, to be applied. */
  csv?: CsvFile;
  notice?: string;
}

type Tab = "details" | "people" | "partners" | "log";

interface Props {
  org: OrgDoc;
  author: string;
  onAuthorChange: (name: string) => void;
  onClose: () => void;
  onOpen: (org: OrgDoc, arrival: Arrival) => void;
  arrival: Arrival;
  session: SyncSession | null;
  isLive: boolean;
  onGoLive: () => void;
  onStopLive: () => void;
  onNewLink: () => void;
}

export function Editor({ org, author, onAuthorChange, onClose, onOpen, arrival, session, isLive, onGoLive, onStopLive, onNewLink }: Props) {
  const live = useOrgView(org);
  const sessionState = useSessionState(session);
  const [selectedId, setSelectedId] = useState<TreeID | null>(null);
  const [focus, setFocus] = useState<Focus>({ id: null });
  const focusId = focus.id;
  const setFocusId = (id: TreeID | null) => setFocus({ id });
  const [tab, setTab] = useState<Tab>("details");
  // The person whose profile is open; their roles are highlighted on the plan.
  const [personId, setPersonId] = useState<string | null>(null);
  const [partnerId, setPartnerId] = useState<string | null>(null);
  const [preview, setPreview] = useState<HistoryEntry | null>(null);
  const [notice, setNotice] = useState("");
  const [csv, setCsv] = useState<CsvFile | null>(arrival.csv ?? null);
  // What the linked Google Sheet holds, to be loaded into the map.
  const [sheet, setSheet] = useState<CsvFile | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [showOutline, toggleOutline] = useStoredFlag("orgmap.panel.outline", true);
  const [showSide, toggleSide] = useStoredFlag("orgmap.panel.side", true);
  const [showPartners, togglePartners] = useStoredFlag("orgmap.plan.partners", false);
  const gate = useNameGate(author, onAuthorChange);
  const sideRef = useRef<HTMLElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  // While previewing an old version, everything renders read-only from it.
  const previewView = useMemo(() => (preview ? org.viewAt(preview) : null), [org, preview]);
  const view: OrgView = previewView ?? live;
  const readOnly = !!preview;

  // Save locally after each change (also covers changes from peers).
  useEffect(() => autosave(org), [org]);

  // Edits normally ask for a missing name first; this catches any that did not.
  const gateRef = useRef(gate);
  gateRef.current = gate;
  useEffect(() => org.onLocalUpdate(() => gateRef.current.needed() && gateRef.current.ask(() => {})), [org]);

  // Drop selection/focus that no longer exists (removed, undone, restored).
  useEffect(() => {
    if (selectedId && !view.nodes.has(selectedId)) setSelectedId(null);
    if (focusId && !view.nodes.has(focusId)) setFocusId(null);
    if (personId && !view.people.some((p) => p.id === personId)) setPersonId(null);
    if (partnerId && !view.partners.some((p) => p.id === partnerId)) setPartnerId(null);
  }, [view, selectedId, focusId, personId, partnerId]);

  useEffect(() => session?.setSelection(selectedId), [session, selectedId]);

  const peerMarks: PeerMarks = useMemo(() => {
    const m: PeerMarks = new Map();
    for (const p of sessionState.peers) {
      if (!p.selectedId) continue;
      m.set(p.selectedId, [...(m.get(p.selectedId) ?? []), { name: p.name || "…", colour: p.colour }]);
    }
    return m;
  }, [sessionState.peers]);

  // Keyboard undo/redo, unless typing in a field.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest("input, textarea, select") || readOnly) return;
      const key = e.key.toLowerCase();
      if (!(e.metaKey || e.ctrlKey) || (key !== "z" && key !== "y")) return;
      e.preventDefault();
      const redo = key === "y" || e.shiftKey;
      if (redo ? org.canRedo : org.canUndo) gateRef.current.ask(() => (redo ? org.redo() : org.undo()));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [org, readOnly]);

  const noticeTimer = useRef(0);
  const flash = (msg: string, ms = 4000) => {
    setNotice(msg);
    clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(""), ms);
  };
  useEffect(() => {
    if (arrival.notice) flash(arrival.notice);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const select = (id: TreeID | null) => {
    setSelectedId(id);
    if (id) setTab("details");
  };

  /** Selects a node and zooms to the circle it is in. */
  const goTo = (id: TreeID) => {
    select(id);
    const n = view.nodes.get(id);
    const circle = n?.type === "circle" && n.children.length ? n : n?.parentId ? view.nodes.get(n.parentId) : null;
    setFocusId(circle?.parentId ? circle.id : null);
  };

  const showSidePane = () => {
    if (!showSide) toggleSide();
    // On small screens it is far below the plan and the index.
    if (matchMedia("(max-width: 820px)").matches) requestAnimationFrame(() => sideRef.current?.scrollIntoView());
  };

  const openPerson = (id: string) => {
    setPersonId(id);
    setPartnerId(null);
    setTab("people");
    setFocusId(null); // their roles can be anywhere
    showSidePane();
  };

  const openPartner = (id: string) => {
    setPartnerId(id);
    setPersonId(null);
    setTab("partners");
    setFocusId(null);
    showSidePane();
  };

  const exportCsv = (of: OrgView, version: string, delimiter?: string) =>
    // Excel recognises UTF-8 by the byte order mark.
    download(`${fileBaseName(of)}.csv`, "\ufeff" + toCSV(of, version, delimiter), "text/csv");

  const exportAs = (kind: "orgmap" | "json" | "csv" | "svg") => {
    const base = fileBaseName(view);
    if (kind === "orgmap") download(`${base}.orgmap`, org.exportBytes() as BlobPart, "application/octet-stream");
    if (kind === "json") download(`${base}.json`, JSON.stringify(toJSON(view), null, 2), "application/json");
    if (kind === "csv") exportCsv(view, org.versionTag(preview?.frontiers));
    if (kind === "svg" && svgRef.current) {
      download(`${base}-plan.svg`, new XMLSerializer().serializeToString(svgRef.current), "image/svg+xml");
    }
  };

  const sheetLink = parseSheetLink(org.sheetUrl);
  const orgRef = useRef(org);
  orgRef.current = org;

  /** Shows what the sheet would change, or just says that it changes nothing. */
  const offerSheet = (file: CsvFile) => {
    setPreview(null);
    setSheetOpen(false);
    const { changes, warnings } = previewSheet(org, file, true);
    if (changes.length || warnings.length) setSheet(file);
    else flash(t("sheet.same"));
  };

  const refreshSheet = async () => {
    if (!sheetLink || refreshing) return;
    setRefreshing(true);
    try {
      const file = await fetchSheet(sheetLink, org.id, t("sheet.name"));
      if (orgRef.current === org) offerSheet(file);
    } catch (err) {
      setSheetOpen(false); // the message would be behind it
      flash(errorMessage(err), 10_000);
    } finally {
      setRefreshing(false);
    }
  };

  const importMerge = async (accept = ".orgmap,.json,.csv") => {
    const file = await pickFile(accept);
    if (!file) return;
    try {
      if (isCsv(file)) {
        const edited = await readCsvFile(file);
        if (edited.orgId && edited.orgId !== org.id) throw new OrgError("otherOrg");
        setPreview(null);
        setCsv(edited);
        return;
      }
      const { org: result, merged } = await importFile(file, author || t("common.anonymous"));
      if (merged && result.id === org.id) {
        org.merge(result.exportBytes());
        flash(t("editor.merged", { file: file.name }));
      } else {
        onOpen(result, { notice: t(merged ? "editor.mergedOther" : "editor.openedNew", { file: file.name }) });
      }
    } catch (err) {
      flash(t("lib.openError", { file: file.name, error: errorMessage(err) }));
    }
  };

  const selected = selectedId ? view.nodes.get(selectedId) ?? null : null;
  const person = view.people.find((p) => p.id === personId);
  const partner = view.partners.find((p) => p.id === partnerId);
  const partnersOnPlan = showPartners && view.partners.length > 0;
  const focusName = focusId ? view.nodes.get(focusId)?.name : undefined;

  return (
    <div className="editor" {...editCapture(gate)}>
      <header className="topbar">
        <button className="wordmark small link" onClick={onClose} title={t("editor.back")}>
          orgmap
        </button>
        <span className="org-name">{live.root?.name}</span>
        <div className="topbar-actions">
          <IndexSearch
            view={view}
            personId={tab === "people" ? personId : null}
            partnerId={tab === "partners" ? partnerId : null}
            selectedId={tab === "details" ? selectedId : null}
            onOpenPerson={openPerson}
            onOpenPartner={openPartner}
            onOpenNode={(id) => {
              goTo(id);
              showSidePane();
            }}
          />
          <button
            className="icon-button"
            aria-label={t("editor.undo")}
            disabled={readOnly || !org.canUndo}
            data-edit
            onClick={() => org.undo()}
            title={org.canUndo ? t("editor.undoTitle", { what: formatLog(org.undoLabel) }) : t("editor.nothingToUndo")}
          >
            <UndoIcon />
          </button>
          <button
            className="icon-button"
            aria-label={t("editor.redo")}
            disabled={readOnly || !org.canRedo}
            data-edit
            onClick={() => org.redo()}
            title={org.canRedo ? t("editor.redoTitle", { what: formatLog(org.redoLabel) }) : t("editor.nothingToRedo")}
          >
            <RedoIcon />
          </button>
          <TopbarMenu live={!isLive ? null : sessionState.peers.length ? "ok" : "waiting"}>
            {(close) => (
              <>
                {sheetLink && (
                  <button
                    className="icon-button"
                    aria-label={t("sheet.refresh")}
                    aria-busy={refreshing}
                    disabled={readOnly || refreshing}
                    onClick={() => {
                      close();
                      refreshSheet();
                    }}
                    title={t("sheet.refresh")}
                  >
                    <RefreshIcon />
                    <span className="item-label">{t("sheet.refresh")}</span>
                  </button>
                )}
                <details className="menu">
                  <summary className="icon-button" title={t("file.menu")} aria-label={t("file.menu")}>
                    <SaveIcon />
                    <span className="item-label">{t("file.menu")}</span>
                  </summary>
                  <div
                    className="menu-body file-body"
                    onClick={(e) => {
                      (e.currentTarget.parentElement as HTMLDetailsElement).removeAttribute("open");
                      if ((e.target as HTMLElement).closest("button")) close();
                    }}
                  >
                    <span className="label">{t("file.takeHome")}</span>
                    <button onClick={() => exportAs("orgmap")}>{t("file.saveOrgmap")}</button>
                    <span className="label">{t("file.handOver")}</span>
                    <button onClick={() => exportAs("json")}>{t("file.json")}</button>
                    <button onClick={() => exportAs("csv")}>{t("file.csv")}</button>
                    <button onClick={() => exportAs("svg")}>{t("file.svg")}</button>
                    <button onClick={() => window.print()}>{t("file.print")}</button>
                    <span className="label">{t("file.bringIn")}</span>
                    <button onClick={() => importMerge()}>{t("file.openMerge")}</button>
                    <button onClick={() => importMerge(".csv,.tsv,.txt")}>{t("file.applyCsv")}</button>
                    <button onClick={() => setSheetOpen(true)}>{t(sheetLink ? "sheet.manage" : "sheet.menu")}</button>
                  </div>
                </details>
                <LivePanel
                  orgId={org.id}
                  author={author}
                  session={session}
                  isLive={isLive}
                  onGoLive={onGoLive}
                  onStopLive={onStopLive}
                  onNewLink={onNewLink}
                />
                <label className="author">
                  <span className="label">{t("editor.you")}</span>
                  <TextField value={author} placeholder={t("editor.yourName")} onCommit={onAuthorChange} aria-label={t("editor.yourName")} />
                </label>
                <LanguagePicker />
                {/* In a new tab, so that the map and a live session stay open. */}
                <a className="icon-button source-link" href={SOURCE_URL} target="_blank" rel="noopener" onClick={close} title={t("lib.source")} aria-label={t("lib.source")}>
                  <GitHubIcon />
                  <span className="item-label">{t("lib.source")}</span>
                </a>
              </>
            )}
          </TopbarMenu>
        </div>
      </header>

      {preview && (
        <div className="preview-bar">
          <span>
            {t(preview.author ? "preview.viewingBy" : "preview.viewing", {
              what: formatLog(preview.message),
              time: formatDateTime(preview.time),
              author: preview.author,
            })}
          </span>
          <button
            className="primary"
            data-edit
            onClick={() => {
              org.restore(preview);
              setPreview(null);
              flash(t("preview.restored"));
            }}
          >
            {t("preview.restore")}
          </button>
          <button onClick={() => setPreview(null)}>{t("preview.back")}</button>
        </div>
      )}

      <main className={`workspace ${showOutline ? "" : "no-outline"} ${showSide ? "" : "no-side"}`}>
        <aside className="pane outline-pane">
          <h2 className="pane-title">{t("outline.title")}</h2>
          <div className="pane-scroll">
            <Outline view={view} org={org} readOnly={readOnly} selectedId={selectedId} peerMarks={peerMarks} onSelect={goTo} />
          </div>
        </aside>

        <section className="plan-pane">
          <PlanView
            ref={svgRef}
            view={view}
            selectedId={selectedId}
            focus={focus}
            highlightPersonId={personId}
            peerMarks={peerMarks}
            showPartners={partnersOnPlan}
            activePartnerId={tab === "partners" ? partnerId : null}
            activeRoleId={tab === "details" ? selectedId : null}
            onSelect={(id) => {
              select(id);
              if (!id) setPartnerId(null);
            }}
            onOpenPartner={openPartner}
            onFocus={setFocusId}
          />
          {view.partners.length > 0 && (
            <button
              className="partner-switch"
              role="switch"
              aria-checked={showPartners}
              title={t("partners.show")}
              onClick={() => {
                togglePartners();
                // Partners are around the whole organisation; without them, back to a snug view.
                setFocusId(showPartners ? focusId : null);
              }}
            >
              <i />
              {t("vocab.partners")}
            </button>
          )}
          <PanelToggle side="left" open={showOutline} label={t(showOutline ? "panel.hideOutline" : "panel.showOutline")} onToggle={toggleOutline} />
          <PanelToggle side="right" open={showSide} label={t(showSide ? "panel.hideSide" : "panel.showSide")} onToggle={toggleSide} />
          <Legend partners={partnersOnPlan} />
          <TitleBlock view={view} live={live} org={org} focusName={focusName} preview={preview} />
        </section>

        <aside className="pane side-pane" ref={sideRef}>
          <nav className="tabs" role="tablist">
            {(["details", "people", "partners"] as const).map((id) => (
              <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? "on" : ""} onClick={() => setTab(id)}>
                {t(`tab.${id}`)}
                {id !== "details" && <span className="tab-count"> ({view[id].length})</span>}
              </button>
            ))}
            {/* Rarely needed, so only an icon. */}
            <button
              role="tab"
              aria-selected={tab === "log"}
              aria-label={t("tab.log")}
              title={t("tab.log")}
              className={`icon-tab ${tab === "log" ? "on" : ""}`}
              onClick={() => setTab("log")}
            >
              <HistoryIcon />
            </button>
          </nav>
          <div className="tab-body">
            {tab === "details" &&
              (selected ? (
                <Inspector key={selected.id} org={org} view={view} node={selected} readOnly={readOnly} onSelect={select} onOpenPerson={openPerson} onOpenPartner={openPartner} />
              ) : (
                <>
                  <OrgOverview view={view} live={live} org={org} preview={preview} />
                  <p className="muted hint">{t("editor.selectHint")}</p>
                </>
              ))}
            {tab === "people" &&
              (person ? (
                <Profile key={person.id} org={org} view={view} person={person} readOnly={readOnly} onBack={() => setPersonId(null)} onSelectNode={select} />
              ) : (
                <PeoplePanel org={org} view={view} readOnly={readOnly} onOpen={openPerson} />
              ))}
            {tab === "partners" &&
              (partner ? (
                <PartnerPage key={partner.id} org={org} view={view} partner={partner} readOnly={readOnly} onBack={() => setPartnerId(null)} onSelectNode={select} />
              ) : (
                <PartnersPanel org={org} view={view} readOnly={readOnly} onOpen={openPartner} />
              ))}
            {tab === "log" && <HistoryPanel org={org} live={live} preview={preview} onPreview={setPreview} />}
          </div>
        </aside>
      </main>

      {csv && (
        <CsvDialog
          org={org}
          live={live}
          file={csv}
          onClose={(applied) => {
            setCsv(null);
            if (applied) flash(t("csv.applied", { file: csv.name }));
          }}
        />
      )}

      {sheet && (
        <CsvDialog
          org={org}
          live={live}
          file={sheet}
          sheet
          onClose={(applied) => {
            setSheet(null);
            if (applied) flash(t("sheet.applied"));
          }}
        />
      )}
      {sheetOpen && (
        <SheetDialog
          org={org}
          onExport={() => exportCsv(live, org.versionTag(), ",")}
          onRefresh={refreshSheet}
          onLinked={offerSheet}
          onClose={() => setSheetOpen(false)}
        />
      )}

      {gate.dialog}
      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
    </div>
  );
}

/** Handle on the edge of the plan that hides or shows the panel next to it. */
function PanelToggle({ side, open, label, onToggle }: { side: "left" | "right"; open: boolean; label: string; onToggle: () => void }) {
  return (
    <button className={`panel-toggle ${side}`} onClick={onToggle} title={label} aria-label={label}>
      {(side === "left") === open ? "‹" : "›"}
    </button>
  );
}

function Legend({ partners }: { partners: boolean }) {
  return (
    <div className="legend" aria-hidden="true">
      <span className="label">{t("legend.title")}</span>
      <svg width="34" height="10">
        <line x1="0" y1="5" x2="34" y2="5" stroke="#111" strokeWidth="1.4" />
      </svg>
      <span>{t("vocab.circle")}</span>
      <svg width="34" height="10">
        <line x1="0" y1="5" x2="34" y2="5" stroke="#333" strokeWidth="0.8" />
      </svg>
      <span>{t("vocab.role")}</span>
      {partners && (
        <>
          <svg width="34" height="10">
            <line x1="0" y1="5" x2="34" y2="5" stroke="#333" strokeWidth="1" strokeDasharray="5 3" />
          </svg>
          <span>{t("vocab.partner")}</span>
          <svg width="34" height="10">
            <path d="M 0 8 C 14 8 18 2 34 2" fill="none" stroke="#999" strokeWidth="1" />
          </svg>
          <span>{t("legend.connection")}</span>
        </>
      )}
    </div>
  );
}
