/**
 * Cloudflare Pages: forwards the API paths to the API so the site and the API share one origin
 * (auth cookies, CSP `connect-src 'self'` and the SSE stream all rely on that). Everything else is
 * served from the static build. Plays the part deploy/Caddyfile plays on the VM.
 *
 * Pages settings: API_ORIGIN (the API's own URL) and PROXY_SECRET (same value as on the API).
 */
interface Env {
  API_ORIGIN: string;
  PROXY_SECRET?: string;
}
type Context = { request: Request; env: Env; next: () => Promise<Response> };

const API_PATH = /^\/(api|r|cal)\//;

export const onRequest = async ({ request, env, next }: Context): Promise<Response> => {
  const url = new URL(request.url);
  let path = url.pathname;
  if (path === "/sitemap.xml") path = "/api/public/sitemap.xml";
  else if (!API_PATH.test(path)) return next();

  const headers = new Headers(request.headers);
  headers.delete("host");
  // Only this proxy may say who the visitor is: drop anything the browser sent under these names.
  headers.delete("x-client-ip");
  headers.delete("x-proxy-secret");
  const ip = request.headers.get("cf-connecting-ip");
  if (ip) headers.set("x-client-ip", ip);
  if (env.PROXY_SECRET) headers.set("x-proxy-secret", env.PROXY_SECRET);

  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  return fetch(new URL(path + url.search, env.API_ORIGIN), {
    method: request.method,
    headers,
    body: hasBody ? request.body : undefined,
    // Pass redirects (OAuth, resume links) and their cookies through to the browser untouched.
    redirect: "manual",
  });
};
