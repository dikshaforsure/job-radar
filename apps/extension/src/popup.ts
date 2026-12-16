export {};
const f = document.getElementById("f") as HTMLFormElement;
const api = document.getElementById("api") as HTMLInputElement;
const token = document.getElementById("token") as HTMLInputElement;
const statusEl = document.getElementById("status")!;

chrome.storage.local.get(["apiBase", "token"]).then((s) => {
  api.value = (s.apiBase as string) ?? "";
  token.value = (s.token as string) ?? "";
});

function say(text: string, ok: boolean) {
  statusEl.textContent = text;
  statusEl.className = ok ? "ok" : "err";
}

f.addEventListener("submit", async (e) => {
  e.preventDefault();
  let origin: string;
  try {
    origin = new URL(api.value).origin;
  } catch {
    return say("Enter the full address, like https://jobradar.example", false);
  }
  if (!/^jrx_[A-Za-z0-9_-]{20,}$/.test(token.value.trim())) return say("That doesn't look like an extension token (it starts with jrx_).", false);
  // Ask for access to this one Job Radar address only.
  const granted = await chrome.permissions.request({ origins: [`${origin}/*`] });
  if (!granted) return say("Chrome needs permission to reach your Job Radar address.", false);
  await chrome.storage.local.set({ apiBase: origin, token: token.value.trim() });
  const r = (await chrome.runtime.sendMessage({ type: "test" })) as { ok: boolean; error?: string | null };
  say(r?.error ?? (r?.ok ? "Connected. Open an application form to autofill." : "Couldn't reach Job Radar at that address."), !!r?.ok);
});
