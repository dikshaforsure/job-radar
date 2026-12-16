import type { ApplicationStatus } from "./schemas.js";

export interface ApplicationState {
  status: ApplicationStatus;
  appliedAt: Date | null;
  /** Last time anything happened: a status change, an email, a note. */
  lastSignalAt: Date | null;
  /** When the posting disappeared from the company's job feed, if it did. */
  jobClosedAt: Date | null;
}

export type ApplicationFlag = "likely_ghosted" | "posting_closed";

export interface FlagResult {
  flags: ApplicationFlag[];
  /** One-line, honest explanation for the candidate. */
  explanation: string | null;
  daysSinceSignal: number | null;
}

export const DEFAULT_GHOST_DAYS = 21;

const OPEN: ApplicationStatus[] = ["applied", "interview"];

/**
 * Derive "likely ghosted" and "posting closed" from timestamps. These are guesses, so the
 * wording always says "likely"; a closed posting can also be a repost.
 */
export function applicationFlags(app: ApplicationState, now: Date = new Date(), ghostDays = DEFAULT_GHOST_DAYS): FlagResult {
  if (!OPEN.includes(app.status)) return { flags: [], explanation: null, daysSinceSignal: null };
  const since = app.lastSignalAt ?? app.appliedAt;
  const days = since ? Math.floor((now.getTime() - since.getTime()) / 864e5) : null;
  const flags: ApplicationFlag[] = [];
  const notes: string[] = [];

  if (app.jobClosedAt && (!app.appliedAt || app.jobClosedAt > app.appliedAt)) {
    flags.push("posting_closed");
    notes.push("The posting was taken down after you applied, so the role is likely filled or paused.");
  }
  if (days != null && days >= ghostDays) {
    flags.push("likely_ghosted");
    notes.push(`No update for ${days} days. Consider a polite follow-up, then moving on.`);
  }
  return { flags, explanation: notes.length ? notes.join(" ") : null, daysSinceSignal: days };
}
