export const ROLES=['owner','compliance_manager','security_engineer','cloud_engineer','auditor','viewer'];

// Route capabilities follow the product role hierarchy in the demo brief.
// Cloud engineers receive the Team member's assigned-work limits; viewers
// retain read-only access but may submit sample evidence as the brief allows.
const permissions={
  owner:new Set(['dashboard.view','accounts.read','accounts.manage','scans.read','scans.run','findings.view','findings.assign','findings.status','frameworks.view','checks.view','checks.configure','remediation.generate','remediation.apply','exceptions.request','exceptions.decide','evidence.read','evidence.review','evidence.add','evidence.remove','packages.manage','packages.share','packages.view','reports.export','reports.finalize','users.manage','settings.manage','activity.view','view_as']),
  compliance_manager:new Set(['dashboard.view','accounts.read','scans.read','findings.view','frameworks.view','checks.view','checks.configure','exceptions.request','exceptions.decide','evidence.read','evidence.review','evidence.add','packages.manage','packages.share','packages.view','reports.export','reports.finalize','activity.view']),
  security_engineer:new Set(['dashboard.view','accounts.read','scans.read','scans.run','findings.view','findings.assign','findings.status','frameworks.view','checks.view','remediation.generate','remediation.apply','exceptions.request','evidence.read','evidence.add','packages.view','reports.export','activity.view']),
  cloud_engineer:new Set(['accounts.read_own','scans.read_own','scans.run_own','findings.view_own','findings.status_own','frameworks.view','checks.view','remediation.generate_own','remediation.apply_own','exceptions.request_own','evidence.read_own','evidence.add']),
  auditor:new Set(['evidence.read_shared','packages.view_shared','reports.export_shared']),
  viewer:new Set(['dashboard.view','accounts.read','scans.read','findings.view','frameworks.view','checks.view','evidence.read','evidence.add','packages.view','activity.view']),
};

export function can(role,action){return permissions[role]?.has(action)??false;}
export function canOn(role,action,owns){return can(role,action)||Boolean(owns&&can(role,`${action}_own`));}

export function canDelegateRole(actorRole,targetRole){
  if(actorRole!=='owner')return false;
  return ROLES.includes(targetRole);
}

export function getPermissions(role){return [...(permissions[role]||[])];}
