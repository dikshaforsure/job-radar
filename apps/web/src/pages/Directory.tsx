import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { DirectoryRow } from "../components/DirectoryRow";
import { PublicShell } from "../components/PublicShell";
import { Button, Empty, Input, Notice, Select, Skeleton, Tag, cx } from "../components/ui";
import { api } from "../lib/api";
import { DIRECTORY_CITIES, DIRECTORY_ROLES } from "../lib/directory";
import type { DirectoryResponse, JobResource } from "../lib/types";

const KEYS = ["q", "city", "role", "type", "sector", "freshers"] as const;

export function DirectoryPage() {
  const [params, setParams] = useSearchParams();
  const [page, setPage] = useState(1);
  const [q, setQ] = useState(params.get("q") ?? "");
  const qs = new URLSearchParams();
  for (const k of KEYS) if (params.get(k)) qs.set(k, params.get(k)!);
  const filterKey = qs.toString();
  if (page > 1) qs.set("page", String(page));
  const list = useQuery({
    queryKey: ["directory", qs.toString()],
    queryFn: () => api<DirectoryResponse>(`/public/directory?${qs.toString()}`),
    placeholderData: keepPreviousData,
  });
  const resources = useQuery({ queryKey: ["resources"], queryFn: () => api<{ items: JobResource[] }>("/public/resources"), staleTime: 3_600_000 });

  useEffect(() => {
    document.title = "Who's hiring freshers in India · Job Radar";
  }, []);
  useEffect(() => setPage(1), [filterKey]);

  const set = (k: (typeof KEYS)[number], v: string | null) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
  };

  const facets = list.data?.facets;
  const byKind = new Map<string, JobResource[]>();
  for (const r of resources.data?.items ?? []) byKind.set(r.kind, [...(byKind.get(r.kind) ?? []), r]);

  return (
    <PublicShell>
      <h1 className="text-[28px] font-bold leading-tight text-ink text-balance">Who's hiring in India</h1>
      <p className="mt-1 max-w-[62ch] text-[15px] text-inland-700">
        {list.data ? `${list.data.total.toLocaleString("en-IN")} companies` : "Companies"} hiring engineers in India, with where they hire and what for. Companies on the radar have their jobs read every hour or two; for the rest, open their careers page.
      </p>

      <form
        role="search"
        className="mt-5 grid gap-2 sm:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))]"
        onSubmit={(e) => {
          e.preventDefault();
          set("q", q.trim() || null);
        }}
      >
        <label className="relative">
          <span className="sr-only">Company name</span>
          <Search size={16} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-inland-500" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} onBlur={() => set("q", q.trim() || null)} placeholder="Company name" className="pl-9" />
        </label>
        <label>
          <span className="sr-only">City</span>
          <Select value={params.get("city") ?? ""} onChange={(e) => set("city", e.target.value || null)}>
            <option value="">Any city</option>
            {DIRECTORY_CITIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Select>
        </label>
        <label>
          <span className="sr-only">Role</span>
          <Select value={params.get("role") ?? ""} onChange={(e) => set("role", e.target.value || null)}>
            <option value="">Any role</option>
            {DIRECTORY_ROLES.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </Select>
        </label>
        <label>
          <span className="sr-only">Sector</span>
          <Select value={params.get("sector") ?? ""} onChange={(e) => set("sector", e.target.value || null)}>
            <option value="">Any sector</option>
            {facets?.sectors.map((s) => (
              <option key={s.value} value={s.value}>
                {s.value}
              </option>
            ))}
          </Select>
        </label>
      </form>

      <div className="mt-3 flex flex-wrap items-center gap-2" role="group" aria-label="Employer type">
        {facets?.types.filter((t) => t.value !== "other").map((t) => {
          const active = params.get("type") === t.value;
          return (
            <button
              key={t.value}
              type="button"
              aria-pressed={active}
              onClick={() => set("type", active ? null : t.value)}
              className={cx("inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm", active ? "border-ink bg-ink text-white" : "border-inland-300 bg-inland-0 text-inland-700 hover:border-inland-400")}
            >
              {t.label} <span className={cx("tnum text-[13px]", active ? "text-white/75" : "text-inland-500")}>{t.n}</span>
            </button>
          );
        })}
        <label className="ml-auto inline-flex h-8 cursor-pointer items-center gap-2 text-sm text-inland-700">
          <input type="checkbox" className="size-4 accent-ink" checked={!!params.get("freshers")} onChange={(e) => set("freshers", e.target.checked ? "1" : null)} />
          Hires freshers
        </label>
      </div>

      <div className="mt-5">
        {list.isPending ? (
          <div className="space-y-2">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-16 w-full" />
            ))}
          </div>
        ) : list.isError ? (
          <Notice tone="fail">{list.error.message}</Notice>
        ) : !list.data.items.length ? (
          <Empty title="No companies match" action={<Link to="/directory" className="text-sm font-medium text-ink underline">Clear filters</Link>}>
            Try another city or role, or turn off "Hires freshers".
          </Empty>
        ) : (
          <>
            <ul className={cx("divide-y divide-inland-200 rounded-[var(--radius-card)] border border-inland-200 bg-inland-0", list.isFetching && "opacity-70")}>
              {list.data.items.map((c) => (
                <DirectoryRow key={c.slug} c={c} />
              ))}
            </ul>
            {(page > 1 || list.data.hasMore) && (
              <div className="mt-4 flex items-center justify-between gap-3">
                <Button variant="secondary" disabled={page === 1} onClick={() => setPage((p) => p - 1)}>
                  Previous
                </Button>
                <span className="tnum text-sm text-inland-600">Page {page}</span>
                <Button variant="secondary" disabled={!list.data.hasMore} onClick={() => setPage((p) => p + 1)}>
                  Next
                </Button>
              </div>
            )}
          </>
        )}
      </div>

      {byKind.size > 0 && (
        <section className="mt-12" aria-labelledby="elsewhere">
          <h2 id="elsewhere" className="text-xl font-bold text-ink">
            Other places to look
          </h2>
          <p className="mt-1 max-w-[62ch] text-[15px] text-inland-700">Job boards and investor job boards. Job Radar doesn't read these sites; open them yourself.</p>
          <div className="mt-4 grid gap-6 md:grid-cols-2">
            {[...byKind].map(([kind, rows]) => (
              <div key={kind}>
                <h3 className="text-[15px] font-bold text-ink">{kind}</h3>
                <ul className="mt-2 space-y-2.5">
                  {rows.map((r) => (
                    <li key={r.url} className="text-sm">
                      <a href={r.url} target="_blank" rel="noopener noreferrer" className="font-medium text-ink underline underline-offset-2">
                        {r.name}
                      </a>
                      {r.focus && <span className="text-inland-700"> · {r.focus}</span>}
                      {r.tip && <p className="text-inland-600">{r.tip}</p>}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}
    </PublicShell>
  );
}
