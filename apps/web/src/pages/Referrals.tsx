import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Button, Empty, Field, Input, Notice, PageTitle, Panel, Skeleton, Tag } from "../components/ui";
import { api } from "../lib/api";
import { ago } from "../lib/format";
import type { ReferralsResponse } from "../lib/types";

const OUT_STATUS = { pending: { word: "Waiting", tone: "plain" }, referred: { word: "Referred", tone: "pass" }, declined: { word: "Not this time", tone: "plain" } } as const;

/** Opt-in alumni referrals: you list where you work; people from your college can ask once a month per company. */
export function ReferralsPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["referrals"], queryFn: () => api<ReferralsResponse>("/referrals") });
  const refresh = () => qc.invalidateQueries({ queryKey: ["referrals"] });
  const save = useMutation({ mutationFn: (b: object) => api("/referrals/me", { method: "PUT", json: b }), onSuccess: refresh });
  const leave = useMutation({ mutationFn: () => api("/referrals/me", { method: "DELETE" }), onSuccess: refresh });
  const answer = useMutation({ mutationFn: ({ id, status }: { id: string; status: string }) => api(`/referrals/requests/${id}/answer`, { method: "POST", json: { status } }), onSuccess: refresh });
  const [editing, setEditing] = useState(false);

  if (q.isPending) return <Skeleton className="mx-auto h-96 max-w-2xl" />;
  if (q.isError) return <Notice tone="fail">{q.error.message}</Notice>;
  const { me, incoming, outgoing } = q.data;

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    save.mutate({ companyName: String(f.get("company") ?? ""), role: String(f.get("role") ?? ""), open: true }, { onSuccess: () => setEditing(false) });
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageTitle sub="People from your own college helping each other get referred.">Referrals</PageTitle>

      <Panel className="p-4">
        <h2 className="text-[17px] font-bold">Take referral requests</h2>
        {me && !editing ? (
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <p className="min-w-0 flex-1 text-[15px]">
              You take requests at <span className="font-semibold">{me.companyName}</span>
              {me.role ? `, as ${me.role}` : ""}. {me.open ? "" : "Paused."}
            </p>
            <Button size="sm" onClick={() => save.mutate({ companyName: me.companyName, role: me.role, open: !me.open })}>
              {me.open ? "Pause" : "Resume"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
              Edit
            </Button>
            <Button size="sm" variant="ghost" onClick={() => leave.mutate()}>
              Stop
            </Button>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-2 space-y-3">
            <p className="text-sm text-inland-600">Only people from your college can ask, at most once a month per company, and you can report misuse. Your name is shown to a requester only after you refer them.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Where you work now">
                <Input name="company" required minLength={2} maxLength={120} defaultValue={me?.companyName} />
              </Field>
              <Field label="Your role (optional)">
                <Input name="role" maxLength={120} defaultValue={me?.role} />
              </Field>
            </div>
            {save.isError && <Notice tone="fail">{save.error.message}</Notice>}
            <Button type="submit" variant="primary" loading={save.isPending}>
              Save
            </Button>
          </form>
        )}
      </Panel>

      {me && (
        <section aria-labelledby="in-h">
          <h2 id="in-h" className="mb-2 text-[17px] font-bold">
            Requests to you
          </h2>
          {!incoming.length ? (
            <Empty title="No requests yet">When someone from your college asks for a referral at {me.companyName}, it shows here.</Empty>
          ) : (
            <ul className="space-y-3">
              {incoming.map((r) => (
                <li key={r.id}>
                  <Panel className="p-4">
                    <div className="flex flex-wrap items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="font-bold">{r.fromName}</p>
                        <p className="text-sm text-inland-600">
                          {[r.fromDegree, r.fromBatch && `${r.fromBatch} batch`, r.fromEmail].filter(Boolean).join(" · ")}
                        </p>
                      </div>
                      <span className="text-[13px] text-inland-500">{ago(r.createdAt)}</span>
                    </div>
                    <p className="mt-2 text-[15px]">
                      For{" "}
                      <a href={r.jobUrl} target="_blank" rel="noopener noreferrer" className="font-semibold">
                        {r.jobTitle}
                      </a>
                    </p>
                    <p className="mt-1 whitespace-pre-line text-[15px] text-inland-700">{r.note}</p>
                    {r.status === "pending" ? (
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Button size="sm" variant="primary" onClick={() => answer.mutate({ id: r.id, status: "referred" })}>
                          I've referred them
                        </Button>
                        <Button size="sm" onClick={() => answer.mutate({ id: r.id, status: "declined" })}>
                          Not this time
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => answer.mutate({ id: r.id, status: "reported" })}>
                          Report misuse
                        </Button>
                      </div>
                    ) : (
                      <p className="mt-2">
                        <Tag tone={r.status === "referred" ? "pass" : "plain"}>{r.status === "referred" ? "Referred" : "Declined"}</Tag>
                      </p>
                    )}
                  </Panel>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section aria-labelledby="out-h">
        <h2 id="out-h" className="mb-2 text-[17px] font-bold">
          Your requests
        </h2>
        {!outgoing.length ? (
          <Empty title="You haven't asked anyone yet">On a job page, "Ask for a referral" appears when someone from your college works there.</Empty>
        ) : (
          <ul className="divide-y divide-inland-200 rounded-[var(--radius-card)] border border-inland-200 bg-inland-0">
            {outgoing.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
                <span className="min-w-0 flex-1 font-semibold">{o.jobTitle}</span>
                <span className="text-[13px] text-inland-500">{ago(o.createdAt)}</span>
                <Tag tone={OUT_STATUS[o.status].tone}>{OUT_STATUS[o.status].word}</Tag>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
