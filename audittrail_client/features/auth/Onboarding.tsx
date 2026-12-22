"use client";
import { AnimatePresence, motion } from "motion/react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { HeroScene } from "@/components/brand/HeroScene";
import { Logo } from "@/components/brand/Logo";
import { Icon } from "@/components/icons/Icon";
import { Button, Callout, Field, Input, Segmented, Select, Toggle, cx } from "@/components/ui";
import { useToast } from "@/components/ui/overlays";
import { useApp } from "@/context/AppContext";
import { onboardingApi } from "@/services/api";
import { isApiError } from "@/services/http";
import { ROLE_LABEL } from "@/lib/permissions";
import type { CloudAccount, FrameworkKey, Provider, Role } from "@/types";
import { connectionSnippet, PROVIDER_FIELDS, REGIONS } from "@/features/accounts/connect";

const STEPS = ["Organization", "Frameworks", "First account", "Team", "Review"] as const;
const FW: { key: FrameworkKey; label: string; body: string }[] = [
  { key: "SOC2", label: "SOC 2", body: "Trust Services Criteria for a Type I or Type II report." },
  { key: "ISO27001", label: "ISO 27001", body: "Annex A controls for certification or surveillance audits." },
  { key: "CIS-AWS", label: "CIS AWS Foundations", body: "Configuration baseline for AWS accounts." },
  { key: "CIS-AZ", label: "CIS Azure Foundations", body: "Configuration baseline for Azure subscriptions." },
  { key: "CIS-GCP", label: "CIS GCP Foundation", body: "Configuration baseline for GCP projects." },
];

export function OnboardingPage() {
  const router = useRouter();
  const { ready, session, user } = useApp();
  const { push } = useToast();
  const [step, setStep] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [org, setOrg] = useState({ name: "", industry: "SaaS", staff: 120 });
  const [frameworks, setFrameworks] = useState<FrameworkKey[]>(["SOC2"]);
  const [connect, setConnect] = useState(true);
  const [acc, setAcc] = useState<{ provider: Provider; name: string; nativeId: string; reference: string; environment: CloudAccount["environment"]; region: string }>({ provider: "aws", name: "", nativeId: "", reference: "", environment: "production", region: "us-east-1" });
  const [invites, setInvites] = useState<{ email: string; role: Role }[]>([{ email: "", role: "security_engineer" }]);
  const [preload, setPreload] = useState(true);

  useEffect(() => { if (ready && !session) router.replace("/sign-in?returnTo=%2Fonboarding"); }, [ready, session, router]);
  const snippet = useMemo(() => connectionSnippet(acc.provider, acc.nativeId || "<ACCOUNT_ID>", org.name || "your-org"), [acc.provider, acc.nativeId, org.name]);

  const validate = (s: number) => {
    const e: Record<string, string> = {};
    if (s === 0) { if (org.name.trim().length < 2) e.name = "Enter your organization's name."; if (!(org.staff >= 1)) e.staff = "Enter a number of employees."; }
    if (s === 1 && !frameworks.length) e.frameworks = "Choose at least one framework.";
    if (s === 2 && connect) {
      const f = PROVIDER_FIELDS[acc.provider];
      if (!/^[a-z0-9][a-z0-9-]{2,62}$/.test(acc.name)) e.accName = "Use 3–63 lowercase letters, digits or hyphens.";
      if (!f.idPattern.test(acc.nativeId)) e.nativeId = f.idError;
      if (acc.reference.trim().length < 6) e.reference = `Enter the ${f.refLabel.toLowerCase()}.`;
    }
    if (s === 3) invites.forEach((i, idx) => { if (i.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(i.email)) e[`invite${idx}`] = "Enter a valid email or leave it blank."; });
    setErrors(e);
    return Object.keys(e).length === 0;
  };
  const next = () => { if (validate(step)) setStep((s) => Math.min(STEPS.length - 1, s + 1)); };
  const back = () => { setErrors({}); setStep((s) => Math.max(0, s - 1)); };
  const finish = async () => {
    if (![0, 1, 2, 3].every((s) => validate(s))) return;
    setBusy(true);
    try {
      await onboardingApi.create({
        name: org.name, industry: org.industry, staff: org.staff, frameworks,
        account: connect ? { provider: acc.provider, name: acc.name, nativeId: acc.nativeId, reference: acc.reference, environment: acc.environment, regions: [acc.region] } : undefined,
        invites: invites.filter((i) => i.email.trim()), preload: connect && preload,
      });
      push({ tone: "success", title: "Workspace created", body: connect && preload ? "Starter records are loaded so you can explore right away." : undefined });
      router.push("/dashboard");
    } catch (e) {
      push({ tone: "error", title: "Couldn't create the workspace", body: isApiError(e) ? e.message : undefined });
    } finally { setBusy(false); }
  };

  if (!ready || !user) return null;
  const pf = PROVIDER_FIELDS[acc.provider];
  return (
    <div className="min-h-screen bg-canvas">
      <header className="flex items-center gap-4 border-b border-line bg-surface px-5 py-4"><Logo /><span className="ml-auto text-sm text-ink-500">Signed in as {user.email}</span></header>
      <main id="main" className="mx-auto grid max-w-5xl gap-6 px-4 py-8 lg:grid-cols-[220px_minmax(0,1fr)]">
        <ol className="flex gap-2 overflow-x-auto lg:flex-col" aria-label="Setup steps">
          {STEPS.map((s, i) => (
            <li key={s} aria-current={i === step ? "step" : undefined} className={cx("flex shrink-0 items-center gap-3 rounded-[10px] px-3 py-2 text-sm", i === step ? "bg-surface font-semibold text-ink-900 shadow-card" : "text-ink-500")}>
              <span className={cx("grid h-6 w-6 place-items-center rounded-full text-[12px] font-semibold", i < step ? "bg-success-700 text-white dark:bg-success-600 dark:text-canvas" : i === step ? "bg-primary text-white" : "border border-line-strong")}>{i < step ? <Icon name="check-sm" size={14} /> : i + 1}</span>
              {s}
            </li>
          ))}
        </ol>
        <section className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card" aria-labelledby="step-h">
          <div className="h-28 border-b border-line bg-brand-50"><HeroScene crop={(["accounts", "frameworks", "scans", "audits", "evidence"] as const)[step]} /></div>
          <div className="p-6">
            <AnimatePresence mode="wait">
              <motion.div key={step} initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }} transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }} className="flex flex-col gap-4">
                {step === 0 && (<>
                  <h1 id="step-h" className="text-[22px] font-semibold">Tell us about your organization</h1>
                  <Field label="Organization name" htmlFor="org" error={errors.name} required><Input id="org" value={org.name} onChange={(e) => setOrg({ ...org, name: e.target.value })} invalid={Boolean(errors.name)} describedBy={errors.name ? "org-error" : undefined} autoFocus /></Field>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Industry" htmlFor="industry"><Select id="industry" value={org.industry} onChange={(e) => setOrg({ ...org, industry: e.target.value })}>{["SaaS", "Payments SaaS", "Fintech", "Healthcare technology", "Logistics software", "E-commerce", "Other"].map((x) => <option key={x}>{x}</option>)}</Select></Field>
                    <Field label="Employees" htmlFor="staff" error={errors.staff}><Input id="staff" type="number" min={1} value={org.staff} onChange={(e) => setOrg({ ...org, staff: Number(e.target.value) })} invalid={Boolean(errors.staff)} /></Field>
                  </div>
                </>)}
                {step === 1 && (<>
                  <h1 id="step-h" className="text-[22px] font-semibold">Which frameworks are in scope?</h1>
                  <p className="text-sm text-ink-700">AuditTrail maps every check to the controls of these frameworks. You can change this later in Settings.</p>
                  {errors.frameworks && <Callout tone="danger">{errors.frameworks}</Callout>}
                  <fieldset className="grid gap-3 sm:grid-cols-2"><legend className="sr-only">Frameworks</legend>
                    {FW.map((f) => {
                      const on = frameworks.includes(f.key);
                      return (
                        <label key={f.key} className={cx("flex cursor-pointer gap-3 rounded-xl border p-4 transition-colors", on ? "border-primary bg-brand-50" : "border-line hover:border-line-strong")}>
                          <input type="checkbox" className="mt-1 h-4 w-4 accent-[rgb(var(--primary))]" checked={on} onChange={() => setFrameworks((x) => on ? x.filter((y) => y !== f.key) : [...x, f.key])} />
                          <span><span className="block text-sm font-semibold">{f.label}</span><span className="block text-[13px] text-ink-700">{f.body}</span></span>
                        </label>
                      );
                    })}
                  </fieldset>
                </>)}
                {step === 2 && (<>
                  <h1 id="step-h" className="text-[22px] font-semibold">Connect your first cloud account</h1>
                  <Toggle label="Connect an account now" description="You can also connect accounts later from Cloud accounts." checked={connect} onChange={setConnect} />
                  {connect && (<>
                    <Segmented label="Provider" value={acc.provider} onChange={(p) => setAcc({ ...acc, provider: p, region: REGIONS[p][0], nativeId: "", reference: "" })} options={[{ id: "aws", label: "AWS" }, { id: "azure", label: "Azure" }, { id: "gcp", label: "GCP" }]} />
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field label="Account name" htmlFor="accName" error={errors.accName} hint="Lowercase, as it appears in AuditTrail." required><Input id="accName" value={acc.name} onChange={(e) => setAcc({ ...acc, name: e.target.value })} placeholder="payments-prod" invalid={Boolean(errors.accName)} /></Field>
                      <Field label={pf.idLabel} htmlFor="nativeId" error={errors.nativeId} required><Input id="nativeId" value={acc.nativeId} onChange={(e) => setAcc({ ...acc, nativeId: e.target.value.trim() })} placeholder={pf.idPlaceholder} className="font-mono" invalid={Boolean(errors.nativeId)} /></Field>
                      <Field label={pf.refLabel} htmlFor="reference" error={errors.reference} required><Input id="reference" value={acc.reference} onChange={(e) => setAcc({ ...acc, reference: e.target.value.trim() })} placeholder={pf.refPlaceholder(acc.nativeId || pf.idPlaceholder)} className="font-mono" invalid={Boolean(errors.reference)} /></Field>
                      <Field label="Region" htmlFor="region"><Select id="region" value={acc.region} onChange={(e) => setAcc({ ...acc, region: e.target.value })}>{REGIONS[acc.provider].map((r) => <option key={r}>{r}</option>)}</Select></Field>
                    </div>
                    <div>
                      <p className="mb-1.5 text-[13px] font-medium">Create the scanner access with this snippet</p>
                      <pre className="max-h-56 overflow-auto rounded-[10px] border border-line bg-canvas p-3 font-mono text-[12px] leading-relaxed text-ink-900">{snippet}</pre>
                    </div>
                  </>)}
                </>)}
                {step === 3 && (<>
                  <h1 id="step-h" className="text-[22px] font-semibold">Invite your team</h1>
                  <p className="text-sm text-ink-700">Each person gets an invitation link to set their password. Leave rows blank to skip.</p>
                  {invites.map((inv, i) => (
                    <div key={i} className="grid items-end gap-3 sm:grid-cols-[1fr_200px_auto]">
                      <Field label={`Email ${i + 1}`} htmlFor={`inv${i}`} error={errors[`invite${i}`]}><Input id={`inv${i}`} type="email" value={inv.email} onChange={(e) => setInvites((x) => x.map((y, j) => j === i ? { ...y, email: e.target.value } : y))} invalid={Boolean(errors[`invite${i}`])} /></Field>
                      <Field label="Role" htmlFor={`role${i}`}><Select id={`role${i}`} value={inv.role} onChange={(e) => setInvites((x) => x.map((y, j) => j === i ? { ...y, role: e.target.value as Role } : y))}>{(["compliance_manager", "security_engineer", "cloud_engineer", "viewer"] as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</Select></Field>
                      <Button variant="ghost" icon="trash" aria-label={`Remove row ${i + 1}`} onClick={() => setInvites((x) => x.length > 1 ? x.filter((_, j) => j !== i) : [{ email: "", role: "security_engineer" }])} />
                    </div>
                  ))}
                  <div><Button size="sm" icon="plus" onClick={() => setInvites((x) => [...x, { email: "", role: "cloud_engineer" }])}>Add another</Button></div>
                </>)}
                {step === 4 && (<>
                  <h1 id="step-h" className="text-[22px] font-semibold">Review and create</h1>
                  <dl className="grid gap-3 rounded-xl border border-line p-4 text-sm sm:grid-cols-2">
                    <div><dt className="text-ink-500">Organization</dt><dd className="font-medium">{org.name} · {org.industry}</dd></div>
                    <div><dt className="text-ink-500">Frameworks</dt><dd className="font-medium">{frameworks.map((f) => FW.find((x) => x.key === f)!.label).join(", ")}</dd></div>
                    <div><dt className="text-ink-500">First account</dt><dd className="font-medium">{connect ? `${acc.provider.toUpperCase()} · ${acc.name}` : "Connect later"}</dd></div>
                    <div><dt className="text-ink-500">Invitations</dt><dd className="font-medium">{invites.filter((i) => i.email).length || "None"}</dd></div>
                  </dl>
                  <Toggle label="Preload starter records" description="Runs the first scan of the account now and adds starter evidence, so the dashboard has data immediately." checked={connect && preload} onChange={setPreload} disabled={!connect} />
                </>)}
              </motion.div>
            </AnimatePresence>
            <div className="mt-6 flex items-center gap-2 border-t border-line pt-4">
              {step > 0 && <Button onClick={back} icon="chevron-left">Back</Button>}
              <span className="ml-auto text-[13px] text-ink-500">Step {step + 1} of {STEPS.length}</span>
              {step < STEPS.length - 1 ? <Button variant="primary" onClick={next} iconRight="chevron">Continue</Button> : <Button variant="primary" onClick={finish} loading={busy} icon="check-sm">Create workspace</Button>}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
