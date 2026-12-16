import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { Button, Field, Input, Notice, PageTitle, Panel, linkButton } from "../components/ui";
import { ApiError, api } from "../lib/api";

interface ResolveResult {
  jobId: string | null;
  companiesAdded: string[];
  message: string;
}

export function AddLinkPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [result, setResult] = useState<ResolveResult | null>(null);
  const resolve = useMutation({
    mutationFn: (url: string) => api<ResolveResult>("/jobs/resolve", { method: "POST", json: { url } }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["feed"] });
      if (r.jobId) navigate(`/jobs/${r.jobId}`);
      else setResult(r);
    },
  });

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setResult(null);
    let url = String(new FormData(e.currentTarget).get("url") ?? "").trim();
    if (url && !/^https?:\/\//i.test(url)) url = `https://${url}`;
    resolve.mutate(url);
  }

  const err = resolve.error instanceof ApiError ? resolve.error : null;

  return (
    <div className="mx-auto max-w-2xl">
      <PageTitle sub="Got a link from a Telegram channel, a friend or a careers page? Paste it to check your eligibility.">Add a job link</PageTitle>
      <Panel className="p-4">
        <form onSubmit={submit} className="space-y-3">
          <Field label="Apply link" hint="Greenhouse, Lever and Ashby links work best. Company career pages work when they publish job details.">
            <Input name="url" type="url" inputMode="url" required placeholder="https://jobs.lever.co/company/…" autoFocus />
          </Field>
          <Button type="submit" variant="primary" loading={resolve.isPending}>
            Check this job
          </Button>
        </form>
        {resolve.isPending && <p className="mt-3 text-sm text-inland-600">Reading the company's official job board…</p>}
        {err && (
          <div className="mt-3">
            <Notice tone="fail" action={err.code === "google_form" || err.code === "no_job_found" ? <Link to="/board?add=1" className={linkButton("secondary", "sm")}>Track by hand</Link> : undefined}>
              {err.message}
            </Notice>
          </div>
        )}
        {result && (
          <div className="mt-3">
            <Notice tone="pass" action={<Link to="/?bucket=all" className={linkButton("secondary", "sm")}>See jobs</Link>}>
              {result.message}
            </Notice>
          </div>
        )}
      </Panel>
      <p className="mt-4 text-sm text-inland-600">
        When a link points to a company board, every open role at that company is tracked from then on, for everyone using Job Radar.
      </p>
    </div>
  );
}
