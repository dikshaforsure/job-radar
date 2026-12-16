import { env } from "../config.js";
import { logger } from "../lib/logger.js";

/** Send a Telegram message. No-op (returns false) when the bot isn't configured. */
export async function sendTelegram(chatId: string, text: string, opts: { fetchImpl?: typeof fetch } = {}): Promise<boolean> {
  if (!env.TELEGRAM_BOT_TOKEN) return false;
  const f = opts.fetchImpl ?? telegramFetch;
  try {
    const res = await f(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text: text.slice(0, 4000), disable_web_page_preview: true }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) logger.warn({ status: res.status }, "telegram send failed");
    return res.ok;
  } catch (e) {
    logger.warn({ err: (e as Error).message }, "telegram send failed");
    return false;
  }
}

/** Tests swap this out so nothing leaves the machine. */
export let telegramFetch: typeof fetch = (...a) => fetch(...a);
export function setTelegramFetch(f: typeof fetch) {
  telegramFetch = f;
}
