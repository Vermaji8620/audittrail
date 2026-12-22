import type { Provider } from "@/types";

export const REGIONS: Record<Provider, string[]> = {
  aws: ["us-east-1", "us-east-2", "us-west-2", "eu-west-1", "eu-central-1", "ap-southeast-2"],
  azure: ["westeurope", "northeurope", "eastus", "westus2", "uksouth"],
  gcp: ["us-central1", "us-east1", "europe-west1", "europe-west4", "asia-southeast1"],
};

export const PROVIDER_FIELDS: Record<Provider, { idLabel: string; idPlaceholder: string; idPattern: RegExp; idError: string; refLabel: string; refPlaceholder: (id: string) => string }> = {
  aws: { idLabel: "AWS account ID", idPlaceholder: "123456789012", idPattern: /^\d{12}$/, idError: "An AWS account ID is 12 digits.", refLabel: "Scanner role ARN", refPlaceholder: (id) => `arn:aws:iam::${id}:role/AuditTrailScanner` },
  azure: { idLabel: "Subscription ID", idPlaceholder: "8f2d6c1a-4b3e-4d2f-9a7c-1e2b3c4d5e6f", idPattern: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, idError: "Enter the subscription ID as a GUID.", refLabel: "Entra tenant ID", refPlaceholder: () => "Directory (tenant) ID" },
  gcp: { idLabel: "Project ID", idPlaceholder: "payments-prod-4821", idPattern: /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/, idError: "Enter a valid project ID.", refLabel: "Scanner service account", refPlaceholder: (id) => `audittrail-scanner@${id}.iam.gserviceaccount.com` },
};

/** Read-only access snippet the customer applies in their own cloud. */
export function connectionSnippet(provider: Provider, id: string, org: string, externalId = "at-<generated>") {
  const slug = org.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "org";
  if (provider === "aws") return `# Read-only cross-account role for AuditTrail (account ${id})
resource "aws_iam_role" "audittrail_scanner" {
  name = "AuditTrailScanner"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { AWS = "arn:aws:iam::<AUDITTRAIL_ACCOUNT_ID>:root" }
      Action    = "sts:AssumeRole"
      Condition = { StringEquals = { "sts:ExternalId" = "${externalId}" } }
    }]
  })
}

resource "aws_iam_role_policy_attachment" "security_audit" {
  role       = aws_iam_role.audittrail_scanner.name
  policy_arn = "arn:aws:iam::aws:policy/SecurityAudit"
}`;
  if (provider === "azure") return `# Read-only service principal for AuditTrail (subscription ${id})
az ad sp create-for-rbac \\
  --name "audittrail-${slug}" \\
  --role "Reader" \\
  --scopes "/subscriptions/${id}"

az role assignment create \\
  --assignee "<APP_ID_FROM_OUTPUT>" \\
  --role "Security Reader" \\
  --scope "/subscriptions/${id}"`;
  return `# Read-only service account for AuditTrail (project ${id})
gcloud iam service-accounts create audittrail-scanner --project ${id}

for role in roles/viewer roles/iam.securityReviewer roles/cloudasset.viewer; do
  gcloud projects add-iam-policy-binding ${id} \\
    --member "serviceAccount:audittrail-scanner@${id}.iam.gserviceaccount.com" \\
    --role "$role"
done`;
}
