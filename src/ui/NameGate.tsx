// Asks for a name before the first edit, since the change log shows who made
// each change. Declining is remembered until the page is loaded again.

import { useEffect, useRef, useState, type ReactNode, type SyntheticEvent } from "react";
import { flushSync } from "react-dom";
import { t } from "../i18n";

/** Continues what was interrupted; the name is empty if none was given. */
type Resume = (name: string) => void;

let declined = false;

export interface NameGate {
  /** Runs `resume` now, or after asking for the missing name. */
  ask: (resume: Resume) => void;
  /** True while there is no name and the person has not declined to give one. */
  needed: () => boolean;
  dialog: ReactNode;
}

export function useNameGate(author: string, onAuthorChange: (name: string) => void): NameGate {
  const [pending, setPending] = useState<{ resume: Resume } | null>(null);
  const authorRef = useRef(author);
  authorRef.current = author;

  const needed = () => !authorRef.current && !declined;
  const finish = (name: string) => {
    if (!pending) return;
    // Applied at once, so that the edit that continues already has the name.
    flushSync(() => {
      if (name) onAuthorChange(name);
      else declined = true;
      setPending(null);
    });
    pending.resume(name);
  };

  return {
    ask: (resume) => (needed() ? setPending({ resume }) : resume(authorRef.current)),
    needed,
    dialog: pending && <NameDialog onDone={finish} />,
  };
}

function NameDialog({ onDone }: { onDone: (name: string) => void }) {
  const [name, setName] = useState("");
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current!.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      className="name-dialog"
      aria-labelledby="name-dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        onDone("");
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) onDone(name.trim());
        }}
      >
        <h2 id="name-dialog-title">{t("name.title")}</h2>
        <p>{t("name.why")}</p>
        <label className="field">
          <span className="label">{t("editor.yourName")}</span>
          <input autoFocus autoComplete="name" value={name} placeholder={t("lib.yourNamePlaceholder")} onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="row">
          <button type="submit" className="primary" disabled={!name.trim()}>
            {t("name.save")}
          </button>
          <button type="button" onClick={() => onDone("")}>
            {t("name.skip")}
          </button>
        </div>
      </form>
    </dialog>
  );
}

const FIELDS = "input, textarea, select";

/**
 * Handlers for the editor's root element that ask for the name when an edit
 * starts: entering a field in a panel, pressing a control marked `data-edit`,
 * or dragging a row. Asking before anything is typed means no text is lost.
 */
export function editCapture(gate: NameGate) {
  const stop = (e: SyntheticEvent, resume: Resume) => {
    e.preventDefault();
    e.stopPropagation();
    gate.ask(resume);
  };
  const field = (e: SyntheticEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>(FIELDS);
    return el?.closest(".pane") && !el.closest("[data-no-edit]") ? el : null;
  };
  const enterField = (e: SyntheticEvent) => {
    if (!gate.needed()) return;
    const el = field(e);
    if (el) stop(e, () => el.focus());
  };
  return {
    // Before the focus moves, so that a select does not open its list.
    onMouseDownCapture: enterField,
    onFocusCapture: enterField,
    onClickCapture: (e: SyntheticEvent) => {
      if (!gate.needed()) return;
      const target = e.target as HTMLElement;
      const el = target.closest<HTMLElement>("[data-edit]");
      // In rendered notes, links open and selected text can be copied.
      if (!el || target.closest("a") || (el.tagName !== "BUTTON" && getSelection()?.toString())) return;
      stop(e, () => el.click());
    },
    onDragStartCapture: (e: SyntheticEvent) => {
      if (gate.needed() && (e.target as HTMLElement).closest?.(".outline")) stop(e, () => {});
    },
  };
}
