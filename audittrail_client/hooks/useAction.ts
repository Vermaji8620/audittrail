"use client";
import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui/overlays";
import { isApiError } from "@/services/http";

/** Runs a mutation with pending state, a toast on success or failure, and session-expiry handling. */
export function useAction() {
  const { push } = useToast();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const run = useCallback(async <T,>(fn: () => Promise<T>, opts: { success?: string | ((r: T) => string); successBody?: string; error?: string; onFieldErrors?: (f: Record<string, string>) => void } = {}): Promise<T | undefined> => {
    setPending(true);
    try {
      const r = await fn();
      if (opts.success) push({ tone: "success", title: typeof opts.success === "function" ? opts.success(r) : opts.success, body: opts.successBody });
      return r;
    } catch (e) {
      if (isApiError(e) && e.status === 401) {
        router.push(e.code === "session_expired" ? "/session-expired" : "/sign-in");
        return undefined;
      }
      if (isApiError(e) && e.fields && opts.onFieldErrors) opts.onFieldErrors(e.fields);
      push({ tone: "error", title: opts.error ?? "That didn't work", body: isApiError(e) ? e.message : "Something went wrong. Try again." });
      return undefined;
    } finally {
      setPending(false);
    }
  }, [push, router]);
  return { run, pending };
}
