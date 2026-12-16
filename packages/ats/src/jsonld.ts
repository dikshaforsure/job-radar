import { decodeEntities, htmlToText } from "./html.js";
import type { NormalizedPosting } from "./types.js";

interface LdJobPosting {
  "@type"?: string | string[];
  title?: string;
  description?: string;
  datePosted?: string;
  validThrough?: string;
  employmentType?: string | string[];
  hiringOrganization?: { name?: string } | string;
  jobLocation?: LdPlace | LdPlace[];
  jobLocationType?: string;
  applicantLocationRequirements?: { name?: string } | { name?: string }[];
  identifier?: { value?: string | number } | string;
  url?: string;
  directApply?: boolean;
}
interface LdPlace {
  address?: { addressLocality?: string; addressRegion?: string; addressCountry?: string | { name?: string } } | string;
}

function isJobPosting(o: unknown): o is LdJobPosting {
  if (!o || typeof o !== "object") return false;
  const t = (o as LdJobPosting)["@type"];
  return t === "JobPosting" || (Array.isArray(t) && t.includes("JobPosting"));
}

function collect(node: unknown, out: LdJobPosting[]) {
  if (Array.isArray(node)) node.forEach((n) => collect(n, out));
  else if (node && typeof node === "object") {
    if (isJobPosting(node)) out.push(node);
    const graph = (node as { "@graph"?: unknown })["@graph"];
    if (graph) collect(graph, out);
  }
}

function placeText(p: LdPlace): string {
  const a = p.address;
  if (!a) return "";
  if (typeof a === "string") return a;
  const country = typeof a.addressCountry === "string" ? a.addressCountry : a.addressCountry?.name;
  return [a.addressLocality, a.addressRegion, country === "IN" ? "India" : country].filter(Boolean).join(", ");
}

/**
 * Read schema.org JobPosting data embedded in a careers page (the format Google Jobs uses).
 * Works for many Indian company sites that aren't on Greenhouse, Lever or Ashby.
 */
export function parseJsonLdJobs(html: string, pageUrl: string): NormalizedPosting[] {
  const found: LdJobPosting[] = [];
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      collect(JSON.parse(decodeEntities(m[1]!.trim())), found);
    } catch {
      // Malformed JSON-LD is common; skip that block.
    }
  }
  return found
    .filter((j) => j.title)
    .map((j, i) => {
      const places = Array.isArray(j.jobLocation) ? j.jobLocation : j.jobLocation ? [j.jobLocation] : [];
      const locs = places.map(placeText).filter(Boolean);
      if (j.jobLocationType === "TELECOMMUTE") {
        const req = Array.isArray(j.applicantLocationRequirements) ? j.applicantLocationRequirements : j.applicantLocationRequirements ? [j.applicantLocationRequirements] : [];
        locs.push(`Remote${req.length ? ` - ${req.map((r) => r.name).filter(Boolean).join(", ")}` : ""}`);
      }
      const id = typeof j.identifier === "object" ? j.identifier?.value : j.identifier;
      const url = j.url ?? pageUrl;
      const org = typeof j.hiringOrganization === "string" ? j.hiringOrganization : j.hiringOrganization?.name;
      return {
        source: "jsonld" as const,
        externalId: String(id ?? `${url}#${i}`),
        title: htmlToText(j.title!),
        url,
        applyUrl: url,
        locationText: locs.join(" / "),
        department: null,
        deadline: j.validThrough ?? null,
        employmentType: Array.isArray(j.employmentType) ? j.employmentType.join(", ") : (j.employmentType ?? null),
        postedAt: j.datePosted ?? null,
        descriptionText: htmlToText(j.description ?? ""),
        companyName: org ?? null,
      };
    });
}
