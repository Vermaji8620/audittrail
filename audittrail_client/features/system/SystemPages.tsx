"use client";
import Link from "next/link";
import { HeroScene } from "@/components/brand/HeroScene";
import { Logo } from "@/components/brand/Logo";
import { ButtonLink } from "@/components/ui";
import { useApp } from "@/context/AppContext";
import { homeFor } from "@/lib/permissions";
import type { ReactNode } from "react";
import type { HeroCrop } from "@/components/brand/HeroScene";

export function SystemFrame({ code, title, body, actions, crop = "audits", inShell }: { code: string; title: string; body: ReactNode; actions: ReactNode; crop?: HeroCrop; inShell?: boolean }) {
  const content = (
    <div className="mx-auto flex w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-card md:flex-row">
      <div className="flex flex-1 flex-col justify-center gap-3 p-8">
        <span className="font-mono text-[13px] font-semibold text-accent-text">{code}</span>
        <h1 className="text-[24px] font-semibold tracking-tight">{title}</h1>
        <div className="text-sm text-ink-700">{body}</div>
        <div className="mt-2 flex flex-wrap gap-2">{actions}</div>
      </div>
      <div className="h-48 border-t border-line bg-brand-50 md:h-auto md:w-[300px] md:border-l md:border-t-0"><HeroScene crop={crop} /></div>
    </div>
  );
  if (inShell) return <div className="py-10">{content}</div>;
  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <header className="px-6 py-5"><Link href="/" className="no-underline"><Logo /></Link></header>
      <main id="main" className="flex flex-1 items-center px-4 pb-16">{content}</main>
    </div>
  );
}

export function AccessDenied({ inShell }: { inShell?: boolean }) {
  const { role } = useApp();
  return (
    <SystemFrame inShell={inShell} code="403 · Access denied" title="You don't have access to this page"
      body={<p>Your role doesn't include this part of AuditTrail. If you need it, ask a workspace owner to change your role.</p>}
      actions={<ButtonLink href={role ? homeFor(role) : "/sign-in"} variant="primary" icon="arrow-right">Go to your home page</ButtonLink>} crop="audits" />
  );
}
