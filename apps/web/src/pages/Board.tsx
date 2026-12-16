import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { Postmark } from "../components/Postmark";
import { Button, Empty, Field, Input, Notice, PageTitle, Panel, Select, Skeleton, cx, linkButton } from "../components/ui";
import { api } from "../lib/api";
import type { Application, ApplicationStatus } from "../lib/types";

const COLUMNS: { key: string; label: string; statuses: ApplicationStatus[] }[] = [
  { key: "saved", label: "Saved", statuses: ["saved"] },
  { key: "applied", label: "Applied", statuses: ["applied"] },
  { key: "interview", label: "Interview", statuses: ["interview"] },
  { key: "offer", label: "Offer", statuses: ["offer"] },
  { key: "closed", label: "Closed", statuses: ["rejected", "withdrawn"] },
];

const STATUS_LABEL: Record<ApplicationStatus, string> = {
  saved: "Saved",
  applied: "Applied",
  interview: "Interview",
  offer: "Offer",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
};

function AppCard({ app, onStatus, busy }: { app: Application; onStatus: (s: ApplicationStatus) => void; busy: boolean }) {
  const ghosted = app.flags.includes("likely_ghosted");
  const closed = app.flags.includes("posting_closed");
  const ended = app.status === "rejected" || app.status === "withdrawn";
  return (
    <li className={cx("rounded-[var(--radius-card)] border bg-inland-0 p-3", ghosted || closed ? "border-fail/30" : "border-inland-200")}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          {app.jobId ? (
            <Link to={`/jobs/${app.jobId}`} className={cx("font-bold leading-snug text-ink", ended && "text-inland-500 line-through")}>
              {app.title}
            </Link>
          ) : (
            <p className={cx("font-bold leading-snug", ended && "text-inland-500 line-through")}>{app.title}</p>
          )}
          <p className="text-sm text-inland-600">{app.companyName}</p>
        </div>
        {closed ? (
          <Postmark label="Closed" date={app.jobClosedAt ?? app.updatedAt} tone="cancel" size={52} />
        ) : ghosted ? (
          <Postmark label="No reply" date={app.lastSignalAt ?? app.updatedAt} tone="cancel" size={52} />
        ) : app.appliedAt ? (
          <Postmark label={STATUS_LABEL[app.status]} date={app.appliedAt} size={52} />
        ) : null}
      </div>
      {app.explanation && <p className={cx("mt-2 text-[13px] leading-snug", ghosted || closed ? "text-fail" : "text-inland-600")}>{app.explanation}</p>}
      <div className="mt-2.5 flex items-center gap-2">
        <Select aria-label={`Status for ${app.title}`} value={app.status} disabled={busy} onChange={(e) => onStatus(e.target.value as ApplicationStatus)} className="h-8 flex-1 text-sm">
          {Object.entries(STATUS_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Select>
        {app.url && (
          <a href={app.url} target="_blank" rel="noopener noreferrer" className="grid size-8 place-items-center rounded text-inland-600 hover:bg-inland-100" aria-label="Open the posting" title="Open the posting">
            <ExternalLink className="size-4" />
          </a>
        )}
      </div>
    </li>
  );
}

interface SavedJob {
  id: string;
  title: string;
  companyName: string;
  applyUrl: string;
  closedAt: string | null;
  savedAt: string;
}

/** A bookmarked job: not an application until you say you've applied. */
function SavedCard({ job }: { job: SavedJob }) {
  const qc = useQueryClient();
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["saved"] });
    qc.invalidateQueries({ queryKey: ["applications"] });
    qc.invalidateQueries({ queryKey: ["feed"] });
  };
  const applied = useMutation({ mutationFn: () => api("/applications", { method: "POST", json: { jobId: job.id, status: "applied" } }), onSuccess: refresh });
  const remove = useMutation({ mutationFn: () => api(`/jobs/${job.id}/save`, { method: "DELETE" }), onSuccess: refresh });
  const closed = Boolean(job.closedAt);
  return (
    <li className={cx("rounded-[var(--radius-card)] border bg-inland-0 p-3", closed ? "border-fail/30" : "border-inland-200")}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <Link to={`/jobs/${job.id}`} className={cx("font-bold leading-snug text-ink", closed && "text-inland-500 line-through")}>
            {job.title}
          </Link>
          <p className="text-sm text-inland-600">{job.companyName}</p>
        </div>
        {closed && <Postmark label="Closed" date={job.closedAt!} tone="cancel" size={52} />}
      </div>
      {closed ? (
        <p className="mt-2 text-[13px] text-fail">The company took this posting down.</p>
      ) : (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          <Button size="sm" variant="primary" onClick={() => applied.mutate()} loading={applied.isPending}>
            I've applied
          </Button>
          <Button size="sm" variant="ghost" onClick={() => remove.mutate()} loading={remove.isPending}>
            Remove
          </Button>
        </div>
      )}
      {closed && (
        <Button size="sm" variant="ghost" className="mt-1" onClick={() => remove.mutate()} loading={remove.isPending}>
          Remove
        </Button>
      )}
    </li>
  );
}

function AddExternal({ onDone }: { onDone: () => void }) {
  const qc = useQueryClient();
  const add = useMutation({
    mutationFn: (body: { title: string; companyName: string; url: string | null; status: ApplicationStatus }) => api("/applications", { method: "POST", json: body }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["applications"] });
      onDone();
    },
  });
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const url = String(f.get("url") ?? "").trim();
    add.mutate({ title: String(f.get("title")).trim(), companyName: String(f.get("company")).trim(), url: url || null, status: f.get("status") as ApplicationStatus });
  }
  return (
    <Panel className="mb-4 p-4">
      <h2 className="mb-3 text-[17px] font-bold">Track an application from elsewhere</h2>
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        <Field label="Role">
          <Input name="title" required maxLength={200} placeholder="SDE Intern" />
        </Field>
        <Field label="Company">
          <Input name="company" required maxLength={120} />
        </Field>
        <Field label="Link (optional)">
          <Input name="url" type="url" inputMode="url" />
        </Field>
        <Field label="Status">
          <Select name="status" defaultValue="applied">
            <option value="applied">Applied</option>
            <option value="saved">Saved</option>
            <option value="interview">Interview</option>
          </Select>
        </Field>
        {add.isError && (
          <div className="sm:col-span-2">
            <Notice tone="fail">{add.error.message}</Notice>
          </div>
        )}
        <div className="flex gap-2 sm:col-span-2">
          <Button type="submit" variant="primary" loading={add.isPending}>
            Add to board
          </Button>
          <Button type="button" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        </div>
      </form>
    </Panel>
  );
}

export function BoardPage() {
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const adding = params.get("add") === "1";
  const [tab, setTab] = useState("applied");
  const q = useQuery({ queryKey: ["applications"], queryFn: () => api<{ items: Application[] }>("/applications") });
  const saved = useQuery({ queryKey: ["saved"], queryFn: () => api<{ items: SavedJob[] }>("/jobs/saved") });
  const savedJobs = saved.data?.items ?? [];
  const update = useMutation({
    mutationFn: ({ id, status }: { id: string; status: ApplicationStatus }) => api(`/applications/${id}`, { method: "PATCH", json: { status } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["applications"] }),
  });

  const items = q.data?.items ?? [];
  const flagged = items.filter((a) => a.flags.length).length;
  const setAdding = (on: boolean) => setParams(on ? { add: "1" } : {}, { replace: true });

  return (
    <>
      <PageTitle
        sub={flagged ? `${flagged} application${flagged > 1 ? "s need" : " needs"} attention: no reply in weeks, or the posting was taken down.` : "Every application in one place. Silence and filled seats are flagged for you."}
        right={
          !adding && (
            <Button onClick={() => setAdding(true)}>
              <Plus className="size-4" aria-hidden /> Add from elsewhere
            </Button>
          )
        }
      >
        Your applications
      </PageTitle>

      {adding && <AddExternal onDone={() => setAdding(false)} />}

      {q.isPending ? (
        <div className="grid gap-3 lg:grid-cols-5" aria-busy="true">
          {COLUMNS.map((c) => (
            <Skeleton key={c.key} className="h-40" />
          ))}
        </div>
      ) : q.isError ? (
        <Notice tone="fail" action={<Button size="sm" onClick={() => q.refetch()}>Try again</Button>}>
          {q.error.message}
        </Notice>
      ) : items.length === 0 && savedJobs.length === 0 && !adding ? (
        <Empty
          title="No applications tracked yet"
          action={
            <>
              <Link to="/" className={linkButton("primary")}>
                Find a job
              </Link>
              <Button onClick={() => setAdding(true)}>Add one from elsewhere</Button>
            </>
          }
        >
          After you apply on a company's site, tap "I've applied, track it". If you hear nothing for 3 weeks, or the posting comes down, the card is stamped so you know where you stand.
        </Empty>
      ) : (
        <>
          <div role="tablist" aria-label="Board columns" className="mb-3 flex gap-1 overflow-x-auto lg:hidden">
            {COLUMNS.map((c) => {
              const n = items.filter((a) => c.statuses.includes(a.status)).length + (c.key === "saved" ? savedJobs.length : 0);
              return (
                <button
                  key={c.key}
                  role="tab"
                  aria-selected={tab === c.key}
                  onClick={() => setTab(c.key)}
                  className={cx("h-9 shrink-0 rounded-full border px-3 text-sm font-semibold", tab === c.key ? "border-ink bg-ink text-white" : "border-inland-300 bg-inland-0 text-inland-700")}
                >
                  {c.label} <span className="tnum">{n}</span>
                </button>
              );
            })}
          </div>
          <div className="grid gap-3 lg:grid-cols-5">
            {COLUMNS.map((c) => {
              const col = items.filter((a) => c.statuses.includes(a.status));
              const bookmarks = c.key === "saved" ? savedJobs : [];
              return (
                <section key={c.key} aria-label={c.label} className={cx("rounded-[var(--radius-card)] bg-inland-100/70 p-2", tab !== c.key && "hidden lg:block")}>
                  <h2 className="mb-2 hidden items-center justify-between px-1 text-sm font-bold text-inland-700 lg:flex">
                    {c.label} <span className="tnum font-semibold text-inland-500">{col.length + bookmarks.length}</span>
                  </h2>
                  {col.length + bookmarks.length === 0 ? (
                    <p className="px-1 py-4 text-center text-[13px] text-inland-500">Nothing here.</p>
                  ) : (
                    <ul className="space-y-2">
                      {bookmarks.map((j) => (
                        <SavedCard key={j.id} job={j} />
                      ))}
                      {col.map((a) => (
                        <AppCard key={a.id} app={a} busy={update.isPending && update.variables?.id === a.id} onStatus={(status) => update.mutate({ id: a.id, status })} />
                      ))}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}
