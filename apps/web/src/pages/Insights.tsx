import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { Link } from "react-router";
import { PublicShell } from "../components/PublicShell";
import { Notice, Skeleton, linkButton } from "../components/ui";
import { api } from "../lib/api";
import type { Insights } from "../lib/types";

const nf = new Intl.NumberFormat("en-IN");
const inr = (n: number) => `₹${nf.format(Math.round(n / 1000) * 1000)}`;

/** One labelled bar. Length is share of jobs; the number is always written out, so the bar is never the only carrier. */
function Bar({ label, value, max, text }: { label: string; value: number; max: number; text: string }) {
  return (
    <li className="grid grid-cols-[minmax(7rem,11rem)_1fr_auto] items-center gap-3 py-1">
      <span className="truncate text-[15px] text-ink" title={label}>
        {label}
      </span>
      <span className="h-2.5 rounded-sm bg-inland-100" aria-hidden>
        <span className="block h-full rounded-sm bg-postmark" style={{ width: `${Math.max(2, (value / Math.max(1, max)) * 100)}%` }} />
      </span>
      <span className="tnum w-20 text-right text-sm text-inland-700">{text}</span>
    </li>
  );
}

function Range({ title, r, fmt, unit }: { title: string; r: Insights["ctcLpa"]; fmt: (n: number) => string; unit: string }) {
  return (
    <div className="rounded-[var(--radius-card)] border border-inland-200 bg-inland-0 p-4">
      <h2 className="text-[15px] font-bold text-inland-700">{title}</h2>
      {r ? (
        <>
          <p className="tnum mt-1 text-[28px] font-bold leading-tight text-ink">
            {fmt(r.median)} <span className="text-base font-semibold text-inland-600">{unit} median</span>
          </p>
          <p className="tnum text-sm text-inland-600">
            Middle half: {fmt(r.p25)} to {fmt(r.p75)} · from {nf.format(r.n)} postings that state it
          </p>
        </>
      ) : (
        <p className="mt-1 text-sm text-inland-600">Too few postings state this to show a range.</p>
      )}
    </div>
  );
}

export function InsightsPage() {
  const q = useQuery({ queryKey: ["insights"], queryFn: () => api<Insights>("/public/insights") });
  useEffect(() => {
    document.title = "Fresher tech job market in India · Job Radar";
  }, []);
  const d = q.data;
  return (
    <PublicShell>
      <h1 className="text-[28px] font-bold leading-tight text-ink text-balance">What entry-level tech jobs in India ask for right now</h1>
      <p className="mt-1 max-w-[64ch] text-[15px] text-inland-700">
        Counted from open intern and new-grad postings on companies' own job boards, first seen in the last 60 days. Pay is shown only where the posting states it.
      </p>
      {q.isPending ? (
        <Skeleton className="mt-6 h-80 w-full" />
      ) : q.isError ? (
        <div className="mt-6">
          <Notice tone="fail">{q.error.message}</Notice>
        </div>
      ) : (
        <div className="mt-6 space-y-6">
          <p className="tnum text-sm text-inland-600">
            {nf.format(d!.jobs)} postings · {Math.round(d!.internshipShare * 100)}% internships · updated {new Date(d!.generatedAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
          </p>
          <div className="grid gap-4 md:grid-cols-2">
            <Range title="Full-time CTC" r={d!.ctcLpa} fmt={(n) => `${n.toFixed(1)}`} unit="LPA" />
            <Range title="Internship stipend" r={d!.stipendMonthly} fmt={inr} unit="a month" />
          </div>
          <section aria-labelledby="skills-h" className="rounded-[var(--radius-card)] border border-inland-200 bg-inland-0 p-4">
            <h2 id="skills-h" className="mb-2 text-[17px] font-bold">Most asked-for skills</h2>
            <ul>
              {d!.topSkills.map((s) => (
                <Bar key={s.skill} label={s.skill} value={s.jobs} max={d!.topSkills[0]?.jobs ?? 1} text={`${Math.round(s.share * 100)}% of jobs`} />
              ))}
            </ul>
          </section>
          <div className="grid gap-4 md:grid-cols-2">
            <section aria-labelledby="batch-h" className="rounded-[var(--radius-card)] border border-inland-200 bg-inland-0 p-4">
              <h2 id="batch-h" className="mb-2 text-[17px] font-bold">Batches named in postings</h2>
              {d!.batches.length ? (
                <ul>
                  {d!.batches.map((b) => (
                    <Bar key={b.batch} label={`${b.batch} batch`} value={b.jobs} max={Math.max(...d!.batches.map((x) => x.jobs))} text={`${b.jobs} jobs`} />
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-inland-600">Few postings name a batch year.</p>
              )}
            </section>
            <section aria-labelledby="city-h" className="rounded-[var(--radius-card)] border border-inland-200 bg-inland-0 p-4">
              <h2 id="city-h" className="mb-2 text-[17px] font-bold">Cities</h2>
              <ul>
                {d!.cities.map((c) => (
                  <Bar key={c.city} label={c.city} value={c.jobs} max={d!.cities[0]?.jobs ?? 1} text={`${c.jobs} jobs`} />
                ))}
              </ul>
            </section>
          </div>
          <div className="flex flex-wrap items-center gap-3 rounded-[var(--radius-card)] border border-inland-200 bg-inland-0 p-4">
            <p className="min-w-0 flex-1 text-[15px] text-inland-700">See which of these jobs you can apply to, checked against your batch, degree and skills.</p>
            <Link to="/fresh" className={linkButton("secondary")}>
              Browse fresh jobs
            </Link>
          </div>
        </div>
      )}
    </PublicShell>
  );
}
