import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import ipaddr from "ipaddr.js";
import { Agent, fetch as undiciFetch } from "undici";
import { USER_AGENT } from "@jobradar/ats";

/**
 * Fetching user-supplied URLs is the classic SSRF hole: someone pastes http://169.254.169.254/
 * or a hostname that resolves to 10.x. Every hop is checked: scheme, port, and the IP the
 * socket actually connects to (checked inside the DNS lookup, so DNS rebinding can't slip past).
 */

import { blockedSite } from "@jobradar/shared";

export class UnsafeUrlError extends Error {}

export function isPublicIp(ip: string): boolean {
  if (!ipaddr.isValid(ip)) return false;
  let addr = ipaddr.parse(ip);
  if (addr.kind() === "ipv6" && (addr as ipaddr.IPv6).isIPv4MappedAddress()) addr = (addr as ipaddr.IPv6).toIPv4Address();
  return addr.range() === "unicast";
}

const guardedLookup = (hostname: string, options: object, cb: (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void) => {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return cb(err, []);
    const list = addresses as LookupAddress[];
    const bad = list.find((a) => !isPublicIp(a.address));
    if (bad || !list.length) return cb(new UnsafeUrlError(`Blocked address for ${hostname}`) as NodeJS.ErrnoException, []);
    const wantsAll = (options as { all?: boolean }).all;
    if (wantsAll) return cb(null, list);
    cb(null, list[0]!.address, list[0]!.family);
  });
};

const agent = new Agent({ connect: { lookup: guardedLookup as never, timeout: 5000 }, bodyTimeout: 8000, headersTimeout: 8000 });

export function assertSafeUrl(raw: string): URL {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new UnsafeUrlError("That isn't a valid link.");
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new UnsafeUrlError("Only http and https links are supported.");
  if (u.username || u.password) throw new UnsafeUrlError("Links with credentials aren't allowed.");
  // Checked on every redirect hop too, so a link that bounces into LinkedIn or Naukri is still refused.
  const block = blockedSite(u.toString());
  if (block) throw new UnsafeUrlError(block.reason);
  const port = u.port ? Number(u.port) : u.protocol === "https:" ? 443 : 80;
  if (port !== 80 && port !== 443) throw new UnsafeUrlError("Only standard web ports are allowed.");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (ipaddr.isValid(host) && !isPublicIp(host)) throw new UnsafeUrlError("Private network addresses aren't allowed.");
  if (/^(localhost|.*\.local|.*\.internal|metadata\.google\.internal)$/i.test(host)) throw new UnsafeUrlError("Internal hostnames aren't allowed.");
  return u;
}

export interface SafeFetchResult {
  finalUrl: string;
  status: number;
  contentType: string;
  body: string;
}

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 5;

/** GET a public web page with redirects re-checked on every hop, a 2 MB cap and short timeouts. */
export async function safeFetchText(raw: string): Promise<SafeFetchResult> {
  let url = assertSafeUrl(raw);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await undiciFetch(url, {
      dispatcher: agent,
      redirect: "manual",
      headers: { "user-agent": USER_AGENT, accept: "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.5" },
      signal: AbortSignal.timeout(10000),
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      await res.body?.cancel();
      if (!loc) throw new UnsafeUrlError("Redirect without a location.");
      url = assertSafeUrl(new URL(loc, url).toString());
      continue;
    }
    const reader = res.body?.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    if (reader) {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_BYTES) {
          await reader.cancel();
          throw new UnsafeUrlError("The page is too large.");
        }
        chunks.push(value);
      }
    }
    return {
      finalUrl: url.toString(),
      status: res.status,
      contentType: res.headers.get("content-type") ?? "",
      body: Buffer.concat(chunks).toString("utf8"),
    };
  }
  throw new UnsafeUrlError("Too many redirects.");
}
