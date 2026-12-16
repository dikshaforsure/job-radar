import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { Link, useParams } from "react-router";
import { PublicShell } from "../components/PublicShell";
import { Empty, Notice, Skeleton, Tag, cx, linkButton } from "../components/ui";
import { api } from "../lib/api";
import { ago, levelLabel, shortLocation } from "../lib/format";
import type { Facet, PublicJob } from "../lib/types";

const FACETS = { city: "city", role: "role", batch: "batch" } as const;
type FacetKey = keyof typeof FACETS;

const ROLE_LABEL: Record<string, string> = { qa: "QA", devops: "DevOps", sre: "SRE", ml: "ML", ai: "AI", ui: "UI", ux: "UX", ios: "iOS", "machine learning": "Machine learning" };
const roleLabel = (v: string) => ROLE_LABEL[v.toLowerCase()] ?? v.replace(/^\w/, (x) => x.toUpperCase());

const title = (facet?: string, value?: string, label?: string) =>
  !facet || !value ? "Fresh entry-level tech jobs in India" : facet === "batch" ? `Jobs open to the ${value} batch` : facet === "city" ? `Fresh tech jobs in ${label ?? value}` : `Fresh ${roleLabel(label ?? value)} jobs in India`;

export function FreshPage() {
  const { facet, value } = useParams<{ facet?: FacetKey; value?: string }>();
  const valid = !facet || facet in FACETS;
  const facets = useQuery({ queryKey: ["public-facets"], queryFn: () => api<{ total: number; cities: Facet[]; roles: Facet[]; batches: Facet[] }>("/public/facets") });
  const qs = facet && value && valid ? `?${facet}=${encodeURIComponent(value)}` : "";
  const list = useQuery({ queryKey: ["public-jobs", qs], queryFn: () => api<{ items: PublicJob[]; total: number }>(`/public/jobs${qs}`), enabled: valid });
  const label = facet === "city" ? facets.data?.cities.find((c) => c.slug === value)?.value : facet === "role" ? facets.data?.roles.find((c) => c.slug === value)?.value : value;
  const heading = title(facet, value, label);
  useEffect(() => {
    document.title = `${heading} · Job Radar`;
  }, [heading]);

  const chip = (to: string, text: string, n: number, active: boolean) => (
    <Link key={to} to={to} className={cx("inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm no-underline", active ? "border-ink bg-ink text-white" : "border-inland-300 bg-inland-0 text-inland-700 hover:border-inland-400")} aria-current={active ? "page" : undefined}>
      {text} <span className={cx("tnum text-[13px]", active ? "text-white/75" : "text-inland-500")}>{n}</span>
    </Link>
  );

  return (
    <PublicShell>
      <h1 className="text-[28px] font-bold leading-tight text-ink text-balance">{heading}</h1>
      <p className="mt-1 max-w-[62ch] text-[15px] text-inland-700">Posted in the last 14 days on companies' own job boards, open to India, and meant for freshers or interns. Updated every hour.</p>

      {facets.data && (
        <nav aria-label="Browse" className="mt-5 space-y-2">
          <div className="flex flex-wrap gap-2">
            {chip("/fresh", "All", facets.data.total, !facet)}
            {facets.data.cities.slice(0, 8).map((c) => chip(`/fresh/city/${c.slug}`, c.value, c.count, facet === "city" && value === c.slug))}
          </div>
          <div className="flex flex-wrap gap-2">
            {facets.data.roles.slice(0, 8).map((c) => chip(`/fresh/role/${c.slug}`, roleLabel(c.value), c.count, facet === "role" && value === c.slug))}
            {facets.data.batches.slice(-4).map((c) => chip(`/fresh/batch/${c.value}`, `${c.value} batch`, c.count, facet === "batch" && value === c.value))}
          </div>
        </nav>
      )}

      <div className="mt-6">
        {!valid ? (
          <Empty title="No such listing" action={<Link to="/fresh" className={linkButton("secondary")}>See all fresh jobs</Link>} />
        ) : list.isPending ? (
          <div className="space-y-2">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-16 w-full" />
            ))}
          </div>
        ) : list.isError ? (
          <Notice tone="fail">{list.error.message}</Notice>
        ) : !list.data.items.length ? (
          <Empty title="No fresh jobs here right now" action={<Link to="/fresh" className={linkButton("secondary")}>See all fresh jobs</Link>}>
            New postings arrive through the day. Try another city or role.
          </Empty>
        ) : (
          <>
            <ul className="divide-y divide-inland-200 rounded-[var(--radius-card)] border border-inland-200 bg-inland-0">
              {list.data.items.map((j) => (
                <li key={j.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-bold leading-snug text-ink">{j.title}</p>
                    <p className="text-sm text-inland-600">
                      {j.companyName} · {shortLocation(j.locationText)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {j.level !== "unknown" && <Tag>{levelLabel(j.level)}</Tag>}
                    {j.batches.length > 0 && <Tag tone="postmark">{j.batches.join(", ")} batch</Tag>}
                    <span className="text-[13px] text-inland-500">{ago(j.firstSeenAt)}</span>
                  </div>
                </li>
              ))}
            </ul>
            <div className="mt-5 flex flex-wrap items-center gap-3 rounded-[var(--radius-card)] border border-inland-200 bg-inland-0 p-4">
              <p className="min-w-0 flex-1 text-[15px] text-inland-700">
                Sign in to see which of these you're eligible for, with the apply link and a resume tailored to each.
              </p>
              <Link to="/sign-in" className={linkButton("primary")}>
                Check my eligibility
              </Link>
            </div>
          </>
        )}
      </div>
    </PublicShell>
  );
}
