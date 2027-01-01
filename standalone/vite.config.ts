import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { defineConfig } from "vite";

const here = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(here, "../artifacts/sphere-desk-build");
const dest = resolve(here, "../artifacts/Sphere-Desk.html");

function singleHtml(): Plugin {
  return {
    name: "sphere-desk-single-html",
    apply: "build",
    closeBundle() {
      const assets = readdirSync(join(outDir, "assets"));
      const jsName = assets.find((name) => name.endsWith(".js"));
      const cssName = assets.find((name) => name.endsWith(".css"));
      if (!jsName || !cssName) throw new Error(`Missing bundle assets: ${assets.join(", ")}`);
      let css = readFileSync(join(outDir, "assets", cssName), "utf8");
      css = css.replace(/url\(([^)]+)\)/g, (full, raw: string) => {
        const url = raw.trim().replace(/^[ '"]|['"]$/g, "");
        if (url.startsWith("data:") || url.startsWith("http")) return full;
        const file = url.startsWith("/fonts/")
          ? join(here, "../public", url)
          : join(outDir, "assets", url.split("?")[0] ?? url);
        try {
          const buf = readFileSync(file);
          return `url("data:font/woff2;base64,${buf.toString("base64")}")`;
        } catch {
          return "none";
        }
      });
      if (css.toLowerCase().includes("</style")) throw new Error("CSS would break the style tag");
      let code = readFileSync(join(outDir, "assets", jsName), "utf8");
      if (/^\s*import\s/m.test(code)) throw new Error("Bundle is still a module; classic script would not run offline");
      code = code.replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--");
      const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<title>Sphere Desk</title>
<style>
${css}
</style>
</head>
<body>
<div id="root">
  <main style="font-family:Segoe UI,sans-serif;background:#10140f;color:#e7ecdf;min-height:100vh;padding:32px;max-width:42rem">
    <h1 style="font-size:22px;margin:0 0 8px">Sphere Desk did not start</h1>
    <p>This file is the whole program. It does not install anything and it does not need the chat.</p>
    <p>If you still see this page, the browser blocked the saved file. Close it, then:</p>
    <ol>
      <li>Right-click <strong>Sphere-Desk.html</strong> and choose Properties.</li>
      <li>At the bottom, tick <strong>Unblock</strong> and press Apply.</li>
      <li>Open the file again with Chrome or Edge. Do not open it inside the chat.</li>
    </ol>
  </main>
</div>
<script>
${code}
</script>
</body>
</html>
`;
      writeFileSync(dest, html);
      console.log(`single html ${dest} (${html.length} bytes)`);
    },
  };
}

export default defineConfig({
  root: here,
  publicDir: false,
  plugins: [react(), tailwindcss(), singleHtml()],
  resolve: {
    alias: { "@": resolve(here, "../src") },
  },
  build: {
    outDir,
    emptyOutDir: true,
    target: "es2018",
    cssCodeSplit: false,
    modulePreload: false,
    assetsInlineLimit: 100_000_000,
    rollupOptions: {
      output: {
        format: "iife",
        inlineDynamicImports: true,
      },
    },
  },
});
