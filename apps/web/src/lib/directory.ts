import type { DirectoryCompany } from "./types";

export const EMPLOYER_TYPE_LABEL: Record<string, string> = {
  it_services: "IT services",
  gcc_mnc: "GCC / MNC",
  big_tech: "Global product",
  public_enterprise: "Listed company",
  unicorn: "Unicorn",
  growth_startup: "Growth startup",
  early_startup: "Early startup",
  other: "Other",
};

export const DIRECTORY_ROLES: [string, string][] = [
  ["software", "Software"],
  ["backend", "Backend"],
  ["frontend", "Frontend"],
  ["full stack", "Full stack"],
  ["data", "Data"],
  ["machine learning", "AI / ML"],
  ["mobile", "Mobile"],
  ["devops", "Cloud / DevOps"],
  ["qa", "QA"],
  ["security", "Security"],
  ["embedded", "Embedded / VLSI"],
];

export const DIRECTORY_CITIES = ["Bengaluru", "Hyderabad", "Pune", "Delhi NCR", "Mumbai", "Chennai", "Kolkata", "Ahmedabad", "Kochi", "Coimbatore", "Jaipur", "Chandigarh"];

export function wherePlace(c: Pick<DirectoryCompany, "cities" | "panIndia" | "remote" | "hubs">) {
  if (c.panIndia) return "Across India";
  if (c.cities.length) return c.cities.slice(0, 3).join(", ") + (c.cities.length > 3 ? ` +${c.cities.length - 3}` : "");
  if (c.remote) return "Remote-friendly";
  return c.hubs[0] ?? "Location not listed";
}

/** "≈ 345 openings" for an estimate, "345 openings" when counted. */
export const volumeText = (c: Pick<DirectoryCompany, "jobVolume" | "volumeIsEstimate">) =>
  c.jobVolume == null ? null : `${c.volumeIsEstimate ? "≈ " : ""}${c.jobVolume.toLocaleString("en-IN")} openings`;
