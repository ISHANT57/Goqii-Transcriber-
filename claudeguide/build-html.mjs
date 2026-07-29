// Builds a single, print-ready HTML file from the combined book markdown.
// Mermaid code fences are converted to <pre class="mermaid"> and rendered
// client-side. Open the output in a browser and Print -> Save as PDF.
import { readFileSync, writeFileSync } from "node:fs";
import { marked } from "marked";

const md = readFileSync("Mastering-Claude-FULL.md", "utf8");

// Strip the YAML front-matter block (pandoc metadata) so it doesn't render as text.
const body = md.replace(/^---\n[\s\S]*?\n---\n/, "");

// Custom renderer: keep ```mermaid fences as <pre class="mermaid"> for mermaid.js.
const renderer = new marked.Renderer();
const origCode = renderer.code.bind(renderer);
renderer.code = (code, infostring, escaped) => {
  const lang = (infostring || "").trim().split(/\s+/)[0];
  if (lang === "mermaid") {
    const text = typeof code === "object" ? code.text : code;
    return `<pre class="mermaid">${text}</pre>`;
  }
  return origCode(code, infostring, escaped);
};

marked.setOptions({ renderer, gfm: true, breaks: false });
const html = marked.parse(body);

const template = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Mastering Claude — The Definitive Practical Reference</title>
<style>
  :root { --fg:#1a1a1a; --muted:#555; --border:#ddd; --code-bg:#f6f8fa; --accent:#8a3ffc; }
  * { box-sizing: border-box; }
  body {
    font-family: Georgia, "Times New Roman", serif;
    color: var(--fg); line-height: 1.6; max-width: 860px;
    margin: 0 auto; padding: 48px 32px; font-size: 16px;
  }
  h1,h2,h3,h4 { font-family: -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; line-height:1.25; }
  h1 { font-size: 2rem; border-bottom: 3px solid var(--accent); padding-bottom:.3em; margin-top:2.4em; }
  h2 { font-size: 1.5rem; border-bottom: 1px solid var(--border); padding-bottom:.25em; margin-top:1.8em; }
  h3 { font-size: 1.2rem; margin-top:1.4em; }
  code { font-family: "SF Mono", Consolas, "Liberation Mono", monospace; background: var(--code-bg);
         padding: .12em .35em; border-radius: 4px; font-size: .88em; }
  pre { background: var(--code-bg); padding: 14px 16px; border-radius: 8px; overflow-x: auto;
        border: 1px solid var(--border); }
  pre code { background: none; padding: 0; font-size: .82em; line-height: 1.45; }
  table { border-collapse: collapse; width: 100%; margin: 1em 0; font-size: .9em;
          font-family: -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; }
  th, td { border: 1px solid var(--border); padding: 7px 10px; text-align: left; vertical-align: top; }
  th { background: var(--code-bg); }
  blockquote { border-left: 4px solid var(--accent); margin: 1em 0; padding: .3em 1em; color: var(--muted);
               background: #faf8ff; }
  a { color: #5a2ca0; }
  hr { border: none; border-top: 1px solid var(--border); margin: 2em 0; }
  pre.mermaid { background: transparent; border: none; text-align: center; margin: 1.4em 0; }
  pre.mermaid svg { max-width: 100%; height: auto; }
  img, svg { max-width: 100%; }
  h3 { color: #4a2a80; }
  h4 { color: var(--muted); }
  /* Cover title (the very first heading) */
  body > h1:first-of-type {
    font-size: 3rem; text-align: center; border: none; margin-top: 1.5in;
    color: var(--accent); letter-spacing: -0.5px;
  }
  body > h3:first-of-type { text-align: center; color: var(--fg); font-weight: 400; }
  /* page breaks: our concatenator inserted these divs between chapters */
  div[style*="page-break-after"] { page-break-after: always; }
  @media print {
    body { max-width: none; padding: 0; font-size: 11pt; }
    h1 { page-break-before: always; }
    h1:first-of-type { page-break-before: avoid; }
    pre, table, blockquote { page-break-inside: avoid; }
    a { color: var(--fg); text-decoration: none; }
  }
</style>
</head>
<body>
${html}
<script type="module">
  import mermaid from "https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs";
  mermaid.initialize({ startOnLoad: false, theme: "neutral", securityLevel: "loose", fontFamily: "Segoe UI, Helvetica, Arial, sans-serif" });
  try { await mermaid.run(); } catch (e) { console.error("mermaid:", e); }
  window.__RENDERED__ = true;   // signal for the PDF renderer to proceed
</script>
</body>
</html>`;

writeFileSync("Mastering-Claude.html", template);
console.log("Wrote Mastering-Claude.html (" + (template.length / 1024).toFixed(0) + " KB)");
