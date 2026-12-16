/** Generic bot identity. Set JOBRADAR_BOT_URL in production to point at a public "about this bot" page. */
export const USER_AGENT = `JobRadarBot/0.1${typeof process !== "undefined" && process.env.JOBRADAR_BOT_URL ? ` (+${process.env.JOBRADAR_BOT_URL})` : ""}`;

export interface JsonResponse<T> {
  status: number;
  data: T | null;
  etag: string | null;
}

/**
 * GET JSON from a fixed, known ATS host. Uses conditional requests (ETag) so unchanged boards
 * cost almost nothing, and a hard timeout so one slow host can't stall the worker.
 */
export async function getJson<T>(url: string, opts: { etag?: string | null; timeoutMs?: number; fetchImpl?: typeof fetch } = {}): Promise<JsonResponse<T>> {
  const f = opts.fetchImpl ?? fetch;
  const headers: Record<string, string> = { "user-agent": USER_AGENT, accept: "application/json" };
  if (opts.etag) headers["if-none-match"] = opts.etag;
  const res = await f(url, { headers, redirect: "follow", signal: AbortSignal.timeout(opts.timeoutMs ?? 15000) });
  const etag = res.headers.get("etag");
  if (res.status === 304) return { status: 304, data: null, etag: opts.etag ?? etag };
  if (!res.ok) return { status: res.status, data: null, etag: null };
  return { status: res.status, data: (await res.json()) as T, etag };
}

/** POST JSON to a fixed, known ATS host (Workday's career-site search is a POST). */
export async function postJson<T>(url: string, body: unknown, opts: { timeoutMs?: number; fetchImpl?: typeof fetch } = {}): Promise<JsonResponse<T>> {
  const f = opts.fetchImpl ?? fetch;
  const res = await f(url, {
    method: "POST",
    headers: { "user-agent": USER_AGENT, accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify(body),
    redirect: "follow",
    signal: AbortSignal.timeout(opts.timeoutMs ?? 15000),
  });
  if (!res.ok) return { status: res.status, data: null, etag: null };
  return { status: res.status, data: (await res.json()) as T, etag: null };
}
