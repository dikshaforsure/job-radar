export type AtsType = "greenhouse" | "lever" | "ashby" | "workable" | "smartrecruiters" | "workday" | "keka" | "jsonld" | "adzuna";
/** ATS whose public board can be polled by token. */
export type BoardAts = "greenhouse" | "lever" | "ashby" | "workable" | "smartrecruiters" | "workday" | "keka";

/** One job posting in a common shape, whatever system it came from. */
export interface NormalizedPosting {
  source: AtsType;
  externalId: string;
  title: string;
  /** Public page for the posting. */
  url: string;
  /** Where to apply, if different from `url`. */
  applyUrl: string;
  locationText: string;
  department: string | null;
  /** Application deadline, when the source states one. */
  deadline: string | null;
  employmentType: string | null;
  postedAt: string | null;
  descriptionText: string;
  companyName: string | null;
}

export interface FetchResult {
  status: "ok" | "not_modified" | "not_found" | "error";
  postings: NormalizedPosting[];
  etag: string | null;
  error?: string;
}

export interface BoardRef {
  ats: BoardAts;
  token: string;
}
