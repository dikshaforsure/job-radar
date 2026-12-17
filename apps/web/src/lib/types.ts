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
  because: string | null;
  /** From the company directory, when the company is in it. */
  employerType: string | null;
  sector: string | null;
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
  prep: PrepItem[];
}

export interface PrepItem {
  topic: string;
  why: string;
  practice: string[];
}

export interface Insights {
  jobs: number;
  generatedAt: string;
  topSkills: { skill: string; jobs: number; share: number }[];
  ctcLpa: { p25: number; median: number; p75: number; n: number } | null;
  stipendMonthly: { p25: number; median: number; p75: number; n: number } | null;
  batches: { batch: number; jobs: number }[];
  cities: { city: string; jobs: number }[];
  internshipShare: number;
}

export interface CompanyStat {
  slug: string;
  name: string;
  applications: number;
  users: number;
  replyRate: number | null;
  ghostRate: number | null;
  medianReplyDays: number | null;
  openJobs: number;
  computedAt: string;
}

export interface AccountSettings {
  calendar: boolean;
  byok: { available: boolean; key: { last4: string; createdAt: string; lastUsedAt: string | null } | null };
}

export interface ReferralsResponse {
  me: { companyName: string; role: string; open: boolean } | null;
  incoming: { id: string; jobTitle: string; jobUrl: string; note: string; status: string; createdAt: string; fromName: string; fromEmail: string; fromBatch: number | null; fromDegree: string | null }[];
  outgoing: { id: string; jobTitle: string; companySlug: string; status: "pending" | "referred" | "declined"; createdAt: string; answeredAt: string | null }[];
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
  linkToken: string;
  resumeVersionId: string | null;
  views: { count: number; lastAt: string | null };
  emails: { kind: string; subject: string; receivedAt: string; evidence: string; movedTo: string | null }[];
  reminder: { id: number; kind: "follow_up_5" | "follow_up_10"; dueAt: string } | null;
}

export interface ProfileResponse {
  profile: Profile | null;
  version: number;
}

export type { Profile, ApplicationStatus };

export interface QueueChecklist {
  resume: boolean;
  answers: boolean;
  opened: boolean;
  submitted: boolean;
}

export interface QueueAnswer {
  key: string;
  question: string;
  answer: string;
  source: "bank" | "profile" | "draft" | "empty" | "edited";
}

export interface QueueItem {
  id: string;
  jobId: string;
  resumeVersionId: string | null;
  answers: QueueAnswer[];
  checklist: QueueChecklist;
  status: "preparing" | "ready" | "applied" | "dropped";
  createdAt: string;
  updatedAt: string;
  title: string;
  companyName: string;
  applyUrl: string;
  closedAt: string | null;
  deadline: string | null;
  resumeApproved: boolean;
}

export interface ResumeDoc {
  name: string;
  contact: string[];
  summary: string;
  education: { degree: string; institution: string; detail: string }[];
  skills: string[];
  highlighted: string[];
  projects: { name: string; url: string | null; skills: string[]; bullets: string[] }[];
  target: { title: string; companyName: string } | null;
}

export interface ResumeVersion {
  id: string;
  jobId: string | null;
  doc: ResumeDoc;
  source: "base" | "tailored" | "ai" | "edited";
  lint: { ok: boolean; issues: number } | null;
  approvedAt: string | null;
  createdAt: string;
}

export interface QueueDetail {
  item: Omit<QueueItem, "title" | "companyName" | "applyUrl" | "closedAt" | "deadline" | "resumeApproved">;
  job: { id: string; title: string; companyName: string; applyUrl: string; url: string; closedAt: string | null; deadline: string | null };
  resume: ResumeVersion | null;
  base: ResumeDoc;
  diff: { op: "same" | "add" | "del"; text: string }[];
}

export interface AnswerItem {
  key: string;
  question: string;
  answer: string;
  isDefault: boolean;
  updatedAt: string | null;
}

export interface Connections {
  inboxAddress: string | null;
  telegram: { linked: boolean; botUsername: string | null; configured: boolean };
  extension: { hasToken: boolean; createdAt: string | null };
}

export interface Drive {
  id: number;
  companyName: string;
  title: string;
  officialUrl: string;
  batches: number[];
  eligibility: string;
  registrationOpens: string | null;
  registrationCloses: string | null;
  examDate: string | null;
  eligible?: boolean | null;
}

export interface PublicJob {
  id: string;
  title: string;
  companyName: string;
  locationText: string;
  firstSeenAt: string;
  deadline: string | null;
  cities: string[];
  roles: string[];
  batches: number[];
  level: string;
  jobType: string;
  mode: string;
}

export interface Facet {
  value: string;
  slug: string;
  count: number;
}

export interface DirectoryCompany {
  slug: string;
  name: string;
  careersUrl: string;
  employerType: string;
  sector: string | null;
  cities: string[];
  hubs: string[];
  panIndia: boolean;
  remote: boolean;
  workModel: string | null;
  jobVolume: number | null;
  volumeIsEstimate: boolean;
  hiresFreshers: boolean | null;
  roleHints: string[];
  roles: string[];
  tracked: boolean;
  linkOnly: boolean;
  openJobs: number;
}
export interface DirectoryResponse {
  items: DirectoryCompany[];
  total: number;
  page: number;
  hasMore: boolean;
  facets: { sectors: { value: string; n: number }[]; types: { value: string; label: string; n: number }[] };
}
export interface DirectorySuggestion extends DirectoryCompany {
  match: { score: number; reasons: string[] };
}
export interface JobResource {
  kind: string;
  name: string;
  url: string;
  focus: string | null;
  level: string | null;
  tip: string | null;
}
