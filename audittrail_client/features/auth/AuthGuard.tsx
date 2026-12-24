"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { useApp } from "@/context/AppContext";
import { canOpen } from "@/lib/permissions";
import { LogoMark } from "@/components/brand/Logo";
import { AccessDenied } from "@/features/system/SystemPages";

export function AuthGuard({ children }: { children: ReactNode }) {
  const { ready, session, user, tenant, role, expired } = useApp();
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const state = !ready ? "loading" : !session || !user ? "anon" : expired ? "expired" : !tenant ? "onboarding" : "ok";

  useEffect(() => {
    if (state === "anon") {
      const qs = search.toString();
      const target = pathname + (qs ? `?${qs}` : "");
      router.replace(`/sign-in?returnTo=${encodeURIComponent(target)}`);
    }
    if (state === "expired") {
      const qs = search.toString();
      router.replace(`/session-expired?returnTo=${encodeURIComponent(pathname + (qs ? `?${qs}` : ""))}`);
    }
    if (state === "onboarding") router.replace("/onboarding");
  }, [state, pathname, router, search]);

  if (state !== "ok") {
    return (
      <div className="grid min-h-screen place-items-center bg-canvas" role="status" aria-label="Loading">
        <div className="flex flex-col items-center gap-3 text-ink-500"><LogoMark size={40} /><span className="text-sm">Loading your workspace…</span></div>
      </div>
    );
  }
  if (!canOpen(role, pathname) || (pathname === "/audits/new" && role !== "owner" && role !== "compliance_manager")) return <AccessDenied inShell />;
  return <div className="contents" key={JSON.stringify([tenant?.id, user?.id, role])}>{children}</div>;
}
