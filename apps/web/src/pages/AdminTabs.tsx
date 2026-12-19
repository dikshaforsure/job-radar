import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RotateCcw, Trash2, Upload } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { Button, Empty, Field, Input, Notice, Panel, Skeleton, Tag, Textarea, cx } from "../components/ui";
import { ApiError, api } from "../lib/api";
import type { Drive } from "../lib/types";

const nf = new Intl.NumberFormat("en-IN");

// ---------------------------------------------------------------- imports
interface ImportSummary {
  id: number;
  fileName: string;
  total: number;
  createdAt: string;
  counts: Record<string, number>;
  jobsFound: number;
}
interface ImportRow {
  id: number;
  rowNumber: number;
  companyName: string | null;
  url: string;
  status: string;
  platform: string | null;
  jobsFound: number;
  message: string | null;
}

const ROW_STATUS: Record<string, { word: string; tone: "plain" | "pass" | "fail" | "info" | "postmark" }> = {
  pending: { word: "Waiting", tone: "plain" },
  working: { word: "Reading", tone: "postmark" },
  tracked: { word: "Tracked board", tone: "pass" },
  jsonld: { word: "Tracked page", tone: "pass" },
  unsupported: { word: "Unsupported", tone: "info" },
  no_jobs: { word: "No jobs found", tone: "info" },
  failed: { word: "Failed", tone: "fail" },
  duplicate: { word: "Duplicate", tone: "plain" },
  invalid: { word: "Not a link", tone: "fail" },
};

function ImportDetail({ id }: { id: number }) {
  const qc = useQueryClient();
  const [filter, setFilter] = useState<string>("all");
  const q = useQuery({ queryKey: ["admin-import", id], queryFn: () => api<{ rows: ImportRow[] }>(`/admin/imports/${id}`), refetchInterval: (query) => (query.state.data?.rows.some((r) => r.status === "pending" || r.status === "working") ? 5000 : false) });
  const retry = useMutation({ mutationFn: () => api<{ requeued: number }>(`/admin/imports/${id}/retry`, { method: "POST" }), onSuccess: () => qc.invalidateQueries({ queryKey: ["admin-import", id] }) });
  if (q.isPending) return <Skeleton className="h-40 w-full" />;
  if (q.isError) return <Notice tone="fail">{q.error.message}</Notice>;
  const rows = filter === "all" ? q.data.rows : q.data.rows.filter((r) => r.status === filter);
  const statuses = [...new Set(q.data.rows.map((r) => r.status))];
  return (
    <div className="mt-3">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <select aria-label="Show rows" value={filter} onChange={(e) => setFilter(e.target.value)} className="h-8 rounded border border-inland-300 bg-inland-0 px-2 text-sm">
          <option value="all">All rows</option>
          {statuses.map((s) => (
            <option key={s} value={s}>
              {ROW_STATUS[s]?.word ?? s}
            </option>
          ))}
        </select>
        <Button size="sm" onClick={() => retry.mutate()} loading={retry.isPending}>
          <RotateCcw className="size-3.5" aria-hidden />
          Retry failed, empty and unsupported
        </Button>
        {retry.data && <span className="text-[13px] text-inland-600">{retry.data.requeued} rows queued again</span>}
      </div>
      <div className="max-h-[28rem] overflow-auto rounded border border-inland-200">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-inland-50 text-left text-inland-600">
            <tr>
              <th className="px-2 py-1.5 font-semibold">Row</th>
              <th className="px-2 py-1.5 font-semibold">Company and link</th>
              <th className="px-2 py-1.5 font-semibold">Result</th>
              <th className="px-2 py-1.5 text-right font-semibold">Jobs</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-inland-200 align-top">
                <td className="tnum px-2 py-1.5 text-inland-500">{r.rowNumber}</td>
                <td className="max-w-[22rem] px-2 py-1.5">
                  <span className="font-semibold">{r.companyName ?? "—"}</span>
                  <a href={r.url} target="_blank" rel="noopener noreferrer" className="block truncate text-[13px] text-inland-600">
                    {r.url}
                  </a>
                </td>
                <td className="px-2 py-1.5">
                  <Tag tone={ROW_STATUS[r.status]?.tone ?? "plain"}>{ROW_STATUS[r.status]?.word ?? r.status}</Tag>
                  {r.platform && <span className="ml-1.5 text-[13px] text-inland-600">{r.platform}</span>}
                  {r.message && <p className="mt-0.5 text-[13px] text-inland-600">{r.message}</p>}
                </td>
                <td className="tnum px-2 py-1.5 text-right">{r.jobsFound || ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function ImportsTab() {
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState<number | null>(null);
  const list = useQuery({ queryKey: ["admin-imports"], queryFn: () => api<{ items: ImportSummary[] }>("/admin/imports"), refetchInterval: 10_000 });
  const upload = useMutation({
    mutationFn: async (file: File) => {
      const fd = new FormData();
      fd.append("file", file);
      // The company directory export is JSON; a plain list of links is a spreadsheet.
      if (/\.json$/i.test(file.name)) {
        const d = await api<{ companies: number; queued: number; blocked: number; importId: number | null }>("/admin/directory", { method: "POST", body: fd });
        return { id: d.importId, total: d.queued, invalid: 0, duplicates: 0, directory: d };
      }
      return { ...(await api<{ id: number; total: number; invalid: number; duplicates: number }>("/admin/imports", { method: "POST", body: fd })), directory: null };
    },
    onSuccess: (r) => {
      setOpen(r.id);
      qc.invalidateQueries({ queryKey: ["admin-imports"] });
      if (fileRef.current) fileRef.current.value = "";
    },
  });
  function submit(e: FormEvent) {
    e.preventDefault();
    const f = fileRef.current?.files?.[0];
    if (f) upload.mutate(f);
  }
  return (
    <div className="space-y-4">
      <Panel className="p-4">
        <h2 className="text-[17px] font-bold">Import career pages</h2>
        <p className="mt-1 max-w-[70ch] text-sm text-inland-600">
          Upload an .xlsx or .csv with a column of career page links (and optionally company names). Each link is checked for a Greenhouse, Lever, Ashby, Workable or SmartRecruiters board, then for structured job data on the page. Pages on other platforms are labelled so you can see what's left. The company directory export (.json) also works here.
        </p>
        <form onSubmit={submit} className="mt-3 flex flex-wrap items-end gap-3">
          <Field label="Spreadsheet or directory file" className="min-w-[16rem] flex-1">
            <Input ref={fileRef} type="file" accept=".xlsx,.csv,.json,text/csv,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" required className="py-1.5" />
          </Field>
          <Button type="submit" variant="primary" loading={upload.isPending}>
            <Upload className="size-4" aria-hidden />
            Upload and start
          </Button>
        </form>
        {upload.isError && (
          <div className="mt-3">
            <Notice tone="fail">{upload.error.message}</Notice>
          </div>
        )}
        {upload.data && (
          <div className="mt-3">
            <Notice tone="pass">
              {upload.data.directory ? `${nf.format(upload.data.directory.companies)} companies in the directory, ${nf.format(upload.data.directory.blocked)} link-only. ` : ""}
              {nf.format(upload.data.total)} rows queued{upload.data.invalid ? `, ${upload.data.invalid} not links` : ""}
              {upload.data.duplicates ? `, ${upload.data.duplicates} duplicates` : ""}. About 8 pages are read per minute.
            </Notice>
          </div>
        )}
      </Panel>
      {list.isPending ? (
        <Skeleton className="h-32 w-full" />
      ) : list.isError ? (
        <Notice tone="fail">{list.error.message}</Notice>
      ) : !list.data.items.length ? (
        <Empty title="No imports yet">Upload your career page sheet to start tracking those companies.</Empty>
      ) : (
        <ul className="space-y-3">
          {list.data.items.map((i) => {
            const c = i.counts;
            const done = (c.tracked ?? 0) + (c.jsonld ?? 0) + (c.unsupported ?? 0) + (c.no_jobs ?? 0) + (c.failed ?? 0) + (c.duplicate ?? 0) + (c.invalid ?? 0);
            return (
              <li key={i.id}>
                <Panel className="p-4">
                  <button type="button" className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 text-left" onClick={() => setOpen(open === i.id ? null : i.id)} aria-expanded={open === i.id}>
                    <span className="min-w-0 flex-1 font-bold">{i.fileName}</span>
                    <span className="tnum text-sm text-inland-600">
                      {nf.format(done)} of {nf.format(i.total)} read
                    </span>
                    <span className="tnum text-sm">
                      <span className="text-pass">{nf.format((c.tracked ?? 0) + (c.jsonld ?? 0))} tracked</span>
                      {" · "}
                      {nf.format(i.jobsFound)} jobs
                    </span>
                  </button>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-inland-100" role="progressbar" aria-valuemin={0} aria-valuemax={i.total} aria-valuenow={done} aria-label={`${i.fileName} progress`}>
                    <div className="h-full bg-postmark transition-[width] duration-500" style={{ width: `${(done / Math.max(1, i.total)) * 100}%` }} />
                  </div>
                  {open === i.id && <ImportDetail id={i.id} />}
                </Panel>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- drives
export function DrivesTab() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["admin-drives"], queryFn: () => api<{ items: Drive[] }>("/admin/drives") });
  const add = useMutation({ mutationFn: (b: object) => api("/admin/drives", { method: "POST", json: b }), onSuccess: () => qc.invalidateQueries({ queryKey: ["admin-drives"] }) });
  const del = useMutation({ mutationFn: (id: number) => api(`/admin/drives/${id}`, { method: "DELETE" }), onSuccess: () => qc.invalidateQueries({ queryKey: ["admin-drives"] }) });
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const s = (k: string) => String(f.get(k) ?? "").trim();
    add.mutate(
      {
        companyName: s("companyName"),
        title: s("title"),
        officialUrl: s("officialUrl"),
        batches: s("batches").split(/[ ,]+/).filter(Boolean).map(Number),
        eligibility: s("eligibility"),
        registrationOpens: s("opens") || null,
        registrationCloses: s("closes") || null,
        examDate: s("exam") || null,
      },
      { onSuccess: () => (e.target as HTMLFormElement).reset() },
    );
  }
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
      <Panel className="p-4">
        <h2 className="mb-1 text-[17px] font-bold">Add a fresher drive</h2>
        <p className="mb-3 text-sm text-inland-600">Mass hiring programs with a registration window. Always link the company's own page.</p>
        <form onSubmit={submit} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Company">
              <Input name="companyName" required maxLength={120} />
            </Field>
            <Field label="Batches" hint="e.g. 2025, 2026">
              <Input name="batches" pattern="[0-9 ,]*" />
            </Field>
          </div>
          <Field label="Program name">
            <Input name="title" required maxLength={200} placeholder="National Qualifier Test 2026" />
          </Field>
          <Field label="Official page">
            <Input name="officialUrl" type="url" required pattern="https://.*" placeholder="https://" />
          </Field>
          <Field label="Eligibility in brief">
            <Textarea name="eligibility" rows={2} maxLength={2000} placeholder="B.E./B.Tech, 60% throughout, no active backlogs" />
          </Field>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Opens">
              <Input name="opens" type="date" />
            </Field>
            <Field label="Closes">
              <Input name="closes" type="date" />
            </Field>
            <Field label="Exam">
              <Input name="exam" type="date" />
            </Field>
          </div>
          {add.isError && <Notice tone="fail">{add.error.message}</Notice>}
          <Button type="submit" variant="primary" loading={add.isPending}>
            Add drive
          </Button>
        </form>
      </Panel>
      <div>
        {list.isPending ? (
          <Skeleton className="h-40 w-full" />
        ) : list.isError ? (
          <Notice tone="fail">{list.error.message}</Notice>
        ) : !list.data.items.length ? (
          <Empty title="No drives yet">Add the big fresher programs here so students see them before registration closes.</Empty>
        ) : (
          <ul className="divide-y divide-inland-200 rounded-[var(--radius-card)] border border-inland-200 bg-inland-0">
            {list.data.items.map((d) => (
              <li key={d.id} className="flex items-start gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <a href={d.officialUrl} target="_blank" rel="noopener noreferrer" className="font-bold">
                    {d.companyName}: {d.title}
                  </a>
                  <p className="text-[13px] text-inland-600">
                    {d.batches.length ? `${d.batches.join(", ")} batch. ` : ""}
                    {d.registrationCloses ? `Closes ${d.registrationCloses}.` : "No closing date."}
                  </p>
                </div>
                <Button size="sm" variant="ghost" onClick={() => del.mutate(d.id)} aria-label={`Delete ${d.title}`}>
                  <Trash2 className="size-4" aria-hidden />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- telegram sources
interface Source {
  id: number;
  chatId: string;
  title: string;
  enabled: boolean;
}

export function TelegramTab() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["admin-tg"], queryFn: () => api<{ items: Source[] }>("/admin/telegram-sources") });
  const inv = () => qc.invalidateQueries({ queryKey: ["admin-tg"] });
  const add = useMutation({ mutationFn: (b: object) => api("/admin/telegram-sources", { method: "POST", json: b }), onSuccess: inv });
  const toggle = useMutation({ mutationFn: (s: Source) => api(`/admin/telegram-sources/${s.id}`, { method: "PATCH", json: { enabled: !s.enabled } }), onSuccess: inv });
  const del = useMutation({ mutationFn: (id: number) => api(`/admin/telegram-sources/${id}`, { method: "DELETE" }), onSuccess: inv });
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    add.mutate({ chatId: String(f.get("chatId") ?? "").trim(), title: String(f.get("title") ?? "").trim() }, { onSuccess: () => (e.target as HTMLFormElement).reset() });
  }
  return (
    <div className="space-y-4">
      <Panel className="p-4">
        <h2 className="text-[17px] font-bold">Channels the bot reads</h2>
        <p className="mt-1 max-w-[70ch] text-sm text-inland-600">
          Add the bot as an admin of a job channel, then add the channel here. Links in its posts are checked against official job boards and the scam rules; only links that resolve to a real posting are added.
        </p>
        <form onSubmit={submit} className="mt-3 flex flex-wrap items-end gap-3">
          <Field label="Channel id or @username" className="min-w-[12rem] flex-1">
            <Input name="chatId" required placeholder="@channelname or -100…" />
          </Field>
          <Field label="Name" className="min-w-[12rem] flex-1">
            <Input name="title" required maxLength={120} />
          </Field>
          <Button type="submit" variant="primary" loading={add.isPending}>
            Add channel
          </Button>
        </form>
        {add.isError && (
          <div className="mt-3">
            <Notice tone="fail">{add.error.message}</Notice>
          </div>
        )}
      </Panel>
      {list.data?.items.length ? (
        <ul className="divide-y divide-inland-200 rounded-[var(--radius-card)] border border-inland-200 bg-inland-0">
          {list.data.items.map((s) => (
            <li key={s.id} className="flex items-center gap-3 px-4 py-2.5">
              <span className="min-w-0 flex-1">
                <span className="font-semibold">{s.title}</span> <span className="text-sm text-inland-600">{s.chatId}</span>
              </span>
              <Button size="sm" onClick={() => toggle.mutate(s)}>
                {s.enabled ? "Pause" : "Resume"}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => del.mutate(s.id)} aria-label={`Remove ${s.title}`}>
                <Trash2 className="size-4" aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      ) : list.isPending ? (
        <Skeleton className="h-20 w-full" />
      ) : (
        <Empty title="No channels yet">Users can still forward posts to the bot privately.</Empty>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- scam review
interface ReviewJob {
  id: string;
  title: string;
  companyName: string;
  applyUrl: string;
  trust: string;
  scam: { level: "ok" | "caution" | "block"; score: number; reasons: string[] } | null;
  hidden: boolean;
  source: string;
}

export function ScamTab() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["admin-scam"], queryFn: () => api<{ items: ReviewJob[] }>("/admin/scam-review") });
  const hide = useMutation({ mutationFn: (j: ReviewJob) => api(`/admin/jobs/${j.id}`, { method: "PATCH", json: { hidden: !j.hidden } }), onSuccess: () => qc.invalidateQueries({ queryKey: ["admin-scam"] }) });
  if (list.isPending) return <Skeleton className="h-40 w-full" />;
  if (list.isError) return <Notice tone="fail">{list.error.message}</Notice>;
  if (!list.data.items.length) return <Empty title="Nothing to review">Jobs flagged by the scam rules, and community-shared jobs, show up here.</Empty>;
  return (
    <ul className="space-y-3">
      {list.data.items.map((j) => (
        <li key={j.id}>
          <Panel className={cx("p-4", j.hidden && "opacity-70")}>
            <div className="flex flex-wrap items-start gap-3">
              <div className="min-w-0 flex-1">
                <p className="font-bold">{j.title}</p>
                <p className="text-sm text-inland-600">
                  {j.companyName} ·{" "}
                  <a href={j.applyUrl} target="_blank" rel="noopener noreferrer nofollow" className="break-all">
                    {j.applyUrl}
                  </a>
                </p>
              </div>
              {j.scam && <Tag tone={j.scam.level === "block" ? "fail" : j.scam.level === "caution" ? "info" : "plain"}>{j.scam.level === "block" ? "Likely scam" : j.scam.level === "caution" ? "Caution" : "Looks fine"}</Tag>}
              {j.hidden && <Tag>Hidden</Tag>}
            </div>
            {j.scam?.reasons.length ? (
              <ul className="mt-2 list-disc pl-5 text-sm text-inland-700">
                {j.scam.reasons.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            ) : null}
            <div className="mt-3">
              <Button size="sm" variant={j.hidden ? "secondary" : "danger"} onClick={() => hide.mutate(j)} loading={hide.isPending && hide.variables?.id === j.id}>
                {j.hidden ? "Show to users" : "Hide from users"}
              </Button>
            </div>
          </Panel>
        </li>
      ))}
    </ul>
  );
}

export const isForbidden = (e: unknown) => e instanceof ApiError && e.status === 403;

// ---------------------------------------------------------------- dead letters
interface DeadLetter {
  id: string;
  queue: string;
  failedAt: string;
  attempts: number;
  error: string;
  data: string;
}

export function DeadLettersTab() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["admin-dlq"], queryFn: () => api<{ items: DeadLetter[] }>("/admin/dead-letters"), refetchInterval: 30_000 });
  const retry = useMutation({ mutationFn: (d: DeadLetter) => api(`/admin/dead-letters/${d.queue}/${d.id}/retry`, { method: "POST" }), onSuccess: () => qc.invalidateQueries({ queryKey: ["admin-dlq"] }) });
  if (list.isPending) return <Skeleton className="h-40 w-full" />;
  if (list.isError) return <Notice tone="fail">{list.error.message}</Notice>;
  if (!list.data.items.length) return <Empty title="No failed jobs in the last 7 days">Background jobs that run out of retries show up here.</Empty>;
  return (
    <div className="overflow-x-auto rounded-[var(--radius-card)] border border-inland-200 bg-inland-0">
      <table className="w-full text-sm">
        <thead className="bg-inland-50 text-left text-inland-600">
          <tr>
            <th className="px-3 py-2 font-semibold">Queue</th>
            <th className="px-3 py-2 font-semibold">Failed</th>
            <th className="px-3 py-2 font-semibold">Error</th>
            <th className="px-3 py-2" />
          </tr>
        </thead>
        <tbody>
          {list.data.items.map((d) => (
            <tr key={d.id} className="border-t border-inland-200 align-top">
              <td className="px-3 py-2 font-semibold">{d.queue}</td>
              <td className="tnum whitespace-nowrap px-3 py-2 text-inland-600">
                {new Date(d.failedAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })} · {d.attempts} tries
              </td>
              <td className="max-w-[28rem] px-3 py-2">
                <p className="break-words text-fail">{d.error}</p>
                <p className="mt-0.5 truncate text-[13px] text-inland-500" title={d.data}>
                  {d.data}
                </p>
              </td>
              <td className="px-3 py-2 text-right">
                <Button size="sm" onClick={() => retry.mutate(d)} loading={retry.isPending && retry.variables?.id === d.id}>
                  <RotateCcw className="size-3.5" aria-hidden />
                  Run again
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------- switches
interface Flag {
  key: string;
  label: string;
  group: string;
  enabled: boolean;
  rollout: number;
  killedByEnv: boolean;
}
interface FlagsResponse {
  items: Flag[];
  breakers: { name: string; state: "closed" | "open" | "half_open" }[];
}
const BREAKER_WORD = { closed: "Working", half_open: "Testing one call", open: "Paused after errors" } as const;

/** Turn features off without a deploy. A switch set in the server's KILL_SWITCHES wins over this page. */
export function SwitchesTab() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["admin-flags"], queryFn: () => api<FlagsResponse>("/admin/flags"), refetchInterval: 30_000 });
  const save = useMutation({
    mutationFn: (f: Pick<Flag, "key" | "enabled" | "rollout">) => api<FlagsResponse>(`/admin/flags/${encodeURIComponent(f.key)}`, { method: "PUT", json: { enabled: f.enabled, rollout: f.rollout } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin-flags"] }),
  });
  if (q.isPending) return <Skeleton className="h-40 w-full" />;
  if (q.isError) return <Notice tone="fail">{q.error.message}</Notice>;
  const groups = new Map<string, Flag[]>();
  for (const f of q.data.items) groups.set(f.group, [...(groups.get(f.group) ?? []), f]);
  return (
    <div className="space-y-6">
      <p className="max-w-[62ch] text-sm text-inland-700">Changes reach every server within 30 seconds. A feature turned off in the server's settings stays off whatever this page says.</p>
      {save.isError && <Notice tone="fail">{save.error.message}</Notice>}
      {q.data.breakers.length > 0 && (
        <section aria-labelledby="ai-providers-h">
          <h2 id="ai-providers-h" className="text-[15px] font-bold text-ink">
            AI providers
          </h2>
          <ul className="mt-2 flex flex-wrap gap-2">
            {q.data.breakers.map((b) => (
              <li key={b.name}>
                <Tag tone={b.state === "closed" ? "pass" : b.state === "open" ? "fail" : undefined}>
                  {b.name}: {BREAKER_WORD[b.state]}
                </Tag>
              </li>
            ))}
          </ul>
        </section>
      )}
      {[...groups].map(([group, flags]) => (
        <section key={group} aria-labelledby={`flags-${group}`}>
          <h2 id={`flags-${group}`} className="text-[15px] font-bold text-ink">
            {group}
          </h2>
          <ul className="mt-2 divide-y divide-inland-200 rounded-[var(--radius-card)] border border-inland-200 bg-inland-0">
            {flags.map((f) => (
              <li key={f.key} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                <label className="flex min-w-0 flex-1 basis-56 cursor-pointer items-center gap-3">
                  <input
                    type="checkbox"
                    role="switch"
                    className="size-4 accent-[var(--color-ink)]"
                    checked={f.enabled}
                    disabled={save.isPending}
                    onChange={(e) => save.mutate({ key: f.key, enabled: e.target.checked, rollout: f.rollout })}
                  />
                  <span>
                    <span className="font-semibold text-ink">{f.label}</span>
                    <span className="block text-[13px] text-inland-500">{f.key}</span>
                  </span>
                </label>
                {f.killedByEnv && <Tag tone="fail">Off in server settings</Tag>}
                <label className="flex items-center gap-2 text-sm text-inland-700">
                  Share of users
                  <select
                    className="h-8 rounded-[var(--radius-control)] border border-inland-300 bg-inland-0 px-2 text-sm"
                    value={f.rollout}
                    disabled={!f.enabled || save.isPending}
                    onChange={(e) => save.mutate({ key: f.key, enabled: f.enabled, rollout: Number(e.target.value) })}
                  >
                    {[100, 50, 20, 5, 0].map((n) => (
                      <option key={n} value={n}>
                        {n}%
                      </option>
                    ))}
                  </select>
                </label>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
