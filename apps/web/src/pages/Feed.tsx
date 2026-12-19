import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bookmark, BookmarkCheck, MapPin, Search, SlidersHorizontal, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { DirectoryRow } from "../components/DirectoryRow";
import { AdzunaLabel } from "../components/AdzunaLabel";
import { Postmark } from "../components/Postmark";
import { Button, CHECK_STYLE, Empty, Input, Notice, PageTitle, Select, Skeleton, Tag, cx, linkButton, type CheckState } from "../components/ui";
import { api } from "../lib/api";
import { levelLabel, payLabel, placeLabel } from "../lib/format";
import { EMPLOYER_TYPE_LABEL } from "../lib/directory";
import type { DirectorySuggestion, Drive, FeedItem, FeedResponse } from "../lib/types";

type Strip = { batch: CheckState; education: CheckState; skills: CheckState; skillsMatched: number; skillsTotal: number };
type Item = FeedItem & { strip: Strip };

const BUCKETS = [
  { key: "strong", label: "Strong match" },
  { key: "stretch", label: "Stretch" },
  { key: "all", label: "All" },
] as const;

const DISMISS = [
  { key: "not_eligible", label: "Not eligible" },
  { key: "location", label: "Wrong location" },
  { key: "role", label: "Wrong role" },
  { key: "pay", label: "Pay too low" },
  { key: "skills", label: "Skills don't fit" },
  { key: "company", label: "Not this company" },
  { key: "other", label: "Other" },
] as const;

/** The same three slots on every row, so rows compare at a glance. */
function EligibilityStrip({ strip }: { strip: Strip }) {
  const slots: { label: string; full: string; state: CheckState; note?: string }[] = [
    { label: "Batch", full: "Batch and experience", state: strip.batch },
    { label: "Degree", full: "Degree, branch, CGPA and backlogs", state: strip.education },
    { label: "Skills", full: "Required skills", state: strip.skills, note: strip.skillsTotal ? `${strip.skillsMatched}/${strip.skillsTotal}` : undefined },
  ];
  if (slots.every((s) => s.state === "na")) return <p className="text-[13px] text-inland-500">No batch, degree or skill rules stated</p>;
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Eligibility">
      {slots.map((s) => {
        const S = CHECK_STYLE[s.state];
        return (
          <li key={s.label} title={`${s.full}: ${S.word}`} className={cx("inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[13px] font-medium", S.bg, S.text)}>
            <S.icon className="size-3.5" aria-hidden />
            <span>
              <span aria-hidden>{s.label}</span>
              <span className="sr-only">{s.full}</span>
              {s.note && <span className="tnum"> {s.note}</span>}
              <span className="sr-only">: {S.word}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function JobRow({ job, onSave, onDismiss }: { job: Item; onSave: (saved: boolean) => void; onDismiss: (reason: string) => void }) {
  const [dismissOpen, setDismissOpen] = useState(false);
  const pay = payLabel(job.pay, job.jobType);
  const mismatch = job.eligibility === "mismatch";
  return (
    <li className={cx("relative rounded-[var(--radius-card)] border bg-inland-0 transition-colors", mismatch ? "border-inland-200" : "border-inland-200 hover:border-inland-300")}>
      <div className="flex gap-3 p-4">
        <div className="min-w-0 flex-1">
          <Link to={`/jobs/${job.id}`} className="text-[17px] font-bold leading-snug text-ink no-underline after:absolute after:inset-0 hover:underline">
            {job.title}
          </Link>
          <p className="mt-0.5 text-sm text-inland-600">
            <span className="font-semibold text-inland-700">{job.companyName}</span>
            <span aria-hidden> · </span>
            <MapPin className="mb-0.5 inline size-3.5" aria-hidden /> {placeLabel(job.locationText, job.mode)}
            {pay && (
              <>
                {" "}
                · <span className="tnum font-semibold text-ink">{pay}</span>
              </>
            )}
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2">
            <EligibilityStrip strip={job.strip} />
            <span className="text-[13px] text-inland-500">
              {levelLabel(job.level)}
              {job.employerType && job.employerType !== "other" ? ` · ${EMPLOYER_TYPE_LABEL[job.employerType]}` : ""}
            </span>
            {job.source === "adzuna" && <AdzunaLabel className="relative z-10" />}
          </div>
          {mismatch ? (
            <p className="mt-2 text-sm text-fail">{job.blockers[0]}</p>
          ) : (
            job.reasons[0] && <p className="mt-2 text-sm text-inland-700">{job.reasons[0]}.</p>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-end justify-between gap-2">
          {job.fresh ? <Postmark label="Fresh" date={job.firstSeenAt} size={56} title={`Fresh: first seen ${new Date(job.firstSeenAt).toLocaleString("en-IN")}`} /> : <span className="h-14" />}
          <div className="relative z-10 flex gap-1">
            <button
              type="button"
              onClick={() => onSave(!job.saved)}
              className="grid size-9 place-items-center rounded text-inland-600 hover:bg-inland-100 hover:text-ink"
              aria-pressed={job.saved}
              aria-label={job.saved ? "Remove from saved" : "Save for later"}
              title={job.saved ? "Saved" : "Save"}
            >
              {job.saved ? <BookmarkCheck className="size-5 text-postmark" /> : <Bookmark className="size-5" />}
            </button>
            <button
              type="button"
              onClick={() => setDismissOpen((o) => !o)}
              className="grid size-9 place-items-center rounded text-inland-600 hover:bg-inland-100 hover:text-ink"
              aria-expanded={dismissOpen}
              aria-label="Not for me"
              title="Not for me"
            >
              <X className="size-5" />
            </button>
          </div>
        </div>
      </div>
      {dismissOpen && (
        <div className="relative z-10 border-t border-dashed border-inland-300 px-4 py-3">
          <p className="mb-2 text-sm font-semibold text-inland-700">Hide this job because…</p>
          <div className="flex flex-wrap gap-1.5">
            {DISMISS.map((d) => (
              <Button key={d.key} size="sm" onClick={() => onDismiss(d.key)}>
                {d.label}
              </Button>
            ))}
          </div>
        </div>
      )}
    </li>
  );
}

/**
 * Companies from the directory that hire for this student's roles and cities. Shown in full when the
 * feed is thin; otherwise folded to a few names, since jobs come first.
 */
function HiringForYou({ thin }: { thin: boolean }) {
  const q = useQuery({ queryKey: ["directory-suggestions"], queryFn: () => api<{ items: DirectorySuggestion[] }>("/directory/suggestions"), staleTime: 30 * 60_000 });
  const [open, setOpen] = useState(false);
  const items = q.data?.items ?? [];
  if (!items.length) return null;
  const shown = thin || open ? items.slice(0, 8) : [];
  return (
    <section aria-labelledby="hiring-h" className={cx("rounded-[var(--radius-card)] border border-inland-200 bg-inland-0", thin ? "mt-6" : "mb-4")}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 pt-3">
        <h2 id="hiring-h" className="text-[15px] font-bold text-ink">
          Companies hiring for you
        </h2>
        {!thin && !open && <p className="min-w-0 flex-1 truncate text-sm text-inland-600">{items.slice(0, 4).map((i) => i.name).join(", ")} and more</p>}
        <div className="ml-auto flex gap-3 text-sm">
          {!thin && (
            <button type="button" className="font-medium text-ink underline underline-offset-2" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="hiring-list">
              {open ? "Hide" : "Show"}
            </button>
          )}
          <Link to="/directory" className="font-medium">
            All companies
          </Link>
        </div>
      </div>
      {shown.length > 0 ? (
        <ul id="hiring-list" className="mt-1 divide-y divide-inland-200">
          {shown.map((c) => (
            <DirectoryRow key={c.slug} c={c} reasons={c.match.reasons} />
          ))}
        </ul>
      ) : (
        <div className="h-3" />
      )}
    </section>
  );
}

/** Mass fresher programs with a registration window. Only shown while registration is open or upcoming. */
function DrivesStrip() {
  const q = useQuery({ queryKey: ["drives"], queryFn: () => api<{ items: Drive[] }>("/drives"), staleTime: 10 * 60_000 });
  const items = (q.data?.items ?? []).filter((d) => d.eligible !== false).slice(0, 3);
  if (!items.length) return null;
  const daysLeft = (d: string) => Math.ceil((new Date(`${d}T23:59:59+05:30`).getTime() - Date.now()) / 864e5);
  return (
    <section aria-labelledby="drives-h" className="mb-4 rounded-[var(--radius-card)] border border-inland-200 bg-inland-0 px-4 py-3">
      <h2 id="drives-h" className="text-[15px] font-bold text-ink">
        Fresher drives open now
      </h2>
      <ul className="mt-1.5 space-y-1.5">
        {items.map((d) => {
          const left = d.registrationCloses ? daysLeft(d.registrationCloses) : null;
          return (
            <li key={d.id} className="flex flex-wrap items-baseline gap-x-2 text-sm">
              <a href={d.officialUrl} target="_blank" rel="noopener noreferrer" className="font-semibold">
                {d.companyName}: {d.title}
              </a>
              {left != null && <span className={cx("tnum", left <= 3 ? "font-semibold text-fail" : "text-inland-600")}>{left <= 0 ? "closes today" : `closes in ${left} day${left === 1 ? "" : "s"}`}</span>}
              {d.eligible === true && <Tag tone="pass">Your batch</Tag>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function FeedPage() {
  const [params, setParams] = useSearchParams();
  const qc = useQueryClient();
  const bucket = (params.get("bucket") ?? "strong") as "strong" | "stretch" | "all";
  const filters = {
    bucket,
    jobType: params.get("jobType") ?? "",
    mode: params.get("mode") ?? "",
    employerType: params.get("employerType") ?? "",
    eligibleOnly: params.get("eligibleOnly") === "1",
    freshOnly: params.get("freshOnly") === "1",
    q: params.get("q") ?? "",
  };
  const set = (k: string, v: string | null) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
  };

  const query = useInfiniteQuery({
    queryKey: ["feed", filters],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => {
      const s = new URLSearchParams({ bucket, page: String(pageParam) });
      if (filters.jobType) s.set("jobType", filters.jobType);
      if (filters.mode) s.set("mode", filters.mode);
      if (filters.employerType) s.set("employerType", filters.employerType);
      if (filters.eligibleOnly) s.set("eligibleOnly", "true");
      if (filters.freshOnly) s.set("freshOnly", "true");
      if (filters.q) s.set("q", filters.q);
      return api<FeedResponse>(`/jobs/feed?${s}`);
    },
    getNextPageParam: (last) => (last.hasMore ? last.page + 1 : undefined),
  });

  const patchItem = (id: string, fn: (i: Item) => Item | null) =>
    qc.setQueryData(["feed", filters], (old: { pages: FeedResponse[]; pageParams: unknown[] } | undefined) =>
      old && { ...old, pages: old.pages.map((p) => ({ ...p, items: p.items.map((i) => fn(i as Item)).filter(Boolean) as Item[] })) },
    );

  const save = useMutation({
    mutationFn: ({ id, saved }: { id: string; saved: boolean }) => api(`/jobs/${id}/save`, { method: saved ? "PUT" : "DELETE" }),
    onMutate: ({ id, saved }) => patchItem(id, (i) => (i.id === id ? { ...i, saved } : i)),
    onSettled: () => qc.invalidateQueries({ queryKey: ["saved"] }),
  });
  const dismiss = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => api(`/jobs/${id}/dismiss`, { method: "PUT", json: { reason } }),
    onMutate: ({ id }) => patchItem(id, (i) => (i.id === id ? null : i)),
  });

  const counts = query.data?.pages[0]?.counts;
  const items = (query.data?.pages.flatMap((p) => p.items) ?? []) as Item[];
  const activeFilters = [filters.jobType, filters.mode, filters.employerType, filters.eligibleOnly, filters.freshOnly].filter(Boolean).length;
  const filtered = activeFilters > 0 || Boolean(filters.q);
  const [filtersOpen, setFiltersOpen] = useState(false);

  function onSearch(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    set("q", String(new FormData(e.currentTarget).get("q") ?? "").trim() || null);
  }

  return (
    <>
      <PageTitle sub="India roles for freshers from company job boards and Adzuna, ranked for your profile.">Your jobs</PageTitle>
      <DrivesStrip />
      {!query.isPending && items.length >= 5 && <HiringForYou thin={false} />}

      <div className="sticky top-14 z-20 -mx-4 mb-4 border-b border-inland-200 bg-inland-50/95 px-4 pb-3 pt-1 backdrop-blur-sm">
        <div role="tablist" aria-label="Match buckets" className="flex gap-1 overflow-x-auto">
          {BUCKETS.map((b) => {
            const n = b.key === "strong" ? counts?.strong : b.key === "stretch" ? counts?.stretch : counts?.total;
            const active = bucket === b.key;
            return (
              <button
                key={b.key}
                role="tab"
                aria-selected={active}
                onClick={() => set("bucket", b.key === "strong" ? null : b.key)}
                className={cx(
                  "flex h-10 shrink-0 items-center gap-2 border-b-[3px] px-3 text-[15px] font-semibold transition-colors",
                  active ? "border-post-600 text-ink" : "border-transparent text-inland-600 hover:text-ink",
                )}
              >
                {b.label}
                {n != null && <span className={cx("tnum rounded px-1.5 text-[13px]", active ? "bg-post-50 text-post-700" : "bg-inland-100 text-inland-600")}>{n}</span>}
              </button>
            );
          })}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <form onSubmit={onSearch} className="relative min-w-[10rem] flex-1 md:max-w-xs" role="search">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-inland-400" aria-hidden />
            <Input name="q" defaultValue={filters.q} placeholder="Role or company" aria-label="Search role or company" className="h-9 pl-8 text-sm" />
          </form>
          {/* Phones: the filters fold behind one button so the jobs start in the first screen. */}
          <Button size="sm" className="h-9 md:hidden" onClick={() => setFiltersOpen((o) => !o)} aria-expanded={filtersOpen} aria-controls="feed-filters">
            <SlidersHorizontal className="size-4" aria-hidden />
            Filters{activeFilters > 0 && <span className="tnum rounded bg-ink px-1.5 text-xs text-white">{activeFilters}</span>}
          </Button>
          <div id="feed-filters" className={cx("w-full flex-wrap items-center gap-2 md:flex md:w-auto", filtersOpen ? "flex" : "hidden")}>
          <Select aria-label="Job type" value={filters.jobType} onChange={(e) => set("jobType", e.target.value || null)} className="h-9 w-auto text-sm">
            <option value="">Any type</option>
            <option value="internship">Internships</option>
            <option value="full_time">Full-time</option>
          </Select>
          <Select aria-label="Work mode" value={filters.mode} onChange={(e) => set("mode", e.target.value || null)} className="h-9 w-auto text-sm">
            <option value="">Any mode</option>
            <option value="onsite">On-site</option>
            <option value="hybrid">Hybrid</option>
            <option value="remote">Remote</option>
          </Select>
          <Select aria-label="Employer type" value={filters.employerType} onChange={(e) => set("employerType", e.target.value || null)} className="h-9 w-auto text-sm">
            <option value="">Any employer</option>
            {Object.entries(EMPLOYER_TYPE_LABEL)
              .filter(([k]) => k !== "other")
              .map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
          </Select>
          {(
            [
              ["eligibleOnly", "Eligible only"],
              ["freshOnly", "Last 24 hours"],
            ] as const
          ).map(([k, label]) => (
            <label key={k} className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-[var(--radius-card)] border border-inland-300 bg-inland-0 px-3 text-sm font-medium hover:border-inland-400">
              <input type="checkbox" className="size-4 accent-[var(--color-ink)]" checked={filters[k]} onChange={(e) => set(k, e.target.checked ? "1" : null)} />
              {label}
            </label>
          ))}
          </div>
          {filtered && (
            <Button size="sm" variant="ghost" onClick={() => setParams(bucket === "strong" ? {} : { bucket }, { replace: true })}>
              Clear filters
            </Button>
          )}
        </div>
      </div>

      {query.isPending ? (
        <ul className="space-y-3" aria-busy="true" aria-label="Loading jobs">
          {[0, 1, 2, 3].map((i) => (
            <li key={i} className="rounded-[var(--radius-card)] border border-inland-200 bg-inland-0 p-4">
              <Skeleton className="h-5 w-2/3" />
              <Skeleton className="mt-2 h-4 w-1/2" />
              <Skeleton className="mt-3 h-6 w-64" />
            </li>
          ))}
        </ul>
      ) : query.isError ? (
        <Notice tone="fail" action={<Button size="sm" onClick={() => query.refetch()}>Try again</Button>}>
          {query.error.message}
        </Notice>
      ) : items.length === 0 ? (
        filtered ? (
          <Empty title="No jobs match these filters" action={<Button onClick={() => setParams(bucket === "strong" ? {} : { bucket }, { replace: true })}>Clear filters</Button>}>
            Try a wider filter, or check the Stretch and All tabs.
          </Empty>
        ) : bucket === "strong" ? (
          <Empty
            title="No strong matches right now"
            action={
              <>
                <Button onClick={() => set("bucket", "stretch")}>See stretch roles</Button>
                <Link to="/profile" className={linkButton("ghost")}>
                  Add skills to your profile
                </Link>
              </>
            }
          >
            Strong matches need most of a job's required skills. Adding skills you've used in projects widens this list. New postings are checked every hour.
          </Empty>
        ) : (
          <Empty title="Nothing here yet" action={<Link to="/add" className={linkButton("primary")}>Add a job link</Link>}>
            Company boards are checked every hour. You can also paste any apply link to check it now.
          </Empty>
        )
      ) : (
        <>
          <ul className="space-y-3">
            {items.map((job) => (
              <JobRow key={job.id} job={job} onSave={(saved) => save.mutate({ id: job.id, saved })} onDismiss={(reason) => dismiss.mutate({ id: job.id, reason })} />
            ))}
          </ul>
          {query.hasNextPage && (
            <div className="mt-4 flex justify-center">
              <Button onClick={() => query.fetchNextPage()} loading={query.isFetchingNextPage}>
                Show more jobs
              </Button>
            </div>
          )}
          {counts && counts.mismatch > 0 && bucket === "all" && (
            <p className="mt-4 text-center text-sm text-inland-500">
              <Tag>{counts.mismatch}</Tag> jobs you don't meet a hard requirement for are listed last, with the reason.
            </p>
          )}
        </>
      )}
      {!query.isPending && !query.isError && items.length < 5 && <HiringForYou thin />}
    </>
  );
}
