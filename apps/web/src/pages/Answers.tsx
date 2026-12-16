import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Button, Field, Input, Notice, PageTitle, Panel, Skeleton, Textarea } from "../components/ui";
import { api } from "../lib/api";
import type { AnswerItem } from "../lib/types";

function AnswerRow({ item }: { item: AnswerItem }) {
  const qc = useQueryClient();
  const [value, setValue] = useState(item.answer);
  const save = useMutation({
    mutationFn: () => api(`/answers/${item.key}`, { method: "PUT", json: { question: item.question, answer: value } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["answers"] }),
  });
  const del = useMutation({ mutationFn: () => api(`/answers/${item.key}`, { method: "DELETE" }), onSuccess: () => qc.invalidateQueries({ queryKey: ["answers"] }) });
  const changed = value !== item.answer;
  return (
    <li className="py-4 first:pt-0 last:pb-0">
      <label htmlFor={`ans-${item.key}`} className="mb-1 block text-sm font-semibold text-inland-700">
        {item.question}
      </label>
      <Textarea id={`ans-${item.key}`} rows={item.key === "why_company" ? 3 : 1} value={value} onChange={(e) => setValue(e.target.value)} placeholder="Not answered yet" />
      <div className="mt-1.5 flex items-center gap-2">
        {changed && (
          <>
            <Button size="sm" variant="primary" onClick={() => save.mutate()} loading={save.isPending}>
              Save
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setValue(item.answer)}>
              Undo
            </Button>
          </>
        )}
        {save.isSuccess && !changed && <span className="text-[13px] text-pass">Saved</span>}
        {save.isError && <span className="text-[13px] text-fail">{save.error.message}</span>}
        {!item.isDefault && (
          <Button size="sm" variant="ghost" className="ml-auto" onClick={() => del.mutate()} loading={del.isPending} aria-label={`Delete question: ${item.question}`}>
            <Trash2 className="size-4" aria-hidden />
            Delete
          </Button>
        )}
      </div>
    </li>
  );
}

export function AnswersPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["answers"], queryFn: () => api<{ items: AnswerItem[] }>("/answers") });
  const add = useMutation({
    mutationFn: (b: { key: string; question: string; answer: string }) => api(`/answers/${b.key}`, { method: "PUT", json: { question: b.question, answer: b.answer } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["answers"] }),
  });
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const question = String(f.get("question") ?? "").trim();
    const key = question.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40) || "custom";
    add.mutate({ key: key.length < 2 ? `q_${key}` : key, question, answer: String(f.get("answer") ?? "") }, { onSuccess: () => (e.target as HTMLFormElement).reset() });
  }
  return (
    <div className="mx-auto max-w-2xl">
      <PageTitle sub="Write these once. They fill the apply queue and the browser extension, and you can still change them per job.">Saved answers</PageTitle>
      {q.isPending ? (
        <Skeleton className="h-80 w-full" />
      ) : q.isError ? (
        <Notice tone="fail">{q.error.message}</Notice>
      ) : (
        <Panel className="p-4">
          <ul className="divide-y divide-inland-200">
            {q.data.items.map((i) => (
              <AnswerRow key={`${i.key}:${i.updatedAt ?? ""}`} item={i} />
            ))}
          </ul>
        </Panel>
      )}
      <Panel className="mt-4 p-4">
        <h2 className="mb-3 text-[17px] font-bold">Add a question you keep seeing</h2>
        <form onSubmit={submit} className="space-y-3">
          <Field label="Question">
            <Input name="question" required maxLength={300} placeholder="Are you comfortable with rotational shifts?" />
          </Field>
          <Field label="Your answer">
            <Textarea name="answer" rows={2} maxLength={4000} />
          </Field>
          {add.isError && <Notice tone="fail">{add.error.message}</Notice>}
          <Button type="submit" loading={add.isPending}>
            <Plus className="size-4" aria-hidden />
            Add question
          </Button>
        </form>
      </Panel>
      <p className="mt-4 text-[13px] text-inland-600">Personal questions like gender, caste or date of birth are never filled for you. Answer those yourself on the form.</p>
    </div>
  );
}
