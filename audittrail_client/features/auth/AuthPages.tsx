"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Badge, Button, ButtonLink, Callout, Field, Input } from "@/components/ui";
import { Icon } from "@/components/icons/Icon";
import { useToast } from "@/components/ui/overlays";
import { useApp } from "@/context/AppContext";
import { authApi, dashboardApi, meApi, passwordRules, reportsApi } from "@/services/api";
import { isApiError } from "@/services/http";
import { homeFor, ROLE_LABEL } from "@/lib/permissions";
import { isExpired, readSession, sessionRole, writeSession } from "@/services/session";
import { prefetchQuery } from "@/services/queryCache";
import type { Role } from "@/types";
import { AuthHeading, AuthLayout, PasswordRules } from "./AuthLayout";

function safeReturn(v: string | null) { return v && v.startsWith("/") && !v.startsWith("//") ? v : null; }

// ---------------------------------------------------------------- sign in
const signInSchema = z.object({ email: z.string().trim().email("Enter a valid email."), password: z.string().min(1, "Enter your password.") });
export function SignInPage() {
  const router = useRouter();
  const params = useSearchParams();
  const returnTo = safeReturn(params.get("returnTo"));
  const { push } = useToast();
  const [formError, setFormError] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [quick, setQuick] = useState<{ role: Role; name: string; email: string; title: string }[]>([]);
  const [busyRole, setBusyRole] = useState<string | null>(null);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<z.infer<typeof signInSchema>>({ resolver: zodResolver(signInSchema), defaultValues: { email: "", password: "" } });

  useEffect(() => {
    const s = readSession();
    if (s && s.tenantId && !isExpired(s)) { const r = sessionRole(s); if (r) router.replace(returnTo ?? homeFor(r)); }
    authApi.quickAccounts().then((r) => setQuick(r.data)).catch(() => undefined);
  }, [router, returnTo]);

  const done = (res: { needsOnboarding: boolean; role?: Role }) => {
    if (res.needsOnboarding) return router.push("/onboarding");
    router.push(returnTo ?? homeFor(res.role ?? "viewer"));
  };
  const prepareWorkspace = async (res: { needsOnboarding: boolean; role?: Role }) => {
    if (res.needsOnboarding) return done(res);
    const destination = returnTo ?? homeFor(res.role ?? "viewer");
    setPreparing(true);
    const minimumDisplay = new Promise<void>((resolve) => setTimeout(resolve, 4000));
    const warm = async () => {
      const currentSession = readSession();
      const profile = await meApi.get();
      const tenantId = currentSession?.tenantId;
      if (!currentSession || !tenantId || destination.split("?")[0] !== "/dashboard") return;
      const periods = await prefetchQuery(currentSession, ["report-periods", tenantId], () => reportsApi.periods());
      const period = periods.data[0];
      if (period) await prefetchQuery(currentSession, ["dashboard", profile.data.tenants.find((tenant) => tenant.id === tenantId)?.id, period], () => dashboardApi.get(period));
    };
    await Promise.all([minimumDisplay, warm().catch(() => undefined)]);
    done(res);
  };
  const onSubmit = handleSubmit(async (v) => {
    setFormError(null);
    try { const r = await authApi.signIn(v.email, v.password); await prepareWorkspace(r.data); }
    catch (e) {
      const msg = isApiError(e) ? e.message : "Sign-in failed.";
      setFormError(msg);
      if (isApiError(e) && e.code === "unverified") router.push(`/verify-email?email=${encodeURIComponent(v.email)}`);
    }
  });
  const quickSignIn = async (q: { role: Role; email: string; name: string }) => {
    setBusyRole(q.role);
    try { const r = await authApi.signIn(q.email, "Trail-2026!"); push({ tone: "success", title: `Signed in as ${q.name}` }); await prepareWorkspace(r.data); }
    catch (e) { setFormError(isApiError(e) ? e.message : "Sign-in failed."); }
    finally { setBusyRole(null); }
  };

  return (
    <AuthLayout>
      <AuthHeading title="Sign in to AuditTrail" body={returnTo ? "Sign in to continue to the page you requested." : "Welcome back. Pick up where your last scan left off."} />
      {preparing && <div role="status" className="mb-4 flex items-center gap-3 rounded-xl border border-line bg-canvas px-4 py-3 text-sm text-ink-600"><span aria-hidden="true" className="h-4 w-4 animate-spin rounded-full border-2 border-accent-text border-r-transparent" />Preparing your workspace…</div>}
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4" aria-busy={preparing}>
        {formError && <Callout tone="danger">{formError}</Callout>}
        <Field label="Work email" htmlFor="email" error={errors.email?.message}>
          <Input id="email" type="email" autoComplete="email" invalid={Boolean(errors.email)} describedBy={errors.email ? "email-error" : undefined} {...register("email")} />
        </Field>
        <Field label="Password" htmlFor="password" error={errors.password?.message}>
          <Input id="password" type="password" autoComplete="current-password" invalid={Boolean(errors.password)} describedBy={errors.password ? "password-error" : undefined} {...register("password")} />
        </Field>
        <div className="flex items-center justify-between text-[13px]">
          <Link href="/forgot-password">Forgot password?</Link>
          <Link href="/sign-up">Create an account</Link>
        </div>
        <Button type="submit" variant="primary" size="lg" loading={isSubmitting}>Sign in</Button>
      </form>
      {quick.length > 0 && (
        <section aria-labelledby="quick-h" className="mt-8">
          <div className="mb-2 flex items-center gap-2">
            <h2 id="quick-h" className="text-[13px] font-semibold text-ink-900">Quick sign-in by role</h2>
            <Badge tone="neutral">Lumenpath Payments</Badge>
          </div>
          <p className="mb-3 text-[12px] text-ink-500">Each person below signs in with the shared password <span className="font-mono">Trail-2026!</span></p>
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {quick.map((q) => (
              <li key={q.email}>
                <button type="button" onClick={() => quickSignIn(q)} disabled={Boolean(busyRole)} data-role={q.role}
                  className="flex w-full items-center gap-3 rounded-[10px] border border-line bg-surface px-3 py-2.5 text-left transition-[border-color,transform] hover:border-brand-300 active:scale-[0.98] disabled:opacity-60">
                  <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-ink-900">{ROLE_LABEL[q.role]}</span><span className="block truncate text-[12px] text-ink-500">{q.name}</span></span>
                  {busyRole === q.role ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent text-accent-text" /> : <Icon name="arrow-right" size={16} className="text-ink-500" />}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </AuthLayout>
  );
}

// ---------------------------------------------------------------- sign up
const signUpSchema = z.object({
  name: z.string().trim().min(2, "Enter your full name."),
  email: z.string().trim().email("Enter a valid work email."),
  password: z.string().refine((v) => passwordRules(v).every((r) => r.ok), "Password doesn't meet every rule."),
  confirm: z.string(),
  terms: z.boolean().refine((v) => v, "Accept the terms to continue."),
}).refine((v) => v.password === v.confirm, { path: ["confirm"], message: "Passwords don't match." });
export function SignUpPage() {
  const router = useRouter();
  const params = useSearchParams();
  const invitedEmail = params.get("email") ?? "";
  const inviteToken = params.get("token") ?? "";
  const [formError, setFormError] = useState<string | null>(null);
  const { register, handleSubmit, watch, setError, formState: { errors, isSubmitting } } = useForm<z.infer<typeof signUpSchema>>({ resolver: zodResolver(signUpSchema), defaultValues: { name: "", email: invitedEmail, password: "", confirm: "", terms: false } });
  const pw = watch("password");
  const onSubmit = handleSubmit(async (v) => {
    setFormError(null);
    try {
      if (!inviteToken) throw new Error("An invitation link is required to create an account.");
      const r = await authApi.acceptInvitation({ token: inviteToken, name: v.name, email: v.email, password: v.password });
      router.push(homeFor(r.data.role));
    } catch (e) {
      if (isApiError(e) && e.fields) for (const [k, m] of Object.entries(e.fields)) setError(k as "email", { message: m });
      setFormError(isApiError(e) ? e.message : "Couldn't create the account.");
    }
  });
  if (!inviteToken) return <AuthLayout><AuthHeading title="Invitation required" body="AuditTrail access is limited to people invited by an organization owner." /><ButtonLink href="/sign-in" variant="primary">Return to sign in</ButtonLink></AuthLayout>;
  return (
    <AuthLayout>
      <AuthHeading title="Accept your invitation" body="Set your name and password to join your team's workspace." />
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {formError && <Callout tone="danger">{formError}</Callout>}
        <Field label="Full name" htmlFor="name" error={errors.name?.message} required><Input id="name" autoComplete="name" invalid={Boolean(errors.name)} describedBy={errors.name ? "name-error" : undefined} {...register("name")} /></Field>
        <Field label="Work email" htmlFor="email" error={errors.email?.message} required><Input id="email" type="email" autoComplete="email" readOnly={Boolean(invitedEmail)} invalid={Boolean(errors.email)} describedBy={errors.email ? "email-error" : undefined} {...register("email")} /></Field>
        <Field label="Password" htmlFor="password" error={errors.password?.message} required>
          <Input id="password" type="password" autoComplete="new-password" invalid={Boolean(errors.password)} describedBy="password-rules" {...register("password")} />
          <div id="password-rules"><PasswordRules rules={passwordRules(pw ?? "")} /></div>
        </Field>
        <Field label="Confirm password" htmlFor="confirm" error={errors.confirm?.message} required><Input id="confirm" type="password" autoComplete="new-password" invalid={Boolean(errors.confirm)} describedBy={errors.confirm ? "confirm-error" : undefined} {...register("confirm")} /></Field>
        <div className="flex flex-col gap-1">
          <label className="flex items-start gap-2 text-[13px] text-ink-700"><input type="checkbox" className="mt-0.5 h-4 w-4 accent-[rgb(var(--primary))]" aria-invalid={Boolean(errors.terms) || undefined} aria-describedby={errors.terms ? "terms-error" : undefined} {...register("terms")} />I agree to the AuditTrail terms of service and data processing agreement.</label>
          {errors.terms && <p id="terms-error" role="alert" className="text-[12px] text-danger-700">{errors.terms.message}</p>}
        </div>
        <Button type="submit" variant="primary" size="lg" loading={isSubmitting}>Continue</Button>
        <p className="text-center text-[13px] text-ink-700">Already have an account? <Link href="/sign-in">Sign in</Link></p>
      </form>
    </AuthLayout>
  );
}

// ---------------------------------------------------------------- verify email
export function VerifyEmailPage() {
  const router = useRouter();
  const params = useSearchParams();
  const email = params.get("email") ?? "";
  const [code, setCode] = useState("");
  const [issued, setIssued] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { push } = useToast();
  useEffect(() => {
    try { const v = JSON.parse(sessionStorage.getItem("audittrail.verify") ?? "null"); if (v?.email === email) setIssued(v.code); } catch { /* ignore */ }
  }, [email]);
  const resend = async () => {
    try { const r = await authApi.resendCode(email); setIssued(r.data.code); sessionStorage.setItem("audittrail.verify", JSON.stringify(r.data)); push({ tone: "success", title: "New code issued" }); }
    catch { push({ tone: "error", title: "Couldn't issue a new code" }); }
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(code.trim())) { setError("Enter the 6-digit code."); return; }
    setBusy(true); setError(null);
    try { const r = await authApi.verify(email, code); sessionStorage.removeItem("audittrail.verify"); push({ tone: "success", title: "Email verified" }); router.push(r.data.needsOnboarding ? "/onboarding" : "/dashboard"); }
    catch (err) { setError(isApiError(err) ? err.message : "Verification failed."); }
    finally { setBusy(false); }
  };
  return (
    <AuthLayout>
      <AuthHeading title="Verify your email" body={<>Enter the 6-digit code issued for <b>{email || "your email"}</b>.</>} />
      {issued ? (
        <div className="mb-5 rounded-[10px] border border-brand-200 bg-brand-50 p-4">
          <p className="text-[13px] text-ink-700">Verification code for this sign-up</p>
          <p className="mt-1 font-mono text-[26px] font-semibold tracking-[0.3em] text-ink-900" data-testid="verify-code">{issued}</p>
          <p className="mt-1 text-[12px] text-ink-500">Valid for 30 minutes.</p>
        </div>
      ) : (
        <Callout tone="info" title="No code on this device">Issue a new code to continue verifying {email || "your email"}.</Callout>
      )}
      <form onSubmit={submit} noValidate className="mt-4 flex flex-col gap-4">
        <Field label="Verification code" htmlFor="code" error={error ?? undefined}>
          <Input id="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} invalid={Boolean(error)} describedBy={error ? "code-error" : undefined} className="font-mono tracking-[0.25em]" />
        </Field>
        <Button type="submit" variant="primary" size="lg" loading={busy}>Verify email</Button>
        <Button type="button" variant="ghost" onClick={resend} disabled={!email}>Issue a new code</Button>
      </form>
    </AuthLayout>
  );
}

// ---------------------------------------------------------------- forgot / reset
export function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ requested: true } | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setError("Enter a valid email."); return; }
    setBusy(true); setError(null);
    try { const r = await authApi.requestReset(email); setResult(r.data); }
    catch (err) { setError(isApiError(err) ? err.message : "Request failed."); }
    finally { setBusy(false); }
  };
  return (
    <AuthLayout>
      <AuthHeading title="Reset your password" body="Enter the email you sign in with. We'll create a one-time reset link that works for 30 minutes." />
      {result ? (
        <div className="flex flex-col gap-4">
          <Callout tone="info" title="Check your inbox">If an active account uses that address, a one-time reset link will arrive by email. It expires in 30 minutes.</Callout>
          <Link href="/sign-in" className="text-center text-[13px]">Back to sign in</Link>
        </div>
      ) : (
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <Field label="Work email" htmlFor="email" error={error ?? undefined}><Input id="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} invalid={Boolean(error)} describedBy={error ? "email-error" : undefined} /></Field>
          <Button type="submit" variant="primary" size="lg" loading={busy}>Create reset link</Button>
          <Link href="/sign-in" className="text-center text-[13px]">Back to sign in</Link>
        </form>
      )}
    </AuthLayout>
  );
}

export function ResetPasswordPage() {
  const params = useSearchParams();
  const router = useRouter();
  const token = params.get("token") ?? "";
  const { push } = useToast();
  const [state, setState] = useState<"checking" | "valid" | "invalid">("checking");
  const [pw, setPw] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<{ pw?: string; confirm?: string; form?: string }>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => { authApi.checkReset(token).then(() => setState("valid")).catch(() => setState("invalid")); }, [token]);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: typeof errors = {};
    if (passwordRules(pw).some((r) => !r.ok)) errs.pw = "Password doesn't meet every rule.";
    if (pw !== confirm) errs.confirm = "Passwords don't match.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try { await authApi.resetPassword(token, pw); push({ tone: "success", title: "Password updated", body: "Sign in with your new password." }); router.push("/sign-in"); }
    catch (err) { setErrors({ form: isApiError(err) ? err.message : "Reset failed." }); }
    finally { setBusy(false); }
  };
  return (
    <AuthLayout>
      <AuthHeading title="Choose a new password" body={state === "valid" ? "Your reset link is valid. Choose a new password below." : undefined} />
      {state === "checking" && <p className="text-sm text-ink-500" role="status">Checking your link…</p>}
      {state === "invalid" && (
        <div className="flex flex-col gap-4">
          <Callout tone="danger" title="This link can't be used">It's invalid, already used, or older than 30 minutes.</Callout>
          <ButtonLink href="/forgot-password" variant="primary">Create a new reset link</ButtonLink>
        </div>
      )}
      {state === "valid" && (
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          {errors.form && <Callout tone="danger">{errors.form}</Callout>}
          <Field label="New password" htmlFor="pw" error={errors.pw}>
            <Input id="pw" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} invalid={Boolean(errors.pw)} describedBy="pw-rules" />
            <div id="pw-rules"><PasswordRules rules={passwordRules(pw)} /></div>
          </Field>
          <Field label="Confirm new password" htmlFor="confirm" error={errors.confirm}><Input id="confirm" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} invalid={Boolean(errors.confirm)} describedBy={errors.confirm ? "confirm-error" : undefined} /></Field>
          <Button type="submit" variant="primary" size="lg" loading={busy}>Update password</Button>
        </form>
      )}
    </AuthLayout>
  );
}

export function SessionExpiredPage() {
  const params = useSearchParams();
  const returnTo = safeReturn(params.get("returnTo"));
  const { session } = useApp();
  useEffect(() => { if (session && isExpired(session)) writeSession(null); }, [session]);
  return (
    <AuthLayout>
      <div className="mb-4 grid h-12 w-12 place-items-center rounded-full bg-warning-50 text-warning-700"><Icon name="clock" size={24} /></div>
      <AuthHeading title="Your session has expired" body="For security, AuditTrail signs you out after a period of inactivity. Sign in again to continue where you left off." />
      <ButtonLink href={returnTo ? `/sign-in?returnTo=${encodeURIComponent(returnTo)}` : "/sign-in"} variant="primary" size="lg" icon="arrow-right">Sign in again</ButtonLink>
    </AuthLayout>
  );
}
