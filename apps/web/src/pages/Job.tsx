import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bookmark, BookmarkCheck, ChevronLeft, ExternalLink, Sparkles } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { AdzunaLabel } from "../components/AdzunaLabel";
import { Postmark } from "../components/Postmark";
import { Button, CheckIcon, Empty, Notice, Panel, Skeleton, Tag, Textarea, cx, linkButton } from "../components/ui";
import { api } from "../lib/api";
import { ago, levelLabel, payLabel, placeLabel, softMisses } from "../lib/format";
import type { FitCheckResponse, JobDetailResponse } from "../lib/types";

const OVERALL = {
  eligible: { text: "You meet every requirement this posting states.", tone: "pass" as const },
  needs_info: { text: "Add a few details to your profile to know for sure.", tone: "info" as const },
  mismatch: { text: "You don't meet at least one hard requirement.", tone: "fail" as const },
};

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[8.5rem_1fr] gap-3 border-b border-dashed border-inland-200 py-2 text-sm last:border-0">
      <dt className="text-inland-500">{label}</dt>
      <dd className="min-w-0 text-ink">{children ?? <span className="text-inland-400">Not stated</span>}</dd>
    </div>
  );
}

function FitCheck({ jobId }: { jobId: string }) {
  const fit = useMutation({ mutationFn: () => api<FitCheckResponse>(`/jobs/${jobId}/fit-check`, { method: "POST" }) });
  const d = fit.data;
  return (
    <Panel className="p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[17px] font-bold">Fit check</h2>
          <p className="text-sm text-inland-600">Your strengths and gaps for this job, each tied to the words it came from.</p>
        </div>
        {!d && (
          <Button variant="primary" onClick={() => fit.mutate()} loading={fit.isPending}>
            <Sparkles className="size-4" aria-hidden /> Run fit check
          </Button>
        )}
      </div>
      {fit.isError && (
        <div className="mt-3">
          <Notice tone="fail">{fit.error.message}</Notice>
        </div>
      )}
      {d && (
        <div className="mt-4 space-y-4">
          {d.narrative?.summary && <p className="text-[15px] leading-relaxed">{d.narrative.summary}</p>}
          {d.aiNote && <Notice tone="plain">{d.aiNote} Showing the rule-based check only.</Notice>}
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <h3 className="mb-2 text-sm font-semibold text-pass">What you bring</h3>
              {d.strengths.length === 0 && !d.narrative?.strengths.length ? (
                <p className="text-sm text-inland-500">None of the required skills are in your profile yet.</p>
              ) : (
                <ul className="space-y-2">
                  {d.strengths.map((s) => (
                    <li key={s.skill} className="text-sm">
                      <span className="flex items-center gap-1.5 font-semibold">
                        <CheckIcon state="pass" /> {s.skill}
                      </span>
                      <span className="ml-6 block text-inland-600">{s.evidence}</span>
                    </li>
                  ))}
                  {d.narrative?.strengths.map((s) => (
                    <li key={s.quote} className="ml-6 text-sm">
                      {s.point}
                      <q className="mt-0.5 block text-[13px] text-inland-500">{s.quote}</q>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <h3 className="mb-2 text-sm font-semibold text-fail">Gaps to close</h3>
              {d.gaps.length === 0 && !d.narrative?.gaps.length ? (
                <p className="text-sm text-inland-500">You have every skill this posting lists as required.</p>
              ) : (
                <ul className="space-y-2">
                  {d.gaps.map((g) => (
                    <li key={g.skill} className="text-sm">
                      <span className="flex items-center gap-1.5 font-semibold">
                        <CheckIcon state="fail" /> {g.skill}
                      </span>
                      {g.jobQuote && <q className="ml-6 mt-0.5 block text-[13px] text-inland-500">{g.jobQuote}</q>}
                      <span className="ml-6 block text-inland-700">{g.suggestion}</span>
                    </li>
                  ))}
                  {d.narrative?.gaps.map((g) => (
                    <li key={g.quote} className="ml-6 text-sm">
                      <span className="block font-semibold">{g.point}</span>
                      <q className="mt-0.5 block text-[13px] text-inland-500">{g.quote}</q>
                      <span className="mt-0.5 block text-inland-700">{g.suggestion}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
          {!!d.narrative?.droppedClaims && (
            <p className="text-[13px] text-inland-500">
              {d.narrative.droppedClaims} AI claim{d.narrative.droppedClaims > 1 ? "s were" : " was"} removed because the quote couldn't be found in your profile or the job.
            </p>
          )}
        </div>
      )}
    </Panel>
  );
}

/** Ask someone from your college who works at this company. Only shown when someone takes requests. */
function ReferralAsk({ jobId, company, title }: { jobId: string; company: string; title: string }) {
  const [open, setOpen] = useState(false);
  const avail = useQuery({ queryKey: ["referral-available", jobId], queryFn: () => api<{ count: number; reason: string | null }>(`/referrals/available/${jobId}`) });
  const [note, setNote] = useState(`Hi, I'm applying for the ${title} role at ${company}. I'd be grateful if you could refer me. My resume and the job link are below. Thank you for considering it.`);
  const send = useMutation({ mutationFn: () => api("/referrals/requests", { method: "POST", json: { jobId, note } }) });
  if (!avail.data?.count) return null;
  return (
    <Panel className="p-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="min-w-0 flex-1 text-[15px]">
          <span className="font-semibold">{avail.data.count === 1 ? "Someone" : `${avail.data.count} people`} from your college</span> at {company} take referral requests.
        </p>
        {!open && !send.isSuccess && (
          <Button size="sm" onClick={() => setOpen(true)}>
            Ask for a referral
          </Button>
        )}
      </div>
      {send.isSuccess ? (
        <div className="mt-3">
          <Notice tone="pass">Request sent. You'll see the answer on the Referrals page.</Notice>
        </div>
      ) : (
        open && (
          <div className="mt-3 space-y-2">
            <Textarea aria-label="Message to the referrer" rows={4} maxLength={600} value={note} onChange={(e) => setNote(e.target.value)} />
            <p className="text-[13px] text-inland-600">They'll see your name, email, batch, degree and this message. One request per company per month.</p>
            <div className="flex gap-2">
              <Button size="sm" variant="primary" onClick={() => send.mutate()} loading={send.isPending} disabled={note.trim().length < 20}>
                Send request
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
            </div>
            {send.isError && <Notice tone="fail">{send.error.message}</Notice>}
          </div>
        )
      )}
    </Panel>
  );
}

export function JobPage() {
  const { id = "" } = useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [fullText, setFullText] = useState(false);
  const q = useQuery({ queryKey: ["job", id], queryFn: () => api<JobDetailResponse>(`/jobs/${id}`) });

  const save = useMutation({
    mutationFn: (saved: boolean) => api(`/jobs/${id}/save`, { method: saved ? "PUT" : "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["job", id] });
      qc.invalidateQueries({ queryKey: ["saved"] });
      qc.invalidateQueries({ queryKey: ["feed"] });
    },
  });
  const track = useMutation({
    mutationFn: () => api<{ id: string }>("/applications", { method: "POST", json: { jobId: id, status: "applied" } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["job", id] });
      qc.invalidateQueries({ queryKey: ["applications"] });
    },
  });

  const prepare = useMutation({
    mutationFn: () => api<{ id: string }>("/queue", { method: "POST", json: { jobId: id } }),
    onSuccess: (item) => {
      qc.invalidateQueries({ queryKey: ["queue"] });
      navigate(`/queue/${item.id}`);
    },
  });

  if (q.isPending)
    return (
      <div className="space-y-3" aria-busy="true">
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-4 w-1/3" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  if (q.isError)
    return (
      <Empty title="This job couldn't be loaded" action={<Link to="/" className={linkButton()}>Back to jobs</Link>}>
        {q.error.message}
      </Empty>
    );

  const { job, eligibility, score, application, saved } = q.data;
  const s = job.structured;
  const pay = payLabel(s.pay, s.jobType);
  const closed = Boolean(job.closedAt);
  const misses = eligibility?.overall === "eligible" ? softMisses(eligibility.checks) : null;
  const partner = job.source === "adzuna";
  const overall = partner && eligibility?.overall === "eligible" && !misses ? { text: "Nothing in this summary rules you out. Read the full posting for batch, degree and CGPA rules before you apply.", tone: "info" as const } : misses ? { text: `Nothing here rules you out, but you don't match what they ask for on ${misses}.`, tone: "info" as const } : !eligibility ? null : eligibility.checks.length === 0 ? { text: "This posting states no batch, degree, CGPA or backlog rules.", tone: "plain" as const } : OVERALL[eligibility.overall];

  return (
    <article className="mx-auto max-w-3xl">
      <button type="button" onClick={() => (history.length > 1 ? navigate(-1) : navigate("/"))} className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-inland-600 hover:text-ink">
        <ChevronLeft className="size-4" aria-hidden /> Back
      </button>

      <header className="relative">
        <div className="flex items-start gap-4">
          <div className="min-w-0 flex-1">
            <h1 className={cx("text-[24px] font-bold leading-tight text-balance", closed && "text-inland-500 line-through decoration-fail/60")}>{job.title}</h1>
            <p className="mt-1 text-[15px] text-inland-700">
              <span className="font-semibold">{job.companyName}</span> · {placeLabel(job.locationText, s.mode)}
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <Tag>{levelLabel(s.level)}</Tag>
              {s.jobType !== "unknown" && <Tag>{s.jobType === "internship" ? "Internship" : "Full-time"}</Tag>}
              {pay && <Tag className="tnum">{pay}</Tag>}
              <Tag tone="postmark">First seen {ago(job.firstSeenAt)}</Tag>
              {partner && <AdzunaLabel />}
            </div>
          </div>
          {closed ? (
            <Postmark label="Closed" date={job.closedAt!} tone="cancel" size={68} animate title={partner ? "Posting no longer listed" : "Posting closed: taken down by the company"} />
          ) : (
            <Postmark label="First seen" date={job.firstSeenAt} size={68} />
          )}
        </div>

        {closed && (
          <div className="mt-3">
            <Notice tone="fail">This posting was taken down {ago(job.closedAt!)}. The seat is probably filled.</Notice>
          </div>
        )}

        <div className="mt-4 flex flex-wrap gap-2">
          {!closed && !application && (
            <Button variant="primary" onClick={() => prepare.mutate()} loading={prepare.isPending} title="A resume tailored to this job, drafted answers and a checklist">
              Prepare application
            </Button>
          )}
          {!closed && (
            <a href={job.applyUrl} target="_blank" rel="noopener noreferrer" className={linkButton(application ? "primary" : "secondary")}>
              {partner ? "See the full posting" : `Apply on ${job.companyName}'s site`} <ExternalLink className="size-4" aria-hidden />
            </a>
          )}
          {application ? (
            <Link to="/board" className={linkButton()}>
              On your board · {application.status.charAt(0).toUpperCase() + application.status.slice(1)}
            </Link>
          ) : (
            <Button onClick={() => track.mutate()} loading={track.isPending}>
              I've applied, track it
            </Button>
          )}
          <Button variant="ghost" onClick={() => save.mutate(!saved)} aria-pressed={saved}>
            {saved ? <BookmarkCheck className="size-4 text-postmark" aria-hidden /> : <Bookmark className="size-4" aria-hidden />}
            {saved ? "Saved" : "Save"}
          </Button>
        </div>
        {prepare.isError && (
          <div className="mt-2">
            <Notice tone="fail">{prepare.error.message}</Notice>
          </div>
        )}
        {track.isError && (
          <div className="mt-2">
            <Notice tone="fail">{track.error.message}</Notice>
          </div>
        )}
      </header>

      <div className="mt-6 space-y-4">
        {eligibility && overall && (
          <Panel className="p-4">
            <h2 className="text-[17px] font-bold">Can you apply?</h2>
            <p className={cx("text-sm font-medium", overall.tone === "pass" ? "text-pass" : overall.tone === "fail" ? "text-fail" : overall.tone === "plain" ? "text-inland-700" : "text-info")}>{overall.text}</p>
            {eligibility.checks.length > 0 && (
              <ul className="mt-3 divide-y divide-dashed divide-inland-200">
                {eligibility.checks.map((c) => (
                  <li key={c.key} className="flex items-start gap-2.5 py-2 text-sm">
                    <CheckIcon state={c.status} className="mt-0.5" />
                    <span className="w-28 shrink-0 font-semibold">{c.label}</span>
                    <span className="min-w-0 text-inland-700">{c.detail}</span>
                  </li>
                ))}
              </ul>
            )}
            {eligibility.overall === "needs_info" && (
              <Link to="/profile" className={cx(linkButton("secondary", "sm"), "mt-3")}>
                Complete your profile
              </Link>
            )}
          </Panel>
        )}

        {s.ambiguities.length > 0 && (
          <Panel className="border-info/30 bg-info-50/60 p-4">
            <h2 className="text-[15px] font-bold text-info">Unclear in this posting</h2>
            <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-ink">
              {s.ambiguities.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          </Panel>
        )}

        <Panel className="p-4">
          <h2 className="text-[17px] font-bold">What they ask for</h2>
          <p className="mb-2 text-[13px] text-inland-500">{job.structuredBy === "ai" ? "Read by rules and AI from the posting." : "Read by rules from the posting. AI reading is pending or off."}</p>
          <dl>
            <Fact label="Required skills">
              {s.mustHaveSkills.length ? (
                <span className="flex flex-wrap gap-1">
                  {s.mustHaveSkills.map((k) => (
                    <Tag key={k} tone={score?.matchedMustHave.includes(k) ? "pass" : score ? "fail" : "plain"}>
                      {k}
                    </Tag>
                  ))}
                </span>
              ) : null}
            </Fact>
            <Fact label="Good to have">{s.niceToHaveSkills.length ? s.niceToHaveSkills.join(", ") : null}</Fact>
            <Fact label="Batch">{s.batches?.join(", ") ?? null}</Fact>
            <Fact label="Experience">{s.experienceYears ? `${s.experienceYears.min}${s.experienceYears.max != null ? `–${s.experienceYears.max}` : "+"} years` : null}</Fact>
            <Fact label="Degree">{s.degrees?.join(", ") ?? null}</Fact>
            <Fact label="Branch">{s.branches?.join(", ") ?? null}</Fact>
            <Fact label="Minimum CGPA">{s.minCgpa ? `${s.minCgpa.value}${s.minCgpa.scale === 100 ? "%" : ` / ${s.minCgpa.scale}`}` : null}</Fact>
            <Fact label="Backlogs">{s.maxActiveBacklogs != null ? (s.maxActiveBacklogs === 0 ? "None allowed" : `Up to ${s.maxActiveBacklogs}`) : null}</Fact>
            <Fact label="Pay">{pay}</Fact>
            <Fact label="Deadline">{s.deadline ? new Date(s.deadline).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : null}</Fact>
          </dl>
        </Panel>

        {score && !closed && <FitCheck jobId={job.id} />}

        {!closed && <ReferralAsk jobId={job.id} company={job.companyName} title={job.title} />}

        {q.data.prep.length > 0 && (
          <Panel className="p-4">
            <h2 className="text-[17px] font-bold">Interview prep from this JD</h2>
            <p className="mb-3 text-[13px] text-inland-600">Only topics the posting states. Each says which part of the JD it comes from.</p>
            <ul className="space-y-3">
              {q.data.prep.map((p) => (
                <li key={p.topic}>
                  <p className="font-semibold text-ink">{p.topic}</p>
                  <p className="text-sm text-inland-600">{p.why}</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[15px] text-inland-700">
                    {p.practice.map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </Panel>
        )}

        <Panel className="p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[17px] font-bold">Full posting</h2>
            <a href={job.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm font-semibold text-inland-700">
              Original <ExternalLink className="size-3.5" aria-hidden />
            </a>
          </div>
          <div className={cx("relative mt-2 whitespace-pre-line text-[15px] leading-relaxed text-inland-700", !fullText && "max-h-64 overflow-hidden")}>
            {job.descriptionText || "The posting has no description text."}
            {!fullText && <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-inland-0" />}
          </div>
          {job.descriptionText.length > 600 && (
            <Button size="sm" variant="ghost" className="mt-2" onClick={() => setFullText((f) => !f)} aria-expanded={fullText}>
              {fullText ? "Show less" : "Read the whole posting"}
            </Button>
          )}
        </Panel>
      </div>
    </article>
  );
}
