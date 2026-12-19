import { defineConfig } from "tsup";

// Bundle the workspace packages into the output; keep npm dependencies external.
export default defineConfig({
  entry: { server: "src/server.ts", worker: "src/worker.ts", migrate: "scripts/migrate.ts", seed: "scripts/seed.ts", reclassify: "scripts/reclassify.ts" },
  format: ["esm"],
  platform: "node",
  target: "node22",
  outDir: "dist",
  splitting: false,
  sourcemap: true,
  clean: true,
  noExternal: [/^@jobradar\//],
});
