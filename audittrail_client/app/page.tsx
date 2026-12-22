"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useApp } from "@/context/AppContext";
import { homeFor } from "@/lib/permissions";
import { LogoMark } from "@/components/brand/Logo";

export default function Home() {
  const { ready, session, role, expired, tenant } = useApp();
  const router = useRouter();
  useEffect(() => {
    if (!ready) return;
    if (!session) router.replace("/sign-in");
    else if (expired) router.replace("/session-expired");
    else if (!tenant) router.replace("/onboarding");
    else router.replace(homeFor(role ?? "viewer"));
  }, [ready, session, role, expired, tenant, router]);
  return <div className="grid min-h-screen place-items-center" role="status" aria-label="Loading"><LogoMark size={40} /></div>;
}
