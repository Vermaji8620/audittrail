// End-to-end flows for AuditTrail. Run against a production server: BASE=http://localhost:3200 node scripts/e2e.mjs
import { chromium } from "playwright";
import { writeFileSync } from "node:fs";

const BASE = process.env.BASE ?? "http://localhost:3200";
const results = [];
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true, reducedMotion: "reduce" });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.setDefaultTimeout(20000);

const log = (m) => console.log(m);
async function step(name, fn) {
  const t = Date.now();
  try { await fn(); results.push({ name, ok: true, ms: Date.now() - t }); log(`PASS  ${name}`); }
  catch (e) { results.push({ name, ok: false, error: String(e).slice(0, 400) }); log(`FAIL  ${name}\n      ${String(e).slice(0, 400)}`); await page.screenshot({ path: `/home/claude/shots/fail_${name.replace(/\W+/g, "_")}.png`, fullPage: true }).catch(() => {}); }
}
const expect = (c, m) => { if (!c) throw new Error(m); };
async function signOutClean() { await page.goto(BASE + "/sign-in"); await page.evaluate(() => { localStorage.removeItem("audittrail.session.v1"); localStorage.setItem("audittrail.latency", "0"); }); await page.goto(BASE + "/sign-in"); }
async function quick(role) {
  await signOutClean();
  await page.locator(`[data-role="${role}"]`).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/sign-in"));
  await page.waitForLoadState("networkidle");
}
async function toast(text) { await page.getByRole("status").filter({ hasText: text }).first().waitFor({ timeout: 15000 }); }
async function download(trigger) { const [d] = await Promise.all([page.waitForEvent("download", { timeout: 15000 }), trigger()]); const name = d.suggestedFilename(); expect(name.length > 3, "download has a name"); return name; }
async function findingIdOnPage() { return (await page.locator("main").getByText(/^FND-\d+$/).first().textContent()).trim(); }

// fresh workspace
await page.goto(BASE + "/sign-in");
await page.evaluate(() => { localStorage.clear(); localStorage.setItem("audittrail.latency", "0"); });

// ---------------------------------------------------------------- 1. connect account → first scan → findings → dashboard
let newAccountId = "";
await step("W1 connect an AWS account, scan it, see findings and dashboard update", async () => {
  await quick("security_engineer");
  await page.goto(BASE + "/dashboard");
  const before = await page.locator("main").getByText(/accounts monitored/).first().textContent();
  const nBefore = Number(before.match(/(\d+) accounts monitored/)[1]);
  await page.goto(BASE + "/accounts/new");
  await page.getByLabel("Account name").fill("lp-e2e-analytics");
  await page.getByLabel("AWS account ID").fill("123456789099");
  await page.getByLabel("Scanner role ARN").fill("arn:aws:iam::123456789099:role/AuditTrailScanner");
  await page.getByRole("button", { name: "Connect account" }).click();
  await page.getByText("Confirm that the read-only access is in place.").waitFor();
  await page.getByLabel(/I've applied the read-only access/).check();
  await page.getByRole("button", { name: "Connect account" }).click();
  await page.waitForURL(/\/accounts\/ACC-\d+/);
  newAccountId = page.url().match(/ACC-\d+/)[0];
  await page.getByRole("dialog", { name: "Run a scan" }).waitFor();
  await page.getByRole("button", { name: "Start scan" }).click();
  await toast("started");
  await page.waitForTimeout(11000);
  await page.reload(); await page.waitForLoadState("networkidle");
  await page.getByRole("tab", { name: /Resources/ }).waitFor();
  const resCount = Number((await page.getByRole("tab", { name: /Resources/ }).textContent()).match(/\d+/)[0]);
  expect(resCount > 0, "resources discovered by the first scan");
  await page.goto(BASE + "/dashboard");
  await page.locator("main").getByText(/accounts monitored/).first().waitFor();
  const after = await page.locator("main").getByText(/accounts monitored/).first().textContent();
  expect(Number(after.match(/(\d+) accounts monitored/)[1]) === nBefore + 1, `dashboard counts the new account (${before} → ${after})`);
});

// ---------------------------------------------------------------- 2. triage a critical/high finding
let triaged = "";
await step("W2 triage: open the most severe open finding, assign it, mark in progress", async () => {
  await page.goto(BASE + "/findings?status=open"); // sorted by severity: most severe open finding first
  await page.locator("tbody tr a").first().click();
  await page.waitForURL(/\/findings\/FND-/);
  triaged = page.url().match(/FND-\d+/)[0];
  await page.getByLabel("Assignee").selectOption({ label: "Tomas Lindqvist" });
  await toast("Assignee updated");
  const btn = page.getByRole("button", { name: "Mark in progress" });
  if (await btn.count()) { await btn.click(); await toast("Marked in progress"); }
  await page.locator("main").getByText("In progress").first().waitFor();
});

// ---------------------------------------------------------------- 3. remediate & verify as the assigned cloud engineer
await step("W3 remediate: cloud engineer generates a fix, downloads it, marks applied, scan verifies", async () => {
  await quick("cloud_engineer");
  await page.goto(BASE + "/notifications");
  await page.getByText(`${triaged} assigned to you`).waitFor();
  await page.goto(BASE + `/findings/${triaged}`);
  await page.getByRole("button", { name: "Generate fix" }).click();
  await toast("generated");
  const name = await download(() => page.getByRole("button", { name: /^Download \./ }).click());
  expect(/\.(tf|sh)$/.test(name), `script file downloaded (${name})`);
  await page.getByRole("button", { name: "Mark as applied" }).click();
  await page.getByRole("button", { name: "Mark applied and rescan" }).click();
  await toast("Marked as applied");
  await page.waitForTimeout(11500);
  await page.reload();
  await page.locator("main").getByText("Resolved").first().waitFor({ timeout: 15000 });
  await page.getByText(/Remediation verified and finding resolved/).waitFor();
});

// ---------------------------------------------------------------- 4. bulk remediation
await step("W4 bulk-fix one check across resources and verify with rescans", async () => {
  await quick("security_engineer");
  await page.goto(BASE + "/remediation");
  const first = page.getByRole("list", { name: "Checks" }).locator("li button").first();
  await first.click();
  await page.getByRole("button", { name: "Generate fix" }).click();
  await toast("generated");
  await download(() => page.getByRole("button", { name: /^Download \./ }).click());
  await page.getByRole("button", { name: "Mark as applied" }).click();
  await page.getByRole("button", { name: "Mark applied and rescan" }).click();
  await toast("Marked as applied");
  await page.waitForTimeout(12000);
  await page.reload(); await page.waitForLoadState("networkidle");
  await page.getByText("Recent remediations").waitFor();
  const verified = await page.locator("li").filter({ hasText: "Verified" }).count();
  expect(verified >= 1, "a remediation shows as Verified after the rescan");
});

// ---------------------------------------------------------------- 5. risk acceptance
let excFinding = "";
await step("W5 request a risk exception, approve it as compliance manager", async () => {
  await page.goto(BASE + "/findings?severity=low&status=open");
  await page.locator("tbody tr a").first().click();
  await page.waitForURL(/\/findings\/FND-/);
  excFinding = page.url().match(/FND-\d+/)[0];
  await page.getByRole("button", { name: "Request exception" }).click();
  await page.getByLabel("Business justification").fill("Legacy reporting host is replaced next quarter; changing it now would break the month-end close.");
  await page.getByLabel("Compensating control").fill("Host is isolated in a private subnet and monitored by GuardDuty.");
  await page.getByRole("button", { name: "Submit request" }).click();
  await toast("requested");
  await quick("compliance_manager");
  await page.goto(BASE + `/findings/${excFinding}`);
  await page.getByRole("link", { name: "Open exception" }).click();
  await page.waitForURL(/\/exceptions\/EXC-/);
  await page.getByRole("button", { name: "Approve" }).click();
  await page.getByRole("button", { name: "Approve exception" }).click();
  await toast("Exception approved");
  await page.goto(BASE + `/findings/${excFinding}`);
  await page.locator("main").getByText("Risk accepted").first().waitFor();
});

// ---------------------------------------------------------------- 6. control review + CSV
await step("W6 review SOC 2 CC6.1 and export its status as CSV", async () => {
  await page.goto(BASE + "/frameworks/SOC2");
  await page.getByRole("link", { name: /CC6\.1/ }).first().click();
  await page.waitForURL(/controls\/SOC2/);
  await page.getByRole("heading", { name: "Mapped checks" }).waitFor();
  const name = await download(() => page.getByRole("button", { name: "Export CSV" }).click());
  expect(name.endsWith(".csv"), "control CSV downloaded");
});

// ---------------------------------------------------------------- 7. evidence package → ready → shared
let pkgId = "";
await step("W7 build an evidence package, add evidence, acknowledge gaps, share with the auditor", async () => {
  await page.goto(BASE + "/audits/new");
  await page.getByLabel("Audit firm").fill("Whitfield & Crane LLP");
  await page.getByLabel("Auditor contact email").fill("graham.pell@whitfieldcrane.example");
  await page.getByText("Readiness preview").waitFor();
  await page.getByRole("button", { name: "Create package" }).click();
  await page.waitForURL(/\/audits\/AUD-/);
  pkgId = page.url().match(/AUD-\d+/)[0];
  // add evidence for the first gap
  await page.getByRole("combobox", { name: "Evidence" }).selectOption("gap");
  await page.getByRole("link", { name: "Add evidence" }).first().click();
  await page.waitForURL(/\/evidence\?add=/);
  await page.getByRole("dialog", { name: "Add evidence" }).waitFor();
  await page.locator("#file").setInputFiles({ name: "vendor-risk-register-2026.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 vendor risk register") });
  await page.getByText(/SHA-256 [0-9a-f]{24}/).waitFor();
  await page.getByRole("dialog", { name: "Add evidence" }).getByRole("button", { name: "Add evidence" }).click();
  await toast("added");
  await page.goto(BASE + `/audits/${pkgId}`);
  await page.getByRole("button", { name: "Send for internal review" }).click();
  await toast("In review");
  await page.getByRole("combobox", { name: "Evidence" }).selectOption("gap");
  for (let i = 0; i < 60; i++) {
    const btn = page.getByRole("button", { name: "Acknowledge gap" }).first();
    if (!(await btn.count())) break;
    await btn.click();
    await page.getByLabel("Note for the auditor").fill("Supplied to the auditor during fieldwork from the policy repository.");
    await page.getByRole("button", { name: "Save acknowledgement" }).click();
    await page.getByRole("dialog").waitFor({ state: "detached" });
    await page.waitForTimeout(350);
  }
  await page.getByRole("button", { name: "Mark ready for auditor" }).click();
  await toast("Ready for auditor");
  await page.getByRole("button", { name: "Share with auditor" }).click();
  await page.getByLabel(/Graham Pell/).check();
  await page.getByRole("button", { name: "Give access" }).click();
  await toast("Auditor access updated");
  await page.locator("main").getByText("Shared with auditor").first().waitFor();
});

// ---------------------------------------------------------------- 8. auditor review
await step("W8 auditor sees only shared packages, read-only, and downloads the index", async () => {
  await quick("auditor");
  expect(page.url().includes("/audits"), "auditor lands on audits");
  await page.getByRole("link", { name: new RegExp(pkgId) }).click();
  await page.getByText("Read-only access").waitFor();
  expect(!(await page.getByRole("button", { name: "Acknowledge gap" }).count()), "no edit controls for auditors");
  const pdf = await download(() => page.getByRole("button", { name: "Evidence index PDF" }).click());
  const csv = await download(() => page.getByRole("button", { name: "CSV", exact: true }).click());
  expect(pdf.endsWith(".pdf") && csv.endsWith(".csv"), "auditor downloaded PDF and CSV");
  await page.goto(BASE + "/findings");
  await page.getByText("You don't have access to this page").waitFor();
  await page.goto(BASE + "/audits/AUD-0016");
  await page.getByText(/not found/i).first().waitFor();
});

// ---------------------------------------------------------------- 9. executive report
await step("W9 executive report: preview, final PDF and CSV, history recorded", async () => {
  await quick("compliance_manager");
  await page.goto(BASE + "/reports");
  await page.getByRole("article", { name: /Executive compliance summary preview/ }).waitFor();
  await page.getByRole("switch", { name: "Issue as final" }).click();
  const pdf = await download(() => page.getByRole("button", { name: "Download PDF" }).click());
  const csv = await download(() => page.getByRole("button", { name: "CSV", exact: true }).click());
  expect(pdf.endsWith(".pdf") && !pdf.includes("draft") && csv.endsWith(".csv"), `final files (${pdf}, ${csv})`);
  await page.reload();
  await page.getByText(pdf).waitFor();
});

// ---------------------------------------------------------------- 10. admin
await step("W10 owner invites a person, changes a role, views as Viewer, checks the activity log", async () => {
  await quick("owner");
  await page.goto(BASE + "/users");
  await page.getByRole("button", { name: "Invite person" }).click();
  await page.getByLabel("Email").fill("e2e.newhire@lumenpath.io");
  await page.getByRole("dialog").getByLabel("Role").selectOption("viewer");
  await page.getByRole("button", { name: "Create invitation" }).click();
  await page.getByText("Invitation ready").waitFor();
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByLabel("Role for Leah Stein").selectOption("compliance_manager");
  await toast("Leah Stein is now Compliance Manager");
  await page.getByRole("button", { name: /Account menu/ }).click();
  await page.getByRole("menuitemradio", { name: "View as Viewer" }).click();
  await page.getByText(/You're viewing AuditTrail as a/).waitFor();
  await page.goto(BASE + "/users");
  await page.getByText("You don't have access to this page").waitFor();
  await page.goto(BASE + "/dashboard");
  await page.getByRole("button", { name: "Return to your view" }).click();
  await page.goto(BASE + "/activity");
  await page.getByLabel("Search activity").fill("Leah");
  await page.getByText("Changed Leah Stein's role to Compliance Manager.").waitFor();
  await page.getByLabel("Search activity").fill("e2e.newhire");
  await page.getByText(/Invited e2e\.newhire@lumenpath\.io/).waitFor();
});

// ---------------------------------------------------------------- platform flows
await step("Organization switch updates every screen", async () => {
  await page.goto(BASE + "/dashboard");
  await page.getByRole("button", { name: /Organization: Lumenpath Payments/ }).click();
  await page.getByRole("menuitemradio", { name: "Corvane Freight Systems" }).click();
  await toast("Switched to Corvane Freight Systems");
  await page.getByText("ISO 27001 score").waitFor();
  await page.goto(BASE + "/accounts");
  await page.getByText("cvf-prod-weu").waitFor();
});

await step("Sign out goes to sign-in without a return parameter", async () => {
  await page.getByRole("button", { name: /Account menu/ }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await page.waitForURL(/\/sign-in$/);
  expect(!page.url().includes("returnTo"), "no returnTo after sign out");
});

await step("Protected route returns to the requested page after sign-in", async () => {
  await page.goto(BASE + "/findings?severity=critical");
  await page.waitForURL(/\/sign-in\?returnTo=/);
  await page.getByLabel("Work email").fill("priya.raman@lumenpath.io");
  await page.getByLabel("Password").fill("Trail-2026!");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL(/\/findings\?severity=critical/);
});

await step("Session expiry sends the user to the session-expired page and back", async () => {
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem("audittrail.session.v1")); s.lastActivityAt = new Date(Date.now() - 6 * 3600000).toISOString(); localStorage.setItem("audittrail.session.v1", JSON.stringify(s)); });
  await page.goto(BASE + "/scans");
  await page.waitForURL(/\/session-expired/);
  await page.getByRole("heading", { name: "Your session has expired" }).waitFor();
  await page.getByRole("link", { name: "Sign in again" }).click();
  await page.waitForURL(/\/sign-in\?returnTo=%2Fscans/);
});

await step("Password reset: request a link, set a new password, sign in with it", async () => {
  await page.goto(BASE + "/forgot-password");
  await page.getByLabel("Work email").fill("hannah.cho@lumenpath.io");
  await page.getByRole("button", { name: "Create reset link" }).click();
  await page.getByRole("link", { name: "Open reset link" }).click();
  await page.getByLabel("New password", { exact: true }).fill("Ledger-Trail-77!");
  await page.getByLabel("Confirm new password").fill("Ledger-Trail-77!");
  await page.getByRole("button", { name: "Update password" }).click();
  await page.waitForURL(/\/sign-in/);
  await page.getByLabel("Work email").fill("hannah.cho@lumenpath.io");
  await page.getByLabel("Password").fill("Ledger-Trail-77!");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL(/\/dashboard/);
});

await step("Sign-up, email verification and onboarding create a working organization", async () => {
  await signOutClean();
  await page.goto(BASE + "/sign-up");
  await page.getByLabel("Full name").fill("Ines Navarro");
  await page.getByLabel("Work email").fill("ines.navarro@harborline.example");
  await page.locator("#password").fill("Harborline-2026!");
  await page.locator("#confirm").fill("Harborline-2026!");
  await page.getByLabel(/I agree/).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.waitForURL(/\/verify-email/);
  const code = (await page.getByTestId("verify-code").textContent()).trim();
  await page.getByLabel("Verification code").fill(code);
  await page.getByRole("button", { name: "Verify email" }).click();
  await page.waitForURL(/\/onboarding/);
  await page.getByLabel("Organization name").fill("Harborline Health");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Account name").fill("harborline-prod");
  await page.getByLabel("AWS account ID").fill("210987654321");
  await page.getByLabel("Scanner role ARN").fill("arn:aws:iam::210987654321:role/AuditTrailScanner");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Email 1").fill("sec.lead@harborline.example");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Create workspace" }).click();
  await page.waitForURL(/\/dashboard/);
  await page.getByText("Harborline Health").first().waitFor();
  await page.getByText("SOC 2 score").waitFor();
});

await step("No page scrolls sideways at 390px wide", async () => {
  await quick("owner");
  await page.setViewportSize({ width: 390, height: 844 });
  const routes = ["/dashboard", "/accounts", `/accounts/ACC-0004`, "/scans", "/findings", "/remediation", "/frameworks", "/frameworks/SOC2", "/checks", "/exceptions", "/evidence", "/audits", "/audits/AUD-0014", "/audits/new", "/accounts/new", "/reports", "/activity", "/users", "/settings", "/profile", "/notifications"];
  const bad = [];
  for (const r of routes) {
    await page.goto(BASE + r); await page.waitForLoadState("networkidle"); await page.waitForTimeout(400);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (over > 1) bad.push(`${r} (+${over}px)`);
  }
  for (const r of ["/sign-in", "/sign-up", "/forgot-password"]) {
    await page.evaluate(() => localStorage.removeItem("audittrail.session.v1"));
    await page.goto(BASE + r); await page.waitForTimeout(400);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (over > 1) bad.push(`${r} (+${over}px)`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  expect(!bad.length, `horizontal overflow on ${bad.join(", ")}`);
});

await step("Reset workspace data signs out and restores the original records", async () => {
  await quick("owner");
  await page.goto(BASE + "/settings");
  await page.getByRole("button", { name: "Reset workspace data" }).click();
  await page.getByLabel(/Type RESET/).fill("RESET");
  await page.getByRole("button", { name: "Reset and sign out" }).click();
  await page.waitForURL(/\/sign-in/);
  await quick("compliance_manager");
  await page.goto(BASE + "/audits");
  expect(!(await page.getByText(pkgId).count()), "package created during the run is gone");
  await page.goto(BASE + "/accounts");
  expect(!(await page.getByText("lp-e2e-analytics").count()), "account created during the run is gone");
});

await browser.close();
const failed = results.filter((r) => !r.ok);
writeFileSync("/home/claude/shots/e2e-results.json", JSON.stringify({ results, pageErrors: errors }, null, 2));
console.log(`\n${results.length - failed.length}/${results.length} passed. Page errors: ${errors.length}`);
if (errors.length) console.log(errors.slice(0, 5).join("\n"));
process.exit(failed.length ? 1 : 0);
