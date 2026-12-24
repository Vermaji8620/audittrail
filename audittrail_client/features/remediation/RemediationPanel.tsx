"use client";
import { useEffect, useState } from "react";
import { Button, Callout, Card, CardHeader, Mono, Segmented } from "@/components/ui";
import { ConfirmDialog, useToast } from "@/components/ui/overlays";
import { useApp } from "@/context/AppContext";
import { useAction } from "@/hooks/useAction";
import { canOn } from "@/lib/permissions";
import { FORMAT_EXT, FORMAT_LABEL, formatsFor } from "@/lib/remediation";
import { remediationApi, scansApi } from "@/services/api";
import { copyText, downloadText } from "@/utils/export";
import { fmtRelative } from "@/utils/format";
import type { Provider, Remediation, RemediationFormat } from "@/types";

/** Generate → copy or download → mark applied → the next scan verifies. AuditTrail never runs the script. */
export function RemediationPanel({ checkId, findingIds, existing, owns, provider, title = "Remediation", onApplied }: { checkId: string; findingIds: string[]; existing?: Remediation; owns: boolean; provider: Provider; title?: string; onApplied?: () => void }) {
  const { role } = useApp();
  const formats = formatsFor(provider);
  const [format, setFormat] = useState<RemediationFormat>(existing?.format ?? formats[0]);
  const [preview, setPreview] = useState("");
  const [hash, setHash] = useState("");
  const [rem, setRem] = useState<Remediation | undefined>(existing);
  const [confirm, setConfirm] = useState(false);
  const { run, pending } = useAction();
  const { push } = useToast();
  const canGen = canOn(role, "remediation.generate", owns);
  const canApply = canOn(role, "remediation.apply", owns);
  const idsKey = findingIds.join(",");
  useEffect(() => { setRem(existing); }, [existing]);
  useEffect(() => {
    setHash(""); setPreview("");
    if (!findingIds.length || !canGen || existing?.status === "applied") return;
    let live = true;
    remediationApi.preview(checkId, findingIds, format).then((r) => { if (live) { setPreview(r.data.script); setHash(r.data.previewHash); } }).catch(() => { if (live) setPreview("Preview unavailable. Refresh to try again."); });
    return () => { live = false; };
  }, [checkId, idsKey, format]); // eslint-disable-line react-hooks/exhaustive-deps

  const fileName = `audittrail-${checkId.toLowerCase()}-${findingIds.length}-resources.${FORMAT_EXT[format]}`;
  const generate = async () => {
    const r = await run(() => remediationApi.create(checkId, findingIds, format, hash), { success: (x) => `Remediation ${x.data.id} generated`, successBody: "Apply the simulated change to the selected resources." });
    if (r) { setRem(r.data); setPreview(r.data.script); }
  };
  const applied = async () => {
    if (!rem) return;
    const r = await run(() => remediationApi.markApplied(rem.id), { success: "Marked as applied", successBody: "Rescan the account to verify the fix." });
    setConfirm(false);
    if (r) { setRem({ ...rem, status: "applied" }); onApplied?.(); return r.data.accounts; }
  };
  const rescan = async (accounts: string[]) => {
    for (const a of accounts) {
      try { const s = await scansApi.start(a); push({ tone: "info", title: `Verification scan ${s.data.id} started` }); }
      catch { push({ tone: "error", title: "Verification scan failed to start", body: "Open the account to retry." }); }
    }
  };
  const script = rem && rem.format === format ? rem.script : preview;

  return (
    <Card>
      <CardHeader title={title} icon="remediation" subtitle={rem ? <>Remediation <Mono>{rem.id}</Mono> · {rem.status === "generated" ? "generated" : rem.status === "applied" ? "applied, waiting for the next scan" : "verified by a scan"} {fmtRelative(rem.appliedAt ?? rem.generatedAt)}</> : `${findingIds.length} resource${findingIds.length === 1 ? "" : "s"} · review before running`}
        actions={<Segmented label="Script format" value={format} onChange={setFormat} options={formats.map((f) => ({ id: f, label: FORMAT_LABEL[f] }))} />} />
      <div className="flex flex-col gap-3 px-5 pb-5">
        <pre className="max-h-[340px] overflow-auto rounded-[10px] border border-line bg-canvas p-4 font-mono text-[12px] leading-relaxed text-ink-900" aria-label="Remediation script" data-testid="remediation-script">{script || "Preparing script…"}</pre>
        {rem?.status === "verified" && <Callout tone="success" title="Fix verified">A scan confirmed the change and resolved the finding.</Callout>}
        <div className="flex flex-wrap gap-2">
          {canGen && rem?.status !== "applied" && (!rem || rem.format !== format) && <Button variant="primary" icon="remediation" onClick={generate} loading={pending} disabled={!findingIds.length || !hash}>Generate fix</Button>}
          <Button icon="copy" disabled={!script} onClick={async () => { await copyText(script); push({ tone: "success", title: "Script copied" }); }}>Copy</Button>
          <Button icon="download" disabled={!script} onClick={() => downloadText(fileName, script)}>Download .{FORMAT_EXT[format]}</Button>
          {canApply && rem && rem.format === format && rem.status === "generated" && <Button icon="check-sm" onClick={() => setConfirm(true)}>Mark as applied</Button>}
        </div>
        {!canGen && <p className="text-[13px] text-ink-500">Your role cannot generate remediation scripts.</p>}
      </div>
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} title="Mark remediation as applied?" confirmLabel="Mark applied and rescan" loading={pending}
        body={<>Apply the simulated change <Mono>{rem?.id}</Mono> for {findingIds.length} resource{findingIds.length === 1 ? "" : "s"}. The findings move to Remediation applied, and AuditTrail starts a verification scan. They resolve only if the scan passes.</>}
        onConfirm={async () => { const accs = await applied(); if (accs) await rescan(accs); }} />
    </Card>
  );
}
