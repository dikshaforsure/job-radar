import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Navigate, useLocation, useNavigate } from "react-router";
import { Postmark } from "../components/Postmark";
import { Wordmark } from "../components/Shell";
import { Button, CheckIcon, Field, Input, Notice } from "../components/ui";
import { signIn, signUp, useSession } from "../lib/auth";
import { api } from "../lib/api";

/** One synthetic posting, so a first-time visitor sees what a checked job looks like. */
function ExampleLetter() {
  const rows = [
    { state: "pass" as const, text: "2026 batch: yours is 2026" },
    { state: "pass" as const, text: "B.Tech CSE/IT, 7.0 CGPA: yours is 8.1" },
    { state: "unknown" as const, text: "No active backlogs: add yours" },
    { state: "fail" as const, text: "Needs Go: not in your profile yet" },
  ];
  return (
    <figure className="relative rounded-[var(--radius-card)] border border-inland-300 bg-inland-0 p-4 text-ink shadow-[0_8px_24px_-12px_rgba(22,35,58,0.35)]">
      <div className="absolute right-3 top-3">
        <Postmark label="Fresh" date={new Date()} size={58} />
      </div>
      <p className="text-xs font-semibold text-inland-500">Example · synthetic posting</p>
      <p className="mt-1 pr-16 text-[17px] font-bold leading-snug">Software Engineer, New Grad</p>
      <p className="text-sm text-inland-600">Fintech company · Bengaluru · Hybrid · ₹12–16 LPA</p>
      <ul className="mt-3 space-y-1.5 border-t border-dashed border-inland-300 pt-3">
        {rows.map((r) => (
          <li key={r.text} className="flex items-start gap-2 text-sm">
            <CheckIcon state={r.state} className="mt-0.5" />
            {r.text}
          </li>
        ))}
      </ul>
    </figure>
  );
}

export function SignInPage() {
  const { data, isPending } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const [mode, setMode] = useState<"in" | "up">("in");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const health = useQuery({ queryKey: ["health"], queryFn: () => api<{ google: boolean }>("/health") });
  const from = (location.state as { from?: string } | null)?.from ?? "/";

  if (!isPending && data) return <Navigate to={from} replace />;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = String(f.get("email")).trim();
    const password = String(f.get("password"));
    setBusy(true);
    setError(null);
    const res =
      mode === "in"
        ? await signIn.email({ email, password })
        : await signUp.email({ email, password, name: String(f.get("name") || "").trim() || email.split("@")[0]! });
    setBusy(false);
    if (res.error) {
      setError(
        res.error.status === 401 || res.error.code === "INVALID_EMAIL_OR_PASSWORD"
          ? "That email and password don't match. Check them, or create an account."
          : (res.error.message ?? "Couldn't sign you in. Try again."),
      );
      return;
    }
    navigate(from, { replace: true });
  }

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[1.1fr_1fr]">
      <section className="bg-post-600 px-6 py-8 text-white md:flex md:flex-col md:justify-between md:px-12 md:py-12">
        <Wordmark />
        <div className="mt-8 max-w-md md:mt-0">
          <h1 className="text-[28px] font-bold leading-tight text-balance md:text-[34px]">Know if you're eligible before you apply.</h1>
          <p className="mt-3 text-white/85">
            Fresh India jobs from official company career boards, each one checked against your batch, degree, CGPA and skills. Then track every application,
            including the ones that never write back.
          </p>
        </div>
        <div className="mt-8 hidden max-w-sm md:block">
          <ExampleLetter />
        </div>
      </section>

      <section className="flex items-start justify-center px-6 py-8 md:items-center">
        <div className="w-full max-w-sm">
          <div role="tablist" aria-label="Account" className="mb-5 grid grid-cols-2 rounded-[var(--radius-card)] border border-inland-300 bg-inland-0 p-1">
            {(["in", "up"] as const).map((m) => (
              <button
                key={m}
                role="tab"
                aria-selected={mode === m}
                onClick={() => {
                  setMode(m);
                  setError(null);
                }}
                className={`h-9 rounded text-[15px] font-semibold transition-colors ${mode === m ? "bg-ink text-white" : "text-inland-600 hover:text-ink"}`}
              >
                {m === "in" ? "Sign in" : "Create account"}
              </button>
            ))}
          </div>

          <form onSubmit={submit} className="space-y-4" noValidate={false}>
            {mode === "up" && (
              <Field label="Your name">
                <Input name="name" autoComplete="name" />
              </Field>
            )}
            <Field label="Email">
              <Input name="email" type="email" autoComplete="email" required inputMode="email" />
            </Field>
            <Field label="Password" hint={mode === "up" ? "At least 8 characters." : undefined}>
              <Input name="password" type="password" autoComplete={mode === "in" ? "current-password" : "new-password"} required minLength={8} />
            </Field>
            {error && <Notice tone="fail">{error}</Notice>}
            <Button type="submit" variant="primary" className="w-full" loading={busy}>
              {mode === "in" ? "Sign in" : "Create account"}
            </Button>
          </form>

          {health.data?.google && (
            <>
              <div className="my-5 flex items-center gap-3 text-sm text-inland-500">
                <span className="h-px flex-1 bg-inland-200" />
                or
                <span className="h-px flex-1 bg-inland-200" />
              </div>
              <Button className="w-full" onClick={() => signIn.social({ provider: "google", callbackURL: window.location.origin + from })}>
                Continue with Google
              </Button>
            </>
          )}

          <p className="mt-6 text-sm text-inland-600">
            Job Radar never applies on your behalf and never asks for your job-portal passwords. You always submit on the company's own page.
          </p>
          <div className="mt-6 md:hidden">
            <ExampleLetter />
          </div>
        </div>
      </section>
    </div>
  );
}
