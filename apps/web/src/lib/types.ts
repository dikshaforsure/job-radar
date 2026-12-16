import type { ApplicationStatus, JobStructured, Profile } from "@jobradar/shared";

export type Eligibility = "eligible" | "needs_info" | "mismatch";
export type Bucket = "strong" | "stretch" | "weak";

export interface EligibilityCheck {
  key: string;
  label: string;
  status: "pass" | "fail" | "unknown";
  detail: string;
  hard: boolean;
}

export interface FeedItem {
  id: string;
  title: string;
  companyName: string;
  locationText: string;
  applyUrl: string;
  structuredBy: "rules" | "ai";
  firstSeenAt: string;
  deadline: string | null;
  source: string;
  eligibility: Eligibility;
  score: number;
  bucket: Bucket;
  reasons: string[];
  missingMustHave: string[];
  matchedMustHave: string[];
  saved: boolean;
  fresh: boolean;
  level: JobStructured["level"];
  jobType: JobStructured["jobType"];
  mode: JobStructured["mode"];
  pay: JobStructured["pay"];
  batches: number[] | null;
  blockers: string[];
}

export interface FeedResponse {
  items: FeedItem[];
  counts: { strong: number; stretch: number; mismatch: number; total: number };
  page: number;
  hasMore: boolean;
}

export interface JobRecord {
  id: string;
  title: string;
  companyName: string;
  url: string;
  applyUrl: string;
  locationText: string;
  department: string | null;
  employmentType: string | null;
  postedAt: string | null;
  deadline: string | null;
  descriptionText: string;
  structured: JobStructured;
  structuredBy: "rules" | "ai";
  source: string;
  firstSeenAt: string;
  lastSeenAt: string;
  closedAt: string | null;
}

export interface JobDetailResponse {
  job: JobRecord;
  eligibility: { overall: Eligibility; checks: EligibilityCheck[] } | null;
  score: { score: number; bucket: Bucket; reasons: string[]; matchedMustHave: string[]; missingMustHave: string[] } | null;
  saved: boolean;
  dismissed: string | null;
  application: { id: string; status: ApplicationStatus } | null;
}

export interface FitCheckResponse {
  eligibility: { overall: Eligibility; checks: EligibilityCheck[] };
  score: { value: number; bucket: Bucket; reasons: string[] };
  strengths: { skill: string; evidence: string; backed: boolean; jobQuote: string | null }[];
  gaps: { skill: string; jobQuote: string | null; suggestion: string }[];
  ambiguities: string[];
  narrative: { summary: string; strengths: { point: string; quote: string }[]; gaps: { point: string; quote: string; suggestion: string }[]; droppedClaims: number } | null;
  aiNote: string | null;
}

export interface Application {
  id: string;
  jobId: string | null;
  title: string;
  companyName: string;
  url: string | null;
  status: ApplicationStatus;
  notes: string;
  appliedAt: string | null;
  lastSignalAt: string | null;
  createdAt: string;
  updatedAt: string;
  jobClosedAt: string | null;
  flags: ("likely_ghosted" | "posting_closed")[];
  explanation: string | null;
  daysSinceSignal: number | null;
}

export interface ProfileResponse {
  profile: Profile | null;
  version: number;
}

export type { Profile, ApplicationStatus };
