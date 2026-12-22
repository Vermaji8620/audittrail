import { Badge } from "@/components/ui";
import type { AccountStatus, ExceptionStatus, FindingStatus, PackageStatus, ScanStatus } from "@/types";
import type { ControlStatus, EvidenceState } from "@/lib/engine";

export const FINDING_STATUS: Record<FindingStatus, string> = { open: "Open", in_progress: "In progress", remediation_applied: "Remediation applied", resolved: "Resolved", risk_accepted: "Risk accepted" };
export function FindingStatusBadge({ status }: { status: FindingStatus }) {
  const tone = { open: "danger", in_progress: "warning", remediation_applied: "info", resolved: "success", risk_accepted: "neutral" } as const;
  const icon = { open: "alert", in_progress: "clock", remediation_applied: "remediation", resolved: "check-circle", risk_accepted: "exception" } as const;
  return <Badge tone={tone[status]} icon={icon[status]}>{FINDING_STATUS[status]}</Badge>;
}
export const ACCOUNT_STATUS: Record<AccountStatus, string> = { connected: "Connected", degraded: "Degraded", disconnected: "Disconnected", pending: "Pending verification" };
export function AccountStatusBadge({ status }: { status: AccountStatus }) {
  const tone = { connected: "success", degraded: "warning", disconnected: "danger", pending: "info" } as const;
  const icon = { connected: "check-circle", degraded: "alert", disconnected: "ban", pending: "clock" } as const;
  return <Badge tone={tone[status]} icon={icon[status]}>{ACCOUNT_STATUS[status]}</Badge>;
}
export const SCAN_STATUS: Record<ScanStatus, string> = { queued: "Queued", running: "Running", completed: "Completed", partial: "Partial", failed: "Failed" };
export function ScanStatusBadge({ status }: { status: ScanStatus }) {
  const tone = { queued: "neutral", running: "info", completed: "success", partial: "warning", failed: "danger" } as const;
  const icon = { queued: "clock", running: "scan", completed: "check-circle", partial: "alert", failed: "ban" } as const;
  return <Badge tone={tone[status]} icon={icon[status]}>{SCAN_STATUS[status]}</Badge>;
}
export const CONTROL_STATUS: Record<ControlStatus, string> = { passing: "Passing", partial: "Partial", failing: "Failing", not_assessed: "Not assessed", manual: "Manual evidence" };
export function ControlStatusBadge({ status }: { status: ControlStatus }) {
  const tone = { passing: "success", partial: "warning", failing: "danger", not_assessed: "neutral", manual: "brand" } as const;
  const icon = { passing: "check-circle", partial: "alert", failing: "ban", not_assessed: "clock", manual: "file" } as const;
  return <Badge tone={tone[status]} icon={icon[status]}>{CONTROL_STATUS[status]}</Badge>;
}
export const EVIDENCE_STATE: Record<EvidenceState, string> = { current: "Current", stale: "Stale", missing: "Missing" };
export function EvidenceStateBadge({ state }: { state: EvidenceState }) {
  const tone = { current: "success", stale: "warning", missing: "danger" } as const;
  const icon = { current: "check-circle", stale: "clock", missing: "alert" } as const;
  return <Badge tone={tone[state]} icon={icon[state]}>{EVIDENCE_STATE[state]}</Badge>;
}
export const EXCEPTION_STATUS: Record<ExceptionStatus, string> = { requested: "Awaiting decision", approved: "Approved", rejected: "Rejected", expired: "Expired" };
export function ExceptionStatusBadge({ status }: { status: ExceptionStatus }) {
  const tone = { requested: "info", approved: "success", rejected: "danger", expired: "neutral" } as const;
  const icon = { requested: "clock", approved: "check-circle", rejected: "ban", expired: "calendar" } as const;
  return <Badge tone={tone[status]} icon={icon[status]}>{EXCEPTION_STATUS[status]}</Badge>;
}
export const PACKAGE_STATUS: Record<PackageStatus, string> = { draft: "Draft", in_review: "In review", ready: "Ready for auditor", shared: "Shared with auditor", closed: "Closed" };
export function PackageStatusBadge({ status }: { status: PackageStatus }) {
  const tone = { draft: "neutral", in_review: "info", ready: "brand", shared: "success", closed: "neutral" } as const;
  const icon = { draft: "edit", in_review: "eye", ready: "check-circle", shared: "users", closed: "lock" } as const;
  return <Badge tone={tone[status]} icon={icon[status]}>{PACKAGE_STATUS[status]}</Badge>;
}
