import PostalMime from "postal-mime";
import { sign } from "./sign.js";

interface Env {
  API_URL: string;
  INBOUND_EMAIL_SECRET: string;
}

interface EmailMessage {
  from: string;
  to: string;
  raw: ReadableStream<Uint8Array>;
  setReject(reason: string): void;
}

/**
 * Receives mail sent (or auto-forwarded) to u-<token>@<inbox domain>, parses it, and posts only
 * what the classifier needs (from, to, subject, plain text, message id). Attachments are dropped.
 */
export default {
  async email(message: EmailMessage, env: Env): Promise<void> {
    const parsed = await PostalMime.parse(message.raw);
    const text = (parsed.text ?? (parsed.html ?? "").replace(/<[^>]+>/g, " ")).slice(0, 100_000);
    const body = JSON.stringify({
      to: message.to,
      from: parsed.from?.name ? `${parsed.from.name} <${parsed.from.address ?? ""}>` : (parsed.from?.address ?? message.from),
      subject: parsed.subject ?? "",
      text,
      messageId: parsed.messageId ?? null,
    });
    const ts = String(Math.floor(Date.now() / 1000));
    const res = await fetch(env.API_URL, {
      method: "POST",
      headers: { "content-type": "application/json", "x-jobradar-timestamp": ts, "x-jobradar-signature": await sign(env.INBOUND_EMAIL_SECRET, ts, body) },
      body,
    });
    // A 5xx makes Cloudflare retry later; anything else is final.
    if (res.status >= 500) throw new Error(`Job Radar API returned ${res.status}`);
  },
};
