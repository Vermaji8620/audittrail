// Remediation script templates. Scripts are generated for the engineer to review and run in their own pipeline;
// AuditTrail never applies changes to customer clouds.
import type { CloudAccount, Check, RemediationFormat, Resource } from "../types";

export const FORMAT_LABEL: Record<RemediationFormat, string> = { terraform: "Terraform", aws_cli: "AWS CLI", az_cli: "Azure CLI", gcloud: "gcloud" };
export const FORMAT_EXT: Record<RemediationFormat, string> = { terraform: "tf", aws_cli: "sh", az_cli: "sh", gcloud: "sh" };
export function formatsFor(provider: Check["provider"]): RemediationFormat[] {
  return provider === "aws" ? ["terraform", "aws_cli"] : provider === "azure" ? ["terraform", "az_cli"] : ["terraform", "gcloud"];
}

const slug = (s: string) => s.replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_|_$/g, "").toLowerCase().slice(0, 40) || "resource";
const lastSeg = (id: string) => id.split(/[/:]/).filter(Boolean).pop() ?? id;

type Gen = (r: Resource, a: CloudAccount) => string;
interface Tpl { tf?: Gen; cli?: Gen }

const T: Record<string, Tpl> = {
  "AT-AWS-S3-001": {
    tf: (r) => `resource "aws_s3_bucket_public_access_block" "${slug(r.name)}" {\n  bucket                  = "${r.name}"\n  block_public_acls       = true\n  block_public_policy     = true\n  ignore_public_acls      = true\n  restrict_public_buckets = true\n}`,
    cli: (r) => `aws s3api put-public-access-block --bucket ${r.name} \\\n  --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true`,
  },
  "AT-AWS-S3-008": {
    tf: (r) => `resource "aws_s3_bucket_acl" "${slug(r.name)}" {\n  bucket = "${r.name}"\n  acl    = "private"\n}`,
    cli: (r) => `aws s3api put-bucket-acl --bucket ${r.name} --acl private`,
  },
  "AT-AWS-S3-005": {
    tf: (r) => `resource "aws_s3_bucket_versioning" "${slug(r.name)}" {\n  bucket = "${r.name}"\n  versioning_configuration {\n    status = "Enabled"\n  }\n}`,
    cli: (r) => `aws s3api put-bucket-versioning --bucket ${r.name} --versioning-configuration Status=Enabled`,
  },
  "AT-AWS-S3-011": {
    tf: (r, a) => `resource "aws_s3_bucket_logging" "${slug(r.name)}" {\n  bucket        = "${r.name}"\n  target_bucket = "${a.name}-access-logs"\n  target_prefix = "s3/${r.name}/"\n}`,
    cli: (r, a) => `aws s3api put-bucket-logging --bucket ${r.name} \\\n  --bucket-logging-status '{"LoggingEnabled":{"TargetBucket":"${a.name}-access-logs","TargetPrefix":"s3/${r.name}/"}}'`,
  },
  "AT-AWS-S3-004": {
    tf: (r) => `resource "aws_s3_bucket_server_side_encryption_configuration" "${slug(r.name)}" {\n  bucket = "${r.name}"\n  rule {\n    apply_server_side_encryption_by_default {\n      sse_algorithm     = "aws:kms"\n      kms_master_key_id = var.s3_kms_key_arn\n    }\n  }\n}`,
    cli: (r) => `aws s3api put-bucket-encryption --bucket ${r.name} \\\n  --server-side-encryption-configuration '{"Rules":[{"ApplyServerSideEncryptionByDefault":{"SSEAlgorithm":"aws:kms","KMSMasterKeyID":"'"$S3_KMS_KEY_ARN"'"}}]}'`,
  },
  "AT-AWS-EC2-021": {
    tf: (r) => `# Remove the 0.0.0.0/0 rule on port 22 from ${r.name} and allow SSH only from the bastion range.\nresource "aws_vpc_security_group_ingress_rule" "${slug(r.name)}_ssh" {\n  security_group_id = "${lastSeg(r.id)}"\n  ip_protocol       = "tcp"\n  from_port         = 22\n  to_port           = 22\n  cidr_ipv4         = var.bastion_cidr\n}`,
    cli: (r) => `aws ec2 revoke-security-group-ingress --group-id ${lastSeg(r.id)} \\\n  --protocol tcp --port 22 --cidr 0.0.0.0/0`,
  },
  "AT-AWS-EC2-009": {
    tf: (r) => `# Remove the 0.0.0.0/0 rule on port 3389 from ${r.name}.\nresource "aws_vpc_security_group_ingress_rule" "${slug(r.name)}_rdp" {\n  security_group_id = "${lastSeg(r.id)}"\n  ip_protocol       = "tcp"\n  from_port         = 3389\n  to_port           = 3389\n  cidr_ipv4         = var.admin_cidr\n}`,
    cli: (r) => `aws ec2 revoke-security-group-ingress --group-id ${lastSeg(r.id)} \\\n  --protocol tcp --port 3389 --cidr 0.0.0.0/0`,
  },
  "AT-AWS-EC2-003": {
    tf: (r) => `# In the aws_instance resource that manages ${lastSeg(r.id)}\nmetadata_options {\n  http_endpoint = "enabled"\n  http_tokens   = "required"\n}`,
    cli: (r) => `aws ec2 modify-instance-metadata-options --instance-id ${lastSeg(r.id)} \\\n  --http-tokens required --http-endpoint enabled`,
  },
  "AT-AWS-EC2-005": {
    cli: (r) => `aws ec2 modify-snapshot-attribute --snapshot-id ${lastSeg(r.id)} \\\n  --attribute createVolumePermission --operation-type remove --group-names all`,
  },
  "AT-AWS-EC2-007": {
    tf: (r) => `resource "aws_flow_log" "${slug(r.name)}" {\n  vpc_id               = "${lastSeg(r.id)}"\n  traffic_type         = "ALL"\n  log_destination_type = "cloud-watch-logs"\n  log_destination      = var.flow_log_group_arn\n  iam_role_arn         = var.flow_log_role_arn\n}`,
    cli: (r) => `aws ec2 create-flow-logs --resource-type VPC --resource-ids ${lastSeg(r.id)} \\\n  --traffic-type ALL --log-destination-type cloud-watch-logs \\\n  --log-group-name /vpc/flow-logs --deliver-logs-permission-arn "$FLOW_LOG_ROLE_ARN"`,
  },
  "AT-AWS-CT-003": {
    tf: (r) => `# In the aws_cloudtrail resource "${r.name}"\nenable_log_file_validation = true`,
    cli: (r) => `aws cloudtrail update-trail --name ${r.name} --enable-log-file-validation`,
  },
  "AT-AWS-CT-001": {
    tf: (r) => `# In the aws_cloudtrail resource "${r.name}"\nis_multi_region_trail = true`,
    cli: (r) => `aws cloudtrail update-trail --name ${r.name} --is-multi-region-trail`,
  },
  "AT-AWS-IAM-012": {
    cli: (r) => `# Create a new key, update the consumer, then deactivate and delete the old key.\naws iam create-access-key --user-name ${lastSeg(r.id)}\naws iam list-access-keys --user-name ${lastSeg(r.id)}\n# aws iam update-access-key --user-name ${lastSeg(r.id)} --access-key-id <OLD_KEY_ID> --status Inactive\n# aws iam delete-access-key --user-name ${lastSeg(r.id)} --access-key-id <OLD_KEY_ID>`,
  },
  "AT-AWS-IAM-007": {
    cli: (r) => `aws iam list-access-keys --user-name ${lastSeg(r.id)}\n# For each key unused for 45 days:\n# aws iam update-access-key --user-name ${lastSeg(r.id)} --access-key-id <KEY_ID> --status Inactive`,
  },
  "AT-AWS-IAM-003": {
    tf: () => `resource "aws_iam_account_password_policy" "strict" {\n  minimum_password_length        = 14\n  password_reuse_prevention      = 24\n  require_symbols                = true\n  require_numbers                = true\n  allow_users_to_change_password = true\n}`,
    cli: () => `aws iam update-account-password-policy --minimum-password-length 14 --password-reuse-prevention 24`,
  },
  "AT-AWS-EC2-002": {
    cli: (r) => `# EBS volumes can't be encrypted in place. Snapshot, copy with encryption, and replace ${lastSeg(r.id)}.\naws ec2 create-snapshot --volume-id ${lastSeg(r.id)} --description "pre-encryption"\n# aws ec2 copy-snapshot --source-snapshot-id <SNAP_ID> --source-region ${r.region} --encrypted --kms-key-id "$EBS_KMS_KEY_ARN"`,
  },
  "AT-AWS-EC2-001": {
    tf: () => `resource "aws_ebs_encryption_by_default" "this" {\n  enabled = true\n}`,
    cli: (r) => `aws ec2 enable-ebs-encryption-by-default --region ${r.region === "global" ? "us-east-1" : r.region}`,
  },
  "AT-AWS-RDS-002": {
    tf: (r) => `# In the aws_db_instance resource "${r.name}"\npublicly_accessible = false`,
    cli: (r) => `aws rds modify-db-instance --db-instance-identifier ${r.name} --no-publicly-accessible --apply-immediately`,
  },
  "AT-AWS-RDS-003": {
    tf: (r) => `# In the aws_db_instance resource "${r.name}"\nbackup_retention_period = 14`,
    cli: (r) => `aws rds modify-db-instance --db-instance-identifier ${r.name} --backup-retention-period 14 --apply-immediately`,
  },
  "AT-AWS-KMS-001": {
    tf: () => `# In the aws_kms_key resource\nenable_key_rotation = true`,
    cli: (r) => `aws kms enable-key-rotation --key-id ${lastSeg(r.id)}`,
  },
  "AT-AWS-GD-001": {
    tf: () => `resource "aws_guardduty_detector" "this" {\n  enable = true\n}`,
    cli: (r) => `aws guardduty create-detector --enable --region ${r.region === "global" ? "us-east-1" : r.region}`,
  },
  "AT-AZ-STG-001": {
    tf: (r) => `# In the azurerm_storage_account resource "${r.name}"\nhttps_traffic_only_enabled = true`,
    cli: (r) => `az storage account update --ids "${r.id}" --https-only true`,
  },
  "AT-AZ-STG-002": {
    tf: (r) => `# In the azurerm_storage_account resource "${r.name}"\nallow_nested_items_to_be_public = false`,
    cli: (r) => `az storage account update --ids "${r.id}" --allow-blob-public-access false`,
  },
  "AT-AZ-STG-003": {
    tf: (r) => `# In the azurerm_storage_account resource "${r.name}"\nmin_tls_version = "TLS1_2"`,
    cli: (r) => `az storage account update --ids "${r.id}" --min-tls-version TLS1_2`,
  },
  "AT-AZ-NSG-001": {
    cli: (r) => `az network nsg rule list --ids "${r.id}" -o table\n# Delete or restrict the rule that allows 3389 from Internet:\n# az network nsg rule delete --resource-group <RG> --nsg-name ${r.name} --name <RULE_NAME>`,
  },
  "AT-AZ-NSG-002": {
    cli: (r) => `az network nsg rule list --ids "${r.id}" -o table\n# Delete or restrict the rule that allows 22 from Internet:\n# az network nsg rule delete --resource-group <RG> --nsg-name ${r.name} --name <RULE_NAME>`,
  },
  "AT-AZ-SQL-001": {
    cli: (r) => `az sql server audit-policy update --ids "${r.id}" --state Enabled --lats Enabled --lawri "$LOG_ANALYTICS_WORKSPACE_ID"`,
  },
  "AT-AZ-SQL-003": {
    cli: (r) => `az sql server firewall-rule list --ids "${r.id}" -o table\n# az sql server firewall-rule delete --resource-group <RG> --server ${r.name} --name AllowAll`,
  },
  "AT-AZ-KV-001": {
    tf: (r) => `# In the azurerm_key_vault resource "${r.name}"\npurge_protection_enabled = true`,
    cli: (r) => `az keyvault update --name ${r.name} --enable-purge-protection true`,
  },
  "AT-AZ-APP-001": {
    tf: (r) => `# In the azurerm_linux_web_app resource "${r.name}"\nhttps_only = true`,
    cli: (r) => `az webapp update --ids "${r.id}" --https-only true`,
  },
  "AT-AZ-APP-002": {
    cli: (r) => `az webapp config set --ids "${r.id}" --min-tls-version 1.2`,
  },
  "AT-AZ-APP-003": {
    cli: (r) => `az webapp config set --ids "${r.id}" --ftps-state Disabled`,
  },
  "AT-GCP-STO-001": {
    tf: (r) => `resource "google_storage_bucket_iam_binding" "${slug(r.name)}_no_public" {\n  bucket  = "${lastSeg(r.id)}"\n  role    = "roles/storage.objectViewer"\n  members = [] # remove allUsers and allAuthenticatedUsers\n}`,
    cli: (r) => `gcloud storage buckets remove-iam-policy-binding gs://${lastSeg(r.id)} --member=allUsers --role=roles/storage.objectViewer\ngcloud storage buckets update gs://${lastSeg(r.id)} --public-access-prevention`,
  },
  "AT-GCP-STO-002": {
    cli: (r) => `gcloud storage buckets update gs://${lastSeg(r.id)} --uniform-bucket-level-access`,
  },
  "AT-GCP-NET-001": {
    cli: (r) => `gcloud compute firewall-rules update ${r.name} --source-ranges="$IAP_RANGE"   # 35.235.240.0/20 for IAP TCP forwarding`,
  },
  "AT-GCP-NET-002": {
    cli: (r) => `gcloud compute firewall-rules delete ${r.name}`,
  },
  "AT-GCP-CE-003": {
    cli: (r, a) => `gcloud compute instances add-metadata ${r.name} --project ${a.nativeId} --metadata enable-oslogin=TRUE`,
  },
  "AT-GCP-CE-004": {
    cli: (r, a) => `gcloud compute instances add-metadata ${r.name} --project ${a.nativeId} --metadata serial-port-enable=FALSE`,
  },
  "AT-GCP-CE-002": {
    cli: (r, a) => `gcloud compute instances add-metadata ${r.name} --project ${a.nativeId} --metadata block-project-ssh-keys=TRUE`,
  },
  "AT-GCP-SQL-002": {
    cli: (r, a) => `gcloud sql instances patch ${r.name} --project ${a.nativeId} --ssl-mode=ENCRYPTED_ONLY`,
  },
  "AT-GCP-SQL-003": {
    cli: (r, a) => `gcloud sql instances patch ${r.name} --project ${a.nativeId} --backup-start-time=02:00`,
  },
  "AT-GCP-IAM-007": {
    cli: (r, a) => `gcloud iam service-accounts keys list --iam-account=${lastSeg(r.id)} --managed-by=user --project ${a.nativeId}\n# gcloud iam service-accounts keys delete <KEY_ID> --iam-account=${lastSeg(r.id)}`,
  },
  "AT-GCP-KMS-001": {
    cli: (r) => `gcloud kms keys update ${r.name} --location ${r.region} --keyring core --rotation-period 90d --next-rotation-time "$(date -u -d '+1 day' +%Y-%m-%dT%H:%M:%SZ)"`,
  },
};

function generic(check: Check, r: Resource, a: CloudAccount, format: RemediationFormat) {
  const header = `# ${check.id}: ${check.title}\n# Resource: ${r.id}`;
  if (format === "terraform") return `${header}\n# Update the Terraform resource that manages ${r.name} so it satisfies this check,\n# then run terraform plan and review the change before applying.`;
  if (format === "aws_cli") return `${header}\n# Inspect the current configuration:\naws configservice get-resource-config-history --resource-type "${r.type}" --resource-id "${lastSeg(r.id)}" --limit 1`;
  if (format === "az_cli") return `${header}\n# Inspect the current configuration:\naz resource show --ids "${r.id}"`;
  return `${header}\n# Inspect the current configuration:\ngcloud asset search-all-resources --scope=projects/${a.nativeId} --query="name:${lastSeg(r.id)}"`;
}

export function hasTemplate(checkId: string) { return Boolean(T[checkId]); }

export function buildScript(check: Check, items: { resource: Resource; account: CloudAccount }[], format: RemediationFormat): string {
  const tpl = T[check.id];
  const intro = format === "terraform"
    ? `# AuditTrail remediation · ${check.id}\n# ${check.title}\n# Review in a pull request, then apply through your normal Terraform workflow.\n`
    : `#!/usr/bin/env bash\n# AuditTrail remediation · ${check.id}\n# ${check.title}\n# Review before running. Requires credentials with permission to change these resources.\nset -euo pipefail\n`;
  const blocks = items.map(({ resource, account }) => {
    const gen = format === "terraform" ? tpl?.tf : tpl?.cli;
    const body = gen ? gen(resource, account) : generic(check, resource, account, format);
    return `\n# ${account.name} · ${resource.name}\n${body}\n`;
  });
  return intro + blocks.join("");
}
