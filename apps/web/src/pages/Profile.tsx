import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, Plus, Trash, Upload, X } from "lucide-react";
import { useId, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { Link, useNavigate } from "react-router";
import type { Profile } from "@jobradar/shared";
import { INDIA_CITIES } from "@jobradar/shared/location";
import { SKILLS } from "@jobradar/shared/skills";
import { Button, Field, Input, Notice, PageTitle, Panel, Select, Skeleton, Textarea, cx, linkButton } from "../components/ui";
import { ApiError, api } from "../lib/api";
import type { ProfileResponse } from "../lib/types";

const EMPTY: Profile = {
  fullName: null,
  education: { degree: null, branch: null, institution: null, batch: null, cgpa: null, activeBacklogs: null },
  skills: [],
  projects: [],
  experienceMonths: 0,
  githubUsername: null,
  preferences: { roles: [], locations: [], modes: [], jobTypes: [], minStipendMonthly: null, minCtcLpa: null },
};

const DEGREES = ["B.Tech", "B.E.", "BCA", "B.Sc", "MCA", "M.Tech", "M.Sc", "MBA"];
const BRANCHES = ["CSE", "IT", "ECE", "EEE", "Mechanical", "Civil", "AI & DS", "Other"];
const CITIES = [...Object.keys(INDIA_CITIES), "Remote"];
const ROLES = ["Software Engineer", "Frontend Developer", "Backend Developer", "Full Stack Developer", "Data Analyst", "Data Scientist", "ML Engineer", "DevOps Engineer", "QA Engineer", "Android Developer"];
const thisYear = new Date().getFullYear();

const num = (v: string) => (v.trim() === "" ? null : Number(v));

/** Chips with a text input; Enter or comma adds. Suggestions come from a datalist. */
function ChipInput({ label, values, onChange, suggestions, hint, max = 20 }: { label: string; values: string[]; onChange: (v: string[]) => void; suggestions: string[]; hint?: string; max?: number }) {
  const [text, setText] = useState("");
  const id = useId();
  const add = (raw: string) => {
    const v = raw.trim().replace(/,$/, "");
    if (!v || values.some((x) => x.toLowerCase() === v.toLowerCase()) || values.length >= max) return;
    onChange([...values, v]);
    setText("");
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      add(text);
    } else if (e.key === "Backspace" && !text && values.length) onChange(values.slice(0, -1));
  };
  return (
    <Field label={label} hint={hint}>
      <div className="rounded-[var(--radius-card)] border border-inland-300 bg-inland-0 p-1.5 focus-within:border-postmark focus-within:ring-2 focus-within:ring-postmark/20">
        <ul className="flex flex-wrap gap-1.5">
          {values.map((v) => (
            <li key={v} className="inline-flex items-center gap-1 rounded bg-inland-100 py-0.5 pl-2 pr-1 text-sm font-medium">
              {v}
              <button type="button" onClick={() => onChange(values.filter((x) => x !== v))} className="grid size-5 place-items-center rounded hover:bg-inland-200" aria-label={`Remove ${v}`}>
                <X className="size-3.5" />
              </button>
            </li>
          ))}
          <li className="min-w-[8rem] flex-1">
            <input
              list={id}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={onKey}
              onBlur={() => add(text)}
              className="h-7 w-full bg-transparent px-1 text-[15px] outline-none placeholder:text-inland-400"
              placeholder="Type and press Enter"
            />
            <datalist id={id}>
              {suggestions.filter((s) => !values.includes(s)).map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </li>
        </ul>
      </div>
    </Field>
  );
}

function Section({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <Panel className="p-4 md:p-5">
      <h2 className="text-[17px] font-bold">{title}</h2>
      {sub && <p className="mb-3 text-sm text-inland-600">{sub}</p>}
      <div className={cx(!sub && "mt-3")}>{children}</div>
    </Panel>
  );
}

export function ProfileForm({ initial, version, draftNote, onSaved }: { initial: Profile; version: number; draftNote?: string | null; onSaved: () => void }) {
  const qc = useQueryClient();
  const [p, setP] = useState<Profile>(initial);
  const [dirty, setDirty] = useState(false);
  const update = (fn: (d: Profile) => Profile) => {
    setP(fn);
    setDirty(true);
  };
  const edu = p.education;
  const setEdu = (patch: Partial<Profile["education"]>) => update((d) => ({ ...d, education: { ...d.education, ...patch } }));
  const setPref = (patch: Partial<Profile["preferences"]>) => update((d) => ({ ...d, preferences: { ...d.preferences, ...patch } }));

  const save = useMutation({
    mutationFn: () => api<ProfileResponse>("/profile", { method: "PUT", json: { profile: p, version } }),
    onSuccess: (r) => {
      qc.setQueryData(["profile"], r);
      qc.invalidateQueries({ queryKey: ["feed"] });
      setDirty(false);
      onSaved();
    },
  });

  const skillNames = p.skills.map((s) => s.name);
  const skillSuggestions = Object.keys(SKILLS);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
      className="space-y-4"
    >
      {draftNote && <Notice tone="info">{draftNote}</Notice>}

      <Section title="Education" sub="Used to check batch, degree, branch, CGPA and backlog rules in every posting.">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Degree">
            <Input list="degrees" value={edu.degree ?? ""} onChange={(e) => setEdu({ degree: e.target.value || null })} />
            <datalist id="degrees">{DEGREES.map((d) => <option key={d} value={d} />)}</datalist>
          </Field>
          <Field label="Branch">
            <Input list="branches" value={edu.branch ?? ""} onChange={(e) => setEdu({ branch: e.target.value || null })} />
            <datalist id="branches">{BRANCHES.map((d) => <option key={d} value={d} />)}</datalist>
          </Field>
          <Field label="College" className="sm:col-span-2">
            <Input value={edu.institution ?? ""} onChange={(e) => setEdu({ institution: e.target.value || null })} />
          </Field>
          <Field label="Graduation year (batch)">
            <Input type="number" inputMode="numeric" min={thisYear - 10} max={thisYear + 6} value={edu.batch ?? ""} onChange={(e) => setEdu({ batch: num(e.target.value) })} className="tnum" />
          </Field>
          <div className="grid grid-cols-[1fr_7rem] gap-2">
            <Field label="CGPA or percentage">
              <Input
                type="number"
                inputMode="decimal"
                step="0.01"
                min={0}
                max={edu.cgpa?.scale ?? 10}
                value={edu.cgpa?.value ?? ""}
                onChange={(e) => {
                  const v = num(e.target.value);
                  setEdu({ cgpa: v == null ? null : { value: v, scale: edu.cgpa?.scale ?? 10 } });
                }}
                className="tnum"
              />
            </Field>
            <Field label="Out of">
              <Select value={edu.cgpa?.scale ?? 10} onChange={(e) => edu.cgpa && setEdu({ cgpa: { ...edu.cgpa, scale: Number(e.target.value) as 4 | 10 | 100 } })}>
                <option value={10}>10</option>
                <option value={4}>4</option>
                <option value={100}>100 (%)</option>
              </Select>
            </Field>
          </div>
          <Field label="Active backlogs" hint="Many postings ask for zero. Leave blank if you'd rather not say; those checks will show as unknown.">
            <Input type="number" inputMode="numeric" min={0} max={99} value={edu.activeBacklogs ?? ""} onChange={(e) => setEdu({ activeBacklogs: num(e.target.value) })} className="tnum" />
          </Field>
          <Field label="Work experience (months)" hint="Internships count.">
            <Input type="number" inputMode="numeric" min={0} max={600} value={p.experienceMonths} onChange={(e) => update((d) => ({ ...d, experienceMonths: num(e.target.value) ?? 0 }))} className="tnum" />
          </Field>
        </div>
      </Section>

      <Section title="Skills" sub="Mark a skill as used in a project when you have one to show; those count more in matching.">
        <ChipInput
          label="Skills"
          values={skillNames}
          suggestions={skillSuggestions}
          max={80}
          onChange={(names) =>
            update((d) => ({ ...d, skills: names.map((n) => d.skills.find((s) => s.name === n) ?? { name: n, evidence: "claimed" as const }) }))
          }
        />
        {p.skills.length > 0 && (
          <ul className="mt-3 divide-y divide-dashed divide-inland-200">
            {p.skills.map((s) => (
              <li key={s.name} className="flex items-center justify-between gap-3 py-1.5 text-sm">
                <span className="font-medium">{s.name}</span>
                <label className="inline-flex items-center gap-2 text-inland-700">
                  <input
                    type="checkbox"
                    className="size-4 accent-[var(--color-ink)]"
                    checked={s.evidence !== "claimed"}
                    onChange={(e) => update((d) => ({ ...d, skills: d.skills.map((x) => (x.name === s.name ? { ...x, evidence: e.target.checked ? "project" : "claimed" } : x)) }))}
                  />
                  Used in a project
                </label>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Projects" sub="Fit checks quote from these, so use your own words.">
        <div className="space-y-3">
          {p.projects.map((pr, i) => {
            const setPr = (patch: Partial<typeof pr>) => update((d) => ({ ...d, projects: d.projects.map((x, j) => (j === i ? { ...x, ...patch } : x)) }));
            return (
              <div key={i} className="rounded-[var(--radius-card)] border border-dashed border-inland-300 p-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Project name">
                    <Input value={pr.name} required maxLength={120} onChange={(e) => setPr({ name: e.target.value })} />
                  </Field>
                  <Field label="Link (optional)">
                    <Input type="url" value={pr.url ?? ""} onChange={(e) => setPr({ url: e.target.value || null })} />
                  </Field>
                  <Field label="What it does" className="sm:col-span-2">
                    <Textarea rows={2} maxLength={2000} value={pr.description} onChange={(e) => setPr({ description: e.target.value })} />
                  </Field>
                  <div className="sm:col-span-2">
                    <ChipInput label="Built with" values={pr.skills} suggestions={skillSuggestions} max={30} onChange={(skills) => setPr({ skills })} />
                  </div>
                </div>
                <Button type="button" size="sm" variant="ghost" className="mt-2" onClick={() => update((d) => ({ ...d, projects: d.projects.filter((_, j) => j !== i) }))}>
                  <Trash className="size-4" aria-hidden /> Remove project
                </Button>
              </div>
            );
          })}
          {p.projects.length < 20 && (
            <Button type="button" onClick={() => update((d) => ({ ...d, projects: [...d.projects, { name: "", description: "", skills: [], url: null }] }))}>
              <Plus className="size-4" aria-hidden /> Add a project
            </Button>
          )}
        </div>
      </Section>

      <Section title="What you're looking for" sub="Shapes ranking only. Jobs outside these still appear, lower down.">
        <div className="grid gap-3 sm:grid-cols-2">
          <ChipInput label="Roles" values={p.preferences.roles} suggestions={ROLES} max={10} onChange={(roles) => setPref({ roles })} />
          <ChipInput label="Cities" values={p.preferences.locations} suggestions={CITIES} onChange={(locations) => setPref({ locations })} />
          <fieldset>
            <legend className="mb-1 text-sm font-semibold text-inland-700">Job type</legend>
            <div className="flex flex-wrap gap-3">
              {(["internship", "full_time"] as const).map((t) => (
                <label key={t} className="inline-flex items-center gap-2 text-[15px]">
                  <input
                    type="checkbox"
                    className="size-4 accent-[var(--color-ink)]"
                    checked={p.preferences.jobTypes.includes(t)}
                    onChange={(e) => setPref({ jobTypes: e.target.checked ? [...p.preferences.jobTypes, t] : p.preferences.jobTypes.filter((x) => x !== t) })}
                  />
                  {t === "internship" ? "Internship" : "Full-time"}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-1 text-sm font-semibold text-inland-700">Work mode</legend>
            <div className="flex flex-wrap gap-3">
              {(["onsite", "hybrid", "remote"] as const).map((m) => (
                <label key={m} className="inline-flex items-center gap-2 text-[15px] capitalize">
                  <input
                    type="checkbox"
                    className="size-4 accent-[var(--color-ink)]"
                    checked={p.preferences.modes.includes(m)}
                    onChange={(e) => setPref({ modes: e.target.checked ? [...p.preferences.modes, m] : p.preferences.modes.filter((x) => x !== m) })}
                  />
                  {m === "onsite" ? "On-site" : m}
                </label>
              ))}
            </div>
          </fieldset>
          <Field label="Minimum stipend (₹ per month)">
            <Input type="number" inputMode="numeric" min={0} step={1000} value={p.preferences.minStipendMonthly ?? ""} onChange={(e) => setPref({ minStipendMonthly: num(e.target.value) })} className="tnum" />
          </Field>
          <Field label="Minimum CTC (LPA)">
            <Input type="number" inputMode="decimal" min={0} step={0.5} value={p.preferences.minCtcLpa ?? ""} onChange={(e) => setPref({ minCtcLpa: num(e.target.value) })} className="tnum" />
          </Field>
        </div>
      </Section>

      <Section title="About you">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Full name">
            <Input value={p.fullName ?? ""} maxLength={120} autoComplete="name" onChange={(e) => update((d) => ({ ...d, fullName: e.target.value || null }))} />
          </Field>
          <Field label="GitHub username (optional)">
            <Input value={p.githubUsername ?? ""} maxLength={60} onChange={(e) => update((d) => ({ ...d, githubUsername: e.target.value || null }))} />
          </Field>
        </div>
      </Section>

      <Section title="Contact details for your resume">
        <p className="mb-3 text-sm text-inland-600">Printed on your resume PDF and used by the autofill extension. Leave out anything you don't want on it.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {(
            [
              ["email", "Email", "email", "email"],
              ["phone", "Phone", "tel", "tel"],
              ["city", "City", "text", "address-level2"],
              ["linkedinUrl", "LinkedIn URL", "url", "url"],
              ["portfolioUrl", "Portfolio or website", "url", "url"],
            ] as const
          ).map(([key, label, type, ac]) => (
            <Field key={key} label={label}>
              <Input
                type={type}
                autoComplete={ac}
                maxLength={300}
                value={p.contact?.[key] ?? ""}
                placeholder={type === "url" ? "https://" : undefined}
                onChange={(e) =>
                  update((d) => ({
                    ...d,
                    contact: { email: null, phone: null, linkedinUrl: null, portfolioUrl: null, city: null, ...d.contact, [key]: e.target.value.trim() || null },
                  }))
                }
              />
            </Field>
          ))}
        </div>
      </Section>

      <div className="sticky bottom-[calc(64px+env(safe-area-inset-bottom))] z-10 -mx-4 flex items-center gap-3 border-t border-inland-200 bg-inland-50/95 px-4 py-3 backdrop-blur-sm md:bottom-0">
        <Button type="submit" variant="primary" loading={save.isPending}>
          Save profile
        </Button>
        {save.isError && <span className="text-sm text-fail">{save.error instanceof ApiError && save.error.status === 409 ? save.error.message : `Couldn't save: ${save.error.message}`}</span>}
        {!save.isError && dirty && <span className="text-sm text-inland-600">Unsaved changes</span>}
        {!dirty && save.isSuccess && <span className="text-sm text-pass">Saved</span>}
      </div>
    </form>
  );
}

export function ProfilePage() {
  const q = useQuery({ queryKey: ["profile"], queryFn: () => api<ProfileResponse>("/profile") });
  if (q.isPending) return <Skeleton className="h-96 w-full" />;
  if (q.isError) return <Notice tone="fail">{q.error.message}</Notice>;
  return (
    <div className="mx-auto max-w-3xl">
      <PageTitle
        sub="Everything here is checked against each job. Nothing is shared with companies."
        right={
          <div className="flex gap-2">
            <Link to="/answers" className={linkButton("secondary", "sm")}>
              Saved answers
            </Link>
            <Link to="/connections" className={linkButton("secondary", "sm")}>
              Connections
            </Link>
            <Link to="/referrals" className={linkButton("secondary", "sm")}>
              Referrals
            </Link>
          </div>
        }
      >
        Your profile
      </PageTitle>
      <ProfileForm key={q.data.version} initial={q.data.profile ?? EMPTY} version={q.data.version} onSaved={() => undefined} />
      <YourData />
    </div>
  );
}

interface DraftResponse {
  draft: Profile;
  source: "ai" | "rules";
  note: string | null;
}

/** First run: upload a resume (or skip), then confirm every field. */
export function WelcomePage() {
  const navigate = useNavigate();
  const fileRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<DraftResponse | null>(null);
  const [manual, setManual] = useState(false);
  const [over, setOver] = useState(false);
  const read = useMutation({
    mutationFn: (file: File) => {
      const fd = new FormData();
      fd.append("resume", file);
      return api<DraftResponse>("/profile/resume", { method: "POST", body: fd });
    },
    onSuccess: setDraft,
  });

  const [tooBig, setTooBig] = useState(false);
  const pick = (file?: File | null) => {
    if (!file) return;
    const big = file.size > 5 * 1024 * 1024;
    setTooBig(big);
    if (!big) read.mutate(file);
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    pick(e.dataTransfer.files[0]);
  };

  if (draft || manual) {
    return (
      <div className="mx-auto max-w-3xl">
        <PageTitle sub="Check each field. Only what you confirm here is used for matching.">Confirm your profile</PageTitle>
        <ProfileForm
          initial={draft?.draft ?? EMPTY}
          version={0}
          draftNote={
            draft
              ? draft.source === "ai"
                ? "Read from your resume. Fix anything that's wrong before saving. Your resume file isn't stored."
                : `Read from your resume with simple rules${draft.note ? ` (${draft.note})` : ""}. Some fields may be empty; fill them in. Your resume file isn't stored.`
              : null
          }
          onSaved={() => navigate("/", { replace: true })}
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-xl">
      <PageTitle sub="Upload your resume and Job Radar fills in your profile. You check every field before it's used.">Set up your profile</PageTitle>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        className={cx(
          "rounded-[var(--radius-card)] border-2 border-dashed bg-inland-0 px-6 py-10 text-center transition-colors",
          over ? "border-postmark bg-postmark-50" : "border-inland-300",
        )}
      >
        {read.isPending ? (
          <div className="mx-auto max-w-xs space-y-2" aria-busy="true">
            <FileText className="mx-auto size-8 text-inland-400" aria-hidden />
            <p className="font-semibold">Reading your resume…</p>
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-2/3" />
          </div>
        ) : (
          <>
            <Upload className="mx-auto size-8 text-inland-500" aria-hidden />
            <p className="mt-2 font-semibold">Drop your resume PDF here</p>
            <p className="text-sm text-inland-600">PDF up to 5 MB. Text-based PDFs work best; scanned images can't be read.</p>
            <input ref={fileRef} type="file" accept="application/pdf,.pdf" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} aria-label="Choose resume PDF" />
            <Button variant="primary" className="mt-4" onClick={() => fileRef.current?.click()}>
              Choose a PDF
            </Button>
          </>
        )}
      </div>
      {(read.isError || tooBig) && (
        <div className="mt-3">
          <Notice tone="fail">{tooBig ? "That file is over 5 MB. Export a smaller PDF and try again." : read.error?.message}</Notice>
        </div>
      )}
      <div className="mt-4 text-center">
        <Button variant="ghost" onClick={() => setManual(true)}>
          Fill it in by hand instead
        </Button>
      </div>
    </div>
  );
}

/** DPDP-style rights: take everything with you, or delete it all. */
function YourData() {
  const [confirm, setConfirm] = useState("");
  const del = useMutation({
    mutationFn: () => api("/account", { method: "DELETE", json: { confirm } }),
    onSuccess: () => {
      localStorage.clear();
      location.assign("/check");
    },
  });
  return (
    <Panel as="section" className="mt-6 p-4 md:p-5">
      <h2 className="text-[17px] font-bold">Your data</h2>
      <p className="mt-1 text-sm text-inland-600">Download everything Job Radar stores about you as one JSON file, or delete your account and all of it.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <a href="/api/account/export" className={linkButton("secondary")} download>
          Download my data
        </a>
      </div>
      <details className="mt-4">
        <summary className="cursor-pointer text-sm font-semibold text-fail">Delete my account</summary>
        <div className="mt-2 space-y-2">
          <p className="text-sm text-inland-700">This deletes your profile, applications, saved answers, resumes, forwarded emails and connections. It can't be undone.</p>
          <label className="block">
            <span className="mb-1 block text-sm font-semibold text-inland-700">Type "delete my account" to confirm</span>
            <Input value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />
          </label>
          <Button variant="danger" disabled={confirm !== "delete my account"} loading={del.isPending} onClick={() => del.mutate()}>
            Delete my account and data
          </Button>
          {del.isError && <Notice tone="fail">{del.error.message}</Notice>}
        </div>
      </details>
    </Panel>
  );
}
