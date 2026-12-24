"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button, Field, ProviderChip, Select } from "@/components/ui";
import { Modal, useToast } from "@/components/ui/overlays";
import { useApp } from "@/context/AppContext";
import { useQuery } from "@/hooks/useApi";
import { accountsApi, scansApi } from "@/services/api";
import { isApiError } from "@/services/http";
import { canOn } from "@/lib/permissions";

export function RunScanModal({ open, onClose, accountId }: { open: boolean; onClose: () => void; accountId?: string }) {
  const { data } = useQuery(["accounts"], () => accountsApi.list(), { enabled: open });
  const { role, user } = useApp();
  const accounts = (data?.data ?? []).filter((a) => a.status !== "disconnected" && canOn(role, "scans.run", a.ownerId === user?.id || role === "cloud_engineer"));
  const [sel, setSel] = useState(accountId ?? "");
  const [busy, setBusy] = useState(false);
  const { push } = useToast();
  const router = useRouter();
  useEffect(() => { if (open) setSel(accountId ?? accounts[0]?.id ?? ""); }, [open, accountId, accounts.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const chosen = accounts.find((a) => a.id === sel);
  const start = async () => {
    if (!sel) return;
    setBusy(true);
    try {
      const r = await scansApi.start(sel);
      push({ tone: r.data.status === "failed" ? "error" : "success", title: r.data.status === "failed" ? `Scan ${r.data.id} failed` : `Scan ${r.data.id} completed`, body: r.data.errorMessage ?? `${chosen?.name} · ${r.data.checksRun} checks evaluated.`, action: { label: "View scan", onClick: () => router.push(`/scans/${r.data.id}`) } });
      onClose();
    } catch (e) {
      push({ tone: "error", title: "Scan didn't start", body: isApiError(e) ? e.message : undefined });
    } finally { setBusy(false); }
  };
  return (
    <Modal open={open} onClose={onClose} title="Run a scan" description="Evaluates every enabled check against the account's current configuration."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon="scan" onClick={start} loading={busy} disabled={!sel}>Start scan</Button></>}>
      {accounts.length === 0 ? <p className="text-sm text-ink-700">No connected accounts you can scan.</p> : (
        <div className="flex flex-col gap-3">
          <Field label="Account" htmlFor="scan-acc">
            <Select id="scan-acc" value={sel} onChange={(e) => setSel(e.target.value)} data-autofocus>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.provider.toUpperCase()})</option>)}
            </Select>
          </Field>
          {chosen && <p className="flex items-center gap-2 text-[13px] text-ink-700"><ProviderChip provider={chosen.provider} />{chosen.resourceCount} resources · {chosen.regions.join(", ")}</p>}
        </div>
      )}
    </Modal>
  );
}
