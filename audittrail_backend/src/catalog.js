import { readFileSync } from 'node:fs';

const catalogue=JSON.parse(readFileSync(new URL('./catalog-data.json',import.meta.url),'utf8'));
export const CATALOG_VERSION=catalogue.version;
export const FRAMEWORKS=catalogue.frameworks;
export const CONTROLS=catalogue.controls;
export const CHECKS=catalogue.checks;

export function matchesResource(check, account, resource) {
  return Boolean(resource?.id && check.provider === account.provider &&
    resource.tenantId === account.tenantId && resource.accountId === account.id &&
    resource.type === check.resourceType);
}
