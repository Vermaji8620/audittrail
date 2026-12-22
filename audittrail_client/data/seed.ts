import type {
  AuditLogEntry, CloudAccount, Database, EvidenceItem, EvidencePackage, Finding, FindingStatus, Notification,
  Provider, Resource, RiskException, Role, ScanRun, Severity, Tenant, TenantSettings, User,
} from "../types";
import { CHECKS, CONTROLS, FRAMEWORKS } from "./catalog";

export const DB_VERSION = 4;
const DAY = 86400000;

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
type R = () => number;
const pick = <T,>(r: R, a: T[]) => a[Math.floor(r() * a.length)];
const int = (r: R, lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
export const hex = (r: R, n: number) => Array.from({ length: n }, () => "0123456789abcdef"[Math.floor(r() * 16)]).join("");
const iso = (t: number) => new Date(t).toISOString();
export function pseudoSha256(r: R) { return hex(r, 64); }

export const DEFAULT_PASSWORD = "Trail-2026!";

export const DEFAULT_SETTINGS = (tenantId: string): TenantSettings => ({
  tenantId,
  sla: { critical: 7, high: 30, medium: 90, low: 180 },
  automatedFreshnessDays: 30,
  manualFreshnessDays: 365,
  minutesPerEvidenceItem: 20,
  defaultScanCadenceHours: 24,
  sessionTimeoutMinutes: 60,
  notifyOn: { critical: true, exceptions: true, scans: false, evidence: true },
});

interface AccountSpec { provider: Provider; name: string; env: CloudAccount["environment"]; regions: string[]; connectedDaysAgo: number; status?: CloudAccount["status"]; note?: string; weight?: number }

const T1: Tenant = { id: "ORG-1042", name: "Lumenpath Payments", slug: "lumenpath", industry: "Payments SaaS", staff: 180, frameworks: ["SOC2", "CIS-AWS"], createdAt: "", initials: "LP" };
const T2: Tenant = { id: "ORG-2117", name: "Corvane Freight Systems", slug: "corvane", industry: "Logistics software", staff: 450, frameworks: ["ISO27001", "CIS-AZ", "CIS-GCP"], createdAt: "", initials: "CF" };

const A_ACCOUNTS: AccountSpec[] = [
  { provider: "aws", name: "lp-org-management", env: "production", regions: ["us-east-1"], connectedDaysAgo: 420 },
  { provider: "aws", name: "lp-security-tooling", env: "production", regions: ["us-east-1", "us-west-2"], connectedDaysAgo: 420 },
  { provider: "aws", name: "lp-log-archive", env: "production", regions: ["us-east-1"], connectedDaysAgo: 420 },
  { provider: "aws", name: "lp-payments-prod", env: "production", regions: ["us-east-1", "us-west-2"], connectedDaysAgo: 410, weight: 1.4 },
  { provider: "aws", name: "lp-payments-staging", env: "staging", regions: ["us-east-1"], connectedDaysAgo: 410 },
  { provider: "aws", name: "lp-ledger-prod", env: "production", regions: ["us-east-1"], connectedDaysAgo: 400, weight: 1.2 },
  { provider: "aws", name: "lp-api-prod", env: "production", regions: ["us-east-1", "eu-west-1"], connectedDaysAgo: 400, weight: 1.2 },
  { provider: "aws", name: "lp-data-platform", env: "production", regions: ["us-east-1"], connectedDaysAgo: 390 },
  { provider: "aws", name: "lp-sandbox", env: "development", regions: ["us-east-1", "eu-west-1"], connectedDaysAgo: 300, status: "degraded", note: "AssumeRole was denied in eu-west-1. Check the AuditTrailScanner role's trust policy in that region." },
  { provider: "aws", name: "lp-shared-services", env: "production", regions: ["us-east-1"], connectedDaysAgo: 380 },
  { provider: "aws", name: "lp-dr-prod", env: "production", regions: ["us-west-2"], connectedDaysAgo: 360 },
  { provider: "gcp", name: "lumenpath-analytics-prod", env: "production", regions: ["us-central1"], connectedDaysAgo: 330 },
];
const B_ACCOUNTS: AccountSpec[] = [
  { provider: "azure", name: "cvf-prod-weu", env: "production", regions: ["westeurope"], connectedDaysAgo: 175, weight: 1.4 },
  { provider: "azure", name: "cvf-prod-neu", env: "production", regions: ["northeurope"], connectedDaysAgo: 175, weight: 1.2 },
  { provider: "azure", name: "cvf-tms-staging", env: "staging", regions: ["westeurope"], connectedDaysAgo: 170 },
  { provider: "azure", name: "cvf-identity", env: "production", regions: ["westeurope"], connectedDaysAgo: 175 },
  { provider: "azure", name: "cvf-data-hub", env: "production", regions: ["westeurope", "northeurope"], connectedDaysAgo: 160 },
  { provider: "azure", name: "cvf-legacy-edi", env: "production", regions: ["westeurope"], connectedDaysAgo: 150, status: "disconnected", note: "The service principal's client secret expired. Add a new secret and update the connection." },
  { provider: "gcp", name: "corvane-routing-prod", env: "production", regions: ["europe-west1"], connectedDaysAgo: 420, weight: 1.3 },
  { provider: "gcp", name: "corvane-telematics", env: "production", regions: ["europe-west1", "europe-west4"], connectedDaysAgo: 420 },
  { provider: "gcp", name: "corvane-ml-staging", env: "staging", regions: ["europe-west4"], connectedDaysAgo: 400 },
  { provider: "gcp", name: "corvane-shared-net", env: "production", regions: ["europe-west1"], connectedDaysAgo: 410 },
  { provider: "aws", name: "cvf-aws-integration", env: "production", regions: ["eu-central-1"], connectedDaysAgo: 400 },
  { provider: "aws", name: "cvf-aws-archive", env: "production", regions: ["eu-central-1"], connectedDaysAgo: 400 },
  { provider: "aws", name: "cvf-aws-dev", env: "development", regions: ["eu-central-1"], connectedDaysAgo: 380 },
];

// resource type -> [min, max] count per account
export const RES: Record<Provider, Record<string, [number, number]>> = {
  aws: { "Account": [1, 1], "IAM user": [5, 11], "IAM policy": [2, 4], "S3 bucket": [5, 11], "EC2 instance": [4, 10], "EBS volume": [4, 9], "EBS snapshot": [2, 5], "Security group": [5, 10], "Network ACL": [1, 3], "VPC": [1, 2], "Trail": [1, 1], "KMS key": [2, 4], "RDS instance": [0, 3], "EKS cluster": [0, 1], "Lambda function": [2, 7], "Load balancer": [1, 3], "EFS file system": [0, 2], "DynamoDB table": [0, 3], "ECR repository": [1, 3], "SQS queue": [1, 4], "Secret": [2, 5] },
  azure: { "Subscription": [1, 1], "Storage account": [4, 8], "Key Vault": [1, 3], "SQL server": [1, 3], "Network security group": [3, 7], "Virtual machine": [4, 9], "App Service": [2, 5], "AKS cluster": [0, 1] },
  gcp: { "Project": [1, 1], "Service account": [4, 8], "Cloud Storage bucket": [4, 8], "Compute instance": [4, 10], "Firewall rule": [4, 8], "VPC network": [1, 2], "Cloud SQL instance": [1, 3], "GKE cluster": [0, 1], "KMS key": [1, 3], "BigQuery dataset": [1, 4] },
};

const WORDS = ["ledger", "payments", "settlement", "routing", "events", "audit", "billing", "orders", "ingest", "reports", "exports", "backup", "web", "api", "worker", "batch", "edge", "tms", "telemetry", "fleet", "partner", "identity", "cache", "search"];

export function resourceFor(r: R, acc: CloudAccount, type: string, i: number): Resource {
  const w = pick(r, WORDS);
  const region = pick(r, acc.regions);
  const short = acc.name.replace(/^(lp|cvf|corvane|lumenpath)-/, "");
  let id = "", name = "";
  if (acc.provider === "aws") {
    const a = acc.nativeId;
    const map: Record<string, () => [string, string]> = {
      "Account": () => [`arn:aws:iam::${a}:root`, `${acc.name} (account)`],
      "IAM user": () => { const n = pick(r, ["ci-deployer", "terraform-runner", "backup-agent", "data-export", "j.morales", "a.ng", "svc-reporting", "legacy-sftp", "k.ibrahim", "s.walsh"]) + (i ? `-${i}` : ""); return [`arn:aws:iam::${a}:user/${n}`, n]; },
      "IAM policy": () => { const n = `${short}-${w}-access`; return [`arn:aws:iam::${a}:policy/${n}`, n]; },
      "S3 bucket": () => { const n = `${acc.name}-${w}-${hex(r, 4)}`; return [`arn:aws:s3:::${n}`, n]; },
      "EC2 instance": () => { const n = `i-0${hex(r, 16)}`; return [`arn:aws:ec2:${region}:${a}:instance/${n}`, `${short}-${w}-${i + 1}`]; },
      "EBS volume": () => { const n = `vol-0${hex(r, 16)}`; return [`arn:aws:ec2:${region}:${a}:volume/${n}`, n]; },
      "EBS snapshot": () => { const n = `snap-0${hex(r, 16)}`; return [`arn:aws:ec2:${region}::snapshot/${n}`, n]; },
      "Security group": () => { const n = `sg-0${hex(r, 16)}`; return [`arn:aws:ec2:${region}:${a}:security-group/${n}`, `${short}-${w}-sg`]; },
      "Network ACL": () => { const n = `acl-0${hex(r, 16)}`; return [`arn:aws:ec2:${region}:${a}:network-acl/${n}`, n]; },
      "VPC": () => { const n = `vpc-0${hex(r, 16)}`; return [`arn:aws:ec2:${region}:${a}:vpc/${n}`, `${short}-vpc`]; },
      "Trail": () => [`arn:aws:cloudtrail:${region}:${a}:trail/org-trail`, "org-trail"],
      "KMS key": () => { const n = `${hex(r, 8)}-${hex(r, 4)}-${hex(r, 4)}-${hex(r, 4)}-${hex(r, 12)}`; return [`arn:aws:kms:${region}:${a}:key/${n}`, `alias/${short}-${w}`]; },
      "RDS instance": () => { const n = `${short}-${w}-db`; return [`arn:aws:rds:${region}:${a}:db:${n}`, n]; },
      "EKS cluster": () => { const n = `${short}-eks`; return [`arn:aws:eks:${region}:${a}:cluster/${n}`, n]; },
      "Lambda function": () => { const n = `${short}-${w}-fn`; return [`arn:aws:lambda:${region}:${a}:function:${n}`, n]; },
      "Load balancer": () => { const n = `${short}-${w}-alb`; return [`arn:aws:elasticloadbalancing:${region}:${a}:loadbalancer/app/${n}/${hex(r, 16)}`, n]; },
      "EFS file system": () => { const n = `fs-0${hex(r, 16)}`; return [`arn:aws:elasticfilesystem:${region}:${a}:file-system/${n}`, n]; },
      "DynamoDB table": () => { const n = `${short}-${w}`; return [`arn:aws:dynamodb:${region}:${a}:table/${n}`, n]; },
      "ECR repository": () => { const n = `${short}/${w}`; return [`arn:aws:ecr:${region}:${a}:repository/${n}`, n]; },
      "SQS queue": () => { const n = `${short}-${w}-queue`; return [`arn:aws:sqs:${region}:${a}:${n}`, n]; },
      "Secret": () => { const n = `${short}/${w}/credentials`; return [`arn:aws:secretsmanager:${region}:${a}:secret:${n}-${hex(r, 6)}`, n]; },
    };
    [id, name] = map[type]();
  } else if (acc.provider === "azure") {
    const sub = `/subscriptions/${acc.nativeId}`;
    const rg = `rg-${short}-${pick(r, ["core", "app", "data", "net"])}`;
    const n = `${short.replace(/-/g, "")}${w}${String(i + 1).padStart(2, "0")}`;
    const map: Record<string, [string, string]> = {
      "Subscription": [sub, acc.name],
      "Entra ID tenant": [`/tenants/${acc.connection.reference}`, "Corvane Entra ID"],
      "Storage account": [`${sub}/resourceGroups/${rg}/providers/Microsoft.Storage/storageAccounts/${n.slice(0, 22)}`, n.slice(0, 22)],
      "Key Vault": [`${sub}/resourceGroups/${rg}/providers/Microsoft.KeyVault/vaults/kv-${short}-${i + 1}`, `kv-${short}-${i + 1}`],
      "SQL server": [`${sub}/resourceGroups/${rg}/providers/Microsoft.Sql/servers/sql-${short}-${w}`, `sql-${short}-${w}`],
      "Network security group": [`${sub}/resourceGroups/${rg}/providers/Microsoft.Network/networkSecurityGroups/nsg-${short}-${w}`, `nsg-${short}-${w}`],
      "Virtual machine": [`${sub}/resourceGroups/${rg}/providers/Microsoft.Compute/virtualMachines/vm-${short}-${w}-${i + 1}`, `vm-${short}-${w}-${i + 1}`],
      "App Service": [`${sub}/resourceGroups/${rg}/providers/Microsoft.Web/sites/app-${short}-${w}`, `app-${short}-${w}`],
      "AKS cluster": [`${sub}/resourceGroups/${rg}/providers/Microsoft.ContainerService/managedClusters/aks-${short}`, `aks-${short}`],
    };
    [id, name] = map[type];
  } else {
    const p = acc.nativeId;
    const zone = `${region}-${pick(r, ["b", "c", "d"])}`;
    const map: Record<string, [string, string]> = {
      "Project": [`//cloudresourcemanager.googleapis.com/projects/${p}`, p],
      "Service account": [`//iam.googleapis.com/projects/${p}/serviceAccounts/${w}-sa-${i + 1}@${p}.iam.gserviceaccount.com`, `${w}-sa-${i + 1}`],
      "Cloud Storage bucket": [`//storage.googleapis.com/projects/_/buckets/${p}-${w}-${hex(r, 4)}`, `${p}-${w}`],
      "Compute instance": [`//compute.googleapis.com/projects/${p}/zones/${zone}/instances/${w}-${i + 1}`, `${w}-${i + 1}`],
      "Firewall rule": [`//compute.googleapis.com/projects/${p}/global/firewalls/allow-${w}-${i + 1}`, `allow-${w}-${i + 1}`],
      "VPC network": [`//compute.googleapis.com/projects/${p}/global/networks/${i === 0 ? "default" : `${w}-net`}`, i === 0 ? "default" : `${w}-net`],
      "Cloud SQL instance": [`//cloudsql.googleapis.com/projects/${p}/instances/${w}-pg-${i + 1}`, `${w}-pg-${i + 1}`],
      "GKE cluster": [`//container.googleapis.com/projects/${p}/locations/${region}/clusters/${w}-gke`, `${w}-gke`],
      "KMS key": [`//cloudkms.googleapis.com/projects/${p}/locations/${region}/keyRings/core/cryptoKeys/${w}-key`, `${w}-key`],
      "BigQuery dataset": [`//bigquery.googleapis.com/projects/${p}/datasets/${w}_${i + 1}`, `${w}_${i + 1}`],
    };
    [id, name] = map[type];
  }
  return {
    id, name, type, region: type === "Account" || type === "Subscription" || type === "Project" || type === "Entra ID tenant" ? "global" : region,
    tenantId: acc.tenantId, accountId: acc.id,
    tags: { env: acc.environment, team: pick(r, ["platform", "payments", "data", "security", "integrations"]) },
    firstSeen: acc.connectedAt,
  };
}

export const SEV_FAIL: Record<Severity, number> = { critical: 0.022, high: 0.05, medium: 0.075, low: 0.09 };
const SEV_FIX_DAYS: Record<Severity, number> = { critical: 4, high: 14, medium: 32, low: 50 };

export function generateSeed(nowDate = new Date()): Database {
  const r = rng(20261221);
  const now = nowDate.getTime();
  const historyStart = new Date(nowDate.getFullYear(), nowDate.getMonth() - 11, 1).getTime();
  const counters: Record<string, number> = { SCN: 24000, FND: 30000, REM: 1100, EXC: 80, EVD: 55000, AUD: 8, LOG: 100000, NTF: 9000, USR: 0, ACC: 0, RPT: 300 };
  const next = (p: string, pad = 4) => `${p}-${String(++counters[p]).padStart(pad, "0")}`;

  const tenants: Tenant[] = [
    { ...T1, createdAt: iso(now - 430 * DAY) },
    { ...T2, createdAt: iso(now - 425 * DAY) },
  ];

  // ---------- users ----------
  const mk = (name: string, email: string, title: string, memberships: { tenantId: string; role: Role }[], extra: Partial<User> = {}): User => ({
    id: next("USR"), name, email, password: DEFAULT_PASSWORD, title, memberships, status: "active", emailVerified: true,
    createdAt: iso(now - int(r, 200, 420) * DAY), lastActiveAt: iso(now - int(r, 0, 6) * DAY - int(r, 0, 20) * 3600000),
    preferences: { theme: "system", reduceMotion: false }, ...extra,
  });
  const both = (role: Role) => [{ tenantId: T1.id, role }, { tenantId: T2.id, role }];
  const users: User[] = [
    mk("Daniel Osei", "daniel.osei@lumenpath.io", "VP Engineering", both("owner")),
    mk("Maya Kessler", "maya.kessler@lumenpath.io", "Compliance Manager", both("compliance_manager")),
    mk("Priya Raman", "priya.raman@lumenpath.io", "Security Engineer", both("security_engineer")),
    mk("Tomas Lindqvist", "tomas.lindqvist@lumenpath.io", "Platform Engineer", both("cloud_engineer")),
    mk("Graham Pell", "graham.pell@whitfieldcrane.example", "Audit Senior Manager", both("auditor"), { auditorFirm: "Whitfield & Crane LLP" }),
    mk("Hannah Cho", "hannah.cho@lumenpath.io", "Chief Financial Officer", both("viewer")),
    mk("Rafael Mendes", "rafael.mendes@lumenpath.io", "Site Reliability Engineer", [{ tenantId: T1.id, role: "cloud_engineer" }]),
    mk("Aisha Bello", "aisha.bello@lumenpath.io", "Security Engineer", [{ tenantId: T1.id, role: "security_engineer" }]),
    mk("Owen Fairley", "owen.fairley@lumenpath.io", "Data Platform Lead", [{ tenantId: T1.id, role: "cloud_engineer" }]),
    mk("Leah Stein", "leah.stein@lumenpath.io", "General Counsel", [{ tenantId: T1.id, role: "viewer" }]),
    mk("Elena Duarte", "elena.duarte@corvane.eu", "Head of Information Security", [{ tenantId: T2.id, role: "owner" }]),
    mk("Jonas Weber", "jonas.weber@corvane.eu", "ISMS Manager", [{ tenantId: T2.id, role: "compliance_manager" }]),
    mk("Sofia Marin", "sofia.marin@corvane.eu", "Cloud Security Engineer", [{ tenantId: T2.id, role: "security_engineer" }]),
    mk("Kwame Asante", "kwame.asante@corvane.eu", "Azure Platform Engineer", [{ tenantId: T2.id, role: "cloud_engineer" }]),
    mk("Lucia Ferrer", "lucia.ferrer@corvane.eu", "GCP Platform Engineer", [{ tenantId: T2.id, role: "cloud_engineer" }]),
    mk("Pieter de Vries", "pieter.devries@corvane.eu", "Operations Director", [{ tenantId: T2.id, role: "viewer" }]),
    mk("Nadia Haddad", "nadia.haddad@northgate-assurance.example", "Lead Auditor", [{ tenantId: T2.id, role: "auditor" }], { auditorFirm: "Northgate Assurance" }),
    mk("Ben Okafor", "ben.okafor@lumenpath.io", "Security Analyst", [{ tenantId: T1.id, role: "security_engineer" }], { status: "invited", emailVerified: false, lastActiveAt: undefined }),
    mk("Marta Kowalski", "marta.kowalski@corvane.eu", "Network Engineer", [{ tenantId: T2.id, role: "cloud_engineer" }]),
    mk("Iris Novak", "iris.novak@corvane.eu", "Risk Analyst", [{ tenantId: T2.id, role: "viewer" }], { status: "deactivated" }),
    mk("Samuel Reyes", "samuel.reyes@lumenpath.io", "Backend Engineer", [{ tenantId: T1.id, role: "cloud_engineer" }]),
  ];
  const U = (email: string) => users.find((u) => u.email === email)!.id;
  const engineers: Record<string, string[]> = {
    [T1.id]: [U("tomas.lindqvist@lumenpath.io"), U("rafael.mendes@lumenpath.io"), U("owen.fairley@lumenpath.io"), U("samuel.reyes@lumenpath.io"), U("priya.raman@lumenpath.io"), U("aisha.bello@lumenpath.io")],
    [T2.id]: [U("kwame.asante@corvane.eu"), U("lucia.ferrer@corvane.eu"), U("marta.kowalski@corvane.eu"), U("sofia.marin@corvane.eu"), U("tomas.lindqvist@lumenpath.io")],
  };
  const secEng: Record<string, string> = { [T1.id]: U("priya.raman@lumenpath.io"), [T2.id]: U("sofia.marin@corvane.eu") };
  const compMgr: Record<string, string> = { [T1.id]: U("maya.kessler@lumenpath.io"), [T2.id]: U("jonas.weber@corvane.eu") };

  // ---------- accounts & resources ----------
  const accounts: CloudAccount[] = [];
  const resources: Resource[] = [];
  const weights = new Map<string, number>();
  const entraRef = `${hex(r, 8)}-${hex(r, 4)}-4${hex(r, 3)}-a${hex(r, 3)}-${hex(r, 12)}`;
  for (const [tenant, specs] of [[T1, A_ACCOUNTS], [T2, B_ACCOUNTS]] as const) {
    let firstAzure = true;
    for (const s of specs) {
      const nativeId = s.provider === "aws" ? String(int(r, 1e11, 9.99e11))
        : s.provider === "azure" ? `${hex(r, 8)}-${hex(r, 4)}-4${hex(r, 3)}-9${hex(r, 3)}-${hex(r, 12)}`
          : s.name;
      const connectedAt = now - s.connectedDaysAgo * DAY;
      const acc: CloudAccount = {
        id: `ACC-${String(++counters.ACC).padStart(4, "0")}`,
        tenantId: tenant.id, provider: s.provider, name: s.name, nativeId, environment: s.env, regions: s.regions,
        connection: s.provider === "aws"
          ? { method: "Cross-account IAM role", reference: `arn:aws:iam::${nativeId}:role/AuditTrailScanner`, externalId: `at-${tenant.slug}-${hex(r, 10)}` }
          : s.provider === "azure"
            ? { method: "Service principal", reference: entraRef }
            : { method: "Service account", reference: `audittrail-scanner@${nativeId}.iam.gserviceaccount.com` },
        status: s.status ?? "connected",
        ownerId: pick(r, engineers[tenant.id]),
        scanCadenceHours: 24,
        connectedAt: iso(connectedAt),
        lastScanAt: s.status === "disconnected" ? iso(now - 9 * DAY - 3 * 3600000) : iso(now - int(r, 10, 300) * 60000),
        statusNote: s.note,
      };
      accounts.push(acc);
      weights.set(acc.id, s.weight ?? 1);
      for (const [type, [lo, hi]] of Object.entries(RES[s.provider])) {
        const n = int(r, lo, hi);
        for (let i = 0; i < n; i++) resources.push(resourceFor(r, acc, type, i));
      }
      if (s.provider === "azure" && firstAzure) {
        firstAzure = false;
        resources.push(resourceFor(r, acc, "Entra ID tenant", 0));
      }
    }
  }
  // dedupe ids
  const seen = new Set<string>();
  for (const res of resources) {
    let id = res.id, k = 2;
    while (seen.has(id)) id = `${res.id}-${k++}`;
    res.id = id;
    seen.add(id);
  }

  // ---------- findings timeline ----------
  const findings: Finding[] = [];
  const accById = new Map(accounts.map((a) => [a.id, a]));
  const span = now - historyStart;
  for (const res of resources) {
    const acc = accById.get(res.accountId)!;
    const t = acc.tenantId;
    const mature = t === T1.id;
    const w = weights.get(acc.id)!;
    const applicable = CHECKS.filter((c) => c.provider === acc.provider && c.resourceType === res.type);
    for (const c of applicable) {
      const envFactor = acc.environment === "development" ? 1.5 : acc.environment === "staging" ? 1.2 : 1;
      const p = SEV_FAIL[c.severity] * envFactor * w * (mature ? 1.05 : 1.25);
      if (r() > p) continue;
      // mature tenant: a backlog at the start of the year that is worked down (posture improving)
      const start = Math.max(Date.parse(acc.connectedAt), mature ? historyStart - 45 * DAY : historyStart);
      const u = mature ? Math.pow(r(), 2.1) : r();
      const firstSeen = start + u * (now - start - 2 * 3600000);
      const ageDays = (now - firstSeen) / DAY;
      const progress = Math.max(0, (firstSeen - historyStart) / span);
      const fixMean = SEV_FIX_DAYS[c.severity] * (mature ? 4.5 - 4.1 * progress : 2.2 - 1.3 * progress);
      const resolveProb = mature ? 0.985 : 0.72 + 0.14 * progress;
      let resolvedAt: number | undefined;
      if (r() < resolveProb) {
        const d = -Math.log(1 - r()) * fixMean + 0.5;
        if (d < ageDays - 0.2) resolvedAt = firstSeen + d * DAY;
      }
      const id = next("FND", 5);
      const status: FindingStatus = resolvedAt ? "resolved" : "open";
      findings.push({
        id, tenantId: t, checkId: c.id, resourceId: res.id, accountId: acc.id, severity: c.severity, status,
        firstSeen: iso(firstSeen), lastSeen: iso(resolvedAt ?? now - int(r, 10, 300) * 60000), resolvedAt: resolvedAt ? iso(resolvedAt) : undefined,
        history: [{ at: iso(firstSeen), by: "system", type: "opened", text: `Scan detected a failing result for ${c.id}.` }],
      });
    }
  }
  findings.sort((a, b) => a.firstSeen.localeCompare(b.firstSeen));

  // assignment & workflow states
  for (const f of findings) {
    const pool = engineers[f.tenantId];
    const assigned = f.status === "resolved" ? r() < 0.85 : r() < 0.7;
    if (assigned) {
      f.assigneeId = pick(r, pool);
      const at = Date.parse(f.firstSeen) + int(r, 1, 48) * 3600000;
      if (!f.resolvedAt || at < Date.parse(f.resolvedAt)) f.history.push({ at: iso(Math.min(at, now)), by: secEng[f.tenantId], type: "assigned", text: `Assigned to ${users.find((u) => u.id === f.assigneeId)!.name}.` });
    }
    if (f.status === "open" && f.assigneeId) {
      const x = r();
      if (x < 0.35) { f.status = "in_progress"; f.history.push({ at: iso(Math.min(Date.parse(f.firstSeen) + 2 * DAY, now - 3600000)), by: f.assigneeId, type: "status", text: "Status changed to In progress." }); }
    }
    if (f.resolvedAt) f.history.push({ at: f.resolvedAt, by: "system", type: "resolved", text: "A later scan passed. Finding resolved." });
  }

  // ---------- exceptions ----------
  const exceptions: RiskException[] = [];
  const openLow = findings.filter((f) => !f.resolvedAt && (f.severity === "medium" || f.severity === "low"));
  const plan: { tenant: string; status: RiskException["status"] }[] = [];
  for (const t of [T1.id, T2.id]) {
    const n = t === T1.id ? 7 : 11;
    for (let i = 0; i < n; i++) plan.push({ tenant: t, status: i < (t === T1.id ? 4 : 6) ? "approved" : i === n - 1 ? "rejected" : i === n - 2 ? "expired" : "requested" });
  }
  const justs = [
    ["Legacy batch host is scheduled for decommission next quarter; replacing it earlier would disrupt settlement runs.", "Host is isolated in a private subnet with no inbound internet route and is monitored by GuardDuty."],
    ["Vendor integration requires this configuration until the partner completes their TLS upgrade.", "Traffic is restricted by source IP allow-list and logged centrally."],
    ["Non-production sandbox used for short-lived experiments; enforcing the control blocks developer tooling.", "Account holds no customer data and is reset weekly by automation."],
    ["Archive bucket is write-once storage for regulatory records; versioning changes are under change review.", "Object Lock governance mode and access logging are enabled."],
    ["Alerting is provided by the SIEM rather than native alarms.", "SIEM correlation rules cover the same events with 24x7 on-call response."],
  ];
  const usedFinding = new Set<string>();
  for (const p of plan) {
    const cands = openLow.filter((f) => f.tenantId === p.tenant && !usedFinding.has(f.id));
    if (!cands.length) break;
    const f = pick(r, cands);
    const sameCheck = cands.filter((x) => x.checkId === f.checkId && x.accountId === f.accountId).slice(0, 3);
    sameCheck.forEach((x) => usedFinding.add(x.id));
    const requestedAt = Math.max(Date.parse(f.firstSeen) + int(r, 2, 10) * DAY, now - 200 * DAY);
    const decidedAt = Math.min(requestedAt + int(r, 1, 5) * DAY, now - 3600000);
    const expiresAt = p.status === "expired" ? now - int(r, 3, 20) * DAY : p.status === "approved" ? now + int(r, 8, 170) * DAY : now + 90 * DAY;
    const j = pick(r, justs);
    const ex: RiskException = {
      id: next("EXC"), tenantId: p.tenant, checkId: f.checkId, findingIds: sameCheck.map((x) => x.id), scope: "resources", accountId: f.accountId,
      justification: j[0], compensatingControl: j[1], requesterId: secEng[p.tenant],
      approverId: p.status === "requested" ? undefined : compMgr[p.tenant],
      decisionNote: p.status === "rejected" ? "Compensating control does not cover internet exposure. Remediate instead." : p.status === "requested" ? undefined : "Approved with the compensating control documented.",
      status: p.status, requestedAt: iso(requestedAt), decidedAt: p.status === "requested" ? undefined : iso(decidedAt), expiresAt: iso(expiresAt),
    };
    // two approvals expire this month
    exceptions.push(ex);
    for (const x of sameCheck) {
      x.exceptionId = ex.id;
      x.history.push({ at: ex.requestedAt, by: ex.requesterId, type: "exception", text: `Risk exception ${ex.id} requested.` });
      if (p.status === "approved") { x.status = "risk_accepted"; x.history.push({ at: ex.decidedAt!, by: ex.approverId!, type: "exception", text: `Risk exception ${ex.id} approved until ${ex.expiresAt.slice(0, 10)}.` }); }
      if (p.status === "expired") { x.history.push({ at: ex.decidedAt!, by: ex.approverId!, type: "exception", text: `Risk exception ${ex.id} approved.` }); x.history.push({ at: ex.expiresAt, by: "system", type: "exception", text: `Risk exception ${ex.id} expired. Finding returned to Open.` }); }
      if (p.status === "rejected") { x.history.push({ at: ex.decidedAt!, by: ex.approverId!, type: "exception", text: `Risk exception ${ex.id} rejected.` }); }
    }
  }
  // make two approved exceptions expire within the next 3 weeks
  exceptions.filter((e) => e.status === "approved").slice(0, 2).forEach((e, i) => { e.expiresAt = iso(now + (6 + i * 7) * DAY); });

  // ---------- scans (last 12 days) ----------
  const scans: ScanRun[] = [];
  for (let d = 11; d >= 0; d--) {
    for (const acc of accounts) {
      const startedAt = now - d * DAY - int(r, 2, 6) * 3600000 - (d === 0 ? 0 : 0);
      if (startedAt < Date.parse(acc.connectedAt)) continue;
      if (startedAt > now - 15 * 60000) continue;
      const accRes = resources.filter((x) => x.accountId === acc.id);
      const checks = new Set(CHECKS.filter((c) => c.provider === acc.provider && accRes.some((x) => x.type === c.resourceType)).map((c) => c.id));
      const failed = acc.status === "disconnected" && d < 9;
      const partial = acc.status === "degraded";
      const dur = int(r, 70, 260);
      const winStart = startedAt - DAY, winEnd = startedAt;
      const opened = failed ? 0 : findings.filter((f) => f.accountId === acc.id && Date.parse(f.firstSeen) > winStart && Date.parse(f.firstSeen) <= winEnd).length;
      const resolved = failed ? 0 : findings.filter((f) => f.accountId === acc.id && f.resolvedAt && Date.parse(f.resolvedAt) > winStart && Date.parse(f.resolvedAt) <= winEnd).length;
      const pages = Math.ceil(accRes.length / 4) + int(r, 3, 12);
      const throttled = int(r, 0, 4);
      scans.push({
        id: next("SCN", 5), tenantId: acc.tenantId, accountId: acc.id, trigger: r() < 0.9 ? "scheduled" : "on_demand",
        status: failed ? "failed" : partial ? "partial" : "completed",
        startedAt: iso(startedAt), finishedAt: iso(startedAt + dur * 1000), durationSec: failed ? 4 : dur,
        pagesFetched: failed ? 0 : pages, throttled: failed ? 0 : throttled, resourcesEvaluated: failed ? 0 : accRes.length,
        checksRun: failed ? 0 : checks.size, opened, resolved, log: [], progress: 100,
      });
    }
  }

  // ---------- evidence ----------
  const evidence: EvidenceItem[] = [];
  const controlsFor = (t: Tenant) => CONTROLS.filter((c) => t.frameworks.includes(c.framework));
  for (const t of tenants) {
    for (const c of controlsFor(t)) {
      if (c.automated) {
        // monthly snapshots for the last 3 months, latest sometimes stale
        const stale = r() < 0.06;
        for (let m = 0; m < 2; m++) {
          const at = now - (stale ? int(r, 38, 70) : int(r, 1, 20)) * DAY - m * 30 * DAY;
          evidence.push({
            id: next("EVD", 5), tenantId: t.id, controlIds: [c.id], title: `${c.ref} configuration snapshot`, kind: "config_snapshot",
            description: `Automated export of the configuration evaluated by ${c.checkIds.length} mapped checks across connected accounts.`,
            collectedAt: iso(at), periodStart: iso(at - 30 * DAY), periodEnd: iso(at), sha256: pseudoSha256(r), collectorId: "system",
            fileName: `${c.id.replace(/[:.]/g, "-")}-snapshot.json`, fileSize: int(r, 8, 240) * 1024,
          });
        }
      } else {
        const forcedMissing = ["SOC2:CC9.2", "SOC2:CC3.3"].includes(c.id);
        const forcedStale = c.id === "SOC2:CC1.4";
        if (forcedMissing) continue;
        if (forcedStale) {
          const at = now - 400 * DAY;
          evidence.push({ id: next("EVD", 5), tenantId: t.id, controlIds: [c.id], title: `${c.title} — training records`, kind: "manual", description: `Uploaded training records supporting ${c.ref}.`, collectedAt: iso(at), periodStart: iso(at - 365 * DAY), periodEnd: iso(at), sha256: pseudoSha256(r), collectorId: compMgr[t.id], fileName: `${c.ref.replace(/[.]/g, "-")}-training-records.pdf`, fileSize: 380 * 1024 });
          continue;
        }
        const missing = r() < (t.id === T1.id ? 0.04 : 0.16);
        if (missing) continue;
        const stale = r() < 0.1;
        const at = now - (stale ? int(r, 370, 420) : int(r, 15, 330)) * DAY;
        const docs = ["policy document", "procedure", "training records", "review minutes", "register export", "signed attestation"];
        const doc = pick(r, docs);
        evidence.push({
          id: next("EVD", 5), tenantId: t.id, controlIds: [c.id], title: `${c.title} — ${doc}`, kind: "manual",
          description: `Uploaded ${doc} supporting ${c.ref}.`, collectedAt: iso(at), periodStart: iso(at - 365 * DAY), periodEnd: iso(at),
          sha256: pseudoSha256(r), collectorId: compMgr[t.id], fileName: `${c.ref.replace(/[.]/g, "-")}-${doc.replace(/ /g, "-")}.pdf`, fileSize: int(r, 60, 2400) * 1024,
        });
      }
    }
    // evidence collected for last year's audit (closed packages)
    const prevFw = t.id === T1.id ? "SOC2" : "ISO27001";
    const ownNow = new Set(evidence.filter((e) => e.tenantId === t.id).flatMap((e) => e.controlIds));
    const prevEnd = Date.UTC(nowDate.getFullYear() - 1, 11, 31);
    for (const c of CONTROLS.filter((x) => x.framework === prevFw)) {
      if (!ownNow.has(c.id) && r() < 0.7) continue;
      const at = prevEnd - int(r, 15, 40) * DAY;
      evidence.push({
        id: next("EVD", 5), tenantId: t.id, controlIds: [c.id], title: c.automated ? `${c.ref} configuration snapshot` : `${c.title} — annual review`, kind: c.automated ? "config_snapshot" : "manual",
        description: c.automated ? "Automated configuration export collected for the prior audit period." : "Document collected for the prior audit period.",
        collectedAt: iso(at), periodStart: iso(at - 30 * DAY), periodEnd: iso(at), sha256: pseudoSha256(r), collectorId: c.automated ? "system" : compMgr[t.id],
        fileName: `${c.id.replace(/[:.]/g, "-")}-${nowDate.getFullYear() - 1}.${c.automated ? "json" : "pdf"}`, fileSize: int(r, 20, 900) * 1024,
      });
    }
    // monthly scan exports per framework
    for (const fw of t.frameworks) {
      for (let m = 0; m < 3; m++) {
        const at = new Date(nowDate.getFullYear(), nowDate.getMonth() - m, 1, 6).getTime();
        if (at > now) continue;
        evidence.push({
          id: next("EVD", 5), tenantId: t.id, controlIds: CONTROLS.filter((c) => c.framework === fw && c.automated).map((c) => c.id),
          title: `${FRAMEWORKS.find((f) => f.key === fw)!.shortName} monthly scan results export`, kind: "scan_export",
          description: "Complete check results for all connected accounts at the start of the month.", collectedAt: iso(at), periodStart: iso(at - 30 * DAY), periodEnd: iso(at),
          sha256: pseudoSha256(r), collectorId: "system", fileName: `${fw.toLowerCase()}-results-${new Date(at).toISOString().slice(0, 7)}.csv`, fileSize: int(r, 200, 900) * 1024,
        });
      }
    }
  }

  // ---------- packages ----------
  const y = nowDate.getFullYear();
  const packages: EvidencePackage[] = [
    { id: "AUD-0009", tenantId: T1.id, framework: "SOC2", auditType: "SOC 2 Type II", name: `SOC 2 Type II ${y - 1}`, periodStart: iso(Date.UTC(y - 1, 0, 1)), periodEnd: iso(Date.UTC(y - 1, 11, 31)), auditorFirm: "Whitfield & Crane LLP", auditorContact: "graham.pell@whitfieldcrane.example", auditorUserIds: [U("graham.pell@whitfieldcrane.example")], status: "closed", createdBy: compMgr[T1.id], createdAt: iso(Date.UTC(y - 1, 10, 3)), updatedAt: iso(Date.UTC(y, 1, 20)), gapNotes: {}, excludedControlIds: [] },
    { id: "AUD-0014", tenantId: T1.id, framework: "SOC2", auditType: "SOC 2 Type II", name: `SOC 2 Type II ${y}`, periodStart: iso(Date.UTC(y, 0, 1)), periodEnd: iso(Date.UTC(y, 11, 31)), auditorFirm: "Whitfield & Crane LLP", auditorContact: "graham.pell@whitfieldcrane.example", auditorUserIds: [], status: "in_review", createdBy: compMgr[T1.id], createdAt: iso(now - 60 * DAY), updatedAt: iso(now - 2 * DAY), gapNotes: {}, excludedControlIds: ["SOC2:CC6.4"] },
    { id: "AUD-0011", tenantId: T2.id, framework: "ISO27001", auditType: "ISO 27001 surveillance audit", name: `ISO 27001 surveillance ${y - 1}`, periodStart: iso(Date.UTC(y - 1, 0, 1)), periodEnd: iso(Date.UTC(y - 1, 11, 31)), auditorFirm: "Northgate Assurance", auditorContact: "nadia.haddad@northgate-assurance.example", auditorUserIds: [U("nadia.haddad@northgate-assurance.example")], status: "closed", createdBy: compMgr[T2.id], createdAt: iso(Date.UTC(y - 1, 9, 1)), updatedAt: iso(Date.UTC(y, 0, 30)), gapNotes: {}, excludedControlIds: [] },
    { id: "AUD-0016", tenantId: T2.id, framework: "ISO27001", auditType: "ISO 27001 certification (stage 2)", name: `ISO 27001 recertification ${y + 1}`, periodStart: iso(Date.UTC(y, 0, 1)), periodEnd: iso(Date.UTC(y, 11, 31)), auditorFirm: "Northgate Assurance", auditorContact: "nadia.haddad@northgate-assurance.example", auditorUserIds: [], status: "draft", createdBy: compMgr[T2.id], createdAt: iso(now - 25 * DAY), updatedAt: iso(now - 1 * DAY), gapNotes: {}, excludedControlIds: ["ISO27001:A.7.1", "ISO27001:A.7.2", "ISO27001:A.7.3", "ISO27001:A.7.4"] },
    { id: "AUD-0017", tenantId: T2.id, framework: "CIS-AZ", auditType: "Internal benchmark review", name: "CIS Azure internal review", periodStart: iso(now - 90 * DAY), periodEnd: iso(now), auditorFirm: "Internal audit", auditorContact: "jonas.weber@corvane.eu", auditorUserIds: [], status: "in_review", createdBy: compMgr[T2.id], createdAt: iso(now - 12 * DAY), updatedAt: iso(now - 3 * DAY), gapNotes: {}, excludedControlIds: [] },
  ];
  counters.AUD = 17;

  // ---------- audit log ----------
  const auditLog: AuditLogEntry[] = [];
  const log = (tenantId: string, at: number, actorId: string, action: string, entity: string, summary: string) =>
    auditLog.push({ id: next("LOG", 6), tenantId, at: iso(at), actorId, action, entity, summary });
  for (const f of findings.slice(-400)) {
    for (const h of f.history) {
      if (h.type === "opened") continue;
      log(f.tenantId, Date.parse(h.at), h.by, `finding.${h.type}`, f.id, h.text);
    }
  }
  for (const e of exceptions) log(e.tenantId, Date.parse(e.requestedAt), e.requesterId, "exception.requested", e.id, `Requested risk exception for ${e.checkId}.`);
  for (const s of scans.filter((s) => s.trigger === "on_demand")) log(s.tenantId, Date.parse(s.startedAt), secEng[s.tenantId], "scan.started", s.id, `Started an on-demand scan of ${accById.get(s.accountId)!.name}.`);
  for (const p of packages) log(p.tenantId, Date.parse(p.createdAt), p.createdBy, "package.created", p.id, `Created evidence package ${p.name}.`);
  log(T1.id, Date.UTC(y, 1, 2), compMgr[T1.id], "package.shared", "AUD-0009", "Gave Graham Pell access to AUD-0009.");
  for (const u of users.filter((u) => u.lastActiveAt)) for (const m of u.memberships) log(m.tenantId, Date.parse(u.lastActiveAt!), u.id, "user.signed_in", u.id, `${u.name} signed in.`);
  auditLog.sort((a, b) => b.at.localeCompare(a.at));

  // ---------- notifications ----------
  const notifications: Notification[] = [];
  for (const t of tenants) {
    const recips = users.filter((u) => u.memberships.some((m) => m.tenantId === t.id) && u.status === "active");
    const recentCrit = findings.filter((f) => f.tenantId === t.id && !f.resolvedAt && (f.severity === "critical" || f.severity === "high")).slice(-6);
    for (const u of recips) {
      const role = u.memberships.find((m) => m.tenantId === t.id)!.role;
      if (role === "auditor") {
        if (t.id === T1.id) notifications.push({ id: next("NTF"), tenantId: t.id, userId: u.id, at: iso(Date.UTC(y - 0, 1, 2)), title: "Evidence package shared with you", body: `AUD-0009 SOC 2 Type II ${y - 1} is available in your auditor workspace.`, href: "/audits/AUD-0009", read: true, kind: "audit" });
        continue;
      }
      recentCrit.slice(0, role === "viewer" ? 1 : 3).forEach((f, i) => notifications.push({ id: next("NTF"), tenantId: t.id, userId: u.id, at: f.firstSeen, title: `New ${f.severity} finding`, body: `${f.checkId} failed on ${resources.find((x) => x.id === f.resourceId)!.name}.`, href: `/findings/${f.id}`, read: i > 0, kind: "finding" }));
      const pend = exceptions.find((e) => e.tenantId === t.id && e.status === "requested");
      if (pend && (role === "compliance_manager" || role === "owner")) notifications.push({ id: next("NTF"), tenantId: t.id, userId: u.id, at: pend.requestedAt, title: "Risk exception awaiting approval", body: `${pend.id} for ${pend.checkId}.`, href: `/exceptions/${pend.id}`, read: false, kind: "exception" });
      const degraded = accounts.find((a) => a.tenantId === t.id && a.status !== "connected");
      if (degraded) notifications.push({ id: next("NTF"), tenantId: t.id, userId: u.id, at: iso(now - 9 * DAY), title: `${degraded.name} is ${degraded.status}`, body: degraded.statusNote ?? "", href: `/accounts/${degraded.id}`, read: true, kind: "scan" });
    }
  }

  return {
    version: DB_VERSION,
    seededAt: iso(now),
    counters,
    tenants,
    users,
    accounts,
    resources,
    checks: CHECKS,
    frameworks: FRAMEWORKS,
    controls: CONTROLS,
    scans: scans.sort((a, b) => b.startedAt.localeCompare(a.startedAt)),
    findings,
    remediations: [],
    exceptions,
    evidence,
    packages,
    auditLog,
    notifications: notifications.sort((a, b) => b.at.localeCompare(a.at)),
    settings: tenants.map((t) => DEFAULT_SETTINGS(t.id)),
    reports: [],
    disabledChecks: { [T1.id]: [], [T2.id]: [] },
    verifications: [],
    resetTokens: [],
  };
}
