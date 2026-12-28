import test from 'node:test';
import assert from 'node:assert/strict';
import { setTestRepositoryAdapter } from './repositories.js';
import { CHECKS,CONTROLS } from './catalog.js';
import { createSeedState } from './store.js';
import { resultStatusAt } from './scoring.js';

process.env.NODE_ENV='test';
process.env.RATE_LIMIT_SECRET='isolated-role-matrix-test';
const tenantId='ORG-ROLE-TEST';
const credentials={
  owner:['USR-owner','owner@example.test'],
  compliance_manager:['USR-compliance','compliance@example.test'],
  security_engineer:['USR-security','security@example.test'],
  cloud_engineer:['USR-cloud','cloud@example.test'],
  auditor:['USR-auditor','auditor@example.test'],
  viewer:['USR-viewer','viewer@example.test'],
};
const testPassword='isolated-test-password';
const check=CHECKS.find(c=>c.provider==='aws'&&c.remediation&&!['AT-AWS-S3-001','AT-AWS-S3-004','AT-AWS-CT-001'].includes(c.id));
const control=CONTROLS.find(value=>value.framework==='SOC2');
const makeUser=([id,email],role)=>({id,email,name:role,status:'active',emailVerified:true,password:testPassword,memberships:[{tenantId,role}]});
const fixture={
  organizations:[{id:tenantId,name:'Role Test Org',frameworks:['SOC2']}],
  users:Object.entries(credentials).map(([role,data])=>makeUser(data,role)),
  accounts:[
    {id:'ACC-owned',tenantId,ownerId:'USR-cloud',status:'connected',provider:check.provider,name:'Owned account'},
    {id:'ACC-assigned',tenantId,ownerId:'USR-owner',status:'connected',provider:check.provider,name:'Assigned account'},
    {id:'ACC-hidden',tenantId,ownerId:'USR-owner',status:'connected',provider:check.provider,name:'Unassigned account'},
    {id:'ACC-degraded',tenantId,ownerId:'USR-owner',status:'degraded',provider:check.provider,name:'Transient failure account'},
    {id:'ACC-foreign',tenantId:'ORG-FOREIGN',ownerId:'USR-owner',status:'connected',provider:check.provider,name:'Foreign organization account'},
  ],
  resources:[
    {id:'RES-owned',tenantId,type:check.resourceType,accountId:'ACC-owned',name:'Owned resource'},
    {id:'RES-assigned',tenantId,type:check.resourceType,accountId:'ACC-assigned',name:'Assigned resource'},
    {id:'RES-hidden',tenantId,type:check.resourceType,accountId:'ACC-hidden',name:'Hidden resource'},
  ],
  findings:[
    {id:'FND-owned',tenantId,accountId:'ACC-owned',resourceId:'RES-owned',checkId:check.id,assigneeId:'USR-owner',status:'open',severity:'low',firstSeen:new Date().toISOString(),history:[]},
    {id:'FND-assigned',tenantId,accountId:'ACC-assigned',resourceId:'RES-assigned',checkId:check.id,assigneeId:'USR-cloud',status:'open',severity:'low',firstSeen:new Date().toISOString(),history:[]},
    {id:'FND-hidden',tenantId,accountId:'ACC-hidden',resourceId:'RES-hidden',checkId:check.id,assigneeId:'USR-owner',status:'open',severity:'low',firstSeen:new Date().toISOString(),history:[]},
    {id:'FND-foreign',tenantId:'ORG-FOREIGN',accountId:'ACC-foreign',resourceId:'RES-foreign',checkId:check.id,assigneeId:'USR-owner',status:'open',severity:'low',firstSeen:new Date().toISOString(),history:[]},
  ],
  scans:[
    {id:'SCN-owned',tenantId,accountId:'ACC-owned',startedAt:new Date().toISOString()},
    {id:'SCN-assigned',tenantId,accountId:'ACC-assigned',startedAt:new Date().toISOString()},
    {id:'SCN-hidden',tenantId,accountId:'ACC-hidden',startedAt:new Date().toISOString()},
    {id:'SCN-foreign',tenantId:'ORG-FOREIGN',accountId:'ACC-foreign',startedAt:new Date().toISOString()},
  ],
  scanResults:[],exceptions:[{id:'EXC-approved',tenantId,findingIds:['FND-owned'],status:'approved',expiresAt:new Date(Date.now()+86400000).toISOString()}],
  remediations:[{id:'REM-assigned',tenantId,checkId:check.id,findingIds:['FND-assigned'],status:'generated'},{id:'REM-cloud',tenantId,checkId:check.id,findingIds:['FND-assigned'],status:'generated'}],
  evidence:[{id:'EVD-shared',tenantId,controlIds:[control.id],title:'Approved sample',kind:'manual',collectedAt:new Date().toISOString(),periodStart:'2026-01-01',periodEnd:'2026-12-31',versions:[{version:1,status:'approved'}]},{id:'EVD-outside',tenantId,controlIds:[control.id],title:'Outside package period',kind:'manual',periodStart:'2020-01-01',periodEnd:'2020-12-31',versions:[{version:1,status:'approved'}]},{id:'EVD-cloud',tenantId,controlIds:[control.id],title:'Team member sample',kind:'manual',collectorId:'USR-cloud',versions:[{status:'submitted'}]}],
  packages:[{id:'AUD-shared',tenantId,framework:'SOC2',periodStart:'2024-01-01',periodEnd:'2026-12-31',evidenceVersions:[{id:'EVD-shared',version:1}],status:'shared',auditorUserIds:['USR-auditor']}],
  settings:[{tenantId,sla:{critical:7,high:30,medium:90,low:180}}],auditEvents:[],rateLimits:[],sessions:[],
};

function pathValues(object,path){
  const [head,...tail]=path.split('.');if(object===undefined||object===null)return [];
  const value=object[head];
  if(Array.isArray(value))return tail.length?value.flatMap(entry=>pathValues(entry,tail.join('.'))):value;
  return tail.length?pathValues(value,tail.join('.')):[value];
}
function matchesValue(values,expected){
  if(expected&&typeof expected==='object'&&!Array.isArray(expected)){
    if('$exists'in expected)return values.some(value=>value!==undefined)===expected.$exists;
    if('$in'in expected)return values.some(value=>expected.$in.some(candidate=>Array.isArray(value)?value.includes(candidate):value===candidate));
    if('$nin'in expected)return !values.some(value=>expected.$nin.some(candidate=>Array.isArray(value)?value.includes(candidate):value===candidate));
    if('$ne'in expected)return !values.some(value=>Array.isArray(value)?value.includes(expected.$ne):value===expected.$ne);
    if('$gt'in expected)return values.some(value=>value>expected.$gt);
  }
  return values.some(value=>Array.isArray(value)?value.includes(expected):value===expected);
}
function matches(doc,filter={}){return Object.entries(filter||{}).every(([path,expected])=>matchesValue(pathValues(doc,path),expected));}
function setPath(target,path,value){const parts=path.split('.');let current=target;for(const part of parts.slice(0,-1)){if(part==='$'){continue;}current=current[part]??=(/^(\d+)$/.test(parts[parts.indexOf(part)+1]||'')?[]:{});}current[parts.at(-1)]=value;}
const adapter={
  async atomic(work){
    const snapshot=structuredClone(fixture);
    try{return await work();}catch(error){
      for(const key of Object.keys(fixture))delete fixture[key];
      Object.assign(fixture,snapshot);
      throw error;
    }
  },
  async findMany(name,filter={},options={}){let rows=(fixture[name]||[]).filter(doc=>matches(doc,filter));if(options.sort){const [[field,direction]]=Object.entries(options.sort);rows=[...rows].sort((a,b)=>String(a[field]??'').localeCompare(String(b[field]??''))*direction);}return structuredClone(rows);},
  async findOne(name,filter={}){const row=(fixture[name]||[]).find(doc=>matches(doc,filter));return row?structuredClone(row):null;},
  async insert(name,doc){fixture[name]??=[];fixture[name].push(structuredClone(doc));return doc;},
  async replace(name,doc){fixture[name]??=[];const index=fixture[name].findIndex(value=>value.id===doc.id);if(index<0)fixture[name].push(structuredClone(doc));else fixture[name][index]=structuredClone(doc);return doc;},
  async update(name,filter,changes){let matchedCount=0;for(const row of fixture[name]||[]){if(!matches(row,filter))continue;matchedCount++;for(const key of Object.keys(changes.$unset||{}))delete row[key];for(const [key,value] of Object.entries(changes.$set||changes)){if(key.includes('.$.')){const [arrayName,,...rest]=key.split('.');const index=(row[arrayName]||[]).findIndex(item=>filter[`${arrayName}.tenantId`]===item.tenantId);if(index>=0)setPath(row[arrayName][index],rest.join('.'),value);}else setPath(row,key,value);}}return {matchedCount};},
  async updateMany(name,filter,changes){let matchedCount=0;for(const row of fixture[name]||[])if(matches(row,filter)){matchedCount++;for(const [key,value] of Object.entries(changes.$set||changes))setPath(row,key,value);}return {matchedCount};},
  async nextId(prefix){adapter.counter=(adapter.counter||0)+1;return `${prefix}-TEST-${adapter.counter}`;},
};
setTestRepositoryAdapter(adapter);
const {default:app}=await import('./server.js');
const server=app.listen(0);
await new Promise(resolve=>server.once('listening',resolve));
const base=`http://127.0.0.1:${server.address().port}`;
test.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve);}));

async function signIn(role){
  const [,email]=credentials[role];const response=await fetch(`${base}/v1/auth/sessions`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password:testPassword})});
  assert.equal(response.status,200,`${role} sign-in`);const body=await response.json();assert.equal(body.data.role,role);return {cookie:response.headers.get('set-cookie').split(';')[0],csrf:body.data.csrfToken};
}
async function request(session,path,{method='GET',body}={}){
  const headers={Cookie:session.cookie};if(body!==undefined){headers['Content-Type']='application/json';headers.Origin='http://localhost:3000';headers['X-CSRF-Token']=session.csrf;}
  const response=await fetch(`${base}${path}`,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});return {status:response.status,body:await response.json()};
}

test('authenticated sessions enforce the role matrix across existing route groups',async()=>{
  const routes={
    '/v1/me':()=>200,
    '/v1/dashboard':role=>['owner','compliance_manager','security_engineer','viewer'].includes(role)?200:403,
    '/v1/users':role=>role==='owner'?200:403,
    '/v1/accounts':role=>role==='auditor'?403:200,
    '/v1/scans':role=>role==='auditor'?403:200,
    '/v1/findings':role=>role==='auditor'?403:200,
    '/v1/checks':role=>role==='auditor'?403:200,
    '/v1/frameworks':role=>role==='auditor'?403:200,
    '/v1/evidence':()=>200,
  };
  for(const role of Object.keys(credentials)){
    const session=await signIn(role);
    for(const [path,expected] of Object.entries(routes))assert.equal((await request(session,path)).status,expected(role),`${role} ${path}`);
    await request(session,'/v1/auth/sessions/current',{method:'DELETE'});
  }
});

test('sessions protect cookies, strip credentials, enforce CSRF, and expire or revoke access',async()=>{
  const response=await fetch(`${base}/v1/auth/sessions`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:credentials.owner[1],password:testPassword})});
  assert.equal(response.status,200);
  const cookieHeader=response.headers.get('set-cookie');
  assert.match(cookieHeader,/HttpOnly/i);assert.match(cookieHeader,/SameSite=Lax/i);assert.doesNotMatch(cookieHeader,/; Secure/i);
  const body=await response.json();
  assert.equal(body.data.user,undefined);
  const session={cookie:cookieHeader.split(';')[0],csrf:body.data.csrfToken};
  const me=await request(session,'/v1/me');
  assert.equal(me.status,200);
  assert.equal(me.body.data.user.password,undefined);
  assert.equal(me.body.data.user.passwordHash,undefined);
  assert.equal(JSON.stringify(me.body).includes(testPassword),false);

  const missingCsrf=await fetch(`${base}/v1/accounts/ACC-owned/scans`,{method:'POST',headers:{Cookie:session.cookie,Origin:'http://localhost:3000','Content-Type':'application/json'},body:'{}'});
  assert.equal(missingCsrf.status,403);
  const allowed=await fetch(`${base}/v1/accounts`,{method:'OPTIONS',headers:{Origin:'http://localhost:3000','Access-Control-Request-Method':'GET'}});
  assert.equal(allowed.headers.get('access-control-allow-origin'),'http://localhost:3000');
  assert.equal(allowed.headers.get('access-control-allow-credentials'),'true');
  const blocked=await fetch(`${base}/v1/accounts`,{method:'OPTIONS',headers:{Origin:'https://not-allowed.example','Access-Control-Request-Method':'GET'}});
  assert.equal(blocked.headers.get('access-control-allow-origin'),null);

  const stored=fixture.sessions.find(value=>value.csrfToken===session.csrf);
  assert.ok(stored);
  stored.lastActivityAt=new Date(Date.now()-61*60*1000).toISOString();
  assert.equal((await request(session,'/v1/me')).status,401);

  const revoked=await signIn('owner');
  await request(revoked,'/v1/auth/sessions/current',{method:'DELETE'});
  assert.equal((await request(revoked,'/v1/me')).status,401);
});

test('cloud engineers see only owned or assigned accounts, scans and findings',async()=>{
  const owner=await signIn('owner');
  assert.equal((await request(owner,'/v1/accounts/ACC-foreign')).status,404);
  assert.equal((await request(owner,'/v1/findings/FND-foreign')).status,404);
  await request(owner,'/v1/auth/sessions/current',{method:'DELETE'});
  const session=await signIn('cloud_engineer');
  const accounts=(await request(session,'/v1/accounts')).body.data.map(row=>row.id).sort();
  assert.deepEqual(accounts,['ACC-assigned','ACC-owned']);
  const scans=(await request(session,'/v1/scans')).body.data.map(row=>row.id).sort();
  assert.deepEqual(scans,['SCN-assigned','SCN-owned']);
  const assignedScan=await request(session,'/v1/accounts/ACC-assigned/scans',{method:'POST',body:{}});
  assert.equal(assignedScan.status,201,'cloud engineer can scan an account with an assigned finding');
  const findings=(await request(session,'/v1/findings')).body.data.map(row=>row.id).sort();
  assert.deepEqual(findings,['FND-assigned','FND-owned']);
  assert.equal((await request(session,'/v1/accounts/ACC-hidden')).status,404);
  assert.equal((await request(session,'/v1/accounts/ACC-foreign')).status,404);
  assert.equal((await request(session,'/v1/scans/SCN-hidden')).status,404);
  assert.equal((await request(session,'/v1/findings/FND-hidden')).status,404);
  assert.equal((await request(session,'/v1/accounts/ACC-hidden/scans',{method:'POST',body:{}})).status,403);
  await request(session,'/v1/auth/sessions/current',{method:'DELETE'});
});

test('finding updates and remediation are allowed only for authorized work',async()=>{
  for(const role of ['owner','security_engineer','cloud_engineer']){
    const session=await signIn(role);
    const updated=await request(session,'/v1/findings',{method:'PATCH',body:{ids:['FND-assigned'],status:'in_progress'}});
    assert.equal(updated.status,200,`${role} can update assigned finding status`);
    const preview=await request(session,'/v1/remediations/preview',{method:'POST',body:{checkId:check.id,findingIds:['FND-assigned']}});
    assert.equal(preview.status,200,`${role} can preview eligible remediation`);
    await request(session,'/v1/auth/sessions/current',{method:'DELETE'});
  }
  for(const role of ['compliance_manager','viewer','auditor']){
    const session=await signIn(role);
    assert.equal((await request(session,'/v1/findings',{method:'PATCH',body:{ids:['FND-assigned'],status:'in_progress'}})).status,403,`${role} cannot update findings`);
    assert.equal((await request(session,'/v1/remediations/preview',{method:'POST',body:{checkId:check.id,findingIds:['FND-assigned']}})).status,403,`${role} cannot generate remediation`);
    await request(session,'/v1/auth/sessions/current',{method:'DELETE'});
  }
});

test('scan starts and remediation application honor role and ownership limits',async()=>{
  const security=await signIn('security_engineer');
  const scan=await request(security,'/v1/accounts/ACC-hidden/scans',{method:'POST',body:{}});
  assert.equal(scan.status,201,'security engineer can scan an organization account');
  const created=await request(security,'/v1/remediations',{method:'POST',body:{checkId:check.id,findingIds:['FND-assigned']}});
  assert.equal(created.status,201,'security engineer can create eligible simulated remediation');
  assert.equal((await request(security,'/v1/remediations/'+created.body.data.id+'/applied',{method:'POST',body:{}})).status,200,'security engineer can apply simulated remediation');
  await request(security,'/v1/auth/sessions/current',{method:'DELETE'});
  const cloud=await signIn('cloud_engineer');
  assert.equal((await request(cloud,'/v1/accounts/ACC-owned/scans',{method:'POST',body:{}})).status,201,'cloud engineer can scan an owned account');
  assert.equal((await request(cloud,'/v1/remediations/REM-cloud/applied',{method:'POST',body:{}})).status,409);
  const newFinding={...fixture.findings.find(f=>f.id==='FND-owned'),id:'FND-cloud-fix',status:'open',history:[]};
  fixture.findings.push(newFinding);
  const ownFix=await request(cloud,'/v1/remediations',{method:'POST',body:{checkId:check.id,findingIds:['FND-cloud-fix']}});
  assert.equal(ownFix.status,201);
  assert.equal((await request(cloud,'/v1/remediations/'+ownFix.body.data.id+'/applied',{method:'POST',body:{}})).status,200,'cloud engineer can apply remediation on assigned finding');
  await request(cloud,'/v1/auth/sessions/current',{method:'DELETE'});
  for(const role of ['compliance_manager','viewer','auditor']){
    const session=await signIn(role);
    assert.equal((await request(session,'/v1/accounts/ACC-owned/scans',{method:'POST',body:{}})).status,403,`${role} cannot start scans`);
    assert.equal((await request(session,'/v1/remediations/REM-assigned/applied',{method:'POST',body:{}})).status,403,`${role} cannot apply remediation`);
    await request(session,'/v1/auth/sessions/current',{method:'DELETE'});
  }
});

test('scan failures can be retried by authorized members and stay within the organization',async()=>{
  const owner=await signIn('owner');
  const failed=await request(owner,'/v1/accounts/ACC-degraded/scans',{method:'POST',body:{}});
  assert.equal(failed.status,201);
  assert.equal(failed.body.data.status,'failed');
  assert.match(failed.body.data.errorMessage,/transient provider error/i);
  const detail=await request(owner,`/v1/scans/${failed.body.data.id}`);
  assert.equal(detail.status,200);
  assert.equal(detail.body.data.canRetry,true);
  const retried=await request(owner,`/v1/scans/${failed.body.data.id}/retry`,{method:'POST',body:{}});
  assert.equal(retried.status,201);
  assert.equal(retried.body.data.status,'completed');
  assert.equal(retried.body.data.retryOf,failed.body.data.id);
  const accountDetail=await request(owner,'/v1/accounts/ACC-degraded');
  assert.equal(accountDetail.body.data.account.lastScanAt,retried.body.data.finishedAt);
  assert.equal(accountDetail.body.data.scans[0].id,retried.body.data.id);
  assert.equal((await request(owner,`/v1/scans/${retried.body.data.id}/retry`,{method:'POST',body:{}})).status,409);
  assert.equal((await request(owner,'/v1/scans/SCN-foreign')).status,404);
  await request(owner,'/v1/auth/sessions/current',{method:'DELETE'});

  const cloud=await signIn('cloud_engineer');
  assert.equal((await request(cloud,`/v1/scans/${failed.body.data.id}/retry`,{method:'POST',body:{}})).status,404);
  await request(cloud,'/v1/auth/sessions/current',{method:'DELETE'});

  const auditor=await signIn('auditor');
  assert.equal((await request(auditor,`/v1/scans/${failed.body.data.id}/retry`,{method:'POST',body:{}})).status,403);
  await request(auditor,'/v1/auth/sessions/current',{method:'DELETE'});
});

test('evidence submission is available to team and compliance roles; auditors read only shared approved evidence',async()=>{
  for(const role of ['owner','compliance_manager','security_engineer','cloud_engineer','viewer']){
    const session=await signIn(role);
    const response=await request(session,'/v1/evidence',{method:'POST',body:{controlIds:[control.id],title:`Sample from ${role}`,periodStart:'2026-01-01',periodEnd:'2026-12-31'}});
    assert.equal(response.status,201,`${role} can submit evidence`);
    await request(session,'/v1/auth/sessions/current',{method:'DELETE'});
  }
  const invalid=await signIn('viewer');
  assert.equal((await request(invalid,'/v1/evidence',{method:'POST',body:{controlIds:[control.id],title:'Invalid date',periodStart:'bad-date',periodEnd:'2026-12-31'}})).status,422);
  const nonOrgControl=CONTROLS.find(value=>value.framework!=='SOC2');
  assert.equal((await request(invalid,'/v1/evidence',{method:'POST',body:{controlIds:[nonOrgControl.id],title:'Foreign control',periodStart:'2026-01-01',periodEnd:'2026-12-31'}})).status,422);
  await request(invalid,'/v1/auth/sessions/current',{method:'DELETE'});
  const cloud=await signIn('cloud_engineer');const own=(await request(cloud,'/v1/evidence')).body.data.items;
  assert.ok(own.length>=1);assert.ok(own.every(row=>row.collectorId==='USR-cloud'));
  assert.equal(own.some(row=>row.id==='EVD-shared'),false);
  await request(cloud,'/v1/auth/sessions/current',{method:'DELETE'});
  const auditor=await signIn('auditor');const result=await request(auditor,'/v1/evidence');
  assert.equal(result.status,200);assert.deepEqual(result.body.data.items.map(row=>row.id),['EVD-shared']);
  assert.equal((await request(auditor,'/v1/evidence',{method:'POST',body:{controlIds:[control.id],title:'Not allowed',periodStart:'2026-01-01',periodEnd:'2026-12-31'}})).status,403);
  await request(auditor,'/v1/auth/sessions/current',{method:'DELETE'});
});

test('only owner and compliance manager can accept risk with an approved active exception',async()=>{
  for(const role of ['owner','compliance_manager']){
    const session=await signIn(role);
    const response=await request(session,'/v1/findings',{method:'PATCH',body:{ids:['FND-owned'],status:'risk_accepted'}});
    assert.equal(response.status,200,`${role} may accept risk with an approved exception`);
    await request(session,'/v1/auth/sessions/current',{method:'DELETE'});
  }
  const security=await signIn('security_engineer');
  assert.equal((await request(security,'/v1/findings',{method:'PATCH',body:{ids:['FND-owned'],status:'risk_accepted'}})).status,403);
  await request(security,'/v1/auth/sessions/current',{method:'DELETE'});
});

test('membership delegation is owner-only and rejects self or peer-owner edits',async()=>{
  fixture.users.push(makeUser(['USR-peer-owner','peer-owner@example.test'],'owner'));
  const owner=await signIn('owner');
  assert.equal((await request(owner,'/v1/users/USR-owner',{method:'PATCH',body:{role:'viewer'}})).status,409);
  assert.equal((await request(owner,'/v1/users/USR-peer-owner',{method:'PATCH',body:{role:'viewer'}})).status,403);
  await request(owner,'/v1/auth/sessions/current',{method:'DELETE'});
  for(const role of ['compliance_manager','security_engineer','cloud_engineer','viewer','auditor']){
    const session=await signIn(role);
    assert.equal((await request(session,'/v1/users/USR-viewer',{method:'PATCH',body:{role:'cloud_engineer'}})).status,403,`${role} cannot delegate roles`);
    assert.equal((await request(session,'/v1/users/invitations',{method:'POST',body:{email:'new@example.test',role:'viewer'}})).status,403,`${role} cannot invite members`);
    await request(session,'/v1/auth/sessions/current',{method:'DELETE'});
  }
});

test('finding edits, exception decisions, audit history and notifications are scoped and persistent',async()=>{
  const owner=await signIn('owner'),reviewer=await signIn('compliance_manager'),cloud=await signIn('cloud_engineer');
  const id='FND-workflow';
  fixture.findings.push({...fixture.findings[0],id,status:'open',history:[],assigneeId:'USR-owner'});
  const patch=(session,body)=>request(session,'/v1/findings',{method:'PATCH',body:{ids:[id],...body}});
  for(const status of ['resolved','remediation_applied'])assert.equal((await patch(owner,{status})).status,422);
  assert.equal((await patch(owner,{dueOverride:'2026-02-30'})).status,422);
  assert.equal((await patch(owner,{ids:[id,'FND-foreign'],status:'in_progress'})).status,404);
  assert.equal((await patch(owner,{assigneeId:'USR-cloud',dueOverride:'2025-01-01',comment:'Investigating'})).status,200);
  assert.equal((await patch(cloud,{dueOverride:null})).status,403);
  assert.equal((await patch(cloud,{status:'in_progress'})).status,200);
  const detail=(await request(owner,'/v1/findings/'+id)).body.data.finding;
  assert.equal(detail.overdue,true);
  assert.equal(detail.history.length,4);
  const inbox=(await request(cloud,'/v1/notifications')).body.data;
  assert.equal(inbox.filter(n=>n.body.includes(id)&&n.title==='Overdue finding').length,1);
  assert.equal((await request(cloud,'/v1/notifications')).body.data.length,inbox.length);
  const notification=inbox.find(n=>n.body.includes(id));
  assert.equal((await request(owner,'/v1/notifications/'+notification.id+'/read',{method:'POST',body:{}})).status,404);
  assert.equal((await request(cloud,'/v1/notifications/'+notification.id+'/read',{method:'POST',body:{}})).status,200);
  assert.equal((await request(cloud,'/v1/notifications/read-all',{method:'POST',body:{}})).status,200);
  assert.ok((await request(cloud,'/v1/notifications')).body.data.every(n=>n.read));
  assert.equal((await patch(owner,{dueOverride:null})).status,200);
  const input={findingIds:[id],justification:'A fictional business dependency requires a temporary exception.',compensatingControl:'Monthly manual control review',expiresAt:new Date(Date.now()+3*86400000).toISOString()};
  const submit=()=>request(cloud,'/v1/exceptions',{method:'POST',body:input});
  const created=await submit();
  assert.equal(created.status,201);
  assert.equal((await submit()).status,409);
  const decide=(session,ex,decision,note)=>request(session,'/v1/exceptions/'+ex+'/decision',{method:'POST',body:{decision,note}});
  assert.equal((await decide(cloud,created.body.data.id,'approved')).status,403);
  assert.equal((await decide(reviewer,created.body.data.id,'rejected','no')).status,422);
  assert.equal((await decide(reviewer,created.body.data.id,'rejected','Insufficient justification')).status,200);
  const next=await submit();
  assert.equal((await decide(owner,next.body.data.id,'approved')).status,200);
  assert.equal((await decide(reviewer,next.body.data.id,'approved')).status,409);
  assert.equal((await request(owner,'/v1/findings/'+id)).body.data.finding.status,'risk_accepted');
  fixture.exceptions.find(e=>e.id===next.body.data.id).expiresAt='2000-01-01';
  assert.equal((await request(owner,'/v1/findings/'+id)).body.data.finding.status,'in_progress');
  assert.equal((await request(owner,'/v1/exceptions/'+next.body.data.id)).body.data.exception.status,'expired');
  assert.ok((await request(owner,'/v1/audit-log?entity='+id)).body.data.length>=5);
  assert.equal((await request(cloud,'/v1/audit-log')).status,403);
});
test('demo resources match every finding and scan result across providers',()=>{
  const {resources,findings,scanResults}=createSeedState();
  for(const row of [...findings,...scanResults]){
    const resource=resources.find(r=>r.id===row.resourceId);
    assert.equal(resource.accountId,row.accountId);
    assert.equal(resource.tenantId,row.tenantId);
    assert.equal(resource.type,CHECKS.find(c=>c.id===row.checkId).resourceType);
  }
});

test('mixed inventory limits scan targets and rejects mismatched remediation at every stage',async()=>{
  const owner=await signIn('owner');
  const accountId='ACC-resource-test',checkId='AT-GCP-LOG-001';
  const account={id:accountId,tenantId,provider:'gcp',status:'connected',ownerId:'USR-owner',
    name:'Mixed inventory',configurations:{auditLogging:false},resourceOverrides:{'RES-pass':{[checkId]:'passed'}}};
  fixture.accounts.push(account);
  const resource=(id,type)=>({id,type,tenantId,accountId,name:id});
  fixture.resources.push(resource('RES-bucket','Cloud Storage bucket'),resource('RES-pass','Project'),resource('RES-fail','Project'));
  const post=(path,body={})=>request(owner,'/v1/'+path,{method:'POST',body});
  const scan=async()=>(await post('accounts/'+accountId+'/scans')).body.data;
  const baseline=await scan();
  assert.equal(baseline.resourcesEvaluated,2);
  assert.equal(baseline.resultSummary.failed,1);
  const results=fixture.scanResults.filter(x=>x.scanId===baseline.id);
  assert.deepEqual(results.map(x=>x.resourceId),['RES-pass','RES-fail']);
  assert.equal(resultStatusAt([baseline],results)(accountId,checkId,Date.now()),'failed');
  const finding=fixture.findings.find(f=>f.accountId===accountId);
  assert.equal(finding.resourceId,'RES-fail');
  const input={checkId,findingIds:[finding.id]};
  const generated=await post('remediations',input);
  assert.equal(generated.status,201);
  fixture.resources.find(r=>r.id==='RES-fail').type='Cloud Storage bucket';
  for(const path of ['remediations/preview','remediations','remediations/'+generated.body.data.id+'/applied']){
    const response=await post(path,input);
    assert.equal(response.status,409);
    assert.equal(response.body.code,'resource_type_mismatch');
  }
  assert.equal(account.resourceOverrides['RES-fail'],undefined);
  assert.equal(fixture.findings.find(f=>f.id===finding.id).status,'open');
  fixture.resources.find(r=>r.id==='RES-pass').type='Cloud Storage bucket';
  const missing=await scan();
  assert.equal(missing.resourcesEvaluated,0);
  assert.equal(missing.resultSummary.pending,1);
  const result=fixture.scanResults.find(r=>r.scanId===missing.id);
  assert.equal(result.resourceId,undefined);
  assert.equal(result.findingId,undefined);
  assert.equal(fixture.findings.filter(f=>f.accountId===accountId).length,1);
});

test('Azure storage scans and SQL remediation verify only their own resource types',async()=>{
  const owner=await signIn('owner');
  const accountId='ACC-azure-test',checkId='AT-AZ-SQL-004';
  fixture.accounts.push({id:accountId,tenantId,provider:'azure',status:'connected',ownerId:'USR-owner',
    name:'Azure inventory',configurations:{publicStorage:false}});
  fixture.resources.push(
    {id:'RES-storage',tenantId,accountId,type:'Storage account',name:'Storage'},
    {id:'RES-sql',tenantId,accountId,type:'SQL server',name:'SQL server'});
  const finding={id:'FND-sql',tenantId,accountId,checkId,resourceId:'RES-sql',status:'open',
    severity:'medium',firstSeen:new Date().toISOString(),history:[]};
  fixture.findings.push(finding);
  const post=(path,body={})=>request(owner,'/v1/'+path,{method:'POST',body});
  const input={checkId,findingIds:[finding.id],format:'az_cli'};
  const created=await post('remediations',input);
  assert.equal(created.status,201);
  assert.match(created.body.data.script,/RES-sql/);
  const apply=()=>post('remediations/'+created.body.data.id+'/applied');
  finding.resourceId='RES-storage';
  assert.equal((await apply()).body.code,'resource_type_mismatch');
  fixture.findings.find(f=>f.id===finding.id).resourceId='RES-sql';
  assert.equal((await apply()).status,200);
  const scan=(await post('accounts/'+accountId+'/scans')).body.data;
  const results=fixture.scanResults.filter(r=>r.scanId===scan.id);
  assert.deepEqual(results.map(r=>[r.checkId,r.resourceId,r.status]),[
    ['AT-AZ-STG-002','RES-storage','passed'],[checkId,'RES-sql','passed']]);
  assert.equal(fixture.findings.find(f=>f.id===finding.id).resolvedScanId,scan.id);
  assert.equal(fixture.remediations.find(r=>r.id===created.body.data.id).status,'verified');
});

test('simulated remediation verifies only the targeted resource and keeps the original snapshot',async()=>{
  const security=await signIn('security_engineer');
  const checks=CHECKS.filter(c=>c.provider==='aws').slice(0,20);
  const account={id:'ACC-0001',tenantId,ownerId:'USR-owner',status:'connected',provider:'aws',name:'Walkthrough',checkOverrides:Object.fromEntries(checks.map((c,i)=>[c.id,i<18?'passed':'failed']))};
  fixture.accounts.push(account);
  fixture.resources.push({id:'RES-demo',tenantId,accountId:account.id,type:'S3 bucket',name:'Demo bucket'});
  const scan=()=>request(security,'/v1/accounts/ACC-0001/scans',{method:'POST',body:{}});
  const baseline=(await scan()).body.data;
  assert.deepEqual(baseline.resultSummary,{passed:18,failed:2,pending:0,excluded:0});
  const readResults=async()=>(await request(security,'/v1/scans/'+baseline.id+'/results')).body.data;
  const originalResults=await readResults();
  assert.equal(originalResults.length,20);
  assert.ok(originalResults.filter(r=>r.checkId.includes('-IAM-')).every(r=>!r.resourceId&&!r.findingId));
  assert.ok(originalResults.filter(r=>r.checkId.includes('-S3-')).every(r=>r.resourceId==='RES-demo'));
  const finding=fixture.findings.find(f=>f.accountId===account.id&&f.checkId===checks[18].id);
  const input={checkId:finding.checkId,findingIds:[finding.id],format:'terraform'};
  const preview=await request(security,'/v1/remediations/preview',{method:'POST',body:input});
  assert.equal(preview.status,200);
  assert.equal((await request(security,'/v1/remediations',{method:'POST',body:{...input,previewHash:'stale'}})).status,409);
  const created=await request(security,'/v1/remediations',{method:'POST',body:{...input,previewHash:preview.body.data.previewHash}});
  assert.equal(created.body.data.script,preview.body.data.script);
  const apply=()=>request(security,'/v1/remediations/'+created.body.data.id+'/applied',{method:'POST',body:{}});
  assert.equal((await apply()).status,200);
  assert.equal((await apply()).status,409);
  assert.equal(fixture.findings.find(f=>f.id===finding.id).status,'remediation_applied');
  const verified=(await scan()).body.data;
  assert.deepEqual(verified.resultSummary,{passed:19,failed:1,pending:0,excluded:0});
  assert.equal(fixture.findings.find(f=>f.id===finding.id).resolvedScanId,verified.id);
  assert.equal(fixture.remediations.find(r=>r.id===created.body.data.id).status,'verified');
  assert.deepEqual((await request(security,'/v1/scans/'+baseline.id)).body.data.scan.resultSummary,baseline.resultSummary);
  assert.deepEqual(await readResults(),originalResults);
  const mapped=CONTROLS.find(c=>c.checkIds.includes(finding.checkId));
  assert.ok(mapped);
  fixture.organizations[0].frameworks.push(mapped.framework);
  const evidence=await request(security,'/v1/evidence',{method:'POST',body:{findingId:finding.id,scanId:verified.id,controlIds:[mapped.id],title:'Verified sample',periodStart:'2024-01-01',periodEnd:'2030-01-01'}});
  assert.equal(evidence.status,201);
  assert.equal(evidence.body.data.versions[0].hasFile,true);
});
test('evidence rejection, resubmission, approval and package sharing restrict downloads to the exact version',async()=>{
  const owner=await signIn('owner'),reviewer=await signIn('compliance_manager'),auditor=await signIn('auditor'),viewer=await signIn('viewer');
  const input={controlIds:[control.id],title:'Sample evidence',periodStart:'2026-01-01',periodEnd:'2026-12-31',fileName:'sample.txt',content:Buffer.from('First sample').toString('base64')};
  const post=(session,path,body)=>request(session,path,{method:'POST',body});
  const result=await post(owner,'/v1/evidence',input);
  assert.equal(result.status,201);
  assert.equal((await post(owner,'/v1/evidence',input)).status,409);
  assert.equal((await post(owner,'/v1/evidence',{...input,fileName:'sample.pdf'})).status,422);
  assert.equal((await post(owner,'/v1/evidence',{...input,findingId:'FND-foreign'})).status,404);
  const id=result.body.data.id,path='/v1/evidence/'+id+'/versions/';
  assert.equal(result.body.data.versions[0].content,undefined);
  assert.equal((await post(owner,path+'1/decision',{decision:'approved'})).status,403);
  assert.equal((await post(viewer,path+'1/decision',{decision:'approved'})).status,403);
  assert.equal((await post(reviewer,path+'1/decision',{decision:'rejected',note:'Needs more detail'})).status,200);
  const content=Buffer.from('Revised sample').toString('base64');
  assert.equal((await post(owner,path.slice(0,-1),{previousVersion:1,fileName:'updated.txt',content})).status,201);
  assert.equal((await post(owner,path+'2/submit',{})).status,200);
  assert.equal((await post(reviewer,path+'2/decision',{decision:'approved'})).status,200);
  assert.equal((await request(auditor,path+'2/file')).status,404);
  const pkg=await post(reviewer,'/v1/packages',{framework:'SOC2',name:'Review package',auditType:'Type II',periodStart:input.periodStart,periodEnd:input.periodEnd,auditorFirm:'Demo',auditorContact:''});
  assert.equal(pkg.status,201);
  const url='/v1/packages/'+pkg.body.data.id;
  const record=fixture.packages.find(p=>p.id===pkg.body.data.id);
  record.excludedControlIds=CONTROLS.filter(c=>c.framework==='SOC2'&&c.id!==control.id).map(c=>c.id);
  for(const status of ['in_review','ready'])assert.equal((await request(reviewer,url,{method:'PATCH',body:{status}})).status,200);
  assert.equal((await post(reviewer,url+'/share',{auditorUserIds:['USR-auditor']})).status,200);
  assert.equal((await request(auditor,path+'1/file')).status,404);
  assert.equal((await request(auditor,path+'2/file')).body.data.content,content);
  assert.equal((await request(auditor,'/v1/evidence/'+id)).body.data.versions.length,1);
  fixture.evidence.find(e=>e.id===id).collectedAt='2020-01-01T00:00:00.000Z';
  assert.equal((await post(reviewer,url+'/share',{auditorUserIds:[]})).status,200);
  assert.equal((await request(auditor,path+'2/file')).status,404);
});
test('report data and history are tenant-scoped, validated and persisted with authorization',async()=>{
  const owner=await signIn('owner'),security=await signIn('security_engineer'),viewer=await signIn('viewer'),auditor=await signIn('auditor');
  const data=await request(owner,'/v1/reports/data?period=2026-12');
  assert.equal(data.status,200);
  assert.equal(data.body.data.period.key,'2026-12');
  assert.equal(data.body.data.period.timezone,'UTC');
  assert.match(data.body.data.sourceSnapshotId,/^[a-f0-9]{64}$/);
  const periods=await request(owner,'/v1/reports/periods');
  assert.equal(periods.status,200);
  assert.ok(periods.body.data.includes('2024-01'));
  assert.equal(periods.body.data[0],new Date().toISOString().slice(0,7));
  assert.equal((await request(auditor,'/v1/reports/periods')).status,403);
  const dashboard=await request(owner,'/v1/dashboard?period=2026-12');
  assert.equal(dashboard.status,200);
  assert.equal(data.body.data.summary.open,dashboard.body.data.open);
  assert.deepEqual(data.body.data.summary.severity,dashboard.body.data.severity);
  assert.equal(data.body.data.summary.overdue,dashboard.body.data.overdue);
  assert.deepEqual(data.body.data.summary.coverage,{pct:dashboard.body.data.coverage.pct,current:dashboard.body.data.coverage.current,total:dashboard.body.data.coverage.total});
  assert.deepEqual(data.body.data.summary.scores.map(({framework,score,prev})=>({framework,score,prev})),dashboard.body.data.scores.map(({framework,score,prev})=>({framework,score,prev})));
  const reportScore=data.body.data.frameworks[0].score;
  assert.equal(reportScore.score,reportScore.passed+reportScore.failed?Math.round(reportScore.passed/(reportScore.passed+reportScore.failed)*1000)/10:null);
  assert.ok(reportScore.pending>=0);
  assert.ok(reportScore.excluded>=0);
  assert.equal(data.body.data.openFindings.every(row=>row.id!=='FND-foreign'),true);
  const packageEvidence=data.body.data.packages[0].controls.find(row=>row.ref===control.ref).items.map(item=>item.id);
  assert.deepEqual(packageEvidence,['EVD-shared']);
  assert.equal(data.body.data.packages[0].readiness.covered,1);
  assert.ok(data.body.data.frameworks[0].score.score===null||(data.body.data.frameworks[0].score.score>=0&&data.body.data.frameworks[0].score.score<=100));
  assert.ok(data.body.data.frameworks[0].controls.every(row=>['passing','partial','failing','not_assessed','manual'].includes(row.status)));
  assert.equal((await request(owner,'/v1/dashboard?period=2026-13')).status,422);
  assert.equal((await request(owner,'/v1/reports/data?period=2027-01')).status,422);
  assert.equal((await request(viewer,'/v1/reports/data?period=2026-12')).status,403);
  const historyInput={reportKey:'executive',title:'Executive summary',period:'2026-12',format:'csv',final:false,fileName:'role-test.csv',sourceSnapshotId:data.body.data.sourceSnapshotId,filters:{}};
  assert.equal((await request(security,'/v1/reports/history',{method:'POST',body:historyInput})).status,201);
  assert.equal((await request(security,'/v1/reports/history',{method:'POST',body:{...historyInput,final:true}})).status,403);
  assert.equal((await request(viewer,'/v1/reports/history')).status,403);
  assert.deepEqual((await request(auditor,'/v1/reports/history')).body.data,[]);
  assert.equal((await request(auditor,'/v1/reports/history',{method:'POST',body:{reportKey:'executive',title:'Denied general',period:'2026-12',format:'csv',final:false,fileName:'denied.csv'}})).status,403);
  assert.equal((await request(auditor,'/v1/reports/history',{method:'POST',body:{reportKey:'evidence-index',title:'Shared package index',period:'2026-12',format:'csv',final:false,fileName:'shared.csv',packageId:'AUD-shared',sourceSnapshotId:'b'.repeat(64),filters:{packageId:'AUD-shared'}}})).status,201);
  const auditorHistory=await request(auditor,'/v1/reports/history');
  assert.equal(auditorHistory.body.data.length,1);
  assert.equal(auditorHistory.body.data[0].packageId,'AUD-shared');
  const history=await request(owner,'/v1/reports/history');
  assert.equal(history.status,200);
  const savedReport=history.body.data.find(x=>x.fileName==='role-test.csv');
  assert.ok(savedReport);
  assert.equal(savedReport.sourceSnapshotId,data.body.data.sourceSnapshotId);
  assert.deepEqual(savedReport.filters,{});
  assert.equal(fixture.auditEvents.some(e=>e.action==='report.generated'&&e.entity===savedReport.id),true);
  assert.equal(fixture.notifications.some(n=>n.userId==='USR-security'&&n.kind==='report'&&n.href==='/reports'),true);
  const auditorData=await request(auditor,'/v1/reports/data?period=2026-12');
  assert.equal(auditorData.status,200);
  assert.equal(auditorData.body.data.summary,null);
  assert.deepEqual(auditorData.body.data.openFindings,[]);
  assert.deepEqual(auditorData.body.data.packages.map(p=>p.id),['AUD-shared']);
  assert.equal('evidenceVersions' in auditorData.body.data.packages[0],false);
  assert.deepEqual(auditorData.body.data.packages[0].controls.find(row=>row.ref===control.ref).items.map(item=>item.id),['EVD-shared']);
});

test('an approved exception hides the finding but preserves its failed scan result in dashboard and reports',async()=>{
  const scan=fixture.scans.find(row=>row.id==='SCN-owned');
  const originalScan=structuredClone(scan);
  const originalResults=fixture.scanResults;
  const evaluatedAt=new Date().toISOString();
  try{
    Object.assign(scan,{status:'completed',finishedAt:evaluatedAt});
    fixture.scanResults=[{id:'RES-approved-exception-failure',tenantId,scanId:scan.id,accountId:scan.accountId,checkId:check.id,status:'failed',evaluatedAt}];
    const owner=await signIn('owner');
    const dashboard=await request(owner,'/v1/dashboard?period=2026-12');
    const reports=await request(owner,'/v1/reports/data?period=2026-12');
    assert.equal(dashboard.status,200);
    assert.equal(reports.status,200);
    assert.equal(dashboard.body.data.scores[0].failed,1);
    assert.equal(dashboard.body.data.scores[0].score,0);
    assert.equal(reports.body.data.frameworks[0].score.failed,1);
    assert.equal(reports.body.data.frameworks[0].score.score,0);
    assert.equal(reports.body.data.openFindings.some(f=>f.id==='FND-owned'),false);
  }finally{
    Object.assign(scan,originalScan);
    fixture.scanResults=originalResults;
  }
});
