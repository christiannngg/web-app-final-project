#!/usr/bin/env node
/**
 * Walks the running app in a real browser at phone, tablet and desktop widths and reports:
 *   - console errors and warnings (the checklist wants zero on every page)
 *   - failed network requests (anything the page asked for that came back 4xx/5xx, apart from
 *     the 401 a visitor is meant to get)
 *   - horizontal scrolling (the page must never be wider than the screen)
 *   - accessibility problems found by axe, including colour contrast
 * and, with --shots, saves a screenshot of every page at every width for the README.
 *
 *   npm i --no-save playwright && npx playwright install chromium     (once)
 *   DEMO_PASSWORD='...' node scripts/audit-live.mjs https://your-app.vercel.app \
 *       --email demo@example.com --share-slug AbC123xyz --shots ../docs/screenshots
 *   # add ADMIN_EMAIL / ADMIN_PASSWORD to include the moderation page
 *
 * Exit code 0 means nothing was found. It only reads pages; it never edits your data.
 */
import { createRequire } from "node:module";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

const require = createRequire(import.meta.url);
const { chromium } = await import("playwright").catch(() => {
  console.error("Playwright is not installed. Run: npm i --no-save playwright && npx playwright install chromium");
  process.exit(2);
});

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    email: { type: "string" },
    "share-slug": { type: "string" },
    shots: { type: "string" },
    headed: { type: "boolean" },
  },
});
const base = (positionals[0] ?? "").replace(/\/$/, "");
if (!base) {
  console.error("Usage: node scripts/audit-live.mjs <site address> [--email you@example.com] [--share-slug x] [--shots dir]");
  process.exit(2);
}

const WIDTHS = [
  { name: "phone", width: 375, height: 812 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "desktop", width: 1280, height: 800 },
];
const axeSource = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");

const problems = [];
const seen = [];
const note = (page, width, kind, detail) => problems.push({ page, width, kind, detail });

async function login(browser, email, password) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`${base}/login`);
  await page.getByLabel(/email/i).fill(email);
  await page.getByLabel(/password/i).fill(password);
  await page.getByRole("button", { name: /log in|sign in/i }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 20000 });
  const state = await context.storageState();
  await context.close();
  return state;
}

async function audit(browser, { name, path, state }) {
  for (const size of WIDTHS) {
    // A login only lives in memory, so each visit signs in again through the saved cookie.
    const context = await browser.newContext({
      viewport: { width: size.width, height: size.height },
      storageState: state,
    });
    const page = await context.newPage();
    page.on("console", (message) => {
      if (["error", "warning"].includes(message.type())) note(name, size.name, `console ${message.type()}`, message.text());
    });
    page.on("pageerror", (error) => note(name, size.name, "uncaught error", error.message));
    page.on("response", (response) => {
      const status = response.status();
      if (status >= 400 && !(status === 401 && !state)) note(name, size.name, `request ${status}`, response.url());
    });

    await page.goto(base + path, { waitUntil: "networkidle" });
    await page.waitForSelector("main", { timeout: 15000 }).catch(() => note(name, size.name, "no <main>", path));

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (overflow > 1) note(name, size.name, "sideways scroll", `${overflow}px wider than the screen`);

    await page.addScriptTag({ content: axeSource });
    const results = await page.evaluate(() => globalThis.axe.run(document, { resultTypes: ["violations"] }));
    for (const violation of results.violations) {
      note(name, size.name, `axe ${violation.impact}`, `${violation.id}: ${violation.nodes[0]?.html.slice(0, 120)}`);
    }

    if (values.shots) {
      mkdirSync(values.shots, { recursive: true });
      await page.screenshot({ path: join(values.shots, `${name}-${size.name}.png`), fullPage: true });
    }
    seen.push(`${name} @ ${size.width}`);
    await context.close();
  }
}

const browser = await chromium.launch({ headless: !values.headed });
try {
  const visitor = [
    { name: "home-visitor", path: "/" },
    { name: "login", path: "/login" },
    { name: "register", path: "/register" },
    { name: "not-found", path: "/no-such-page" },
    ...(values["share-slug"] ? [{ name: "public-deck", path: `/s/${values["share-slug"]}` }] : []),
  ];
  for (const target of visitor) await audit(browser, { ...target, state: undefined });

  const password = process.env.DEMO_PASSWORD;
  if (values.email && password) {
    const state = await login(browser, values.email, password);
    for (const target of [
      { name: "home", path: "/" },
      { name: "decks", path: "/decks" },
      { name: "progress", path: "/progress" },
      { name: "import", path: "/import" },
      { name: "generate", path: "/generate" },
      { name: "account", path: "/account" },
      { name: "study", path: "/study" },
    ]) {
      await audit(browser, { ...target, state });
    }
  } else {
    console.log("Skipping the signed-in pages (give --email and DEMO_PASSWORD).");
  }

  if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
    const state = await login(browser, process.env.ADMIN_EMAIL, process.env.ADMIN_PASSWORD);
    await audit(browser, { name: "moderation", path: "/moderation", state });
  }
} finally {
  await browser.close();
}

const unique = [...new Map(problems.map((p) => [`${p.page}|${p.width}|${p.kind}|${p.detail}`, p])).values()];
console.log(`Checked ${seen.length} page and width combinations.`);
if (unique.length === 0) {
  console.log("Nothing found: no console messages, failed requests, sideways scrolling or axe violations.");
} else {
  console.log(`\n${unique.length} problem(s):`);
  for (const p of unique) console.log(`- ${p.page} @ ${p.width}: ${p.kind}: ${p.detail}`);
}
process.exit(unique.length === 0 ? 0 : 1);
