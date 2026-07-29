// Renders Mastering-Claude.html to a polished PDF using an installed Chrome/Edge
// via puppeteer-core (no Chromium download). Waits for Mermaid diagrams to render.
import { pathToFileURL } from "node:url";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import puppeteer from "puppeteer-core";

const CANDIDATES = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
];
const executablePath = CANDIDATES.find(existsSync);
if (!executablePath) { console.error("No Chrome/Edge found."); process.exit(1); }
console.log("Using browser:", executablePath);

const htmlUrl = pathToFileURL(resolve("Mastering-Claude.html")).href;

const browser = await puppeteer.launch({
  executablePath,
  headless: "new",
  args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
});

try {
  const page = await browser.newPage();
  page.on("console", (m) => { if (m.type() === "error") console.log("  page-error:", m.text()); });

  console.log("Loading HTML (fetching Mermaid, rendering diagrams)...");
  await page.goto(htmlUrl, { waitUntil: "networkidle0", timeout: 120000 });

  // Wait for the mermaid render-complete signal, with a generous fallback.
  await page.waitForFunction("window.__RENDERED__ === true", { timeout: 90000 })
    .catch(() => console.log("  (mermaid signal timed out — continuing anyway)"));
  const svgs = await page.$$eval("pre.mermaid svg", (els) => els.length).catch(() => 0);
  console.log("  Rendered Mermaid SVGs:", svgs);

  console.log("Writing PDF...");
  await page.pdf({
    path: "Mastering-Claude.pdf",
    format: "A4",
    printBackground: true,
    margin: { top: "18mm", bottom: "20mm", left: "16mm", right: "16mm" },
    displayHeaderFooter: true,
    headerTemplate: "<span></span>",
    footerTemplate:
      '<div style="width:100%; font-size:8px; color:#999; font-family:Segoe UI,Arial,sans-serif; padding:0 16mm;">' +
      '<span style="float:left;">Mastering Claude — The Definitive Practical Reference</span>' +
      '<span style="float:right;">Page <span class="pageNumber"></span> of <span class="totalPages"></span></span>' +
      "</div>",
  });
  console.log("Done: Mastering-Claude.pdf");
} finally {
  await browser.close();
}
