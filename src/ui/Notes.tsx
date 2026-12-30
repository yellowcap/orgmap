// Free-form notes in Markdown: rendered to read, a text box with a small
// toolbar to write. Saved when leaving the editor, as one change.

import { useEffect, useRef, useState } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { t } from "../i18n";

// Notes can come from other people's files or a live session. react-markdown
// ignores raw HTML and unsafe link targets. Images become links, so opening a
// map never loads anything from elsewhere.
const COMPONENTS: Components = {
  a: ({ href, children }) => (
    <a href={href || undefined} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  ),
  img: ({ src, alt }) => (
    <a href={typeof src === "string" ? src : undefined} target="_blank" rel="noopener noreferrer">
      {alt || t("notes.image")}
    </a>
  ),
};

interface Props {
  value: string;
  readOnly: boolean;
  onCommit: (value: string) => void;
}

export function Notes({ value, readOnly, onCommit }: Props) {
  const [draft, setDraft] = useState<string | null>(null); // null while reading
  const root = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const editing = draft !== null && !readOnly;

  const save = () => {
    if (draft !== null && draft.trim() !== value) onCommit(draft.trim());
  };
  const finish = () => {
    save();
    setDraft(null);
  };

  useEffect(() => {
    if (!editing) return;
    const el = area.current!;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [editing]);

  // Do not lose a long text when the tab is closed while writing.
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    const onHide = () => document.visibilityState === "hidden" && saveRef.current();
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, []);

  /** Replaces a range as if typed, so the browser's own undo keeps working. */
  const replace = (from: number, to: number, text: string, select: [number, number]) => {
    const el = area.current!;
    el.focus();
    el.setSelectionRange(from, to);
    document.execCommand("insertText", false, text);
    el.setSelectionRange(...select);
  };

  const wrap = (mark: string) => {
    const { selectionStart: a, selectionEnd: b, value: v } = area.current!;
    replace(a, b, mark + v.slice(a, b) + mark, [a + mark.length, b + mark.length]);
  };

  const link = () => {
    const { selectionStart: a, selectionEnd: b, value: v } = area.current!;
    const label = v.slice(a, b) || t("notes.linkText");
    const url = a + label.length + 3;
    replace(a, b, `[${label}](https://)`, [url, url + "https://".length]);
  };

  /** Adds a prefix to each selected line, or removes it if all have it. */
  const prefix = (mark: string) => {
    const { selectionStart: a, selectionEnd: b, value: v } = area.current!;
    const from = v.lastIndexOf("\n", a - 1) + 1;
    const end = v.indexOf("\n", b);
    const to = end < 0 ? v.length : end;
    const lines = v.slice(from, to).split("\n");
    const on = lines.every((l) => l.startsWith(mark));
    const text = lines.map((l) => (on ? l.slice(mark.length) : mark + l)).join("\n");
    if (text) replace(from, to, text, lines.length > 1 ? [from, from + text.length] : [from + text.length, from + text.length]);
    else document.execCommand("delete");
  };

  const tools: [string, string, () => void][] = [
    ["B", t("notes.bold"), () => wrap("**")],
    ["I", t("notes.italic"), () => wrap("_")],
    ["H", t("notes.heading"), () => prefix("## ")],
    ["•", t("notes.list"), () => prefix("- ")],
    ["↗", t("notes.link"), link],
  ];

  return (
    <div
      className="notes"
      ref={root}
      onBlur={(e) => {
        if (!editing || root.current?.contains(e.relatedTarget)) return;
        // Switching to another window keeps the focus here: save, but stay in the editor.
        if (root.current?.contains(document.activeElement)) save();
        else finish();
      }}
    >
      <div className="notes-head">
        <span className="label">{t("vocab.notes")}</span>
        {editing ? (
          // Pressing a tool must not take the focus from the text.
          <span className="notes-tools" onMouseDown={(e) => e.preventDefault()}>
            {tools.map(([icon, title, run]) => (
              <button key={icon} className={`ghost tool-${icon}`} title={title} aria-label={title} onClick={run}>
                {icon}
              </button>
            ))}
            <button className="ghost" onClick={finish}>
              {t("notes.done")}
            </button>
          </span>
        ) : (
          !readOnly && (
            <button className="ghost" data-edit onClick={() => setDraft(value)}>
              {t("notes.edit")}
            </button>
          )
        )}
      </div>
      {editing ? (
        <textarea
          ref={area}
          value={draft}
          rows={Math.max(8, draft.split("\n").length + 1)}
          placeholder={t("notes.placeholder")}
          aria-label={t("vocab.notes")}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            const mod = e.metaKey || e.ctrlKey;
            const key = e.key.toLowerCase();
            if (e.key === "Escape" || (mod && e.key === "Enter")) finish();
            else if (mod && key === "b") wrap("**");
            else if (mod && key === "i") wrap("_");
            else return;
            e.preventDefault();
          }}
        />
      ) : (
        <div
          className={`md ${readOnly ? "" : "editable"}`}
          data-edit={readOnly ? undefined : ""}
          onClick={(e) => {
            // Links open and selected text can be copied; any other click edits.
            if (readOnly || (e.target as HTMLElement).closest("a") || getSelection()?.toString()) return;
            setDraft(value);
          }}
        >
          {value ? (
            <Markdown remarkPlugins={[remarkGfm]} components={COMPONENTS}>
              {value}
            </Markdown>
          ) : (
            !readOnly && <p className="notes-empty">{t("notes.placeholder")}</p>
          )}
        </div>
      )}
    </div>
  );
}
