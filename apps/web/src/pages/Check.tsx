import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import type { JobStructured } from "@jobradar/shared";
import { Postmark } from "../components/Postmark";
import { PublicShell } from "../components/PublicShell";
import { Button, CHECK_STYLE, CheckIcon, Field, Input, Notice, Select, Textarea, cx, linkButton } from "../components/ui";
import { api } from "../lib/api";
import { levelLabel, modeLabel, payLabel, softMisses } from "../lib/format";
import type { Eligibility, EligibilityCheck } from "../lib/types";

interface CheckResult {
  structured: JobStructured;
  eligibility: { overall: Eligibility; checks: EligibilityCheck[] } | null;
}

const VERDICT: Record<Eligibility, { stamp: string; line: string; tone: "postmark" | "cancel" }> = {
  eligible: { stamp: "MEETS", line: "You meet every rule this JD states.", tone: "postmark" },
  needs_info: { stamp: "CHECK", line: "Some rules depend on details you didn't enter.", tone: "postmark" },
  mismatch: { stamp: "NO MATCH", line: "You don't meet at least one stated rule.", tone: "cancel" },
};

/** What the JD says, in plain words. "Not stated" is a real answer: many JDs leave these out. */
function readings(s: JobStructured): [string, string | null][] {
  const list = (xs: string[] | null) => (xs?.length ? xs.join(", ") : null);
  const exp = s.experienceYears ? (s.experienceYears.max != null ? `${s.experienceYears.min} to ${s.experienceYears.max} years` : `${s.experienceYears.min}+ years`) : null;
  return [
    ["Level", s.level === "unknown" ? null : levelLabel(s.level)],
    ["Batch", s.batches?.length ? s.batches.join(", ") : null],
    ["Experience", exp],
    ["Degree", list(s.degrees)],
    ["Branch", list(s.branches)],
    ["Minimum CGPA", s.minCgpa ? `${s.minCgpa.value} out of ${s.minCgpa.scale}` : null],
    ["Active backlogs", s.maxActiveBacklogs == null ? null : s.maxActiveBacklogs === 0 ? "None allowed" : `Up to ${s.maxActiveBacklogs}`],
    ["Must-have skills", list(s.mustHaveSkills)],
    ["Nice to have", list(s.niceToHaveSkills)],
    ["Work mode", modeLabel(s.mode) || null],
    ["Pay", payLabel(s.pay, s.jobType === "unknown" ? "full_time" : s.jobType)],
    ["Deadline", s.deadline],
  ];
}

export function CheckPage() {
  const [result, setResult] = useState<CheckResult | null>(null);
  const run = useMutation({ mutationFn: (body: object) => api<CheckResult>("/public/check", { method: "POST", json: body }), onSuccess: setResult });

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const num = (k: string) => {
      const v = String(f.get(k) ?? "").trim();
      return v === "" ? null : Number(v);
    };
    run.mutate({
      text: String(f.get("text") ?? ""),
      batch: num("batch"),
      degree: String(f.get("degree") ?? "") || null,
      cgpa: num("cgpa"),
      cgpaScale: Number(f.get("scale") ?? 10),
      activeBacklogs: num("backlogs"),
    });
  }

  const misses = result?.eligibility?.overall === "eligible" ? softMisses(result.eligibility.checks) : null;
  const v = misses
    ? { stamp: "CHECK", line: `Nothing here rules you out, but you don't match what they ask for on ${misses}.`, tone: "postmark" as const }
    : result?.eligibility
      ? VERDICT[result.eligibility.overall]
      : null;

  return (
    <PublicShell>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <section aria-labelledby="check-title">
          <h1 id="check-title" className="text-[30px] font-bold leading-tight text-ink text-balance md:text-[36px]">
            Can you apply? Paste the JD and find out.
          </h1>
          <p className="mt-2 max-w-[58ch] text-[15px] text-inland-700">
            Job posts bury the rules that decide whether your application is even read: batch year, degree, CGPA cut-off, backlogs. This pulls them out and checks them against your details. No sign-up.
          </p>
          <form onSubmit={submit} className="mt-5 space-y-4">
            <Field label="Job description">
              <Textarea name="text" required minLength={50} maxLength={20000} rows={10} placeholder="Paste the full job description here" />
            </Field>
            <fieldset>
              <legend className="mb-2 text-sm font-semibold text-inland-700">Your details (optional, never stored)</legend>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Field label="Batch">
                  <Input name="batch" inputMode="numeric" pattern="20[1-3][0-9]" placeholder="2026" />
                </Field>
                <Field label="Degree">
                  <Select name="degree" defaultValue="">
                    <option value="">Choose</option>
                    {["B.Tech", "B.E.", "BCA", "B.Sc", "M.Tech", "MCA", "M.Sc", "MBA", "Diploma"].map((d) => (
                      <option key={d}>{d}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="CGPA">
                  <div className="flex gap-1">
                    <Input name="cgpa" inputMode="decimal" placeholder="8.1" className="w-0 flex-1" />
                    <Select name="scale" defaultValue="10" aria-label="CGPA scale" className="w-16 pr-6">
                      <option value="10">/10</option>
                      <option value="4">/4</option>
                      <option value="100">%</option>
                    </Select>
                  </div>
                </Field>
                <Field label="Backlogs">
                  <Input name="backlogs" inputMode="numeric" placeholder="0" />
                </Field>
              </div>
            </fieldset>
            <Button type="submit" variant="primary" loading={run.isPending}>
              Check eligibility
            </Button>
            {run.isError && <Notice tone="fail">{run.error.message}</Notice>}
          </form>
        </section>

        <section aria-live="polite" aria-label="Result">
          {!result ? (
            <div className="hidden h-full rounded-[var(--radius-card)] border border-dashed border-inland-300 lg:grid lg:place-items-center">
              <p className="max-w-[30ch] text-center text-sm text-inland-500">The rules this JD states will appear here, each with a plain reading.</p>
            </div>
          ) : (
            <div className="relative rounded-[var(--radius-card)] border border-inland-200 bg-inland-0 p-5">
              {v && (
                <div className="mb-4 flex items-center gap-4 border-b border-dashed border-inland-200 pb-4">
                  <Postmark label={v.stamp} date={new Date()} tone={v.tone} size={84} animate title={`Verdict: ${v.stamp.toLowerCase()}`} />
                  <p className={cx("text-[17px] font-bold leading-snug", result.eligibility!.overall === "mismatch" ? "text-fail" : "text-ink")}>{v.line}</p>
                </div>
              )}
              {result.eligibility && result.eligibility.checks.length > 0 && (
                <ul className="mb-4 space-y-2">
                  {result.eligibility.checks.map((c) => (
                    <li key={c.key} className="flex items-start gap-2 text-[15px]">
                      <CheckIcon state={c.status} className="mt-1" />
                      <span>
                        <span className="font-semibold">{c.label}:</span> {c.detail} <span className="sr-only">({CHECK_STYLE[c.status].word})</span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <h2 className="mb-1 text-[15px] font-bold text-inland-700">What the JD says</h2>
              <dl className="divide-y divide-dashed divide-inland-200 text-[15px]">
                {readings(result.structured).map(([k, val]) => (
                  <div key={k} className="grid grid-cols-[9rem_1fr] gap-3 py-1.5">
                    <dt className="text-inland-600">{k}</dt>
                    <dd className={val ? "text-ink" : "text-inland-400"}>{val ?? "Not stated"}</dd>
                  </div>
                ))}
              </dl>
              {result.structured.ambiguities.length > 0 && (
                <div className="mt-3">
                  <Notice tone="info">{result.structured.ambiguities.join(" ")}</Notice>
                </div>
              )}
              <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-dashed border-inland-200 pt-4">
                <p className="min-w-0 flex-1 text-sm text-inland-700">Get jobs like this checked for you every morning, from official company boards.</p>
                <Link to="/sign-in" className={linkButton("primary")}>
                  Create a free account
                </Link>
              </div>
            </div>
          )}
        </section>
      </div>
    </PublicShell>
  );
}
