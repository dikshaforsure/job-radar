import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { Link, useParams } from "react-router";
import { Postmark } from "../components/Postmark";
import { PublicShell } from "../components/PublicShell";
import { Empty, Notice, Skeleton, cx, linkButton } from "../components/ui";
import { ApiError, api } from "../lib/api";
import type { CompanyStat } from "../lib/types";

const pct = (n: number | null) => (n == null ? "—" : `${n}%`);
const days = (n: number | null) => (n == null ? "—" : `${n} ${n === 1 ? "day" : "days"}`);

const METHOD =
  "Counted only from applications whose outcome was confirmed by a forwarded email, from people who forward their job emails to Job Radar. A company appears once at least 10 applications from 5 different people are counted. Ghosted means no reply 21 days after applying.";

export function CompaniesPage() {
  const q = useQuery({ queryKey: ["companies"], queryFn: () => api<{ items: CompanyStat[] }>("/public/companies") });
  useEffect(() => {
    document.title = "Which companies reply to freshers · Job Radar";
  }, []);
  return (
    <PublicShell>
      <h1 className="text-[28px] font-bold leading-tight text-ink text-balance">Which companies reply to fresher applications</h1>
      <p className="mt-1 max-w-[60ch] text-[15px] text-inland-700">{METHOD}</p>
      <div className="mt-6">
        {q.isPending ? (
          <Skeleton className="h-60 w-full" />
        ) : q.isError ? (
          <Notice tone="fail">{q.error.message}</Notice>
        ) : !q.data.items.length ? (
          <Empty title="Not enough confirmed outcomes yet" action={<Link to="/sign-in" className={linkButton("primary")}>Track your applications</Link>}>
            This fills in as people forward company replies to Job Radar. No company is shown on thin data.
          </Empty>
        ) : (
          <div className="overflow-x-auto rounded-[var(--radius-card)] border border-inland-200 bg-inland-0">
            <table className="w-full text-[15px]">
              <thead className="bg-inland-50 text-left text-sm text-inland-600">
                <tr>
                  <th className="px-4 py-2 font-semibold">Company</th>
                  <th className="px-4 py-2 text-right font-semibold">Reply rate</th>
                  <th className="px-4 py-2 text-right font-semibold">Ghosted</th>
                  <th className="px-4 py-2 text-right font-semibold">Median first reply</th>
                  <th className="px-4 py-2 text-right font-semibold">Applications counted</th>
                </tr>
              </thead>
              <tbody>
                {q.data.items.map((c) => (
                  <tr key={c.slug} className="border-t border-inland-200">
                    <td className="px-4 py-2">
                      <Link to={`/companies/${c.slug}`} className="font-semibold">
                        {c.name}
                      </Link>
                    </td>
                    <td className="tnum px-4 py-2 text-right">{pct(c.replyRate)}</td>
                    <td className={cx("tnum px-4 py-2 text-right", (c.ghostRate ?? 0) >= 50 && "font-semibold text-fail")}>{pct(c.ghostRate)}</td>
                    <td className="tnum px-4 py-2 text-right">{days(c.medianReplyDays)}</td>
                    <td className="tnum px-4 py-2 text-right text-inland-600">{c.applications}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </PublicShell>
  );
}

export function CompanyPage() {
  const { slug = "" } = useParams();
  const q = useQuery({ queryKey: ["company", slug], queryFn: () => api<({ publishable: true } & CompanyStat) | { publishable: false; slug: string; name: string; openJobs: number }>(`/public/companies/${slug}`), retry: false });
  useEffect(() => {
    if (q.data) document.title = `${q.data.name}: reply rate to freshers · Job Radar`;
  }, [q.data]);
  return (
    <PublicShell>
      {q.isPending ? (
        <Skeleton className="h-60 w-full" />
      ) : q.isError ? (
        q.error instanceof ApiError && q.error.status === 404 ? (
          <Empty title="No data for this company yet" action={<Link to="/companies" className={linkButton("secondary")}>All companies</Link>} />
        ) : (
          <Notice tone="fail">{q.error.message}</Notice>
        )
      ) : (
        <article>
          <h1 className="text-[28px] font-bold leading-tight text-ink">{q.data.name}</h1>
          {q.data.publishable ? (
            <>
              <div className="mt-5 flex flex-wrap items-center gap-6">
                <Postmark label={(q.data.ghostRate ?? 0) >= 50 ? "SILENT" : "REPLIES"} date={q.data.computedAt} tone={(q.data.ghostRate ?? 0) >= 50 ? "cancel" : "postmark"} size={96} title="Responsiveness" />
                <dl className="grid grid-cols-2 gap-x-8 gap-y-3 sm:grid-cols-4">
                  {[
                    ["Reply rate", pct(q.data.replyRate)],
                    ["Ghosted", pct(q.data.ghostRate)],
                    ["Median first reply", days(q.data.medianReplyDays)],
                    ["Open India jobs", String(q.data.openJobs)],
                  ].map(([k, v]) => (
                    <div key={k}>
                      <dt className="text-sm text-inland-600">{k}</dt>
                      <dd className="tnum text-[24px] font-bold text-ink">{v}</dd>
                    </div>
                  ))}
                </dl>
              </div>
              <p className="mt-5 max-w-[60ch] text-sm text-inland-600">
                From {q.data.applications} applications by {q.data.users} people. {METHOD}
              </p>
            </>
          ) : (
            <p className="mt-3 max-w-[64ch] text-[15px] text-inland-700">
              Not enough confirmed outcomes to publish reply rates yet. {q.data.openJobs ? `${q.data.openJobs} open India roles are tracked.` : ""}
            </p>
          )}
          <Link to="/companies" className={cx(linkButton("secondary"), "mt-6")}>
            All companies
          </Link>
        </article>
      )}
    </PublicShell>
  );
}
