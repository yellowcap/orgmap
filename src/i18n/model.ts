// Translations for things that come from the data model: change-log messages
// and errors.

import { OrgError, type LogMessage } from "../model/org";
import { en } from "./en";
import { formatDateTime, t, tp, type MessageKey, type Values } from "./index";

/** Renders a change-log message in the current language. */
export function formatLog(m: LogMessage): string {
  // Entries written by earlier versions as English sentences.
  if (m.key === "text") return String(m.values?.text ?? "");
  const values: Values = {};
  for (const [name, v] of Object.entries(m.values ?? {})) {
    if (typeof v === "object") values[name] = formatLog(v);
    else if (name === "time" && typeof v === "number") values[name] = formatDateTime(v);
    else values[name] = v === "" ? t("log.untitled") : v;
  }
  const key = `log.${m.key}`;
  if (key in en) return t(key as MessageKey, values);
  if (`${key}.other` in en) return tp(key, Number(values.n ?? 0), values);
  // Written by a newer version that knows more kinds of change.
  return m.key;
}

export function errorMessage(e: unknown): string {
  if (e instanceof OrgError) return t(`error.${e.code}`);
  return e instanceof Error ? e.message : String(e);
}
