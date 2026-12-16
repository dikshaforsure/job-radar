import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, Check, Copy, KeyRound, Mail, MessageCircle, Puzzle } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button, Input, Notice, PageTitle, Panel, Skeleton, Tag, linkButton } from "../components/ui";
import { api } from "../lib/api";
import { useCopy } from "../lib/copy";
import type { AccountSettings, Connections } from "../lib/types";

function Section({ icon: Icon, title, status, children }: { icon: typeof Mail; title: string; status: ReactNode; children: ReactNode }) {
  return (
    <Panel as="section" className="p-4">
      <div className="mb-2 flex items-center gap-2">
        <Icon className="size-5 text-inland-600" aria-hidden />
        <h2 className="text-[17px] font-bold">{title}</h2>
        <span className="ml-auto">{status}</span>
      </div>
      <div className="space-y-3 text-[15px] text-inland-700">{children}</div>
    </Panel>
  );
}

function CopyField({ id, value, label }: { id: string; value: string; label: string }) {
  const { copied, copy } = useCopy();
  return (
    <div className="flex items-stretch gap-2">
      <code className="min-w-0 flex-1 truncate rounded-[var(--radius-card)] border border-inland-300 bg-inland-50 px-3 py-2 text-sm text-ink" aria-label={label}>
        {value}
      </code>
      <Button size="md" onClick={() => copy(id, value)} aria-label={`Copy ${label}`}>
        {copied === id ? <Check className="size-4 text-pass" aria-hidden /> : <Copy className="size-4" aria-hidden />}
        {copied === id ? "Copied" : "Copy"}
      </Button>
    </div>
  );
}

export function ConnectionsPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["connections"], queryFn: () => api<Connections>("/connections") });
  const [code, setCode] = useState<{ code: string; deepLink: string | null; expiresAt: string } | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ["connections"] });
  const getCode = useMutation({ mutationFn: () => api<{ code: string; deepLink: string | null; expiresAt: string }>("/connections/telegram-code", { method: "POST" }), onSuccess: setCode });
  const unlink = useMutation({ mutationFn: () => api("/connections/telegram", { method: "DELETE" }), onSuccess: refresh });
  const newToken = useMutation({ mutationFn: () => api<{ token: string }>("/connections/extension-token", { method: "POST" }), onSuccess: (r) => (setToken(r.token), refresh()) });
  const revoke = useMutation({ mutationFn: () => api("/connections/extension-token", { method: "DELETE" }), onSuccess: () => (setToken(null), refresh()) });

  if (q.isPending) return <Skeleton className="mx-auto h-96 max-w-2xl" />;
  if (q.isError) return <Notice tone="fail">{q.error.message}</Notice>;
  const c = q.data;

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageTitle sub="Let replies, job posts and application forms flow into Job Radar without copy and paste.">Connections</PageTitle>

      <Section icon={Mail} title="Recruiter emails" status={c.inboxAddress ? <Tag tone="pass">Ready</Tag> : <Tag>Not set up on this server</Tag>}>
        {c.inboxAddress ? (
          <>
            <p>Forward replies from companies to this address, or set a Gmail filter to forward them automatically. Job Radar reads the outcome and moves the card on your board, showing the sentence it went by.</p>
            <CopyField id="inbox" value={c.inboxAddress} label="your forwarding address" />
            <p className="text-[13px] text-inland-600">Only the sender, subject and text are kept, and the text is deleted after 30 days. Never forward one-time passwords or bank mail here.</p>
          </>
        ) : (
          <p>The person running this Job Radar hasn't set up email forwarding yet.</p>
        )}
      </Section>

      <Section icon={MessageCircle} title="Telegram" status={c.telegram.linked ? <Tag tone="pass">Linked</Tag> : <Tag>Not linked</Tag>}>
        {!c.telegram.configured ? (
          <p>The Telegram bot isn't set up on this server yet.</p>
        ) : c.telegram.linked ? (
          <>
            <p>Forward any job post from a channel to the bot. It checks the link, replies with your eligibility and adds the job to your apply queue. Fresh matches and follow-up reminders also arrive there.</p>
            <Button variant="danger" onClick={() => unlink.mutate()} loading={unlink.isPending}>
              Unlink Telegram
            </Button>
          </>
        ) : (
          <>
            <p>Link your Telegram account to forward job posts straight from channels and get alerts there.</p>
            {code ? (
              <div className="space-y-2">
                {code.deepLink ? (
                  <a href={code.deepLink} target="_blank" rel="noopener noreferrer" className={linkButton("primary")}>
                    Open the bot in Telegram
                  </a>
                ) : null}
                <p className="text-sm">
                  Or send <code className="rounded bg-inland-100 px-1.5 py-0.5 font-semibold text-ink">/start {code.code}</code> to {c.telegram.botUsername ? `@${c.telegram.botUsername}` : "the bot"}. The code works for 15 minutes.
                </p>
                <Button size="sm" variant="ghost" onClick={refresh}>
                  I've sent it
                </Button>
              </div>
            ) : (
              <Button variant="primary" onClick={() => getCode.mutate()} loading={getCode.isPending}>
                Link Telegram
              </Button>
            )}
          </>
        )}
      </Section>

      <Section icon={Puzzle} title="Browser extension" status={c.extension.hasToken ? <Tag tone="pass">Token active</Tag> : <Tag>No token</Tag>}>
        <p>The Chrome extension fills Greenhouse, Lever, Ashby and Google Forms applications from your profile and attaches your resume. It never submits: you review and click Submit.</p>
        {token ? (
          <>
            <Notice tone="info">Copy this token into the extension now. It won't be shown again.</Notice>
            <CopyField id="token" value={token} label="extension token" />
          </>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button variant={c.extension.hasToken ? "secondary" : "primary"} onClick={() => newToken.mutate()} loading={newToken.isPending}>
            {c.extension.hasToken ? "Replace token" : "Create token"}
          </Button>
          {c.extension.hasToken && (
            <Button variant="danger" onClick={() => revoke.mutate()} loading={revoke.isPending}>
              Revoke token
            </Button>
          )}
        </div>
        {c.extension.hasToken && !token && c.extension.createdAt && <p className="text-[13px] text-inland-600">Created {new Date(c.extension.createdAt).toLocaleDateString("en-IN")}. Replacing it signs out the old one.</p>}
      </Section>
      <AccountSections />
    </div>
  );
}

/** Calendar feed and your own AI key: both are secrets shown once, like the extension token. */
function AccountSections() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["account"], queryFn: () => api<AccountSettings>("/account") });
  const refresh = () => qc.invalidateQueries({ queryKey: ["account"] });
  const [calUrl, setCalUrl] = useState<string | null>(null);
  const [key, setKey] = useState("");
  const newCal = useMutation({ mutationFn: () => api<{ url: string }>("/account/calendar", { method: "POST" }), onSuccess: (r) => (setCalUrl(r.url), refresh()) });
  const offCal = useMutation({ mutationFn: () => api("/account/calendar", { method: "DELETE" }), onSuccess: () => (setCalUrl(null), refresh()) });
  const saveKey = useMutation({ mutationFn: () => api("/account/byok", { method: "PUT", json: { apiKey: key } }), onSuccess: () => (setKey(""), refresh()) });
  const delKey = useMutation({ mutationFn: () => api("/account/byok", { method: "DELETE" }), onSuccess: refresh });
  if (!q.data) return null;
  const a = q.data;
  return (
    <>
      <Section icon={CalendarDays} title="Deadline calendar" status={a.calendar ? <Tag tone="pass">Feed active</Tag> : <Tag>Off</Tag>}>
        <p>Application deadlines of jobs you saved, follow-up reminders and fresher-drive closing dates, in Google Calendar or any calendar app. Add it as a calendar "from URL".</p>
        {calUrl && (
          <>
            <CopyField id="cal" value={calUrl} label="your calendar feed address" />
            <p className="text-sm text-inland-600">Shown once. Anyone with this address can read these dates, so keep it private.</p>
          </>
        )}
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => newCal.mutate()} loading={newCal.isPending}>
            {a.calendar ? "Make a new address" : "Create calendar address"}
          </Button>
          {a.calendar && (
            <Button variant="ghost" onClick={() => offCal.mutate()} loading={offCal.isPending}>
              Turn off
            </Button>
          )}
        </div>
      </Section>

      {a.byok.available && (
        <Section icon={KeyRound} title="Your own AI key" status={a.byok.key ? <Tag tone="pass">Key ending {a.byok.key.last4}</Tag> : <Tag>Optional</Tag>}>
          <p>
            Job Radar works without AI. With your own Gemini key, resume reading and fit checks use AI for you without the shared daily limit. The key is encrypted on our server, never shown again and never logged.
          </p>
          <p className="text-sm text-inland-600">Google's free tier may use what you send to improve its models. Use a paid key if that matters to you.</p>
          {a.byok.key ? (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm text-inland-600">{a.byok.key.lastUsedAt ? `Last used ${new Date(a.byok.key.lastUsedAt).toLocaleDateString("en-IN")}` : "Not used yet"}</span>
              <Button variant="danger" size="sm" onClick={() => delKey.mutate()} loading={delKey.isPending}>
                Remove key
              </Button>
            </div>
          ) : (
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                saveKey.mutate();
              }}
            >
              <label className="min-w-[14rem] flex-1">
                <span className="mb-1 block text-sm font-semibold text-inland-700">Gemini API key</span>
                <Input type="password" autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} placeholder="AIza…" required />
              </label>
              <Button type="submit" variant="primary" loading={saveKey.isPending}>
                Save key
              </Button>
            </form>
          )}
          {saveKey.isError && <Notice tone="fail">{saveKey.error.message}</Notice>}
        </Section>
      )}
    </>
  );
}
