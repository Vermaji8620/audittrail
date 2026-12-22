import { chromium } from "playwright";
const base = process.env.BASE ?? "http://localhost:3200";
const [,, ...routes] = process.argv;
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
for (const theme of (process.env.THEMES ?? "light").split(",")) {
  const ctx = await browser.newContext({ viewport: { width: Number(process.env.W ?? 1440), height: 900 }, colorScheme: theme, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("PAGEERROR", e.message));
  page.on("console", (m) => { if (m.type() === "error") console.log("CONSOLE", m.text().slice(0, 300)); });
  await page.goto(base + "/sign-in");
  await page.evaluate((t) => { localStorage.setItem("audittrail.theme", t); localStorage.setItem("audittrail.latency", "0"); }, theme);
  if (process.env.ROLE) {
    await page.reload();
    await page.waitForSelector(`[data-role="${process.env.ROLE}"]`, { timeout: 30000 });
    await page.click(`[data-role="${process.env.ROLE}"]`);
    await page.waitForURL((u) => !u.pathname.startsWith("/sign-in"), { timeout: 30000 });
  }
  for (const r of routes) {
    await page.goto(base + r);
    await page.waitForTimeout(Number(process.env.WAIT ?? 2500));
    const name = `${(process.env.PREFIX ?? "")}${r.replace(/[^a-z0-9]+/gi, "_")}_${theme}.png`;
    await page.screenshot({ path: `/home/claude/shots/${name}`, fullPage: true });
    console.log("shot", name);
  }
  await ctx.close();
}
await browser.close();
