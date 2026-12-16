import type { BoardRef } from "./types.js";

export interface DetectedLink {
  board: BoardRef | null;
  /** Posting id within the board, when the URL points at one job. */
  postingId: string | null;
  kind: "greenhouse" | "lever" | "ashby" | "google_form" | "unknown";
}

/** Recognise well-known apply-link formats so a pasted link maps straight to an official feed. */
export function detectFromUrl(raw: string): DetectedLink {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return { board: null, postingId: null, kind: "unknown" };
  }
  const host = u.hostname.toLowerCase();
  const parts = u.pathname.split("/").filter(Boolean);

  if (host === "boards.greenhouse.io" || host === "job-boards.greenhouse.io" || host.endsWith(".greenhouse.io")) {
    // /{token}/jobs/{id}  or  /embed/job_app?for={token}&token={id}
    if (parts[0] === "embed") {
      const token = u.searchParams.get("for");
      return { board: token ? { ats: "greenhouse", token } : null, postingId: u.searchParams.get("token"), kind: "greenhouse" };
    }
    const token = parts[0];
    const jobIdx = parts.indexOf("jobs");
    return { board: token ? { ats: "greenhouse", token } : null, postingId: jobIdx >= 0 ? (parts[jobIdx + 1] ?? null) : null, kind: "greenhouse" };
  }
  const ghJid = u.searchParams.get("gh_jid");
  if (ghJid) return { board: null, postingId: ghJid, kind: "greenhouse" };

  if (host === "jobs.lever.co" || host === "jobs.eu.lever.co") {
    return { board: parts[0] ? { ats: "lever", token: parts[0] } : null, postingId: parts[1] ?? null, kind: "lever" };
  }
  if (host === "jobs.ashbyhq.com") {
    return { board: parts[0] ? { ats: "ashby", token: decodeURIComponent(parts[0]) } : null, postingId: parts[1] ?? null, kind: "ashby" };
  }
  if ((host === "docs.google.com" && parts[0] === "forms") || host === "forms.gle") {
    return { board: null, postingId: null, kind: "google_form" };
  }
  return { board: null, postingId: null, kind: "unknown" };
}

/** Find embedded ATS boards inside a careers-page HTML (iframes, links, script embeds). */
export function detectBoardsInHtml(html: string): BoardRef[] {
  const refs = new Map<string, BoardRef>();
  const add = (ats: BoardRef["ats"], token: string | undefined) => {
    if (!token || !/^[a-z0-9][a-z0-9._-]{0,80}$/i.test(token)) return;
    refs.set(`${ats}:${token.toLowerCase()}`, { ats, token });
  };
  for (const m of html.matchAll(/(?:job-)?boards(?:-api)?\.greenhouse\.io\/(?:embed\/job_board(?:\/js)?\?for=|v1\/boards\/)?([a-z0-9_-]+)/gi)) {
    if (!["embed", "v1"].includes(m[1]!.toLowerCase())) add("greenhouse", m[1]);
  }
  for (const m of html.matchAll(/jobs\.lever\.co\/([a-z0-9_.-]+)/gi)) add("lever", m[1]);
  for (const m of html.matchAll(/jobs\.ashbyhq\.com\/([a-z0-9_.%-]+)/gi)) add("ashby", decodeURIComponent(m[1]!));
  return [...refs.values()];
}
