import test from 'node:test';
import assert from 'node:assert/strict';
import { can,canDelegateRole,canOn,getPermissions,ROLES } from './permissions.js';

test('role matrix covers every backend role and keeps admin-only actions exclusive',()=>{
  assert.deepEqual(ROLES,['owner','compliance_manager','security_engineer','cloud_engineer','auditor','viewer']);
  for(const role of ROLES)assert.ok(getPermissions(role).length>0,`${role} has a route policy`);
  for(const role of ROLES.filter(role=>role!=='owner'))assert.equal(can(role,'users.manage'),false,`${role} cannot manage users`);
  for(const role of ROLES.filter(role=>!['owner','compliance_manager'].includes(role)))assert.equal(can(role,'checks.configure'),false,`${role} cannot configure checks`);
  for(const role of ROLES.filter(role=>!['owner','security_engineer'].includes(role)))assert.equal(can(role,'findings.assign'),false,`${role} cannot assign findings`);
  for(const role of ROLES.filter(role=>!['owner','compliance_manager'].includes(role)))assert.equal(can(role,'exceptions.decide'),false,`${role} cannot decide exceptions`);
});

test('role policies match the documented compliance and engineering responsibilities',()=>{
  assert.equal(can('compliance_manager','packages.manage'),true);
  assert.equal(can('compliance_manager','exceptions.decide'),true);
  assert.equal(can('compliance_manager','checks.configure'),true);
  assert.equal(can('compliance_manager','scans.run'),false);
  assert.equal(can('security_engineer','scans.run'),true);
  assert.equal(can('security_engineer','accounts.manage'),false);
  assert.equal(can('security_engineer','checks.configure'),false);
  assert.equal(can('security_engineer','remediation.apply'),true);
  assert.equal(can('cloud_engineer','evidence.add'),true);
  assert.equal(can('cloud_engineer','findings.status'),false);
  assert.equal(can('viewer','evidence.add'),true);
  assert.equal(can('viewer','findings.status'),false);
  assert.equal(can('auditor','evidence.read_shared'),true);
  assert.equal(can('auditor','evidence.read'),false);
  assert.equal(can('owner','evidence.remove'),true);
  for(const role of ROLES.filter(role=>role!=='owner'))assert.equal(can(role,'evidence.remove'),false);
});

test('cloud engineer own-only actions require ownership or assignment',()=>{
  for(const action of ['accounts.read','scans.read','scans.run','findings.view','findings.status','remediation.generate','remediation.apply']){
    assert.equal(canOn('cloud_engineer',action,false),false,`${action} denied without ownership`);
    assert.equal(canOn('cloud_engineer',action,true),true,`${action} allowed for owned or assigned record`);
  }
  assert.equal(canOn('security_engineer','scans.run',false),true);
});

test('only the owner can delegate roles; self-promotion is checked by the user route',()=>{
  for(const role of ROLES.filter(role=>role!=='owner'))assert.equal(canDelegateRole(role,'owner'),false);
  assert.equal(canDelegateRole('owner','owner'),true);
  assert.equal(canDelegateRole('owner','compliance_manager'),true);
  assert.equal(canDelegateRole('owner','security_engineer'),true);
  assert.equal(canDelegateRole('owner','cloud_engineer'),true);
  assert.equal(canDelegateRole('owner','viewer'),true);
  assert.equal(canDelegateRole('compliance_manager','viewer'),false);
  assert.equal(canDelegateRole('unknown','viewer'),false);
});
