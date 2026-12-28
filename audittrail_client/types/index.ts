// Domain types for AuditTrail. These mirror the REST resources the backend will serve.

export type Provider = "aws" | "azure" | "gcp";
export type Severity = "critical" | "high" | "medium" | "low";
export type Role = "owner" | "compliance_manager" | "security_engineer" | "cloud_engineer" | "auditor" | "viewer";
export type ThemePref = "light" | "dark" | "system";

export type FrameworkKey = "SOC2" | "ISO27001" | "CIS-AWS" | "CIS-AZ" | "CIS-GCP";

export interface Tenant {
  id: string; // ORG-1042
  name: string;
  slug: string;
  industry: string;
  staff: number;
  frameworks: FrameworkKey[];
  createdAt: string;
  initials: string;
}

export interface Membership {
  tenantId: string;
  role: Role;
}

export interface User {
  id: string; // USR-0001
  name: string;
  email: string;
  password: string; // local credential store only; the backend owns real auth
  title: string;
  memberships: Membership[];
  status: "active" | "invited" | "deactivated";
  emailVerified: boolean;
  createdAt: string;
  lastActiveAt?: string;
  auditorFirm?: string;
  preferences: { theme: ThemePref; reduceMotion: boolean };
}

export type AccountStatus = "connected" | "degraded" | "disconnected" | "pending";
export type Environment = "production" | "staging" | "development";

export interface CloudAccount {
  id: string; // ACC-0007
  tenantId: string;
  provider: Provider;
  name: string;
  nativeId: string; // 12-digit AWS account, Azure subscription GUID, GCP project ID
  environment: Environment;
  regions: string[];
  connection: { method: string; reference: string; externalId?: string };
  status: AccountStatus;
  ownerId: string;
  scanCadenceHours: number;
  connectedAt: string;
  lastScanAt?: string;
  statusNote?: string;
}

export interface Resource {
  id: string; // provider-native identifier
  tenantId: string;
  accountId: string;
  type: string; // e.g. "S3 bucket"
  name: string;
  region: string;
  tags: Record<string, string>;
  firstSeen: string;
}

export type CheckCategory = "identity" | "logging" | "encryption" | "network" | "storage" | "monitoring" | "backup" | "compute" | "database" | "keys";

export interface Check {
  id: string; // AT-AWS-S3-004
  provider: Provider;
  service: string;
  title: string;
  rationale: string;
  severity: Severity;
  resourceType: string;
  category: CheckCategory;
  source: string; // "AWS Config rule", "Security Hub control", "Azure Policy definition", "SCC finding category"
  sourceRef: string;
  remediation: boolean;
  cisRef: string;
  cisLevel: 1 | 2;
}

export interface Framework {
  key: FrameworkKey;
  name: string;
  shortName: string;
  version: string;
  description: string;
  provider?: Provider;
}

export interface Control {
  id: string; // unique: framework key + ref
  framework: FrameworkKey;
  ref: string; // CC6.1, A.8.24, 2.1.1
  title: string;
  domain: string;
  automated: boolean;
  level?: 1 | 2;
  checkIds: string[];
}

export type ScanStatus = "queued" | "running" | "completed" | "partial" | "failed";
export interface ScanRun {
  id: string; // SCN-24816
  tenantId: string;
  accountId: string;
  trigger: "scheduled" | "on_demand";
  status: ScanStatus;
  startedAt: string;
  finishedAt?: string;
  durationSec?: number;
  pagesFetched: number;
  throttled: number;
  resourcesEvaluated: number;
  checksRun: number;
  opened: number;
  resolved: number;
  log: { t: string; level: "info" | "warn" | "error"; msg: string }[];
  requestedBy?: string;
  progress?: number;
  errorMessage?: string;
  retryOf?: string;
}

export type FindingStatus = "open" | "in_progress" | "remediation_applied" | "resolved" | "risk_accepted";
export interface FindingEvent {
  at: string;
  by: string; // user id or "system"
  type: "due_date" | "opened" | "status" | "assigned" | "comment" | "remediation" | "exception" | "resolved" | "reopened";
  text: string;
}
export interface Finding {
  id: string; // FND-30219
  tenantId: string;
  checkId: string;
  resourceId: string;
  accountId: string;
  severity: Severity;
  status: FindingStatus;
  firstSeen: string;
  lastSeen: string;
  resolvedAt?: string;
  resolvedScanId?: string;
  assigneeId?: string;
  dueOverride?: string;
  exceptionId?: string;
  remediationId?: string;
  history: FindingEvent[];
}

export type RemediationFormat = "terraform" | "aws_cli" | "az_cli" | "gcloud";
export interface Remediation {
  id: string; // REM-1180
  tenantId: string;
  checkId: string;
  findingIds: string[];
  format: RemediationFormat;
  script: string;
  status: "generated" | "applied" | "verified";
  generatedBy: string;
  generatedAt: string;
  appliedBy?: string;
  appliedAt?: string;
  verifiedAt?: string;
}

export type ExceptionStatus = "requested" | "approved" | "rejected" | "expired";
export interface RiskException {
  id: string; // EXC-0091
  tenantId: string;
  checkId: string;
  findingIds: string[];
  scope: "resources" | "account";
  accountId?: string;
  justification: string;
  compensatingControl: string;
  requesterId: string;
  approverId?: string;
  decisionNote?: string;
  status: ExceptionStatus;
  requestedAt: string;
  decidedAt?: string;
  expiresAt: string;
}

export type EvidenceKind = "config_snapshot" | "scan_export" | "manual";
export interface EvidenceVersion {
  version: number;
  at: string;
  status: "draft" | "submitted" | "approved" | "rejected";
  submittedBy?: string;
  submittedByName?: string;
  submittedAt?: string;
  reviewedByName?: string;
  reviewedAt?: string;
  decisionNote?: string;
  fileName?: string;
  sha256: string;
  hasFile: boolean;
}
export interface EvidenceItem {
  versions?: EvidenceVersion[];
  findingId?: string;
  scanId?: string;
  id: string; // EVD-55120
  tenantId: string;
  controlIds: string[];
  title: string;
  kind: EvidenceKind;
  description: string;
  collectedAt: string;
  periodStart: string;
  periodEnd: string;
  sha256: string;
  collectorId: string; // user id or "system"
  fileName?: string;
  fileSize?: number;
}

export type PackageStatus = "draft" | "in_review" | "ready" | "shared" | "closed";
export interface EvidencePackage {
  id: string; // AUD-0014
  tenantId: string;
  framework: FrameworkKey;
  auditType: string;
  name: string;
  periodStart: string;
  periodEnd: string;
  auditorFirm: string;
  auditorContact: string;
  auditorUserIds: string[];
  status: PackageStatus;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  gapNotes: Record<string, string>; // controlId -> acknowledgement note
  excludedControlIds: string[];
}

export interface AuditLogEntry {
  id: string; // LOG-
  tenantId: string;
  at: string;
  actorId: string;
  action: string; // e.g. "finding.assigned"
  entity: string; // e.g. "FND-30219"
  summary: string;
}

export interface Notification {
  id: string; // NTF-
  tenantId: string;
  userId: string;
  at: string;
  title: string;
  body: string;
  href?: string;
  read: boolean;
  kind: "finding" | "scan" | "exception" | "evidence" | "audit" | "system";
}

export interface SlaPolicy { critical: number; high: number; medium: number; low: number }
export interface TenantSettings {
  tenantId: string;
  sla: SlaPolicy;
  automatedFreshnessDays: number;
  manualFreshnessDays: number;
  minutesPerEvidenceItem: number;
  defaultScanCadenceHours: number;
  sessionTimeoutMinutes: number;
  notifyOn: { critical: boolean; exceptions: boolean; scans: boolean; evidence: boolean };
}

export interface GeneratedReport {
  id: string; // RPT-
  tenantId: string;
  reportKey: string;
  title: string;
  period: string;
  format: "pdf" | "csv";
  generatedBy: string;
  generatedAt: string;
  final: boolean;
  fileName: string;
  filters?: { framework?: FrameworkKey; packageId?: string };
  sourceSnapshotId?: string;
  framework?: FrameworkKey;
  packageId?: string;
}

export interface Session {
  userId: string;
  tenantId: string;
  issuedAt: string;
  lastActivityAt: string;
  role?: Role;
  viewAsRole?: Role;
}

export interface PendingVerification { email: string; code: string; expiresAt: string }
export interface ResetToken { email: string; token: string; expiresAt: string; used: boolean }

export interface Database {
  version: number;
  seededAt: string;
  counters: Record<string, number>;
  tenants: Tenant[];
  users: User[];
  accounts: CloudAccount[];
  resources: Resource[];
  checks: Check[];
  frameworks: Framework[];
  controls: Control[];
  scans: ScanRun[];
  findings: Finding[];
  remediations: Remediation[];
  exceptions: RiskException[];
  evidence: EvidenceItem[];
  packages: EvidencePackage[];
  auditLog: AuditLogEntry[];
  notifications: Notification[];
  settings: TenantSettings[];
  reports: GeneratedReport[];
  disabledChecks: Record<string, string[]>; // tenantId -> check ids disabled
  verifications: PendingVerification[];
  resetTokens: ResetToken[];
}

// REST response envelope
export interface ApiList<T> { data: T[]; meta: { total: number; page: number; pageSize: number } }
export interface ApiItem<T> { data: T }
export interface ApiError { status: number; code: string; message: string; fields?: Record<string, string> }
