import type { IconName } from "@/components/icons/Icon";

export interface NavItem { href: string; label: string; icon: IconName; keywords?: string }
export const NAV: { group: string; items: NavItem[] }[] = [
  { group: "Overview", items: [{ href: "/dashboard", label: "Dashboard", icon: "dashboard", keywords: "home posture kpi" }] },
  { group: "Monitor", items: [
    { href: "/accounts", label: "Cloud accounts", icon: "cloud-account", keywords: "aws azure gcp subscriptions projects" },
    { href: "/scans", label: "Scans", icon: "scan", keywords: "runs scanner" },
    { href: "/findings", label: "Findings", icon: "finding", keywords: "issues misconfigurations" },
    { href: "/remediation", label: "Remediation", icon: "remediation", keywords: "fix scripts terraform" },
  ] },
  { group: "Comply", items: [
    { href: "/frameworks", label: "Frameworks", icon: "framework", keywords: "soc 2 iso 27001 cis controls" },
    { href: "/checks", label: "Checks", icon: "check", keywords: "library rules" },
    { href: "/exceptions", label: "Exceptions", icon: "exception", keywords: "risk acceptance" },
    { href: "/evidence", label: "Evidence", icon: "evidence", keywords: "artifacts documents" },
    { href: "/audits", label: "Audits", icon: "package", keywords: "evidence packages auditor" },
  ] },
  { group: "Report", items: [
    { href: "/reports", label: "Reports", icon: "report", keywords: "pdf csv export" },
    { href: "/activity", label: "Activity", icon: "activity", keywords: "audit log history" },
  ] },
  { group: "Admin", items: [
    { href: "/users", label: "Users", icon: "users", keywords: "team members roles invite" },
    { href: "/settings", label: "Settings", icon: "settings", keywords: "sla organization workspace" },
  ] },
];

export const SEGMENT_LABEL: Record<string, string> = {
  dashboard: "Dashboard", accounts: "Cloud accounts", scans: "Scans", findings: "Findings", remediation: "Remediation", frameworks: "Frameworks",
  checks: "Checks", exceptions: "Exceptions", evidence: "Evidence", audits: "Audits", reports: "Reports", activity: "Activity", users: "Users",
  settings: "Settings", profile: "Profile", notifications: "Notifications", new: "New", controls: "Controls",
};
