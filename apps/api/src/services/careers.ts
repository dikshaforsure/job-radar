import { sql, eq, inArray } from "drizzle-orm";
import readXlsxFile from "read-excel-file/node";
import { boardTokenGuesses } from "@jobradar/shared";
import { detectBoardsInHtml, detectFromUrl, detectPlatformLabel, fetchBoard, findCareerLinks, parseJsonLdJobs, type BoardRef } from "@jobradar/ats";
import { db } from "../db/client.js";
import { careerImportRows, careerImports, companyDirectory, type ImportRowStatus } from "../db/schema.js";
import { HttpError } from "../lib/http.js";
import { logger } from "../lib/logger.js";
import { safeFetchText, UnsafeUrlError } from "../lib/safeFetch.js";
import { syncDirectory } from "./directory.js";
import { addCompany, upsertPostings } from "./jobs.js";

// ---------------------------------------------------------------- parsing the sheet

export interface SheetRow {
  rowNumber: number;
  companyName: string | null;
  url: string | null;
}

const NAME_HEAD = /^(company|company name|name|organi[sz]ation|employer|org)$/i;
const URL_HEAD = /(url|link|career|careers|website|site|page|portal|domain)/i;
const looksLikeUrl = (v: string) => /^(https?:\/\/)?([a-z0-9-]+\.)+[a-z]{2,}(\/\S*)?$/i.test(v.trim());

/** Minimal RFC 4180 CSV reader (quotes, escaped quotes, CRLF). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (q) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** Find the company and URL columns by header name, or by content when there is no header. */
export function rowsFromTable(table: unknown[][]): SheetRow[] {
  const cells = table.map((r) => r.map((c) => (c == null ? "" : String(c).trim())));
  let headerIdx = -1;
  let urlCol = -1;
  let nameCol = -1;
  for (let i = 0; i < Math.min(5, cells.length); i++) {
    const r = cells[i]!;
    const u = r.findIndex((c) => URL_HEAD.test(c) && !looksLikeUrl(c));
    if (u >= 0) {
      headerIdx = i;
      urlCol = u;
      nameCol = r.findIndex((c, j) => j !== u && NAME_HEAD.test(c));
      break;
    }
  }
  if (urlCol < 0) {
    // No header: the URL column is the one with the most URL-looking cells.
    const width = Math.max(0, ...cells.map((r) => r.length));
    let best = 0;
    for (let j = 0; j < width; j++) {
      const n = cells.filter((r) => r[j] && looksLikeUrl(r[j]!)).length;
      if (n > best) {
        best = n;
        urlCol = j;
      }
    }
    if (urlCol < 0) return [];
    nameCol = urlCol === 0 ? (width > 1 ? 1 : -1) : 0;
  }
  const out: SheetRow[] = [];
  for (let i = headerIdx + 1; i < cells.length; i++) {
    const r = cells[i]!;
    if (!r.some(Boolean)) continue;
    out.push({ rowNumber: i + 1, companyName: nameCol >= 0 ? r[nameCol] || null : null, url: r[urlCol] || null });
  }
  return out;
}

export function normalizeImportUrl(raw: string | null): string | null {
  if (!raw) return null;
  let v = raw.trim().replace(/\s+/g, "");
  if (!/^https?:\/\//i.test(v)) v = `https://${v.replace(/^\/+/, "")}`;
  try {
    const u = new URL(v);
    if (!/^https?:$/.test(u.protocol) || !u.hostname.includes(".")) return null;
    u.hash = "";
    return u.toString();
  } catch {
    return null;
  }
}

export const MAX_IMPORT_ROWS = 2000;

export async function readSheet(buf: Buffer, fileName: string): Promise<SheetRow[]> {
  const isXlsx = buf[0] === 0x50 && buf[1] === 0x4b; // "PK": a zip, so .xlsx
  if (isXlsx) {
    const sheets = await readXlsxFile(buf).catch(() => null);
    if (!sheets) throw new HttpError(422, "That spreadsheet couldn't be read. Save it as .xlsx or .csv and try again.", "bad_file");
    return rowsFromTable(sheets as unknown as unknown[][]);
  }
  if (!/\.(csv|txt)$/i.test(fileName) && buf.includes(0)) throw new HttpError(422, "Upload an .xlsx or .csv file.", "bad_file");
  return rowsFromTable(parseCsv(buf.toString("utf8").replace(/^﻿/, "")));
}

export async function createImport(fileName: string, rows: SheetRow[], createdBy: string | null) {
  if (!rows.length) throw new HttpError(422, "No career page links were found in that file. Add a column named URL or Careers.", "empty_file");
  if (rows.length > MAX_IMPORT_ROWS) throw new HttpError(422, `That file has ${rows.length} rows; the limit is ${MAX_IMPORT_ROWS}.`, "too_many_rows");
  const seen = new Set<string>();
  const values = rows.map((r) => {
    const url = normalizeImportUrl(r.url);
    const key = url?.toLowerCase().replace(/\/$/, "");
    let status: ImportRowStatus = "pending";
    let message: string | null = null;
    if (!url) {
      status = "invalid";
      message = "Not a web address.";
    } else if (seen.has(key!)) {
      status = "duplicate";
      message = "Same link appears earlier in the file.";
    }
    if (key) seen.add(key);
    return { rowNumber: r.rowNumber, companyName: r.companyName?.slice(0, 200) ?? null, url: (url ?? r.url ?? "").slice(0, 2000), status, message };
  });
  return db.transaction(async (tx) => {
    const [imp] = await tx.insert(careerImports).values({ fileName: fileName.slice(0, 200), total: values.length, createdBy }).returning();
    for (let i = 0; i < values.length; i += 500) await tx.insert(careerImportRows).values(values.slice(i, i + 500).map((v) => ({ ...v, importId: imp!.id })));
    return { id: imp!.id, total: values.length, invalid: values.filter((v) => v.status === "invalid").length, duplicates: values.filter((v) => v.status === "duplicate").length };
  });
}

// ---------------------------------------------------------------- discovery

export interface DiscoveryResult {
  status: Exclude<ImportRowStatus, "pending" | "working" | "duplicate" | "invalid">;
  platform: string | null;
  companyId: number | null;
  jobsFound: number;
  message: string;
}

async function trackBoard(ref: BoardRef, name: string | null, addedBy: string | null, careersUrl: string) {
  const res = await fetchBoard(ref);
  if (res.status !== "ok") return null;
  const company = await addCompany(ref, name || res.postings[0]?.companyName || ref.token, addedBy, { careersUrl, platform: ref.ats });
  const { ids } = await upsertPostings(res.postings, { companyId: company.id, companyName: company.name, boardToken: ref.token, addedBy });
  return { company, jobs: ids.length };
}

/**
 * Turn one careers-page link into tracked jobs: a known ATS board, an ATS embedded in the page,
 * schema.org JobPosting data, or (one hop) the site's own careers link. Unknown platforms are
 * labelled so the admin can see what's left to support.
 */
const PUBLIC_ATS = new Set(["greenhouse", "lever", "ashby", "workable", "smartrecruiters", "keka"]);

export async function discoverCareerPage(url: string, companyName: string | null, addedBy: string | null, depth = 0, hint: { ats?: string | null } = {}): Promise<DiscoveryResult> {
  const d = detectFromUrl(url);
  if (d.board) {
    const t = await trackBoard(d.board, companyName, addedBy, url);
    if (!t) return { status: "failed", platform: d.board.ats, companyId: null, jobsFound: 0, message: `The ${d.board.ats} board "${d.board.token}" couldn't be read.` };
    return { status: "tracked", platform: d.board.ats, companyId: t.company.id, jobsFound: t.jobs, message: `Tracking ${t.company.name}'s ${d.board.ats} board.` };
  }

  let page;
  try {
    page = await safeFetchText(url);
  } catch (e) {
    const msg = e instanceof UnsafeUrlError ? e.message : "The page didn't load.";
    return { status: "failed", platform: detectPlatformLabel(url), companyId: null, jobsFound: 0, message: msg };
  }
  if (page.status >= 400) return { status: "failed", platform: detectPlatformLabel(url), companyId: null, jobsFound: 0, message: `The page returned HTTP ${page.status}.` };

  const fromFinal = detectFromUrl(page.finalUrl);
  if (fromFinal.board && depth < 2) return discoverCareerPage(page.finalUrl, companyName, addedBy, depth + 1);

  for (const ref of detectBoardsInHtml(page.body).slice(0, 3)) {
    const t = await trackBoard(ref, companyName, addedBy, url);
    if (t) return { status: "tracked", platform: ref.ats, companyId: t.company.id, jobsFound: t.jobs, message: `Found an embedded ${ref.ats} board.` };
  }

  const postings = parseJsonLdJobs(page.body, page.finalUrl);
  if (postings.length) {
    const host = new URL(page.finalUrl).hostname.replace(/^www\./, "");
    const company = await addCompany({ ats: "jsonld", token: page.finalUrl }, companyName || postings[0]?.companyName || host, addedBy, { careersUrl: url, platform: detectPlatformLabel(page.finalUrl + page.body) ?? "jsonld" });
    const { ids } = await upsertPostings(postings.slice(0, 200), { companyId: company.id, companyName: company.name, boardToken: null, addedBy });
    return { status: "jsonld", platform: company.platform, companyId: company.id, jobsFound: ids.length, message: `Reading ${ids.length} jobs from the page's structured data every 6 hours.` };
  }

  const platform = detectPlatformLabel(page.finalUrl) ?? detectPlatformLabel(page.body);
  if (depth === 0) {
    for (const link of findCareerLinks(page.body, page.finalUrl).slice(0, 2)) {
      const r = await discoverCareerPage(link, companyName, addedBy, depth + 1);
      if (r.status === "tracked" || r.status === "jsonld") return { ...r, message: `${r.message} (via ${link})` };
      if (r.platform && !platform) return { ...r, message: `${r.message} (via ${link})` };
    }
  }
  // The page names a public ATS but loads it by script (or the directory says which ATS): try the
  // company's likely board names on that ATS. Only then, so a guess can't attach another firm's board.
  const scriptAts = /greenhouse\.io/i.test(page.body) ? "greenhouse" : /jobs\.lever\.co/i.test(page.body) ? "lever" : /ashbyhq\.com/i.test(page.body) ? "ashby" : null;
  const guessAts = (hint.ats ?? scriptAts ?? (platform && PUBLIC_ATS.has(platform) ? platform : null)) as BoardRef["ats"] | null;
  if (depth === 0 && guessAts && companyName) {
    for (const token of boardTokenGuesses(companyName, new URL(page.finalUrl).hostname)) {
      const ref = guessAts === "workday" ? null : ({ ats: guessAts, token } as BoardRef);
      if (!ref) break;
      const t = await trackBoard(ref, companyName, addedBy, url);
      if (t && t.jobs > 0) return { status: "tracked", platform: guessAts, companyId: t.company.id, jobsFound: t.jobs, message: `Found ${companyName}'s ${guessAts} board "${token}".` };
    }
  }
  if (platform) return { status: "unsupported", platform, companyId: null, jobsFound: 0, message: `Runs on ${platform}, which has no public job feed we can read yet.` };
  return { status: "no_jobs", platform: null, companyId: null, jobsFound: 0, message: "No job board or structured job data was found on this page." };
}

// ---------------------------------------------------------------- worker

/** Claim pending rows (and rows stuck in "working" for 15 minutes) without double-processing. */
export async function claimImportRows(limit: number) {
  const r = await db.execute<{ id: number; url: string; company_name: string | null; import_id: number }>(sql`
    update ${careerImportRows} set status = 'working', attempts = attempts + 1, updated_at = now()
    where id in (
      select id from ${careerImportRows}
      where (status = 'pending' or (status = 'working' and updated_at < now() - interval '15 minutes')) and attempts < 3
      order by id for update skip locked limit ${limit}
    )
    returning id, url, company_name, import_id`);
  return r.rows;
}

export async function processImportBatch(limit = 8): Promise<number> {
  const rows = await claimImportRows(limit);
  const creators = new Map<number, string | null>();
  if (rows.length) {
    const imps = await db.select({ id: careerImports.id, createdBy: careerImports.createdBy }).from(careerImports).where(inArray(careerImports.id, [...new Set(rows.map((r) => r.import_id))]));
    for (const i of imps) creators.set(i.id, i.createdBy);
  }
  // The company directory may know which ATS a company uses.
  const hints = new Map<number, string | null>();
  if (rows.length) {
    const ds = await db.select({ rowId: companyDirectory.importRowId, ats: companyDirectory.atsHint }).from(companyDirectory).where(inArray(companyDirectory.importRowId, rows.map((r) => r.id)));
    for (const d of ds) if (d.rowId) hints.set(d.rowId, d.ats);
  }
  // Four at a time: polite to the sites, and a slow page doesn't hold up the batch.
  for (let i = 0; i < rows.length; i += 4) {
    await Promise.all(
      rows.slice(i, i + 4).map(async (row) => {
        let r: DiscoveryResult;
        try {
          r = await discoverCareerPage(row.url, row.company_name, creators.get(row.import_id) ?? null, 0, { ats: hints.get(row.id) ?? null });
        } catch (e) {
          logger.warn({ err: (e as Error).message, url: row.url }, "career discovery failed");
          r = { status: "failed", platform: null, companyId: null, jobsFound: 0, message: "Something went wrong reading this page." };
        }
        await db.update(careerImportRows).set({ status: r.status, platform: r.platform, companyId: r.companyId, jobsFound: r.jobsFound, message: r.message, updatedAt: new Date() }).where(eq(careerImportRows.id, row.id));
      }),
    );
  }
  if (rows.length) await syncDirectory();
  return rows.length;
}
