// Contrast audit + full-page screenshots of every page in both themes.
// BASE=http://localhost:3200 node scripts/audit.mjs
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";

const BASE = process.env.BASE ?? "http://localhost:3200";
const OUT = process.env.OUT ?? "/home/claude/shots/review";
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });

function measure() {
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const blend = (top, bot) => ({ r: top.r * top.a + bot.r * (1 - top.a), g: top.g * top.a + bot.g * (1 - top.a), b: top.b * top.a + bot.b * (1 - top.a), a: 1 });
  const bgOf = (el) => {
    const layers = [];
    for (let n = el; n; n = n.parentElement) {
      const cs = getComputedStyle(n);
      const c = parse(cs.backgroundColor);
      if (c && c.a > 0) { layers.push(c); if (c.a >= 1) break; }
    }
    let bg = { r: 255, g: 255, b: 255, a: 1 };
    const root = parse(getComputedStyle(document.body).backgroundColor);
    if (root && root.a > 0) bg = root;
    for (let i = layers.length - 1; i >= 0; i--) bg = blend(layers[i], bg);
    return bg;
  };
  const hiddenByAria = (el) => !!el.closest('[aria-hidden="true"], .sr-only, [hidden]');
  const fails = []; let checked = 0;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const seen = new Set();
  while (walker.nextNode()) {
    const t = walker.currentNode;
    if (!t.textContent.trim()) continue;
    const el = t.parentElement;
    if (!el || seen.has(el)) continue;
    seen.add(el);
    if (hiddenByAria(el) || el.closest("svg") && el.closest("svg").getAttribute("aria-hidden") === "true") continue;
    if (el.closest("button:disabled, [aria-disabled='true'], input:disabled, select:disabled")) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === "hidden" || cs.display === "none") continue;
    let op = 1; for (let n = el; n; n = n.parentElement) op *= Number(getComputedStyle(n).opacity);
    if (op < 0.05) continue;
    let fg = parse(el.namespaceURI === "http://www.w3.org/2000/svg" ? (cs.fill.startsWith("rgb") ? cs.fill : cs.color) : cs.color);
    if (!fg) continue;
    const bg = bgOf(el);
    fg = blend({ ...fg, a: fg.a * op }, bg);
    const L1 = lum(fg), L2 = lum(bg);
    const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    const size = parseFloat(cs.fontSize), bold = Number(cs.fontWeight) >= 700;
    const large = size >= 24 || (bold && size >= 18.66);
    const min = large ? 3 : 4.5;
    checked++;
    if (size < 12 && !el.closest("svg")) fails.push({ text: t.textContent.trim().slice(0, 40), issue: `font ${size}px below 12px` });
    if (ratio + 0.005 < min) fails.push({ text: t.textContent.trim().slice(0, 40), ratio: Math.round(ratio * 100) / 100, min, fg: `rgb(${fg.r | 0},${fg.g | 0},${fg.b | 0})`, bg: `rgb(${bg.r | 0},${bg.g | 0},${bg.b | 0})`, tag: el.tagName.toLowerCase() });
  }
  return { checked, fails };
}

const report = {};
async function run(label, routes, setup) {
  for (const theme of ["light", "dark"]) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: theme, reducedMotion: "reduce" });
    const page = await ctx.newPage();
    await page.goto(BASE + "/sign-in");
    await page.evaluate((t) => { localStorage.setItem("audittrail.theme", t); localStorage.setItem("audittrail.latency", "0"); }, theme);
    const ids = await setup(page);
    for (const r0 of routes) {
      const r = typeof r0 === "function" ? r0(ids) : r0;
      await page.goto(BASE + r);
      await page.waitForLoadState("load");
      await page.waitForTimeout(2200);
      // scroll through to trigger any in-view effects, then back to top
      await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 600) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)); } window.scrollTo(0, 0); });
      await page.waitForTimeout(400);
      const m = await page.evaluate(measure);
      const key = `${label}:${r}`;
      report[key] = report[key] ?? {};
      report[key][theme] = m;
      const file = `${label}_${r.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "") || "root"}_${theme}.png`;
      await page.screenshot({ path: `${OUT}/${file}`, fullPage: true });
      console.log(`${theme.padEnd(5)} ${key.padEnd(48)} checked ${String(m.checked).padStart(4)}  fails ${m.fails.length}`);
    }
    await ctx.close();
  }
}

const quick = (role) => async (page) => {
  await page.reload();
  await page.locator(`[data-role="${role}"]`).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/sign-in"));
  return page.evaluate(() => {
    const db = JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith("audittrail.workspace"))));
    const t = db.tenants[0].id;
    const f = db.findings.find((x) => x.tenantId === t && x.status === "in_progress") ?? db.findings.find((x) => x.tenantId === t);
    return { finding: f.id, account: db.accounts.find((a) => a.tenantId === t && a.status === "degraded").id, scan: db.scans.find((s) => s.tenantId === t).id, check: f.checkId, exception: db.exceptions.find((e) => e.tenantId === t && e.status === "requested")?.id ?? db.exceptions[0].id };
  });
};

await run("public", ["/sign-in", "/sign-up", "/forgot-password", "/session-expired", "/access-denied", "/no-such-page"], async () => ({}));
await run("owner", ["/dashboard", "/accounts", (i) => `/accounts/${i.account}`, "/accounts/new", "/scans", (i) => `/scans/${i.scan}`, "/findings", (i) => `/findings/${i.finding}`, "/remediation",
  "/frameworks", "/frameworks/SOC2", `/frameworks/SOC2/controls/${encodeURIComponent("SOC2:CC6.1")}`, "/checks", (i) => `/checks/${i.check}`, "/exceptions", (i) => `/exceptions/${i.exception}`,
  "/evidence", "/audits", "/audits/new", "/audits/AUD-0014", "/reports", "/activity", "/notifications", "/users", "/settings", "/profile"], quick("owner"));
await run("auditor", ["/audits", "/audits/AUD-0009", "/reports"], quick("auditor"));

await browser.close();
let total = 0;
const failures = [];
for (const [k, v] of Object.entries(report)) for (const [th, m] of Object.entries(v)) { total += m.checked; for (const f of m.fails) failures.push({ page: k, theme: th, ...f }); }
writeFileSync(`${OUT}/contrast-report.json`, JSON.stringify({ total, failures, report }, null, 2));
console.log(`\nText elements checked: ${total}. Failures: ${failures.length}`);
for (const f of failures.slice(0, 40)) console.log(JSON.stringify(f));
