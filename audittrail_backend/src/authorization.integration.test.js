import test from 'node:test';
import assert from 'node:assert/strict';
import { setTestRepositoryAdapter } from './repositories.js';
import { CHECKS,CONTROLS } from './catalog.js';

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
const check=CHECKS[0];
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
    {id:'RES-owned',tenantId,accountId:'ACC-owned',name:'Owned resource'},
    {id:'RES-assigned',tenantId,accountId:'ACC-assigned',name:'Assigned resource'},
    {id:'RES-hidden',tenantId,accountId:'ACC-hidden',name:'Hidden resource'},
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
  evidence:[{id:'EVD-shared',tenantId,controlIds:[control.id],title:'Approved sample',kind:'manual',versions:[{status:'approved'}]},{id:'EVD-cloud',tenantId,controlIds:[control.id],title:'Team member sample',kind:'manual',collectorId:'USR-cloud',versions:[{status:'submitted'}]}],
  packages:[{id:'AUD-shared',tenantId,framework:'SOC2',status:'shared',auditorUserIds:['USR-auditor']}],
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
  async findMany(name,filter={},options={}){let rows=(fixture[name]||[]).filter(doc=>matches(doc,filter));if(options.sort){const [[field,direction]]=Object.entries(options.sort);rows=[...rows].sort((a,b)=>String(a[field]??'').localeCompare(String(b[field]??''))*direction);}return structuredClone(rows);},
  async findOne(name,filter={}){const row=(fixture[name]||[]).find(doc=>matches(doc,filter));return row?structuredClone(row):null;},
  async insert(name,doc){fixture[name]??=[];fixture[name].push(structuredClone(doc));return doc;},
  async replace(name,doc){fixture[name]??=[];const index=fixture[name].findIndex(value=>value.id===doc.id);if(index<0)fixture[name].push(structuredClone(doc));else fixture[name][index]=structuredClone(doc);return doc;},
  async update(name,filter,changes){let matchedCount=0;for(const row of fixture[name]||[]){if(!matches(row,filter))continue;matchedCount++;for(const [key,value] of Object.entries(changes.$set||changes)){if(key.includes('.$.')){const [arrayName,,...rest]=key.split('.');const index=(row[arrayName]||[]).findIndex(item=>filter[`${arrayName}.tenantId`]===item.tenantId);if(index>=0)setPath(row[arrayName][index],rest.join('.'),value);}else setPath(row,key,value);}}return {matchedCount};},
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
  assert.equal((await request(security,'/v1/remediations/REM-assigned/applied',{method:'POST',body:{}})).status,200,'security engineer can apply simulated remediation');
  await request(security,'/v1/auth/sessions/current',{method:'DELETE'});
  const cloud=await signIn('cloud_engineer');
  assert.equal((await request(cloud,'/v1/accounts/ACC-owned/scans',{method:'POST',body:{}})).status,201,'cloud engineer can scan an owned account');
  assert.equal((await request(cloud,'/v1/remediations/REM-cloud/applied',{method:'POST',body:{}})).status,200,'cloud engineer can apply remediation on assigned finding');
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
  const cloud=await signIn('cloud_engineer');const own=(await request(cloud,'/v1/evidence')).body.data;
  assert.ok(own.length>=1);assert.ok(own.every(row=>row.collectorId==='USR-cloud'));
  assert.equal(own.some(row=>row.id==='EVD-shared'),false);
  await request(cloud,'/v1/auth/sessions/current',{method:'DELETE'});
  const auditor=await signIn('auditor');const result=await request(auditor,'/v1/evidence');
  assert.equal(result.status,200);assert.deepEqual(result.body.data.map(row=>row.id),['EVD-shared']);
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
