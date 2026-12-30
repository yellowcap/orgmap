import { useState, useSyncExternalStore } from "react";
import { getSetting, setSetting } from "../settings";
import type { OrgDoc, OrgView } from "../model/org";
import type { SyncSession } from "../sync/session";

/** Re-renders whenever the document changes (local edits, undo, merges). */
export function useOrgView(org: OrgDoc): OrgView {
  return useSyncExternalStore(
    (cb) => org.subscribe(cb),
    () => org.view(),
  );
}

const AUTHOR_KEY = "orgmap.author";

export function useAuthor(): [string, (name: string) => void] {
  const [author, setAuthor] = useState(() => getSetting(AUTHOR_KEY) ?? "");
  const update = (name: string) => {
    setAuthor(name);
    setSetting(AUTHOR_KEY, name);
  };
  return [author, update];
}

/** An on/off choice remembered in this browser. */
export function useStoredFlag(key: string, initial: boolean): [boolean, () => void] {
  const [on, setOn] = useState(() => (getSetting(key) ?? (initial ? "1" : "0")) === "1");
  const toggle = () => {
    setOn(!on);
    setSetting(key, on ? "0" : "1");
  };
  return [on, toggle];
}

const NO_SESSION = { peers: [], error: null };

/** Live session state; empty when not sharing. */
export function useSessionState(session: SyncSession | null): SyncSession["state"] {
  return useSyncExternalStore(
    (cb) => session?.subscribe(cb) ?? (() => {}),
    () => session?.state ?? NO_SESSION,
  );
}
