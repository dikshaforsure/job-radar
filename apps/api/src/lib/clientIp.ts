import { timingSafeEqual } from "node:crypto";
import type { IncomingHttpHeaders } from "node:http";

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || undefined;

/**
 * The visitor's address from a header a trusted proxy sets (CLIENT_IP_HEADER).
 *
 * With PROXY_SECRET set, the header counts only when the request also carries `x-proxy-secret` with that
 * value, so a client calling the API directly cannot pick its own address to dodge rate limits. Without
 * it (Caddy on the same host, where the API is not reachable from outside), the header is trusted as is.
 */
export function clientIpFrom(headers: IncomingHttpHeaders, header: string, secret?: string): string | undefined {
  const ip = first(headers[header.toLowerCase()]);
  if (!ip) return undefined;
  if (!secret) return ip;
  const sent = Buffer.from(first(headers["x-proxy-secret"]) ?? "");
  const want = Buffer.from(secret);
  return sent.length === want.length && timingSafeEqual(sent, want) ? ip : undefined;
}
