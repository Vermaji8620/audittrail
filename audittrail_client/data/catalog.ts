import type { Check, CheckCategory, Control, Framework, FrameworkKey, Provider, Severity } from "../types";

export const FRAMEWORKS: Framework[] = [
  { key: "SOC2", name: "SOC 2 Trust Services Criteria", shortName: "SOC 2", version: "2017 TSC, 2022 points of focus", description: "AICPA criteria tested by a service auditor over a period (Type II) or at a point in time (Type I). Common Criteria CC1–CC9." },
  { key: "ISO27001", name: "ISO/IEC 27001:2022 Annex A", shortName: "ISO 27001", version: "2022", description: "Information security management controls in four themes: organizational, people, physical and technological." },
  { key: "CIS-AWS", name: "CIS Amazon Web Services Foundations Benchmark", shortName: "CIS AWS", version: "Current published version", description: "Configuration recommendations for AWS accounts at Level 1 (baseline) and Level 2 (defense in depth).", provider: "aws" },
  { key: "CIS-AZ", name: "CIS Microsoft Azure Foundations Benchmark", shortName: "CIS Azure", version: "Current published version", description: "Configuration recommendations for Azure subscriptions at Level 1 and Level 2.", provider: "azure" },
  { key: "CIS-GCP", name: "CIS Google Cloud Platform Foundation Benchmark", shortName: "CIS GCP", version: "Current published version", description: "Configuration recommendations for GCP projects at Level 1 and Level 2.", provider: "gcp" },
];

// [id, service, title, severity, resourceType, category, cisRef, level]
type Row = [string, string, string, Severity, string, CheckCategory, string, 1 | 2];

const AWS: Row[] = [
  ["IAM-001", "IAM", "Root account has MFA enabled", "critical", "Account", "identity", "1.5", 1],
  ["IAM-002", "IAM", "Root account has no active access keys", "critical", "Account", "identity", "1.4", 1],
  ["IAM-003", "IAM", "Password policy requires at least 14 characters", "medium", "Account", "identity", "1.8", 1],
  ["IAM-004", "IAM", "Password policy prevents password reuse", "low", "Account", "identity", "1.9", 1],
  ["IAM-005", "IAM", "MFA is enabled for users with console access", "high", "IAM user", "identity", "1.10", 1],
  ["IAM-006", "IAM", "Permissions are granted through groups or roles only", "low", "IAM user", "identity", "1.15", 1],
  ["IAM-007", "IAM", "Credentials unused for 45 days are disabled", "medium", "IAM user", "identity", "1.12", 1],
  ["IAM-008", "IAM", "Each IAM user has at most one active access key", "low", "IAM user", "identity", "1.13", 1],
  ["IAM-009", "IAM", "A support role exists for incident management", "low", "Account", "identity", "1.17", 1],
  ["IAM-010", "IAM", "No customer-managed policy grants full *:* administrative access", "high", "IAM policy", "identity", "1.16", 1],
  ["IAM-011", "IAM", "IAM Access Analyzer is enabled", "medium", "Account", "identity", "1.20", 1],
  ["IAM-012", "IAM", "IAM access keys are rotated within 90 days", "high", "IAM user", "keys", "1.14", 1],
  ["IAM-013", "IAM", "Hardware MFA is enabled for the root account", "medium", "Account", "identity", "1.6", 2],
  ["IAM-014", "IAM", "Expired TLS certificates are removed from IAM", "low", "Account", "keys", "1.19", 1],
  ["S3-001", "S3", "Bucket-level Block Public Access is enabled", "critical", "S3 bucket", "storage", "2.1.4", 1],
  ["S3-002", "S3", "Bucket policy denies requests over plain HTTP", "medium", "S3 bucket", "encryption", "2.1.1", 2],
  ["S3-003", "S3", "MFA Delete is enabled on versioned buckets", "low", "S3 bucket", "storage", "2.1.2", 2],
  ["S3-004", "S3", "Default encryption uses a customer-managed KMS key", "medium", "S3 bucket", "encryption", "2.1.3", 2],
  ["S3-005", "S3", "Versioning is enabled", "medium", "S3 bucket", "backup", "2.1.5", 2],
  ["S3-006", "S3", "Object Lock is enabled on log archive buckets", "low", "S3 bucket", "logging", "2.1.6", 2],
  ["S3-007", "S3", "Account-level Block Public Access is enabled", "high", "Account", "storage", "2.1.7", 1],
  ["S3-008", "S3", "Bucket ACL does not grant public read", "critical", "S3 bucket", "storage", "2.1.8", 1],
  ["S3-009", "S3", "A lifecycle policy is configured", "low", "S3 bucket", "storage", "2.1.9", 2],
  ["S3-010", "S3", "Cross-region replication is enabled for critical buckets", "low", "S3 bucket", "backup", "2.1.10", 2],
  ["S3-011", "S3", "S3 server access logging is enabled", "medium", "S3 bucket", "logging", "3.6", 1],
  ["EC2-001", "EC2", "EBS default encryption is enabled in every region", "medium", "Account", "encryption", "2.2.1", 1],
  ["EC2-002", "EC2", "EBS volumes are encrypted", "medium", "EBS volume", "encryption", "2.2.2", 1],
  ["EC2-003", "EC2", "Instances require IMDSv2", "high", "EC2 instance", "compute", "5.6", 1],
  ["EC2-004", "EC2", "Production instances have no public IP address", "medium", "EC2 instance", "network", "5.7", 2],
  ["EC2-005", "EC2", "EBS snapshots are not publicly restorable", "critical", "EBS snapshot", "storage", "2.2.3", 1],
  ["EC2-006", "VPC", "Default security group restricts all traffic", "medium", "Security group", "network", "5.4", 2],
  ["EC2-007", "VPC", "VPC flow logs are enabled", "medium", "VPC", "logging", "3.9", 2],
  ["EC2-008", "VPC", "Network ACLs block 0.0.0.0/0 to administration ports", "medium", "Network ACL", "network", "5.1", 1],
  ["EC2-009", "VPC", "Security groups block RDP (port 3389) from 0.0.0.0/0", "critical", "Security group", "network", "5.3", 1],
  ["EC2-010", "VPC", "Unused security groups are removed", "low", "Security group", "network", "5.8", 2],
  ["EC2-021", "VPC", "Security groups block SSH (port 22) from 0.0.0.0/0", "critical", "Security group", "network", "5.2", 1],
  ["CT-001", "CloudTrail", "CloudTrail is enabled in all regions", "high", "Trail", "logging", "3.1", 1],
  ["CT-002", "CloudTrail", "CloudTrail logs are encrypted with a KMS key", "medium", "Trail", "logging", "3.5", 2],
  ["CT-003", "CloudTrail", "CloudTrail log file validation is enabled", "medium", "Trail", "logging", "3.2", 2],
  ["CT-004", "CloudTrail", "CloudTrail log bucket is not publicly accessible", "critical", "Trail", "logging", "3.3", 1],
  ["CT-005", "CloudTrail", "Trail is integrated with CloudWatch Logs", "low", "Trail", "monitoring", "3.4", 1],
  ["CT-006", "CloudTrail", "S3 object-level write events are recorded", "low", "Trail", "logging", "3.8", 2],
  ["CFG-001", "Config", "AWS Config is enabled in all regions", "medium", "Account", "monitoring", "3.3.1", 2],
  ["KMS-001", "KMS", "Rotation is enabled for customer-managed keys", "medium", "KMS key", "keys", "3.6.1", 2],
  ["KMS-002", "KMS", "No KMS key is pending deletion without approval", "low", "KMS key", "keys", "3.6.2", 2],
  ["RDS-001", "RDS", "RDS storage is encrypted", "high", "RDS instance", "database", "2.3.1", 1],
  ["RDS-002", "RDS", "RDS instance is not publicly accessible", "critical", "RDS instance", "database", "2.3.3", 1],
  ["RDS-003", "RDS", "Automated backups are enabled", "medium", "RDS instance", "backup", "2.3.4", 2],
  ["RDS-004", "RDS", "Auto minor version upgrade is enabled", "low", "RDS instance", "database", "2.3.2", 1],
  ["RDS-005", "RDS", "Production databases run Multi-AZ", "low", "RDS instance", "backup", "2.3.5", 2],
  ["RDS-006", "RDS", "Deletion protection is enabled", "low", "RDS instance", "database", "2.3.6", 2],
  ["CW-001", "CloudWatch", "An alarm exists for unauthorized API calls", "low", "Account", "monitoring", "4.1", 2],
  ["CW-002", "CloudWatch", "An alarm exists for console sign-in without MFA", "low", "Account", "monitoring", "4.2", 2],
  ["CW-003", "CloudWatch", "An alarm exists for root account usage", "medium", "Account", "monitoring", "4.3", 1],
  ["CW-004", "CloudWatch", "An alarm exists for IAM policy changes", "low", "Account", "monitoring", "4.4", 2],
  ["CW-005", "CloudWatch", "An alarm exists for security group changes", "low", "Account", "monitoring", "4.10", 2],
  ["GD-001", "GuardDuty", "GuardDuty is enabled in all regions", "high", "Account", "monitoring", "4.15", 1],
  ["SH-001", "Security Hub", "Security Hub is enabled", "medium", "Account", "monitoring", "4.16", 1],
  ["EKS-001", "EKS", "Cluster API endpoint is not publicly accessible", "high", "EKS cluster", "compute", "5.9", 2],
  ["EKS-002", "EKS", "Control plane logging is enabled", "medium", "EKS cluster", "logging", "3.10", 2],
  ["LMB-001", "Lambda", "Function policy does not allow public invocation", "high", "Lambda function", "compute", "5.10", 1],
  ["LMB-002", "Lambda", "Function uses a supported runtime", "medium", "Lambda function", "compute", "5.11", 2],
  ["ELB-001", "ELB", "Listeners use TLS 1.2 or later", "medium", "Load balancer", "encryption", "2.5.1", 1],
  ["ELB-002", "ELB", "Load balancer access logging is enabled", "low", "Load balancer", "logging", "3.11", 2],
  ["EFS-001", "EFS", "EFS file systems are encrypted at rest", "medium", "EFS file system", "encryption", "2.4.1", 1],
  ["DDB-001", "DynamoDB", "Point-in-time recovery is enabled", "low", "DynamoDB table", "backup", "2.6.1", 2],
  ["BKP-001", "Backup", "Backup plans cover production resources", "medium", "Account", "backup", "2.7.1", 2],
  ["ECR-001", "ECR", "Image scanning on push is enabled", "medium", "ECR repository", "compute", "5.12", 2],
  ["SQS-001", "SQS", "Queues are encrypted at rest", "low", "SQS queue", "encryption", "2.8.1", 2],
  ["SEC-001", "Secrets Manager", "Automatic secret rotation is enabled", "medium", "Secret", "keys", "1.21", 2],
];

const AZURE: Row[] = [
  ["ENT-001", "Entra ID", "MFA is required for all users", "high", "Entra ID tenant", "identity", "1.1.1", 1],
  ["ENT-002", "Entra ID", "Conditional Access requires MFA for administrators", "critical", "Entra ID tenant", "identity", "1.1.2", 1],
  ["ENT-003", "Entra ID", "Guest invitations are restricted to administrators", "low", "Entra ID tenant", "identity", "1.1.3", 2],
  ["ENT-004", "Entra ID", "Users cannot register applications", "medium", "Entra ID tenant", "identity", "1.1.4", 1],
  ["ENT-005", "Entra ID", "Fewer than five Global Administrators are assigned", "medium", "Entra ID tenant", "identity", "1.1.5", 1],
  ["ENT-006", "Entra ID", "No custom subscription owner roles exist", "low", "Subscription", "identity", "1.1.6", 1],
  ["DEF-001", "Defender for Cloud", "Defender for Servers is enabled", "high", "Subscription", "monitoring", "2.1.1", 2],
  ["DEF-002", "Defender for Cloud", "Defender for Storage is enabled", "medium", "Subscription", "monitoring", "2.1.2", 2],
  ["DEF-003", "Defender for Cloud", "Defender for SQL is enabled", "medium", "Subscription", "monitoring", "2.1.3", 2],
  ["DEF-004", "Defender for Cloud", "Defender for Key Vault is enabled", "low", "Subscription", "monitoring", "2.1.4", 2],
  ["DEF-005", "Defender for Cloud", "A security contact email is configured", "low", "Subscription", "monitoring", "2.1.5", 1],
  ["DEF-006", "Defender for Cloud", "Auto provisioning of the monitoring agent is on", "low", "Subscription", "monitoring", "2.1.6", 1],
  ["STG-001", "Storage", "Secure transfer is required", "high", "Storage account", "encryption", "3.1", 1],
  ["STG-002", "Storage", "Anonymous blob access is disabled", "critical", "Storage account", "storage", "3.2", 1],
  ["STG-003", "Storage", "Minimum TLS version is 1.2", "medium", "Storage account", "encryption", "3.3", 1],
  ["STG-004", "Storage", "Infrastructure encryption is enabled", "low", "Storage account", "encryption", "3.4", 2],
  ["STG-005", "Storage", "Soft delete is enabled for blobs", "medium", "Storage account", "backup", "3.5", 1],
  ["STG-006", "Storage", "Storage account keys are rotated within 90 days", "medium", "Storage account", "keys", "3.6", 1],
  ["STG-007", "Storage", "Default network access rule is Deny", "medium", "Storage account", "network", "3.7", 1],
  ["STG-008", "Storage", "Critical data uses customer-managed keys", "low", "Storage account", "encryption", "3.8", 2],
  ["KV-001", "Key Vault", "Purge protection is enabled", "medium", "Key Vault", "keys", "8.1", 1],
  ["KV-002", "Key Vault", "Keys have an expiration date", "medium", "Key Vault", "keys", "8.2", 1],
  ["KV-003", "Key Vault", "Secrets have an expiration date", "medium", "Key Vault", "keys", "8.3", 1],
  ["KV-004", "Key Vault", "Access is limited to private endpoints or the firewall", "medium", "Key Vault", "network", "8.4", 2],
  ["KV-005", "Key Vault", "Key Vault uses the RBAC permission model", "low", "Key Vault", "identity", "8.5", 1],
  ["SQL-001", "SQL", "Auditing is enabled on SQL servers", "medium", "SQL server", "logging", "4.1.1", 1],
  ["SQL-002", "SQL", "Transparent data encryption is enabled", "high", "SQL server", "database", "4.1.2", 1],
  ["SQL-003", "SQL", "Firewall does not allow 0.0.0.0/0", "critical", "SQL server", "network", "4.1.3", 1],
  ["SQL-004", "SQL", "An Entra ID administrator is configured", "medium", "SQL server", "identity", "4.1.4", 1],
  ["SQL-005", "SQL", "Audit retention is longer than 90 days", "low", "SQL server", "logging", "4.1.5", 1],
  ["NSG-001", "Network", "NSGs block RDP from the internet", "critical", "Network security group", "network", "6.1", 1],
  ["NSG-002", "Network", "NSGs block SSH from the internet", "critical", "Network security group", "network", "6.2", 1],
  ["NSG-003", "Network", "NSG flow logs are enabled", "medium", "Network security group", "logging", "6.3", 2],
  ["NSG-004", "Network", "UDP access from the internet is restricted", "medium", "Network security group", "network", "6.4", 1],
  ["VM-001", "Compute", "Managed disks are encrypted", "medium", "Virtual machine", "encryption", "7.1", 1],
  ["VM-002", "Compute", "Only approved VM extensions are installed", "low", "Virtual machine", "compute", "7.2", 1],
  ["VM-003", "Compute", "Endpoint protection is installed", "high", "Virtual machine", "compute", "7.3", 1],
  ["APP-001", "App Service", "Web apps redirect HTTP to HTTPS", "medium", "App Service", "encryption", "9.1", 1],
  ["APP-002", "App Service", "Web apps use TLS 1.2 or later", "medium", "App Service", "encryption", "9.2", 1],
  ["APP-003", "App Service", "FTP deployments are disabled", "low", "App Service", "network", "9.3", 1],
  ["MON-001", "Monitor", "Activity log is exported by a diagnostic setting", "medium", "Subscription", "logging", "5.1.1", 1],
  ["MON-002", "Monitor", "An alert exists for policy assignment changes", "low", "Subscription", "monitoring", "5.2.1", 1],
  ["MON-003", "Monitor", "An alert exists for NSG changes", "low", "Subscription", "monitoring", "5.2.2", 1],
  ["AKS-001", "AKS", "Kubernetes RBAC is enabled", "high", "AKS cluster", "compute", "10.1", 1],
];

const GCP: Row[] = [
  ["IAM-001", "IAM", "Only corporate identities are granted project access", "medium", "Project", "identity", "1.1", 1],
  ["IAM-002", "IAM", "Service accounts have no administrative roles", "high", "Service account", "identity", "1.5", 1],
  ["IAM-003", "IAM", "Users are not granted Service Account User at project level", "medium", "Project", "identity", "1.6", 1],
  ["IAM-004", "IAM", "User-managed service account keys are rotated within 90 days", "medium", "Service account", "keys", "1.7", 1],
  ["IAM-005", "IAM", "Separation of duties is enforced for KMS roles", "low", "Project", "identity", "1.11", 2],
  ["IAM-006", "IAM", "API keys are restricted to specific APIs", "medium", "Project", "keys", "1.14", 1],
  ["IAM-007", "IAM", "Service accounts have no user-managed keys", "high", "Service account", "keys", "1.4", 1],
  ["IAM-008", "IAM", "Essential contacts are configured", "low", "Project", "monitoring", "1.16", 1],
  ["LOG-001", "Logging", "Cloud Audit Logs cover all services and users", "medium", "Project", "logging", "2.1", 1],
  ["LOG-002", "Logging", "A sink exports all log entries", "low", "Project", "logging", "2.2", 1],
  ["LOG-003", "Logging", "Log bucket retention is locked", "low", "Project", "logging", "2.3", 2],
  ["LOG-004", "Logging", "An alert exists for project ownership changes", "low", "Project", "monitoring", "2.4", 1],
  ["LOG-005", "Logging", "An alert exists for audit configuration changes", "low", "Project", "monitoring", "2.5", 1],
  ["LOG-006", "Logging", "Cloud DNS logging is enabled for VPC networks", "low", "VPC network", "logging", "2.12", 1],
  ["STO-001", "Cloud Storage", "Bucket is not anonymously or publicly accessible", "critical", "Cloud Storage bucket", "storage", "5.1", 1],
  ["STO-002", "Cloud Storage", "Uniform bucket-level access is enabled", "medium", "Cloud Storage bucket", "storage", "5.2", 2],
  ["STO-003", "Cloud Storage", "Log buckets have a retention policy", "low", "Cloud Storage bucket", "logging", "5.3", 2],
  ["STO-004", "Cloud Storage", "Buckets use customer-managed encryption keys", "low", "Cloud Storage bucket", "encryption", "5.4", 2],
  ["CE-001", "Compute Engine", "Instances do not use the default service account", "medium", "Compute instance", "identity", "4.1", 1],
  ["CE-002", "Compute Engine", "Project-wide SSH keys are blocked", "medium", "Compute instance", "compute", "4.3", 1],
  ["CE-003", "Compute Engine", "OS Login is enabled", "medium", "Compute instance", "identity", "4.4", 1],
  ["CE-004", "Compute Engine", "Serial port access is disabled", "medium", "Compute instance", "compute", "4.5", 1],
  ["CE-005", "Compute Engine", "Shielded VM is enabled", "low", "Compute instance", "compute", "4.8", 2],
  ["CE-006", "Compute Engine", "Instances have no public IP address", "high", "Compute instance", "network", "4.9", 2],
  ["CE-007", "Compute Engine", "IP forwarding is disabled", "low", "Compute instance", "network", "4.6", 1],
  ["CE-008", "Compute Engine", "Confidential Computing is enabled for sensitive workloads", "low", "Compute instance", "encryption", "4.11", 2],
  ["NET-001", "VPC", "Firewall rules block SSH from the internet", "critical", "Firewall rule", "network", "3.6", 2],
  ["NET-002", "VPC", "Firewall rules block RDP from the internet", "critical", "Firewall rule", "network", "3.7", 2],
  ["NET-003", "VPC", "The default network has been removed", "medium", "VPC network", "network", "3.1", 2],
  ["NET-004", "VPC", "VPC flow logs are enabled for every subnet", "low", "VPC network", "logging", "3.8", 1],
  ["SQL-001", "Cloud SQL", "Instance is not open to 0.0.0.0/0", "critical", "Cloud SQL instance", "network", "6.5", 1],
  ["SQL-002", "Cloud SQL", "Instance requires SSL connections", "high", "Cloud SQL instance", "encryption", "6.4", 1],
  ["SQL-003", "Cloud SQL", "Automated backups are enabled", "medium", "Cloud SQL instance", "backup", "6.7", 1],
  ["SQL-004", "Cloud SQL", "Instance has no public IP address", "medium", "Cloud SQL instance", "network", "6.6", 2],
  ["SQL-005", "Cloud SQL", "Database flags enable connection and statement logging", "low", "Cloud SQL instance", "logging", "6.2", 1],
  ["GKE-001", "GKE", "Control plane access is limited to authorized networks", "high", "GKE cluster", "compute", "7.1", 1],
  ["GKE-002", "GKE", "Workload Identity is enabled", "medium", "GKE cluster", "identity", "7.2", 1],
  ["KMS-001", "Cloud KMS", "KMS keys are rotated within 90 days", "medium", "KMS key", "keys", "1.10", 1],
  ["KMS-002", "Cloud KMS", "KMS keys are not publicly accessible", "critical", "KMS key", "keys", "1.9", 1],
  ["BQ-001", "BigQuery", "Dataset is not publicly accessible", "critical", "BigQuery dataset", "storage", "7.3", 1],
  ["BQ-002", "BigQuery", "Datasets use a customer-managed default key", "low", "BigQuery dataset", "encryption", "7.4", 2],
];

const CATEGORY_RATIONALE: Record<CheckCategory, string> = {
  identity: "Weak identity controls are the most common path to account takeover. This check confirms access is granted deliberately and protected by strong authentication.",
  keys: "Long-lived or unmanaged credentials and keys widen the window for misuse. Rotation and expiry limit the impact of a leaked secret.",
  logging: "Auditors and incident responders depend on complete, tamper-evident logs. This check confirms the activity record exists and is protected.",
  encryption: "Encryption in transit and at rest protects data if storage or network traffic is exposed.",
  network: "Exposed administration ports and open network rules are routinely scanned and attacked from the internet.",
  storage: "Publicly reachable storage is a leading cause of data exposure. Access should be private by default.",
  monitoring: "Detection services and alerts give the team a timely signal when configuration or behaviour changes.",
  backup: "Recoverable data protects availability commitments and limits the impact of deletion or ransomware.",
  compute: "Hardened workloads reduce the attack surface available to an intruder who reaches the instance or cluster.",
  database: "Databases hold the most sensitive records; they should be encrypted, private and maintained.",
};

const SOURCE: Record<Provider, (c: CheckCategory) => string> = {
  aws: (c) => (c === "monitoring" || c === "identity" ? "Security Hub control" : "AWS Config rule"),
  azure: () => "Azure Policy definition",
  gcp: () => "Security Command Center finding",
};

function kebab(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48);
}

function build(provider: Provider, prefix: string, rows: Row[]): Check[] {
  return rows.map(([id, service, title, severity, resourceType, category, cisRef, level]) => ({
    id: `AT-${prefix}-${id}`,
    provider,
    service,
    title,
    rationale: CATEGORY_RATIONALE[category],
    severity,
    resourceType,
    category,
    source: SOURCE[provider](category),
    sourceRef: provider === "gcp" ? kebab(title).toUpperCase().replace(/-/g, "_") : kebab(title),
    remediation: !["Account", "Entra ID tenant", "Project", "Subscription"].includes(resourceType) || ["IAM-003", "IAM-004", "S3-007", "EC2-001", "IAM-011", "CFG-001", "GD-001", "SH-001", "DEF-001", "DEF-002", "DEF-003", "DEF-004", "MON-001", "LOG-001"].includes(id),
    cisRef,
    cisLevel: level,
  }));
}

export const CHECKS: Check[] = [...build("aws", "AWS", AWS), ...build("azure", "AZ", AZURE), ...build("gcp", "GCP", GCP)];

const SOC2: [string, string, string][] = [
  ["CC1.1", "Commitment to integrity and ethical values", "Control environment"],
  ["CC1.2", "Board independence and oversight", "Control environment"],
  ["CC1.3", "Structures, reporting lines and authorities", "Control environment"],
  ["CC1.4", "Commitment to competence", "Control environment"],
  ["CC1.5", "Accountability for internal control", "Control environment"],
  ["CC2.1", "Quality information supports internal control", "Communication and information"],
  ["CC2.2", "Internal communication of objectives and responsibilities", "Communication and information"],
  ["CC2.3", "Communication with external parties", "Communication and information"],
  ["CC3.1", "Objectives specified to identify risks", "Risk assessment"],
  ["CC3.2", "Risks identified and analysed", "Risk assessment"],
  ["CC3.3", "Fraud risk considered", "Risk assessment"],
  ["CC3.4", "Significant changes identified and assessed", "Risk assessment"],
  ["CC4.1", "Ongoing and separate evaluations of controls", "Monitoring activities"],
  ["CC4.2", "Deficiencies communicated and corrected", "Monitoring activities"],
  ["CC5.1", "Control activities selected to mitigate risk", "Control activities"],
  ["CC5.2", "General controls over technology", "Control activities"],
  ["CC5.3", "Policies and procedures deployed", "Control activities"],
  ["CC6.1", "Logical access security over protected assets", "Logical and physical access"],
  ["CC6.2", "User registration and authorization", "Logical and physical access"],
  ["CC6.3", "Role-based access and least privilege", "Logical and physical access"],
  ["CC6.4", "Physical access restricted", "Logical and physical access"],
  ["CC6.5", "Assets disposed of securely", "Logical and physical access"],
  ["CC6.6", "Protection against threats from outside system boundaries", "Logical and physical access"],
  ["CC6.7", "Transmission and movement of information restricted", "Logical and physical access"],
  ["CC6.8", "Unauthorized or malicious software prevented or detected", "Logical and physical access"],
  ["CC7.1", "Configuration and vulnerability monitoring", "System operations"],
  ["CC7.2", "Anomalies and security events monitored", "System operations"],
  ["CC7.3", "Security events evaluated", "System operations"],
  ["CC7.4", "Incident response executed", "System operations"],
  ["CC7.5", "Recovery from incidents", "System operations"],
  ["CC8.1", "Changes authorized, tested and approved", "Change management"],
  ["CC9.1", "Business disruption risk mitigated", "Risk mitigation"],
  ["CC9.2", "Vendor and business partner risk managed", "Risk mitigation"],
];

const ISO: [string, string][] = [
  ["5.1", "Policies for information security"], ["5.2", "Information security roles and responsibilities"], ["5.3", "Segregation of duties"], ["5.4", "Management responsibilities"], ["5.5", "Contact with authorities"], ["5.6", "Contact with special interest groups"], ["5.7", "Threat intelligence"], ["5.8", "Information security in project management"], ["5.9", "Inventory of information and other associated assets"], ["5.10", "Acceptable use of information and other associated assets"], ["5.11", "Return of assets"], ["5.12", "Classification of information"], ["5.13", "Labelling of information"], ["5.14", "Information transfer"], ["5.15", "Access control"], ["5.16", "Identity management"], ["5.17", "Authentication information"], ["5.18", "Access rights"], ["5.19", "Information security in supplier relationships"], ["5.20", "Addressing information security within supplier agreements"], ["5.21", "Managing information security in the ICT supply chain"], ["5.22", "Monitoring, review and change management of supplier services"], ["5.23", "Information security for use of cloud services"], ["5.24", "Information security incident management planning and preparation"], ["5.25", "Assessment and decision on information security events"], ["5.26", "Response to information security incidents"], ["5.27", "Learning from information security incidents"], ["5.28", "Collection of evidence"], ["5.29", "Information security during disruption"], ["5.30", "ICT readiness for business continuity"], ["5.31", "Legal, statutory, regulatory and contractual requirements"], ["5.32", "Intellectual property rights"], ["5.33", "Protection of records"], ["5.34", "Privacy and protection of personal information"], ["5.35", "Independent review of information security"], ["5.36", "Compliance with policies, rules and standards"], ["5.37", "Documented operating procedures"],
  ["6.1", "Screening"], ["6.2", "Terms and conditions of employment"], ["6.3", "Information security awareness, education and training"], ["6.4", "Disciplinary process"], ["6.5", "Responsibilities after termination or change of employment"], ["6.6", "Confidentiality or non-disclosure agreements"], ["6.7", "Remote working"], ["6.8", "Information security event reporting"],
  ["7.1", "Physical security perimeters"], ["7.2", "Physical entry"], ["7.3", "Securing offices, rooms and facilities"], ["7.4", "Physical security monitoring"], ["7.5", "Protecting against physical and environmental threats"], ["7.6", "Working in secure areas"], ["7.7", "Clear desk and clear screen"], ["7.8", "Equipment siting and protection"], ["7.9", "Security of assets off-premises"], ["7.10", "Storage media"], ["7.11", "Supporting utilities"], ["7.12", "Cabling security"], ["7.13", "Equipment maintenance"], ["7.14", "Secure disposal or re-use of equipment"],
  ["8.1", "User endpoint devices"], ["8.2", "Privileged access rights"], ["8.3", "Information access restriction"], ["8.4", "Access to source code"], ["8.5", "Secure authentication"], ["8.6", "Capacity management"], ["8.7", "Protection against malware"], ["8.8", "Management of technical vulnerabilities"], ["8.9", "Configuration management"], ["8.10", "Information deletion"], ["8.11", "Data masking"], ["8.12", "Data leakage prevention"], ["8.13", "Information backup"], ["8.14", "Redundancy of information processing facilities"], ["8.15", "Logging"], ["8.16", "Monitoring activities"], ["8.17", "Clock synchronization"], ["8.18", "Use of privileged utility programs"], ["8.19", "Installation of software on operational systems"], ["8.20", "Networks security"], ["8.21", "Security of network services"], ["8.22", "Segregation of networks"], ["8.23", "Web filtering"], ["8.24", "Use of cryptography"], ["8.25", "Secure development life cycle"], ["8.26", "Application security requirements"], ["8.27", "Secure system architecture and engineering principles"], ["8.28", "Secure coding"], ["8.29", "Security testing in development and acceptance"], ["8.30", "Outsourced development"], ["8.31", "Separation of development, test and production environments"], ["8.32", "Change management"], ["8.33", "Test information"], ["8.34", "Protection of information systems during audit testing"],
];
const ISO_THEME: Record<string, string> = { "5": "Organizational controls", "6": "People controls", "7": "Physical controls", "8": "Technological controls" };

// Category -> framework control refs. Mapping is simplified and documented in the README.
export const SOC2_MAP: Record<CheckCategory, string[]> = {
  identity: ["CC6.1", "CC6.2", "CC6.3"],
  keys: ["CC6.1"],
  logging: ["CC7.2", "CC4.1"],
  monitoring: ["CC7.2", "CC7.3", "CC4.1"],
  encryption: ["CC6.1", "CC6.7"],
  storage: ["CC6.1", "CC6.7"],
  network: ["CC6.6"],
  backup: ["CC7.5", "CC9.1"],
  compute: ["CC6.8", "CC7.1", "CC8.1"],
  database: ["CC6.1", "CC6.7"],
};
export const ISO_MAP: Record<CheckCategory, string[]> = {
  identity: ["5.15", "5.16", "5.18", "8.2", "8.5"],
  keys: ["5.17", "8.24"],
  logging: ["8.15"],
  monitoring: ["8.16"],
  encryption: ["8.24"],
  storage: ["8.3"],
  network: ["8.20", "8.21", "8.22"],
  backup: ["8.13", "8.14"],
  compute: ["8.7", "8.8", "8.9"],
  database: ["8.3", "8.24"],
};

function mapped(map: Record<CheckCategory, string[]>, ref: string) {
  return CHECKS.filter((c) => map[c.category].includes(ref)).map((c) => c.id);
}

function cisControls(key: FrameworkKey, provider: Provider, label: string): Control[] {
  const byRef = new Map<string, Check[]>();
  for (const c of CHECKS.filter((c) => c.provider === provider)) {
    const arr = byRef.get(c.cisRef) ?? [];
    arr.push(c);
    byRef.set(c.cisRef, arr);
  }
  const sections: Record<string, string> = provider === "aws"
    ? { "1": "Identity and access management", "2": "Storage", "3": "Logging", "4": "Monitoring", "5": "Networking" }
    : provider === "azure"
      ? { "1": "Identity", "2": "Defender for Cloud", "3": "Storage accounts", "4": "Database services", "5": "Logging and monitoring", "6": "Networking", "7": "Virtual machines", "8": "Key Vault", "9": "App Service", "10": "Containers" }
      : { "1": "Identity and access management", "2": "Logging and monitoring", "3": "Networking", "4": "Virtual machines", "5": "Storage", "6": "Cloud SQL", "7": "Containers and data" };
  return [...byRef.entries()]
    .sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }))
    .map(([ref, cs]) => ({
      id: `${key}:${ref}`,
      framework: key,
      ref,
      title: cs[0].title,
      domain: sections[ref.split(".")[0]] ?? label,
      automated: true,
      level: cs[0].cisLevel,
      checkIds: cs.map((c) => c.id),
    }));
}

export const CONTROLS: Control[] = [
  ...SOC2.map(([ref, title, domain]) => {
    const checkIds = mapped(SOC2_MAP, ref);
    return { id: `SOC2:${ref}`, framework: "SOC2" as const, ref, title, domain, automated: checkIds.length > 0, checkIds };
  }),
  ...ISO.map(([ref, title]) => {
    const checkIds = mapped(ISO_MAP, ref);
    return { id: `ISO27001:A.${ref}`, framework: "ISO27001" as const, ref: `A.${ref}`, title, domain: ISO_THEME[ref.split(".")[0]], automated: checkIds.length > 0, checkIds };
  }),
  ...cisControls("CIS-AWS", "aws", "CIS AWS"),
  ...cisControls("CIS-AZ", "azure", "CIS Azure"),
  ...cisControls("CIS-GCP", "gcp", "CIS GCP"),
];
