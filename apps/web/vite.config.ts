import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

// E2E runs its own API on another port against the test database.
const API = process.env.API_PROXY ?? "http://localhost:4000";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Same-origin /api in dev and prod (Caddy routes /api to the API), so auth cookies just work.
  server: { port: Number(process.env.WEB_PORT ?? 5173), proxy: {
      "/api": { target: API, changeOrigin: false },
      "/r/": { target: API, changeOrigin: false },
      "/cal/": { target: API, changeOrigin: false },
      "/sitemap.xml": { target: API, rewrite: () => "/api/public/sitemap.xml" },
    },
  },
  build: { sourcemap: true },
  // `vite preview` sends the same CSP as deploy/Caddyfile, so the production build is tested under it.
  preview: {
    port: 4173,
    headers: {
      "Content-Security-Policy":
        "default-src 'self'; img-src 'self' data:; style-src 'self'; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors https://dikshaa.me https://www.dikshaa.me",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    },
  },
});
