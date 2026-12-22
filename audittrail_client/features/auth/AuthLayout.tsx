"use client";
import { motion } from "motion/react";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { HeroScene } from "@/components/brand/HeroScene";
import { Logo } from "@/components/brand/Logo";
import { Icon } from "@/components/icons/Icon";
import { Segmented } from "@/components/ui";
import { useApp } from "@/context/AppContext";
import { getDb } from "@/services/db";
import { fmtRelative } from "@/utils/format";

function useHighlights() {
  const [h, setH] = useState<{ checks: number; frameworks: number; providers: number; lastScan?: string; resources: number } | null>(null);
  useEffect(() => {
    const db = getDb();
    const last = db.scans.find((s) => s.status === "completed" || s.status === "partial");
    setH({ checks: db.checks.length, frameworks: db.frameworks.length, providers: 3, lastScan: last?.finishedAt, resources: db.resources.length });
  }, []);
  return h;
}

export function AuthLayout({ children, wide }: { children: ReactNode; wide?: boolean }) {
  const { theme, setTheme } = useApp();
  const h = useHighlights();
  return (
    <div className="grid min-h-screen bg-canvas lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <div className="flex min-w-0 flex-col px-5 py-6 sm:px-10">
        <div className="flex items-center justify-between gap-3">
          <Link href="/sign-in" className="no-underline" aria-label="AuditTrail sign in"><Logo size={34} text="text-[20px]" animated /></Link>
          <Segmented label="Theme" value={theme} onChange={setTheme} options={[{ id: "light", label: "Light", icon: "sun" }, { id: "dark", label: "Dark", icon: "moon" }, { id: "system", label: "Auto", icon: "monitor" }]} />
        </div>
        <main id="main" className={`mx-auto flex w-full flex-1 flex-col justify-center py-10 ${wide ? "max-w-xl" : "max-w-[420px]"}`}>{children}</main>
        <p className="text-[12px] text-ink-500">Continuous compliance monitoring for AWS, Azure and GCP.</p>
      </div>
      <div className="relative hidden flex-col overflow-hidden border-l border-line bg-brand-50 lg:flex" aria-hidden="true">
        <div className="relative z-[1] max-w-md p-10">
          <p className="text-[13px] font-semibold uppercase tracking-wider text-accent-text">AuditTrail</p>
          <p className="mt-2 text-[26px] font-semibold leading-snug tracking-tight text-ink-900">Every check recorded. Every fix verified. Evidence ready when the auditor asks.</p>
        </div>
        {h && (
          <div className="relative z-[1] mx-10 h-[230px]">
            <FloatCard className="left-0 top-0" delay={0.2} icon="check" title={`${h.checks} checks`} body="Across AWS, Azure and GCP" />
            <FloatCard className="right-0 top-[70px]" delay={0.35} icon="framework" title={`${h.frameworks} frameworks mapped`} body="SOC 2, ISO 27001 and CIS benchmarks" />
            <FloatCard className="bottom-0 left-10" delay={0.5} icon="scan" title={h.lastScan ? `Last scan ${fmtRelative(h.lastScan)}` : "Scanning continuously"} body={`${h.resources.toLocaleString()} resources under watch`} />
          </div>
        )}
        <div className="mt-auto aspect-[1280/440] w-full"><HeroScene crop="full" /></div>
      </div>
    </div>
  );
}

function FloatCard({ className, delay, icon, title, body }: { className: string; delay: number; icon: "check" | "framework" | "scan"; title: string; body: string }) {
  return (
    <motion.div className={`absolute flex w-[260px] items-center gap-3 rounded-xl border border-line bg-surface/95 p-3.5 shadow-popover backdrop-blur ${className}`}
      initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay, duration: 0.45, ease: [0.22, 1, 0.36, 1] }}>
      <span className="grid h-10 w-10 place-items-center rounded-[10px] bg-brand-50 text-accent-text"><Icon name={icon} size={22} /></span>
      <span className="min-w-0"><span className="block text-sm font-semibold text-ink-900">{title}</span><span className="block text-[12px] text-ink-500">{body}</span></span>
    </motion.div>
  );
}

export function AuthHeading({ title, body }: { title: string; body?: ReactNode }) {
  return (
    <div className="mb-6">
      <h1 className="text-[24px] font-semibold tracking-tight text-ink-900">{title}</h1>
      {body && <p className="mt-1.5 text-sm text-ink-700">{body}</p>}
    </div>
  );
}

export function PasswordRules({ rules }: { rules: { id: string; label: string; ok: boolean }[] }) {
  return (
    <ul className="mt-1 grid grid-cols-1 gap-1 sm:grid-cols-2" aria-label="Password rules">
      {rules.map((r) => (
        <li key={r.id} className={`flex items-center gap-1.5 text-[12px] ${r.ok ? "text-success-700" : "text-ink-500"}`}>
          <Icon name={r.ok ? "check-circle" : "clock"} size={14} />{r.label}<span className="sr-only">{r.ok ? " (met)" : " (not met)"}</span>
        </li>
      ))}
    </ul>
  );
}
