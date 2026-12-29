"use client";
import Link from "next/link";
import { forwardRef, useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { Icon, type IconName } from "@/components/icons/Icon";
import type { Provider, Severity } from "@/types";

export function cx(...xs: (string | false | null | undefined)[]) { return xs.filter(Boolean).join(" "); }

// ---------------------------------------------------------------- buttons
type Variant = "primary" | "secondary" | "ghost" | "danger" | "subtle";
const V: Record<Variant, string> = {
  primary: "bg-primary text-white hover:bg-primary-hover border border-transparent",
  secondary: "bg-surface text-ink-900 border border-line-strong hover:bg-canvas",
  ghost: "bg-transparent text-ink-700 border border-transparent hover:bg-brand-50 hover:text-ink-900",
  danger: "bg-danger-700 text-white border border-transparent hover:opacity-90 dark:bg-danger-600 dark:text-canvas",
  subtle: "bg-brand-50 text-accent-text border border-transparent hover:bg-brand-100",
};
const S = { sm: "h-8 px-2.5 text-[13px] gap-1.5", md: "h-9 px-3.5 text-sm gap-2", lg: "h-11 px-5 text-[15px] gap-2" };
export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> { variant?: Variant; size?: keyof typeof S; icon?: IconName; loading?: boolean; iconRight?: IconName }
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button({ variant = "secondary", size = "md", icon, iconRight, loading, className, children, disabled, type = "button", ...rest }, ref) {
  return (
    <button ref={ref} type={type} disabled={disabled || loading} aria-busy={loading || undefined}
      className={cx("inline-flex select-none items-center justify-center whitespace-nowrap rounded-[9px] font-medium transition-[background,transform,opacity] duration-150 ease-out active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-55 disabled:active:scale-100", V[variant], S[size], className)} {...rest}>
      {loading ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent" aria-hidden="true" /> : icon ? <Icon name={icon} size={size === "sm" ? 16 : 18} /> : null}
      {children}
      {iconRight && <Icon name={iconRight} size={16} />}
    </button>
  );
});
export function ButtonLink({ href, variant = "secondary", size = "md", icon, className, children, ...rest }: { href: string; variant?: Variant; size?: keyof typeof S; icon?: IconName; className?: string; children: ReactNode; "aria-label"?: string }) {
  return (
    <Link href={href} className={cx("inline-flex items-center justify-center whitespace-nowrap rounded-[9px] font-medium no-underline transition-[background,transform] duration-150 active:scale-[0.97]", V[variant], S[size], className)} {...rest}>
      {icon && <Icon name={icon} size={size === "sm" ? 16 : 18} />}{children}
    </Link>
  );
}
export const IconButton = forwardRef<HTMLButtonElement, { icon: IconName; label: string; size?: number } & ButtonHTMLAttributes<HTMLButtonElement>>(function IconButton({ icon, label, size = 36, className, type = "button", ...rest }, ref) {
  return (
    <button ref={ref} type={type} aria-label={label} title={label} className={cx("relative inline-grid place-items-center rounded-[9px] border border-line bg-surface text-ink-700 transition-[background,transform] duration-150 hover:bg-canvas hover:text-ink-900 active:scale-[0.95] disabled:opacity-50", className)} style={{ width: size, height: size }} {...rest}>
      <Icon name={icon} size={18} />
    </button>
  );
});

// ---------------------------------------------------------------- badges & chips
type Tone = "neutral" | "brand" | "success" | "warning" | "danger" | "info";
const TONE: Record<Tone, string> = {
  neutral: "bg-canvas text-ink-700 border-line-strong",
  brand: "bg-brand-50 text-accent-text border-brand-200",
  success: "bg-success-50 text-success-700 border-success-600/30",
  warning: "bg-warning-50 text-warning-700 border-warning-600/30",
  danger: "bg-danger-50 text-danger-700 border-danger-600/30",
  info: "bg-info-50 text-info-700 border-info-600/30",
};
export function Badge({ tone = "neutral", icon, children, className }: { tone?: Tone; icon?: IconName; children: ReactNode; className?: string }) {
  return <span className={cx("inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-[1px] text-[12px] font-medium leading-5", TONE[tone], className)}>{icon && <Icon name={icon} size={13} />}{children}</span>;
}
export const SEV_LABEL: Record<Severity, string> = { critical: "Critical", high: "High", medium: "Medium", low: "Low" };
const SEV_CLS: Record<Severity, string> = { critical: "bg-sev-critical", high: "bg-sev-high", medium: "bg-sev-medium", low: "bg-sev-low" };
export function SeverityChip({ severity, className }: { severity: Severity; className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-1.5 whitespace-nowrap text-[13px] text-ink-900", className)}>
      <span aria-hidden="true" className={cx("inline-block h-2 w-2 rotate-45 rounded-[2px]", SEV_CLS[severity])} />
      {SEV_LABEL[severity]}
    </span>
  );
}
export function sevBg(s: Severity) { return SEV_CLS[s]; }
export const PROVIDER_LABEL: Record<Provider, string> = { aws: "AWS", azure: "Azure", gcp: "GCP" };
export function ProviderChip({ provider }: { provider: Provider }) {
  return <span className="inline-flex items-center rounded-[5px] border border-line-strong px-1.5 font-mono text-[12px] font-semibold leading-5 text-ink-700">{PROVIDER_LABEL[provider]}</span>;
}
export function StatusDot({ tone, label }: { tone: Tone; label: string }) {
  const c: Record<Tone, string> = { neutral: "bg-ink-400", brand: "bg-primary", success: "bg-success-600", warning: "bg-warning-600", danger: "bg-danger-600", info: "bg-info-600" };
  return <span className="inline-flex items-center gap-1.5 text-[13px] text-ink-900"><span aria-hidden="true" className={cx("h-2 w-2 rounded-full", c[tone])} />{label}</span>;
}
export function Mono({ children, className }: { children: ReactNode; className?: string }) { return <span className={cx("font-mono text-[13px]", className)}>{children}</span>; }
export function Kbd({ children }: { children: ReactNode }) { return <kbd className="rounded-[5px] border border-line-strong bg-surface px-1.5 font-mono text-[12px] text-ink-500">{children}</kbd>; }

// ---------------------------------------------------------------- surfaces
export function Card({ children, className, as: As = "section", ...rest }: { children: ReactNode; className?: string; as?: "section" | "div" | "article"; "aria-label"?: string; "aria-labelledby"?: string }) {
  return <As className={cx("rounded-xl border border-line bg-surface shadow-card", className)} {...rest}>{children}</As>;
}
export function CardHeader({ title, subtitle, actions, icon, id }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; icon?: IconName; id?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-3 px-5 pt-4 pb-3">
      {icon && <span className="text-ink-500"><Icon name={icon} size={18} /></span>}
      <div className="min-w-0">
        <h2 id={id} className="text-[16px] font-semibold text-ink-900">{title}</h2>
        {subtitle && <p className="text-[13px] text-ink-500">{subtitle}</p>}
      </div>
      {actions && <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return <div className="min-w-0"><div className="text-[12px] font-medium uppercase tracking-wide text-ink-500">{label}</div><div className="tnum mt-0.5 text-[15px] font-semibold text-ink-900">{value}</div>{sub && <div className="text-[12px] text-ink-500">{sub}</div>}</div>;
}
export function DefList({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
      {items.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-[12px] font-medium uppercase tracking-wide text-ink-500">{k}</dt>
          <dd className="mt-0.5 break-words text-sm text-ink-900">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

// ---------------------------------------------------------------- forms
export function Field({ label, htmlFor, error, hint, children, required, className }: { label: string; htmlFor: string; error?: string; hint?: ReactNode; children: ReactNode; required?: boolean; className?: string }) {
  return (
    <div className={cx("flex min-w-0 flex-col gap-1.5", className)}>
      <label htmlFor={htmlFor} className="text-[13px] font-medium text-ink-900">{label}{required && <span className="text-danger-700" aria-hidden="true"> *</span>}</label>
      {children}
      {hint && !error && <p id={`${htmlFor}-hint`} className="text-[12px] text-ink-500">{hint}</p>}
      {error && <p id={`${htmlFor}-error`} role="alert" className="flex items-center gap-1 text-[12px] text-danger-700"><Icon name="alert" size={14} />{error}</p>}
    </div>
  );
}
const inputCls = "h-9 w-full min-w-0 rounded-[9px] border border-line-strong bg-surface px-3 text-sm text-ink-900 placeholder:text-ink-400 transition-colors focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25 aria-[invalid=true]:border-danger-600 disabled:bg-canvas disabled:text-ink-500";
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean; describedBy?: string }>(function Input({ className, invalid, describedBy, ...rest }, ref) {
  return <input ref={ref} aria-invalid={invalid || undefined} aria-describedby={describedBy} className={cx(inputCls, className)} {...rest} />;
});
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean; describedBy?: string }>(function Textarea({ className, invalid, describedBy, ...rest }, ref) {
  return <textarea ref={ref} aria-invalid={invalid || undefined} aria-describedby={describedBy} className={cx(inputCls, "h-auto min-h-[88px] py-2 leading-relaxed", className)} {...rest} />;
});
export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean; describedBy?: string }>(function Select({ className, invalid, describedBy, children, ...rest }, ref) {
  return (
    <div className="relative min-w-0">
      <select ref={ref} aria-invalid={invalid || undefined} aria-describedby={describedBy} className={cx(inputCls, "appearance-none pr-8", className)} {...rest}>{children}</select>
      <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-500"><Icon name="chevron-down" size={16} /></span>
    </div>
  );
});
export function Checkbox({ checked, onChange, label, id, disabled, indeterminate, srOnlyLabel }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; id?: string; disabled?: boolean; indeterminate?: boolean; srOnlyLabel?: boolean }) {
  const auto = useId();
  const cid = id ?? auto;
  return (
    <label htmlFor={cid} className={cx("inline-flex cursor-pointer items-center gap-2 text-sm text-ink-900", disabled && "cursor-not-allowed opacity-60")}>
      <input id={cid} type="checkbox" className="h-4 w-4 cursor-pointer rounded border-line-strong accent-[rgb(var(--primary))]" checked={checked} disabled={disabled}
        ref={(el) => { if (el) el.indeterminate = Boolean(indeterminate); }} onChange={(e) => onChange(e.target.checked)} />
      <span className={srOnlyLabel ? "sr-only" : undefined}>{label}</span>
    </label>
  );
}
export function Toggle({ checked, onChange, label, description, id, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; description?: string; id?: string; disabled?: boolean }) {
  const auto = useId();
  const tid = id ?? auto;
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <label htmlFor={tid} className="text-sm font-medium text-ink-900">{label}</label>
        {description && <p className="text-[13px] text-ink-500">{description}</p>}
      </div>
      <button id={tid} type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}
        className={cx("relative h-6 w-11 shrink-0 rounded-full border transition-colors duration-200 disabled:opacity-50", checked ? "border-primary bg-primary" : "border-line-strong bg-canvas")}>
        <span className={cx("absolute top-[2px] h-[18px] w-[18px] rounded-full bg-white shadow transition-transform duration-200", checked ? "translate-x-[21px]" : "translate-x-[2px]")} />
        <span className="sr-only">{checked ? "On" : "Off"}</span>
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- tabs / segmented
export function Tabs<T extends string>({ value, onChange, tabs, label }: { value: T; onChange: (v: T) => void; tabs: { id: T; label: string; count?: number }[]; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="flex max-w-full gap-1 overflow-x-auto border-b border-line">
      {tabs.map((t) => (
        <button key={t.id} role="tab" type="button" aria-selected={value === t.id} id={`tab-${t.id}`} aria-controls={`panel-${t.id}`} onClick={() => onChange(t.id)}
          className={cx("relative -mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition-colors", value === t.id ? "border-primary text-accent-text" : "border-transparent text-ink-500 hover:text-ink-900")}>
          {t.label}{t.count !== undefined && <span className="tnum ml-1.5 rounded-full bg-canvas px-1.5 text-[12px] text-ink-700">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}
export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { id: T; label: string; icon?: IconName }[]; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-[10px] border border-line bg-canvas p-0.5">
      {options.map((o) => (
        <button key={o.id} type="button" role="radio" aria-checked={value === o.id} onClick={() => onChange(o.id)}
          className={cx("inline-flex h-8 items-center gap-1.5 rounded-[8px] px-3 text-[13px] font-medium transition-colors", value === o.id ? "bg-surface text-ink-900 shadow-sm" : "text-ink-500 hover:text-ink-900")}>
          {o.icon && <Icon name={o.icon} size={16} />}{o.label}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- progress, skeleton, states
export function Progress({ value, label, tone = "brand", className }: { value: number; label: string; tone?: "brand" | "success" | "warning" | "danger"; className?: string }) {
  const c = { brand: "bg-primary", success: "bg-success-600", warning: "bg-warning-600", danger: "bg-danger-600" }[tone];
  return (
    <div role="progressbar" aria-label={label} aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100} className={cx("h-2 overflow-hidden rounded-full bg-brand-100", className)}>
      <div className={cx("h-full rounded-full transition-[width] duration-500 ease-out", c)} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}
export function Skeleton({ className }: { className?: string }) { return <div className={cx("skeleton", className)} aria-hidden="true" />; }
export function PageSkeleton({ variant = "generic" }: { variant?: "dashboard" | "list" | "detail" | "form" | "generic" }) {
  return (
    <div className="flex flex-col gap-4" role="status" aria-label="Loading page">
      <span className="sr-only">Loading page content…</span>
      <div className="flex items-start justify-between gap-4"><div className="flex min-w-0 flex-1 flex-col gap-2"><Skeleton className="h-3 w-28" /><Skeleton className="h-7 w-56 max-w-full" /><Skeleton className="h-4 w-80 max-w-full" /></div><Skeleton className="h-9 w-32 shrink-0" /></div>
      {variant === "dashboard" ? <>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-24" />)}</div>
        <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]"><Skeleton className="h-72" /><Skeleton className="h-72" /></div>
        <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"><Skeleton className="h-64" /><Skeleton className="h-64" /></div>
      </> : variant === "list" ? <>
        <div className="flex flex-wrap gap-2"><Skeleton className="h-9 w-52" /><Skeleton className="h-9 w-32" /><Skeleton className="h-9 w-28" /></div>
        <div className="overflow-hidden rounded-xl border border-line bg-surface">{Array.from({ length: 7 }, (_, i) => <Skeleton key={i} className={`mx-4 my-3 h-8 ${i === 0 ? "w-[94%]" : "w-[88%]"}`} />)}</div>
      </> : variant === "detail" ? <>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-20" />)}</div>
        <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]"><Skeleton className="h-72" /><Skeleton className="h-56" /></div>
      </> : variant === "form" ? <>
        <div className="grid gap-4 rounded-xl border border-line bg-surface p-5">{Array.from({ length: 5 }, (_, i) => <div key={i} className="flex flex-col gap-2"><Skeleton className="h-4 w-32" /><Skeleton className="h-10 w-full" /></div>)}<Skeleton className="h-10 w-32" /></div>
      </> : <>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24" />)}</div>
        <div className="grid gap-4 lg:grid-cols-2"><Skeleton className="h-64" /><Skeleton className="h-64" /></div>
      </>}
    </div>
  );
}
export function LoadMore({ shown, total, loading, onClick }: { shown: number; total: number; loading?: boolean; onClick: () => void }) {
  if (shown >= total) return null;
  return <div className="flex flex-col items-center gap-2 border-t border-line px-4 py-4" aria-live="polite">
    <p className="text-[13px] text-ink-500">Showing {shown.toLocaleString()} of {total.toLocaleString()}</p>
    <Button variant="secondary" loading={loading} disabled={loading} onClick={onClick}>Load more</Button>
  </div>;
}
export function EmptyState({ icon = "search", title, body, action }: { icon?: IconName; title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
      <span className="grid h-12 w-12 place-items-center rounded-full bg-brand-50 text-accent-text"><Icon name={icon} size={24} /></span>
      <h3 className="mt-1 text-[15px] font-semibold text-ink-900">{title}</h3>
      {body && <p className="max-w-md text-sm text-ink-500">{body}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <Card className="p-2">
      <EmptyState icon="alert" title="This couldn't be loaded" body={message} action={onRetry && <Button icon="refresh" onClick={onRetry}>Try again</Button>} />
    </Card>
  );
}
export function Avatar({ name, size = 32 }: { name: string; size?: number }) {
  const initials = name.split(/\s+/).map((p) => p[0]).join("").slice(0, 2).toUpperCase();
  return <span aria-hidden="true" className="inline-grid shrink-0 place-items-center rounded-full bg-brand-200 font-semibold text-ink-900" style={{ width: size, height: size, fontSize: size * 0.38 }}>{initials}</span>;
}
export function Callout({ tone = "info", title, children, icon }: { tone?: "info" | "warning" | "danger" | "success"; title?: string; children: ReactNode; icon?: IconName }) {
  const t = { info: "border-info-600/30 bg-info-50 text-info-700", warning: "border-warning-600/30 bg-warning-50 text-warning-700", danger: "border-danger-600/30 bg-danger-50 text-danger-700", success: "border-success-600/30 bg-success-50 text-success-700" }[tone];
  const i: IconName = icon ?? (tone === "success" ? "check-circle" : tone === "info" ? "info" : "alert");
  return (
    <div className={cx("flex gap-3 rounded-[10px] border px-3.5 py-3 text-sm", t)} role={tone === "danger" ? "alert" : undefined}>
      <Icon name={i} size={18} className="mt-0.5" />
      <div className="min-w-0">{title && <p className="font-semibold">{title}</p>}<div className="text-ink-900">{children}</div></div>
    </div>
  );
}
