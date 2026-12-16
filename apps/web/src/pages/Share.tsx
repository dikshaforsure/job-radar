import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { Empty, Notice, PageTitle, Panel, Skeleton, linkButton } from "../components/ui";
import { api } from "../lib/api";
import type { QueueItem } from "../lib/types";

/** First http(s) link in what another app shared (WhatsApp and Telegram put it in "text"). */
export function sharedLink(params: URLSearchParams): string | null {
  const direct = params.get("url");
  if (direct && /^https?:\/\//i.test(direct)) return direct;
  const m = `${params.get("text") ?? ""} ${params.get("title") ?? ""}`.match(/https?:\/\/[^\s<>"')]+/i);
  return m ? m[0].replace(/[.,;!?]+$/, "") : null;
}

interface ResolveResult {
  jobId: string | null;
  message: string;
}

/** The PWA share target: share a job post from any app on Android and it lands here. */
export function SharePage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const link = sharedLink(params);
  const started = useRef(false);
  const resolve = useMutation({ mutationFn: (url: string) => api<ResolveResult>("/jobs/resolve", { method: "POST", json: { url } }) });
  const queue = useMutation({
    mutationFn: (jobId: string) => api<QueueItem>("/queue", { method: "POST", json: { jobId } }),
    onSuccess: (item) => {
      qc.invalidateQueries({ queryKey: ["queue"] });
      navigate(`/queue/${item.id}`);
    },
  });
  useEffect(() => {
    if (link && !started.current) {
      started.current = true;
      resolve.mutate(link);
    }
  }, [link, resolve]);

  return (
    <div className="mx-auto max-w-2xl">
      <PageTitle sub={link ? <span className="break-all">{link}</span> : undefined}>Shared job</PageTitle>
      {!link ? (
        <Empty title="No link in what you shared" action={<Link to="/add" className={linkButton("secondary")}>Paste a link instead</Link>}>
          Share a post that contains the apply link, or copy the link and paste it.
        </Empty>
      ) : resolve.isPending ? (
        <Panel className="space-y-2 p-4" aria-busy="true">
          <p className="text-sm text-inland-600">Reading the company's official job page…</p>
          <Skeleton className="h-6 w-2/3" />
        </Panel>
      ) : resolve.isError ? (
        <Notice tone="fail" action={<Link to="/board?add=1" className={linkButton("secondary", "sm")}>Track by hand</Link>}>
          {resolve.error.message}
        </Notice>
      ) : resolve.data?.jobId ? (
        <Panel className="p-4">
          <p className="text-[15px]">{resolve.data.message}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={linkButton("primary")} onClick={() => queue.mutate(resolve.data!.jobId!)} disabled={queue.isPending}>
              Prepare application
            </button>
            <Link to={`/jobs/${resolve.data.jobId}`} className={linkButton("secondary")}>
              See eligibility
            </Link>
          </div>
          {queue.isError && (
            <div className="mt-3">
              <Notice tone="fail">{queue.error.message}</Notice>
            </div>
          )}
        </Panel>
      ) : resolve.data ? (
        <Notice tone="pass" action={<Link to="/?bucket=all" className={linkButton("secondary", "sm")}>See jobs</Link>}>
          {resolve.data.message}
        </Notice>
      ) : null}
    </div>
  );
}
