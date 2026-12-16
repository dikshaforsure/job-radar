import { attachFile, fillForm, findResumeInput, isConfirmationPage, type AutofillData } from "./fill.js";
import type { Msg } from "./messages.js";

const send = <T>(msg: Msg) => chrome.runtime.sendMessage(msg) as Promise<T>;

function hasApplicationForm() {
  return !!document.querySelector('input[type="email"], input[name*="name" i], input[type="file"], [role="listitem"] input, textarea');
}

/** A small floating button in a shadow root, so the page's CSS can't restyle it and ours can't leak. */
function mountButton() {
  if (document.getElementById("jobradar-host")) return;
  const host = document.createElement("div");
  host.id = "jobradar-host";
  host.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:2147483647;";
  const root = host.attachShadow({ mode: "closed" });
  root.innerHTML = `
    <style>
      .box{font:13px/1.4 system-ui,sans-serif;background:#fff;color:#16233a;border:1px solid #c9d2e3;border-radius:8px;box-shadow:0 6px 20px rgba(22,35,58,.18);padding:10px 12px;max-width:280px}
      button{font:inherit;font-weight:600;background:#b3202a;color:#fff;border:0;border-radius:6px;padding:8px 12px;cursor:pointer;width:100%}
      button:focus-visible{outline:2px solid #2c5aa0;outline-offset:2px}
      p{margin:8px 0 0} .muted{color:#556070;font-size:12px}
    </style>
    <div class="box">
      <button type="button" id="go">Fill with Job Radar</button>
      <p id="msg" class="muted" role="status" aria-live="polite">Fills what it can. You review and click Submit.</p>
    </div>`;
  document.documentElement.appendChild(host);
  const msg = root.getElementById("msg")!;
  const go = root.getElementById("go") as HTMLButtonElement;
  go.addEventListener("click", async () => {
    go.disabled = true;
    msg.textContent = "Filling…";
    try {
      const r = await send<{ ok: boolean; data?: AutofillData & { resumeUrl: string }; error?: string }>({ type: "autofill", url: location.href });
      if (!r?.ok || !r.data) {
        msg.textContent = r?.error ?? "Couldn't reach Job Radar.";
        return;
      }
      const report = fillForm(document, r.data);
      const input = findResumeInput(document);
      if (input && !input.files?.length) {
        const pdf = await send<{ ok: boolean; base64?: string }>({ type: "resume", url: location.href });
        if (pdf?.ok && pdf.base64) {
          const bytes = Uint8Array.from(atob(pdf.base64), (c) => c.charCodeAt(0));
          const name = `${String(r.data.fields.fullName ?? "Resume").replace(/[^a-z0-9]+/gi, "_")}_Resume.pdf`;
          report.resumeAttached = attachFile(input, new File([bytes], name, { type: "application/pdf" }));
        }
      }
      await send({ type: "filled", url: location.href });
      const parts = [`Filled ${report.filled.length} field${report.filled.length === 1 ? "" : "s"}`];
      if (report.uncertain.length) parts.push(`${report.uncertain.length} to check (orange)`);
      if (report.resumeAttached) parts.push("resume attached");
      if (report.skippedSensitive.length) parts.push(`${report.skippedSensitive.length} personal question${report.skippedSensitive.length === 1 ? "" : "s"} left for you`);
      msg.textContent = `${parts.join(", ")}. Review everything, then click Submit yourself.`;
    } catch {
      msg.textContent = "Something went wrong. Reload the page and try again.";
    } finally {
      go.disabled = false;
    }
  });
}

let reported = false;
function checkConfirmation() {
  if (reported || !isConfirmationPage(document, location.href)) return;
  reported = true;
  void send({ type: "confirmation", url: location.href });
}

if (hasApplicationForm()) mountButton();
checkConfirmation();
// Single-page ATS forms swap content without a navigation; watch for the thank-you screen.
new MutationObserver(() => {
  if (!document.getElementById("jobradar-host") && hasApplicationForm()) mountButton();
  checkConfirmation();
}).observe(document.documentElement, { childList: true, subtree: true });
