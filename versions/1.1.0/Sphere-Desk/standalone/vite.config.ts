import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { defineConfig } from "vite";

const here = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(here, "../artifacts/sphere-desk-build");
const dest = resolve(here, "../artifacts/index.html");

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
        const url = raw.trim().replace(/^['"]|['"]$/g, "");
        if (url.startsWith("data:")) return full;
        return "none";
      });
      if (css.toLowerCase().includes("</style")) throw new Error("CSS would break the style tag");
      css = css.replace(/https:\/\/tailwindcss\.com/g, "tailwindcss");
      let code = readFileSync(join(outDir, "assets", jsName), "utf8");
      if (/^\s*import\s/m.test(code)) throw new Error("Bundle is still a module; classic script would not run offline");
      code = code.replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--");
      const boot = readFileSync(join(here, "boot.js"), "utf8").replace(/<\/script/gi, "<\\/script");
      const shell = `/* Boot and diagnostics. These rules follow the app CSS so they win over preflight. */
#initial-notice { margin: 0; padding: 16px 20px; background: #e1f1fd; color: #1a2b4a; font-family: system-ui, "Segoe UI", Arial, sans-serif; }
#initial-notice h1 { font-size: 1.25rem; font-weight: 600; margin: 0 0 8px; }
#initial-notice p { margin: 0; max-width: 42rem; }
#security-banner:not([hidden]) { display: block; margin: 0; padding: 12px 16px; background: #fff4e8; color: #1a2b4a; border-bottom: 3px solid #9a4a3c; font-family: system-ui, "Segoe UI", Arial, sans-serif; }
#security-banner h2 { margin: 0 0 6px; font-size: 1rem; font-weight: 600; }
#security-banner p { margin: 0 0 6px; }
#security-details { white-space: pre-wrap; font-family: ui-monospace, Consolas, monospace; font-size: 12px; }
#diagnostics-anchor { margin: 0; padding: 8px 12px; background: #e1f1fd; }
#diagnostics-slot { display: inline-flex; align-items: center; }
#diagnostics-open, #diagnostics-copy, #diagnostics-close {
  display: inline-flex; align-items: center; justify-content: center;
  min-height: 2.75rem; padding: 0 0.75rem; margin: 0 0.35rem 0 0;
  border-radius: 0.375rem; border: 1px solid #6b84bd; background: #c8d9ed; color: #1a2b4a;
  font: 600 0.8125rem system-ui, "Segoe UI", Arial, sans-serif; cursor: pointer;
}
#diagnostics-open:focus-visible, #diagnostics-copy:focus-visible, #diagnostics-close:focus-visible {
  outline: 2px solid #4663ac; outline-offset: 2px;
}
#diagnostics-panel:not([hidden]) {
  display: block; margin: 0; padding: 12px 16px; background: #f7fbff; color: #1a2b4a;
  border-bottom: 1px solid #6b84bd; font-family: system-ui, "Segoe UI", Arial, sans-serif;
}
#diagnostics-panel h2 { margin: 0 0 8px; font-size: 1rem; font-weight: 600; }
#diagnostics-list { margin: 0 0 8px; padding-left: 1.1rem; }
#diagnostics-report {
  width: 100%; min-height: 8rem; margin-top: 8px; padding: 8px;
  border: 1px solid #6b84bd; border-radius: 0.375rem;
  font-family: ui-monospace, Consolas, monospace; font-size: 12px; color: #1a2b4a; background: #fff;
}
#diagnostics-report-label { display: block; margin-top: 8px; font-size: 0.75rem; }
`;
      const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<!--
Uncomment the meta line only in a COPY of this file, to simulate a strict corporate policy.
That policy blocks BOTH inline style and BOTH inline script blocks, including this boot script,
so the securitypolicyviolation listener will not run. The visible notice above the program is the fallback.
A single-file page cannot satisfy script-src 'self' and style-src 'self' unless the policy also allows
'unsafe-inline', or you inject SHA-256 hashes of these exact blocks at build time. Nonces need a server
and do not apply to a local file:// document.
Imported floor plans are painted on a canvas from local bytes. If a future build puts them in an img or
SVG image, the policy also needs: img-src 'self' data: blob:
frame-ancestors and report-to are ignored in a meta tag. Only an HTTP header can enforce those.
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'none'">
-->
<title>Sphere Desk</title>
<style>
${css}
${shell}
</style>
</head>
<body>
<section id="initial-notice">
<h1>Sphere Desk</h1>
<p>The software did not start. It may be blocked by a computer security policy. If possible, open the browser Console (F12) and look for red messages, such as 'Content Security Policy'.</p>
</section>
<section id="security-banner" hidden role="alert">
<h2>A security rule blocked part of Sphere Desk</h2>
<p id="security-what"></p>
<p id="security-rule"></p>
<p>Write down this message and send it to the IT team.</p>
<details>
<summary>Technical details</summary>
<pre id="security-details"></pre>
</details>
</section>
<div id="diagnostics-anchor">
<button type="button" id="diagnostics-open" aria-expanded="false" aria-controls="diagnostics-panel">Diagnostics</button>
</div>
<section id="diagnostics-panel" hidden>
<h2>Diagnostics</h2>
<button type="button" id="diagnostics-close">Close</button>
<ul id="diagnostics-list"></ul>
<button type="button" id="diagnostics-copy">Copy report</button>
<label id="diagnostics-report-label" for="diagnostics-report">Report text, if copying is blocked</label>
<textarea id="diagnostics-report" hidden readonly aria-labelledby="diagnostics-report-label"></textarea>
</section>
<div id="root"></div>
<script>
${boot}
</script>
<script>
${code}
</script>
</body>
</html>
`;
      if (!html.trimEnd().endsWith("</html>")) throw new Error("index.html was truncated before </html>");
      if (!code.includes("sphere-desk.project.v1")) throw new Error("Planner source is missing from the bundle");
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
