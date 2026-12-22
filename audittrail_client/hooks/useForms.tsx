"use client";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ConfirmDialog } from "@/components/ui/overlays";

/** Warns before leaving a form with unsaved changes: browser unload and in-app link navigation. */
export function useUnsavedGuard(dirty: boolean) {
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);
  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement).closest("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || e.metaKey || e.ctrlKey || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || url.pathname === location.pathname) return;
      e.preventDefault(); e.stopPropagation();
      setPending(url.pathname + url.search);
    };
    window.addEventListener("beforeunload", onUnload);
    document.addEventListener("click", onClick, true);
    return () => { window.removeEventListener("beforeunload", onUnload); document.removeEventListener("click", onClick, true); };
  }, [dirty]);
  const dialog = (
    <ConfirmDialog open={pending !== null} onClose={() => setPending(null)} title="Leave without saving?" tone="danger" confirmLabel="Leave page"
      body="You have changes that haven't been saved. Save a draft first if you want to come back to them."
      onConfirm={() => { const to = pending!; setPending(null); window.setTimeout(() => router.push(to), 0); }} />
  );
  return { dialog };
}

/** Save-as-draft for long forms, kept per user in this browser. */
export function useDraft<T>(key: string) {
  const storageKey = `audittrail.draft.${key}`;
  const [draft, setDraft] = useState<{ value: T; savedAt: string } | null>(null);
  useEffect(() => { try { const raw = localStorage.getItem(storageKey); setDraft(raw ? JSON.parse(raw) : null); } catch { setDraft(null); } }, [storageKey]);
  const save = useCallback((value: T) => { const d = { value, savedAt: new Date().toISOString() }; localStorage.setItem(storageKey, JSON.stringify(d)); setDraft(d); }, [storageKey]);
  const clear = useCallback(() => { localStorage.removeItem(storageKey); setDraft(null); }, [storageKey]);
  return { draft, save, clear };
}
