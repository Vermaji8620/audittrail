import type { Role } from "../types";

export type Action =
  | "dashboard.view" | "accounts.read" | "accounts.read_own" | "scans.read" | "scans.read_own" | "findings.view" | "findings.view_own" | "frameworks.view" | "checks.view"
  | "accounts.manage" | "scans.run" | "scans.run_own" | "checks.configure"
  | "findings.assign" | "findings.status" | "findings.status_own"
  | "remediation.generate" | "remediation.generate_own" | "remediation.apply" | "remediation.apply_own"
  | "exceptions.request" | "exceptions.request_own" | "exceptions.decide"
  | "evidence.read" | "evidence.read_own" | "evidence.read_shared" | "evidence.review" | "evidence.add" | "evidence.remove" | "packages.manage" | "packages.share" | "packages.view" | "packages.view_shared"
  | "reports.export" | "reports.export_shared" | "reports.finalize"
  | "users.manage" | "settings.manage" | "activity.view" | "view_as";

const M: Record<Role, Action[]> = {
  owner: ["dashboard.view", "accounts.read", "scans.read", "findings.view", "frameworks.view", "checks.view", "accounts.manage", "scans.run", "checks.configure", "findings.assign", "findings.status", "remediation.generate", "remediation.apply", "exceptions.request", "exceptions.decide", "evidence.read", "evidence.review", "evidence.add", "evidence.remove", "packages.manage", "packages.share", "packages.view", "reports.export", "reports.finalize", "users.manage", "settings.manage", "activity.view", "view_as"],
  compliance_manager: ["dashboard.view", "accounts.read", "scans.read", "findings.view", "frameworks.view", "checks.view", "checks.configure", "exceptions.request", "exceptions.decide", "evidence.read", "evidence.review", "evidence.add", "packages.manage", "packages.share", "packages.view", "reports.export", "reports.finalize", "activity.view"],
  security_engineer: ["dashboard.view", "accounts.read", "scans.read", "findings.view", "frameworks.view", "checks.view", "scans.run", "findings.assign", "findings.status", "remediation.generate", "remediation.apply", "exceptions.request", "evidence.read", "evidence.add", "packages.view", "reports.export", "activity.view"],
  cloud_engineer: ["accounts.read_own", "scans.read_own", "findings.view_own", "frameworks.view", "checks.view", "scans.run_own", "findings.status_own", "remediation.generate_own", "remediation.apply_own", "exceptions.request_own", "evidence.read_own", "evidence.add"],
  auditor: ["evidence.read_shared", "packages.view_shared", "reports.export_shared"],
  viewer: ["dashboard.view", "accounts.read", "scans.read", "findings.view", "frameworks.view", "checks.view", "evidence.read", "evidence.add", "packages.view", "activity.view"],
};

export function can(role: Role | undefined, action: Action): boolean {
  if (!role) return false;
  return M[role].includes(action);
}

/** Resolves "own" variants: full permission, or the _own permission when the record belongs to the user. */
export function canOn(role: Role | undefined, action: "scans.run" | "findings.status" | "remediation.generate" | "remediation.apply" | "exceptions.request", owns: boolean) {
  return can(role, action) || (owns && can(role, `${action}_own` as Action));
}

export const ROLE_LABEL: Record<Role, string> = {
  owner: "Administrator",
  compliance_manager: "Compliance manager",
  security_engineer: "Security engineer",
  cloud_engineer: "Team member",
  auditor: "Auditor",
  viewer: "Team member",
};
export const ROLE_DESC: Record<Role, string> = {
  owner: "Full access, including users, settings and workspace data.",
  compliance_manager: "Owns frameworks, audits, exceptions and evidence packages.",
  security_engineer: "Runs scans, investigates findings and verifies simulated fixes.",
  cloud_engineer: "Updates assigned findings, scans owned or assigned accounts and submits sample evidence.",
  auditor: "Read-only access to evidence packages shared with them.",
  viewer: "Views posture and findings, and can submit sample evidence.",
};
export const ROLES: Role[] = ["owner", "compliance_manager", "security_engineer", "cloud_engineer", "auditor", "viewer"];

/** Route-level access: which roles can open which top-level module. */
export const ROUTE_ACCESS: Record<string, Role[]> = {
  "/dashboard": ["owner", "compliance_manager", "security_engineer", "viewer"],
  "/accounts": ["owner", "compliance_manager", "security_engineer", "cloud_engineer", "viewer"],
  "/scans": ["owner", "compliance_manager", "security_engineer", "cloud_engineer", "viewer"],
  "/findings": ["owner", "compliance_manager", "security_engineer", "cloud_engineer", "viewer"],
  "/remediation": ["owner", "security_engineer", "cloud_engineer"],
  "/checks": ["owner", "compliance_manager", "security_engineer", "cloud_engineer", "viewer"],
  "/frameworks": ["owner", "compliance_manager", "security_engineer", "cloud_engineer", "viewer"],
  "/exceptions": ["owner", "compliance_manager", "security_engineer", "cloud_engineer", "viewer"],
  "/evidence": ["owner", "compliance_manager", "security_engineer", "cloud_engineer", "auditor", "viewer"],
  "/audits": ["owner", "compliance_manager", "security_engineer", "auditor"],
  "/reports": ["owner", "compliance_manager", "security_engineer", "auditor"],
  "/activity": ["owner", "compliance_manager", "security_engineer", "viewer"],
  "/users": ["owner"],
  "/settings": ["owner"],
  "/notifications": ["owner", "compliance_manager", "security_engineer", "cloud_engineer", "auditor", "viewer"],
  "/profile": ["owner", "compliance_manager", "security_engineer", "cloud_engineer", "auditor", "viewer"],
};
export function canOpen(role: Role | undefined, pathname: string) {
  if (!role) return false;
  const base = "/" + (pathname.split("/")[1] ?? "");
  const allowed = ROUTE_ACCESS[base];
  return allowed ? allowed.includes(role) : true;
}
export function homeFor(role: Role) { return role === "auditor" ? "/audits" : role === "cloud_engineer" ? "/findings" : "/dashboard"; }
