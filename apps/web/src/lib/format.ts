import type { JobStructured } from "@jobradar/shared";

const inr = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });

export function payLabel(pay: JobStructured["pay"], jobType: JobStructured["jobType"]): string | null {
  if (pay.stipendMonthlyInr != null) return `₹${inr.format(pay.stipendMonthlyInr)}/month`;
  if (pay.ctcLpaMin != null && pay.ctcLpaMax != null && pay.ctcLpaMax !== pay.ctcLpaMin) return `₹${pay.ctcLpaMin}–${pay.ctcLpaMax} LPA`;
  if (pay.ctcLpaMin != null || pay.ctcLpaMax != null) return `₹${pay.ctcLpaMin ?? pay.ctcLpaMax} LPA`;
  return jobType === "internship" ? null : null;
}

const MODE: Record<string, string> = { onsite: "On-site", hybrid: "Hybrid", remote: "Remote", unknown: "" };
export const modeLabel = (m: string) => MODE[m] ?? "";

const LEVEL: Record<string, string> = { intern: "Internship", new_grad: "New grad", junior: "0–2 years", not_fresher: "Experienced", unknown: "Level not stated" };
export const levelLabel = (l: string) => LEVEL[l] ?? l;

/** "Bengaluru, Karnataka, India / Bengaluru, …" → "Bengaluru" (+N more). */
export function shortLocation(text: string): string {
  const parts = [...new Set(text.split(/\s*[/;|]\s*/).map((p) => p.split(",")[0]!.trim()).filter(Boolean))];
  if (!parts.length) return "Location not stated";
  return parts.length > 2 ? `${parts.slice(0, 2).join(", ")} +${parts.length - 2}` : parts.join(", ");
}

const dayFmt = new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "2-digit" });
export const stampDate = (d: string | Date) => dayFmt.format(new Date(d)).toUpperCase();

export function ago(d: string | Date, now = Date.now()): string {
  const mins = Math.round((now - new Date(d).getTime()) / 60000);
  if (mins < 60) return `${Math.max(1, mins)} min ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h} h ago`;
  const days = Math.round(h / 24);
  return days === 1 ? "yesterday" : `${days} days ago`;
}

/** "Bengaluru · Hybrid"; the mode is left out when the location already says it ("Remote · Remote"). */
export function placeLabel(locationText: string, mode: string): string {
  const where = shortLocation(locationText);
  const how = modeLabel(mode);
  return how && !where.toLowerCase().includes(how.toLowerCase()) ? `${where} · ${how}` : where;
}

/**
 * Stated preferences the candidate misses that don't rule them out (such as a little less experience).
 * The overall result stays "eligible", so the headline has to name them instead of claiming a full match.
 */
export function softMisses(checks: { label: string; status: string; hard: boolean }[]): string | null {
  const labels = checks.filter((c) => !c.hard && c.status === "fail").map((c) => c.label.toLowerCase());
  return labels.length ? labels.join(" and ") : null;
}
