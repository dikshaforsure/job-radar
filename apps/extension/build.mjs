import { build } from "esbuild";
import { cpSync, mkdirSync, rmSync } from "node:fs";

rmSync("dist", { recursive: true, force: true });
mkdirSync("dist", { recursive: true });
await build({
  entryPoints: { content: "src/content.ts", background: "src/background.ts", popup: "src/popup.ts" },
  bundle: true,
  format: "iife",
  target: "chrome120",
  outdir: "dist",
  minify: false,
  legalComments: "none",
});
cpSync("static", "dist", { recursive: true });
console.log("extension built → apps/extension/dist (load unpacked in chrome://extensions)");
