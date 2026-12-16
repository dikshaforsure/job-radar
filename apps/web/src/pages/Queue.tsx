import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, ExternalLink, FileText, Send } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { Button, Empty, Notice, PageTitle, Panel, Skeleton, Tag, Textarea, cx, linkButton } from "../components/ui";
import { api } from "../lib/api";
import { useCopy } from "../lib/copy";
import type { QueueAnswer, QueueChecklist, QueueDetail, QueueItem } from "../lib/types";

/** The four steps really are a sequence: you can't submit before the form is open. */
const STEPS: { key: keyof QueueChecklist; label: string }[] = [
  { key: "resume", label: "Approve resume" },
  { key: "answers", label: "Check answers" },
  { key: "opened", label: "Open the form" },
  { key: "submitted", label: "Submit it yourself" },
];

function Steps({ checklist, compact }: { checklist: QueueChecklist; compact?: boolean }) {
  return (
    <ol className={cx("flex flex-wrap gap-x-4 gap-y-1", compact ? "text-[13px]" : "text-sm")} aria-label="Progress">
      {STEPS.map((s, i) => {
        const done = checklist[s.key];
        return (
          <li key={s.key} className={cx("inline-flex items-center gap-1.5", done ? "text-pass" : "text-inland-500")}>
            <span className={cx("tnum grid size-5 place-items-center rounded-full border text-[11px] font-bold", done ? "border-pass bg-pass text-white" : "border-inland-300")} aria-hidden>
              {done ? <Check className="size-3" strokeWidth={3} /> : i + 1}
            </span>
            {s.label}
            <span className="sr-only">{done ? "(done)" : "(to do)"}</span>
          </li>
        );
      })}
    </ol>
  );
}

export function QueuePage() {
  const q = useQuery({ queryKey: ["queue"], queryFn: () => api<{ items: QueueItem[] }>("/queue") });
  const items = q.data?.items.filter((i) => i.status !== "dropped") ?? [];
  const open = items.filter((i) => i.status !== "applied");
  const done = items.filter((i) => i.status === "applied");
  return (
    <div className="mx-auto max-w-3xl">
      <PageTitle sub="Each job gets a tailored resume and drafted answers. You check them, open the official form and submit it yourself.">Apply queue</PageTitle>
      {q.isPending ? (
        <div className="space-y-3">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : q.isError ? (
        <Notice tone="fail" action={<Button size="sm" onClick={() => q.refetch()}>Try again</Button>}>{q.error.message}</Notice>
      ) : !items.length ? (
        <Empty title="Nothing queued yet" action={<Link to="/" className={linkButton("primary")}>Find a job</Link>}>
          On any job, choose "Prepare application" and it lands here with a resume made for it.
        </Empty>
      ) : (
        <>
          <ul className="space-y-3">
            {open.map((i) => (
              <li key={i.id}>
                <Panel as="article" className="p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link to={`/queue/${i.id}`} className="text-[17px] font-bold leading-snug text-ink">
                        {i.title}
                      </Link>
                      <p className="text-sm text-inland-600">{i.companyName}</p>
                    </div>
                    {i.closedAt ? <Tag tone="fail">Posting closed</Tag> : i.deadline ? <Tag tone="info">Closes {i.deadline}</Tag> : null}
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                    <Steps checklist={i.checklist} compact />
                    <Link to={`/queue/${i.id}`} className={linkButton("secondary", "sm")}>
                      Continue
                    </Link>
                  </div>
                </Panel>
              </li>
            ))}
          </ul>
          {!open.length && <Empty title="All caught up">Every queued job has been submitted. Track replies on your board.</Empty>}
          {done.length > 0 && (
            <section className="mt-8">
              <h2 className="mb-2 text-[15px] font-semibold text-inland-600">Submitted</h2>
              <ul className="divide-y divide-inland-200 rounded-[var(--radius-card)] border border-inland-200 bg-inland-0">
                {done.map((i) => (
                  <li key={i.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                    <span className="min-w-0 truncate">
                      <span className="font-semibold">{i.title}</span> <span className="text-inland-600">at {i.companyName}</span>
                    </span>
                    <Link to="/board" className="shrink-0 text-inland-700">
                      On board
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}

const SOURCE_TAG: Record<QueueAnswer["source"], { word: string; tone: "plain" | "pass" | "info" | "postmark" }> = {
  bank: { word: "Saved answer", tone: "pass" },
  profile: { word: "From profile", tone: "pass" },
  draft: { word: "Draft, check it", tone: "info" },
  empty: { word: "You need to answer", tone: "info" },
  edited: { word: "Edited", tone: "plain" },
};

function DiffView({ diff }: { diff: QueueDetail["diff"] }) {
  const changed = diff.some((d) => d.op !== "same");
  return (
    <div className="text-sm">
      {!changed && <p className="mb-2 text-inland-600">Same as your base resume.</p>}
      <ul className="space-y-px font-[inherit]">
        {diff.map((d, i) => (
          <li
            key={i}
            className={cx(
              "rounded-sm px-2 py-0.5 leading-relaxed",
              d.op === "add" && "bg-pass-50 text-pass",
              d.op === "del" && "bg-fail-50 text-fail line-through decoration-fail/50",
              d.op === "same" && "text-ink",
              /^(SUMMARY|EDUCATION|SKILLS|PROJECTS)$/.test(d.text) && "mt-3 font-bold text-inland-600",
            )}
          >
            <span className="sr-only">{d.op === "add" ? "Added: " : d.op === "del" ? "Removed: " : ""}</span>
            {d.text}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function QueueItemPage() {
  const { id = "" } = useParams();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["queue", id], queryFn: () => api<QueueDetail>(`/queue/${id}`) });
  const [answers, setAnswers] = useState<QueueAnswer[]>([]);
  const [dirty, setDirty] = useState(false);
  const { copied, copy } = useCopy();
  useEffect(() => {
    if (q.data && !dirty) setAnswers(q.data.item.answers);
  }, [q.data, dirty]);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["queue"] });
  };
  const patch = useMutation({
    mutationFn: (body: object) => api(`/queue/${id}`, { method: "PATCH", json: body }),
    onSuccess: () => {
      setDirty(false);
      refresh();
      qc.invalidateQueries({ queryKey: ["applications"] });
    },
  });
  const approve = useMutation({ mutationFn: (rid: string) => api(`/resumes/${rid}/approve`, { method: "POST" }), onSuccess: refresh });

  if (q.isPending) return <Skeleton className="mx-auto h-96 max-w-5xl" />;
  if (q.isError) return <Notice tone="fail">{q.error.message}</Notice>;
  const { item, job, resume, diff } = q.data;
  const applied = item.status === "applied";

  return (
    <div className="mx-auto max-w-5xl">
      <PageTitle
        sub={
          <>
            {job.companyName}
            {job.closedAt && <span className="text-fail"> · this posting has closed</span>}
          </>
        }
        right={<Steps checklist={item.checklist} />}
      >
        {job.title}
      </PageTitle>

      <Panel className="mb-4 flex flex-wrap items-center gap-3 p-4">
        <p className="min-w-0 flex-1 text-sm text-inland-700">
          {applied
            ? "Submitted. Replies you forward to Job Radar will move this card on your board."
            : "Open the official form, paste or autofill your answers, attach the resume, and submit it there."}
        </p>
        <a
          href={job.applyUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={linkButton(applied ? "secondary" : "primary")}
          onClick={() => !item.checklist.opened && patch.mutate({ checklist: { opened: true } })}
        >
          <ExternalLink className="size-4" aria-hidden />
          Open application form
        </a>
        {!applied && (
          <Button onClick={() => patch.mutate({ status: "applied" })} loading={patch.isPending && !dirty} disabled={!item.checklist.opened}>
            <Send className="size-4" aria-hidden />
            I've submitted it
          </Button>
        )}
      </Panel>
      {patch.isError && (
        <div className="mb-4">
          <Notice tone="fail">{patch.error.message}</Notice>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <Panel className="p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[17px] font-bold">Resume for this job</h2>
            {resume && (
              <div className="flex gap-2">
                <a href={`/api/resumes/${resume.id}/pdf`} target="_blank" rel="noopener noreferrer" className={linkButton("secondary", "sm")}>
                  <FileText className="size-4" aria-hidden />
                  PDF
                </a>
                {resume.approvedAt ? (
                  <Tag tone="pass">
                    <Check className="size-3.5" aria-hidden /> Approved
                  </Tag>
                ) : (
                  <Button size="sm" variant="primary" onClick={() => approve.mutate(resume.id)} loading={approve.isPending}>
                    Approve resume
                  </Button>
                )}
              </div>
            )}
          </div>
          <p className="mb-3 text-[13px] text-inland-600">
            Built only from your profile: skills this job asks for move up, and the three most relevant projects are kept. Green lines are new, struck lines were dropped.
          </p>
          {resume?.lint && !resume.lint.ok && <Notice tone="info">{resume.lint.issues} phrasing issue(s) found. Edit your profile text to fix them.</Notice>}
          <DiffView diff={diff} />
        </Panel>

        <Panel className="p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-[17px] font-bold">Answers</h2>
            <Button size="sm" variant={dirty ? "primary" : "secondary"} loading={patch.isPending && dirty} onClick={() => patch.mutate({ answers, checklist: { answers: true } })}>
              {dirty ? "Save answers" : item.checklist.answers ? "Checked" : "Mark as checked"}
            </Button>
          </div>
          <ul className="space-y-4">
            {answers.map((a, i) => (
              <li key={a.key}>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label htmlFor={`a-${a.key}`} className="text-sm font-semibold text-inland-700">
                    {a.question}
                  </label>
                  <Tag tone={SOURCE_TAG[a.source].tone}>{SOURCE_TAG[a.source].word}</Tag>
                </div>
                <div className="relative">
                  <Textarea
                    id={`a-${a.key}`}
                    rows={a.key === "why_company" ? 4 : 1}
                    value={a.answer}
                    placeholder={a.source === "empty" ? "Type your answer, or save it once in Answers" : undefined}
                    onChange={(e) => {
                      setDirty(true);
                      setAnswers((xs) => xs.map((x, j) => (j === i ? { ...x, answer: e.target.value, source: "edited" } : x)));
                    }}
                    className="pr-10"
                  />
                  {a.answer && (
                    <button
                      type="button"
                      onClick={() => copy(a.key, a.answer)}
                      className="absolute right-1.5 top-1.5 grid size-8 place-items-center rounded text-inland-500 hover:bg-inland-100 hover:text-ink"
                      aria-label={`Copy answer: ${a.question}`}
                    >
                      {copied === a.key ? <Check className="size-4 text-pass" /> : <Copy className="size-4" />}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-[13px] text-inland-600">
            Edits here apply to this job only. To reuse an answer everywhere, save it in <Link to="/answers">Answers</Link>.
          </p>
        </Panel>
      </div>
    </div>
  );
}
