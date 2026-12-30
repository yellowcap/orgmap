import { OrgDoc, OrgError } from "../model/org";
import { decodeText, fromCSV, readCSV, type CsvFile } from "../model/csv";
import { fromJSON } from "../model/export";
import { loadOrg, updateOrg } from "../model/storage";
import { readBytes } from "./files";

/** Saves the organisation, together with what another tab has saved of it meanwhile. */
export function persist(org: OrgDoc): Promise<void> {
  return updateOrg(org.id, (stored) => {
    try {
      if (stored) org.merge(stored.bytes);
    } catch {
      // The stored copy cannot be read; replace it.
    }
    return { id: org.id, name: org.view().root?.name ?? "", updatedAt: Date.now(), bytes: org.exportBytes() };
  });
}

export const isCsv = (file: File) => /\.(csv|tsv|txt)$/i.test(file.name);

export async function readCsvFile(file: File): Promise<CsvFile> {
  return readCSV(file.name, decodeText(await readBytes(file)));
}

/**
 * Opens a CSV file outside an organisation: the one it was exported from, with
 * the edits still to be applied, or else a new one made from it.
 */
export async function openCsv(file: File, author: string): Promise<{ org: OrgDoc; csv?: CsvFile }> {
  const csv = await readCsvFile(file);
  const stored = csv.orgId ? await loadOrg(csv.orgId) : undefined;
  if (stored) return { org: OrgDoc.fromBytes(stored.bytes, author), csv };
  const { org } = fromCSV(csv, author);
  await persist(org);
  return { org };
}

function parseJSON(text: string) {
  try {
    return JSON.parse(text);
  } catch {
    throw new OrgError("notOrgmapJson");
  }
}

/**
 * Opens an `.orgmap` or JSON file. An `.orgmap` of an organisation already in
 * the library is merged into it, so edits made elsewhere are combined.
 */
export async function importFile(file: File, author: string): Promise<{ org: OrgDoc; merged: boolean }> {
  if (file.name.toLowerCase().endsWith(".json")) {
    const org = fromJSON(parseJSON(await file.text()), author);
    await persist(org);
    return { org, merged: false };
  }
  const bytes = await readBytes(file);
  const incoming = OrgDoc.fromBytes(bytes, author);
  const stored = await loadOrg(incoming.id);
  if (!stored) {
    await persist(incoming);
    return { org: incoming, merged: false };
  }
  const existing = OrgDoc.fromBytes(stored.bytes, author);
  existing.merge(bytes);
  await persist(existing);
  return { org: existing, merged: true };
}

/**
 * Saves after every change without waiting: one write at a time, and a
 * follow-up write if changes arrived meanwhile. Also saves when the page is
 * hidden, so closing or reloading the tab does not lose the last edit.
 */
export function autosave(org: OrgDoc): () => void {
  let saving = false;
  let dirty = false;
  const save = async () => {
    if (!org.ready) return;
    if (saving) {
      dirty = true;
      return;
    }
    saving = true;
    try {
      do {
        dirty = false;
        await persist(org);
      } while (dirty);
    } finally {
      saving = false;
    }
  };
  const onHide = () => document.visibilityState === "hidden" && void save();
  const stop = org.subscribe(() => void save());
  document.addEventListener("visibilitychange", onHide);
  window.addEventListener("pagehide", onHide);
  return () => {
    stop();
    document.removeEventListener("visibilitychange", onHide);
    window.removeEventListener("pagehide", onHide);
  };
}
