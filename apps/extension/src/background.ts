import type { Msg, Settings } from "./messages.js";

/**
 * The service worker is the only part that talks to the Job Radar API, so the token never
 * reaches page scripts. It also remembers which form you filled per tab, so the confirmation
 * page that follows can be recorded as "applied" against the right job.
 */

async function settings(): Promise<Settings | null> {
  const s = (await chrome.storage.local.get(["apiBase", "token"])) as Partial<Settings>;
  return s.apiBase && s.token ? { apiBase: s.apiBase.replace(/\/$/, ""), token: s.token } : null;
}

async function api(path: string, init: RequestInit = {}) {
  const s = await settings();
  if (!s) throw new Error("Open the Job Radar extension and add your address and token.");
  const res = await fetch(`${s.apiBase}${path}`, { ...init, headers: { ...(init.headers ?? {}), authorization: `Bearer ${s.token}` } });
  return res;
}

// MV3 stops the service worker after about 30 s idle, and people take minutes to review a form, so
// the fill record lives in session storage (memory-only, cleared when the browser closes), not in a variable.
const TWO_HOURS = 2 * 3600_000;
const fillKey = (tab: number) => `filled:${tab}`;
async function getFill(tab: number) {
  const v = await chrome.storage.session.get(fillKey(tab));
  return v[fillKey(tab)] as { url: string; at: number } | undefined;
}
chrome.tabs?.onRemoved.addListener((tab) => void chrome.storage.session.remove(fillKey(tab)));

async function handle(msg: Msg, sender: chrome.runtime.MessageSender): Promise<unknown> {
  switch (msg.type) {
    case "test": {
      const r = await api(`/api/ext/autofill?url=${encodeURIComponent("https://example.com/")}`);
      if (r.status === 401) return { ok: false, error: "That token isn't valid. Create a new one in Job Radar → Connections." };
      return { ok: r.ok || r.status === 409, error: r.status === 409 ? "Connected. Finish your profile in Job Radar to autofill." : null };
    }
    case "autofill": {
      const r = await api(`/api/ext/autofill?url=${encodeURIComponent(msg.url)}`);
      const body = await r.json();
      if (!r.ok) return { ok: false, error: body?.message ?? `Job Radar returned ${r.status}` };
      return { ok: true, data: body };
    }
    case "resume": {
      const r = await api(`/api/ext/resume.pdf?url=${encodeURIComponent(msg.url)}`);
      if (!r.ok) return { ok: false };
      const buf = new Uint8Array(await r.arrayBuffer());
      let bin = "";
      for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      return { ok: true, base64: btoa(bin) };
    }
    case "filled": {
      if (sender.tab?.id != null) await chrome.storage.session.set({ [fillKey(sender.tab.id)]: { url: msg.url, at: Date.now() } });
      return { ok: true };
    }
    case "confirmation": {
      const tab = sender.tab?.id;
      const last = tab != null ? await getFill(tab) : undefined;
      if (!last || Date.now() - last.at > TWO_HOURS) return { ok: false, error: "no recent fill" };
      if (tab != null) await chrome.storage.session.remove(fillKey(tab));
      const r = await api("/api/ext/applied", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: last.url }) });
      return { ok: r.ok, status: r.status };
    }
  }
}

chrome.runtime.onMessage.addListener((msg: Msg, sender, sendResponse) => {
  handle(msg, sender)
    .then(sendResponse)
    .catch((e: Error) => sendResponse({ ok: false, error: e.message }));
  return true;
});
