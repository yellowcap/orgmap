// A map can be linked to a public Google Sheet that holds its CSV export.
// Orgmap only reads the sheet: Google serves it as CSV to any website, without
// a key or sign-in, if anyone with the link may view it.

import { readCSV, type CsvFile } from "./csv";
import { OrgError } from "./org";

export interface SheetLink {
  /** Where people open the sheet. */
  url: string;
  /** Where its content is read as CSV. */
  csv: string;
  /** The same without the tab, which is the first one. */
  firstTab?: string;
}

/**
 * Reads a link copied from the address bar, from "Share" or from "Publish to
 * the web". The addresses are built again from the ids in it, because a link
 * can also come from others through a file or a live session.
 */
export function parseSheetLink(text: string): SheetLink | null {
  const m = text.trim().match(/^(?:https?:\/\/)?docs\.google\.com\/(?:a\/[^/?#]+\/)?spreadsheets\/(?:u\/\d+\/)?d\/(e\/)?([\w-]{10,})(?=[/?#]|$)(.*)$/i);
  if (!m) return null;
  const [, published, id, rest] = m;
  const gid = rest.match(/[?#&]gid=(\d+)/)?.[1];
  const base = `https://docs.google.com/spreadsheets/d/${published ? "e/" : ""}${id}`;
  const csv = published ? `${base}/pub?single=true&output=csv` : `${base}/export?format=csv`;
  return {
    url: published ? `${base}/pubhtml${gid ? `?gid=${gid}` : ""}` : `${base}/edit${gid ? `#gid=${gid}` : ""}`,
    csv: gid ? `${csv}&gid=${gid}` : csv,
    ...(gid ? { firstTab: csv } : {}),
  };
}

/** The current content of the sheet that the organisation is, or will be, linked to. */
export async function fetchSheet(link: SheetLink, orgId: string, name: string, get: typeof fetch = fetch): Promise<CsvFile> {
  const load = async (url: string) => {
    let response: Response;
    try {
      response = await get(url, { cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(30_000) });
    } catch {
      // Also when the sheet is not public: Google then redirects to its sign-in page, which browsers block.
      throw new OrgError("sheetAccess");
    }
    if (!response.ok || !/^text\/csv\b/i.test(response.headers.get("content-type") ?? "")) throw new OrgError("sheetAccess");
    return read(name, await response.text());
  };

  let file: CsvFile;
  try {
    file = await load(link.csv);
  } catch (e) {
    if (!link.firstTab) throw e;
    // An import that replaces the whole spreadsheet leaves a new tab with another number.
    const first = await load(link.firstTab).catch(() => null);
    if (first?.orgId !== orgId) throw e;
    file = first;
  }
  if (file.orgId && file.orgId !== orgId) throw new OrgError("sheetOtherOrg");
  return file;
}

function read(name: string, text: string): CsvFile {
  try {
    return readCSV(name, text);
  } catch (e) {
    throw e instanceof OrgError && e.code === "notOrgmapCsv" ? new OrgError("sheetContent") : e;
  }
}
