// Screenshots of the gallery's Lovelace card pages, light and dark, for VisualCI.
// Usage: node test/visualci/screenshots.mjs <gallery dist dir> <out dir>
/* global process */
// The screenshots are taken one after another on purpose, and the seeded
// Math.random needs bitwise operators.
/* eslint-disable no-await-in-loop, no-console, no-bitwise, operator-assignment, no-promise-executor-return, @typescript-eslint/no-empty-function */
import { chromium } from "@playwright/test";
import { createServer } from "node:http";
import { readFile, mkdir, stat } from "node:fs/promises";
import { join, extname, resolve } from "node:path";

const root = resolve(process.argv[2] || "gallery/dist");
const out = resolve(process.argv[3] || "visualci-out");
const only = process.env.PAGES ? process.env.PAGES.split(",") : null;

const PAGES = [
  "area-card",
  "entities-card",
  "entity-button-card",
  "gauge-card",
  "glance-card",
  "grid-and-stack-card",
  "light-card",
  "markdown-card",
  "media-control-card",
  "picture-card",
  "picture-elements-card",
  "picture-entity-card",
  "picture-glance-card",
  "thermostat-card",
  "tile-card",
  "todo-list-card",
].filter((p) => !only || only.includes(p));

const TYPES = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".mp4": "video/mp4",
};

const server = createServer(async (req, res) => {
  let path = join(
    root,
    decodeURIComponent(new URL(req.url, "http://x").pathname)
  );
  try {
    if ((await stat(path)).isDirectory()) path = join(path, "index.html");
  } catch {
    path = join(root, "index.html");
  }
  try {
    const body = await readFile(path);
    res.writeHead(200, {
      "content-type": TYPES[extname(path)] || "application/octet-stream",
    });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

await mkdir(out, { recursive: true });
const browser = await chromium.launch();
const failures = [];
for (const scheme of ["light", "dark"]) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    colorScheme: scheme,
    reducedMotion: "reduce",
    timezoneId: "UTC",
    locale: "en-US",
  });
  await context.route(/^https?:\/\//, (route) =>
    route.request().url().startsWith(base) ? route.continue() : route.abort()
  );
  // The demo data is made up around "now" and with Math.random: pin both so
  // runs of the same commit give the same pixels.
  await context.addInitScript(() => {
    let seed = 42;
    Math.random = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  });
  const page = await context.newPage();
  await page.clock.setFixedTime(new Date("2026-06-01T12:00:00Z"));
  for (const name of PAGES) {
    const tag = `demo-lovelace-${name}`;
    try {
      await page.goto(`${base}/#lovelace/${name}`);
      const demo = page.locator(`ha-gallery >> ${tag}`).first();
      await demo.waitFor({ state: "attached", timeout: 30000 });
      await page.addStyleTag({
        content:
          "*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}",
      });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForLoadState("networkidle").catch(() => {});
      await page.waitForTimeout(1000);
      // The gallery scrolls inside its own container: grow the viewport so the
      // whole demo is rendered, then let the cards lay out again.
      const height = await demo.evaluate((el) =>
        Math.ceil(el.getBoundingClientRect().top + el.scrollHeight + 32)
      );
      await page.setViewportSize({
        width: 1280,
        height: Math.max(900, height),
      });
      await page.waitForTimeout(1500);
      await demo.screenshot({
        path: join(out, `${name}-${scheme}.png`),
        animations: "disabled",
      });
      await page.setViewportSize({ width: 1280, height: 900 });
      console.log(`ok ${name}-${scheme}`);
    } catch (e) {
      failures.push(`${name}-${scheme}: ${e.message.split("\n")[0]}`);
    }
  }
  await context.close();
}
await browser.close();
server.close();
if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
