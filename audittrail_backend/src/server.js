import express from 'express';
import cors from 'cors';
import { fileURLToPath } from 'node:url';
import { DEMO_SCAN_RULES } from './demo-rules.js';
import { CATALOG_VERSION, CHECKS, CONTROLS, FRAMEWORKS } from './catalog.js';
import { closeRepositories, connectRepositories, findMany, findOne, insert, nextId, replace, update } from './repositories.js';

const app=express();
app.disable('x-powered-by');
const allowedOrigins=(process.env.CORS_ORIGINS||'http://localhost:3000').split(',').map(x=>x.trim()).filter(Boolean);
app.use(cors({origin(origin,cb){if(!origin||allowedOrigins.includes(origin))return cb(null,true);return cb(new Error(`Origin is not allowed by CORS: ${origin}`));},methods:['GET','POST','PATCH','PUT','DELETE','OPTIONS'],allowedHeaders:['Content-Type','X-Demo-User','X-Organization-Id'],credentials:false}));
app.use(express.json({limit:'1mb'}));
app.use(async(_req,_res,next)=>{try{await connectRepositories();next();}catch(error){next(error);}});

const item=data=>({data});
const list=data=>({data,meta:{total:data.length,page:1,pageSize:data.length||1}});
const err=(res,status,code,message,fields)=>res.status(status).json({status,code,message,...(fields?{fields}:{})});
const now=()=>new Date().toISOString();
const permissions={
  owner:new Set(['dashboard.view','findings.view','frameworks.view','accounts.manage','scans.run','checks.configure','findings.assign','findings.status','remediation.generate','remediation.apply','exceptions.request','exceptions.decide','evidence.add','packages.manage','packages.share','packages.view','reports.export','reports.finalize','users.manage','settings.manage','activity.view','view_as']),
  compliance_manager:new Set(['dashboard.view','findings.view','frameworks.view','scans.run','findings.assign','findings.status','exceptions.request','exceptions.decide','evidence.add','packages.manage','packages.share','packages.view','reports.export','reports.finalize','activity.view']),
  security_engineer:new Set(['dashboard.view','findings.view','frameworks.view','accounts.manage','scans.run','checks.configure','findings.assign','findings.status','remediation.generate','remediation.apply','exceptions.request','evidence.add','packages.view','reports.export','activity.view']),
  cloud_engineer:new Set(['dashboard.view','findings.view','frameworks.view','scans.run_own','findings.status_own','remediation.generate_own','remediation.apply_own','exceptions.request_own']),
  auditor:new Set(['packages.view_shared','reports.export_shared']),
  viewer:new Set(['dashboard.view','findings.view','frameworks.view','packages.view','reports.export','activity.view']),
};

async function context(req,res,next){
  try{
    const userId=req.header('x-demo-user');
    if(!userId)return err(res,401,'unauthenticated','Sign in to continue.');
    const user=await findOne('users',{id:userId});
    const tenantId=req.header('x-organization-id')||user?.memberships?.[0]?.tenantId;
    const membership=user?.memberships?.find(m=>m.tenantId===tenantId);
    if(!user||user.status!=='active'||!membership)return err(res,401,'unauthenticated','Choose an active demo user and organization.');
    req.ctx={user,tenantId,role:membership.role};
    next();
  }catch(error){next(error);}
}
const tenantFilter=req=>({tenantId:req.ctx.tenantId});
const scoped=(req,filter={})=>({...tenantFilter(req),...filter});
const can=(role,action)=>permissions[role]?.has(action)??false;
const canOn=(role,action,owns)=>can(role,action)||Boolean(owns&&can(role,`${action}_own`));
const deny=(res,message='Your role cannot perform this action.')=>err(res,403,'forbidden',message);
const ownsAccount=async(req,account)=>Boolean(account&&account.ownerId===req.ctx.user.id);
const ownsFinding=async(req,finding)=>Boolean(finding&&(finding.assigneeId===req.ctx.user.id||await ownsAccount(req,await findOne('accounts',scoped(req,{id:finding.accountId})))));

app.get('/health',(_q,r)=>r.json({status:'ok',service:'AuditTrail demo API',mode:'simulated'}));
app.get('/v1/catalog',(_q,r)=>r.json(item({version:CATALOG_VERSION,frameworks:FRAMEWORKS,controls:CONTROLS,checks:CHECKS})));
app.get('/v1/auth/quick-access',async(_q,r)=>{const users=await findMany('users',{status:'active'});r.json(item(users.filter(u=>u.memberships?.length).map(u=>({role:u.memberships[0].role,name:u.name,email:u.email,title:u.title}))));});
app.post('/v1/auth/sessions',async(q,r)=>{
  const email=String(q.body.email||'').trim().toLowerCase();
  const user=await findOne('users',{email});
  if(!user||user.password!==q.body.password)return err(r,401,'invalid_credentials','Email or password is incorrect.');
  if(user.status==='deactivated')return err(r,403,'deactivated','This demo account is deactivated.');
  const membership=user.memberships?.[0];
  if(!membership)return err(r,403,'no_membership','This demo user has no organization membership.');
  const time=now();
  r.json(item({session:{userId:user.id,tenantId:membership.tenantId,issuedAt:time,lastActivityAt:time},role:membership.role,needsOnboarding:false}));
});
app.delete('/v1/auth/sessions/current',(_q,r)=>r.json(item({ok:true})));
app.use('/v1',context);

app.get('/v1/me',async(q,r)=>{
  const {password,...user}=q.ctx.user;
  const orgIds=user.memberships.map(m=>m.tenantId);
  const tenants=await findMany('organizations',{id:{$in:orgIds}});
  r.json(item({user,tenants,role:q.ctx.role,memberRole:q.ctx.role}));
});
app.post('/v1/me/tenant',(q,r)=>{
  if(!q.ctx.user.memberships.some(m=>m.tenantId===q.body.tenantId))return err(r,403,'forbidden','Organization access denied.');
  r.json(item({tenantId:q.body.tenantId}));
});

app.get('/v1/accounts',async(q,r)=>{
  if(!can(q.ctx.role,'dashboard.view'))return deny(r);
  const [accounts,users,findings,resources]=await Promise.all([findMany('accounts',tenantFilter(q)),findMany('users'),findMany('findings',tenantFilter(q)),findMany('resources',tenantFilter(q))]);
  r.json(list(accounts.map(a=>({...a,ownerName:users.find(u=>u.id===a.ownerId)?.name||a.ownerId,resourceCount:resources.filter(x=>x.accountId===a.id).length,openFindings:findings.filter(f=>f.accountId===a.id&&f.status!=='resolved').length}))));
});
app.get('/v1/accounts/:id',async(q,r)=>{
  if(!can(q.ctx.role,'dashboard.view'))return deny(r);
  const account=await findOne('accounts',scoped(q,{id:q.params.id}));
  if(!account)return err(r,404,'not_found','Account was not found.');
  const [resources,scans,findings,users]=await Promise.all([findMany('resources',scoped(q,{accountId:account.id})),findMany('scans',scoped(q,{accountId:account.id})),findMany('findings',scoped(q,{accountId:account.id})),findMany('users')]);
  r.json(item({account:{...account,ownerName:users.find(u=>u.id===account.ownerId)?.name||account.ownerId},resources:resources.map(x=>({...x,openFindings:findings.filter(f=>f.resourceId===x.id&&f.status!=='resolved').length})),scans,openFindings:findings.filter(f=>f.status!=='resolved').length,owners:users.map(u=>({id:u.id,name:u.name}))}));
});

app.post('/v1/accounts/:id/scans',async(q,r)=>{
  if(!can(q.ctx.role,'scans.run')&&!can(q.ctx.role,'scans.run_own'))return deny(r);
  const account=await findOne('accounts',scoped(q,{id:q.params.id}));
  if(!account)return err(r,404,'not_found','Account was not found.');
  const owned=await ownsAccount(q,account);
  const assigned=await findMany('findings',scoped(q,{accountId:account.id,assigneeId:q.ctx.user.id,status:{$ne:'resolved'}}));
  if(!canOn(q.ctx.role,'scans.run',owned||assigned.length>0))return deny(r,'Cloud engineers can scan only accounts they own or accounts with findings assigned to them.');
  if(account.status==='disconnected')return err(r,409,'account_disconnected','Reconnect this fictional account before scanning.');
  const rules=account.id==='ACC-0001'?CHECKS.filter(rule=>rule.provider===account.provider).slice(0,20):DEMO_SCAN_RULES.filter(rule=>rule.provider===account.provider);
  const startedAt=now(),scanId=await nextId('SCN');
  let opened=0,resolved=0,passed=0;
  const results=[];
  for(const rule of rules){
    const override=account.checkOverrides?.[rule.id];
    const simpleRule=DEMO_SCAN_RULES.find(x=>x.id===rule.id);
    const status=override||(simpleRule?(account.configurations?.[simpleRule.configKey]===simpleRule.expected?'passed':'failed'):'passed');
    const old=await findOne('findings',scoped(q,{accountId:account.id,checkId:rule.id,status:{$ne:'resolved'}}));
    let findingId=old?.id;
    if(status==='failed'&&!old){
      const resource=(await findMany('resources',scoped(q,{accountId:account.id})))[0];
      const finding={id:await nextId('FND'),tenantId:q.ctx.tenantId,checkId:rule.id,resourceId:resource?.id,accountId:account.id,severity:rule.severity,status:'open',assigneeId:undefined,firstSeen:startedAt,lastSeen:startedAt,history:[{at:startedAt,by:'system',type:'opened',text:'Simulated scan detected a configuration issue.'}]};
      await insert('findings',finding);findingId=finding.id;opened++;
    }else if(status==='passed'&&old){
      await update('findings',{id:old.id,tenantId:q.ctx.tenantId},{status:'resolved',resolvedAt:startedAt,lastSeen:startedAt});
      if(old.remediationId)await update('remediations',{id:old.remediationId,tenantId:q.ctx.tenantId},{status:'verified',verifiedAt:startedAt,verifiedBy:q.ctx.user.id});
      resolved++;
    }
    if(status==='passed')passed++;
    results.push({id:`${scanId}:${rule.id}`,tenantId:q.ctx.tenantId,scanId,accountId:account.id,checkId:rule.id,status,evaluatedAt:startedAt,findingId,source:override?'stored_demo_configuration':'simulated_rule'});
  }
  const failed=results.length-passed;
  const scan={id:scanId,tenantId:q.ctx.tenantId,accountId:account.id,trigger:'on_demand',status:'completed',startedAt,finishedAt:now(),durationSec:2,pagesFetched:1,throttled:0,resourcesEvaluated:1,checksRun:rules.length,opened,resolved,log:[{t:startedAt,level:'info',msg:'Simulated provider configuration scan completed.'}],requestedBy:q.ctx.user.id,progress:100,resultSummary:{passed,failed,pending:0,excluded:0}};
  await insert('scans',scan);
  for(const result of results)await insert('scanResults',result);
  r.status(201).json(item(scan));
});
app.get('/v1/scans',async(q,r)=>{
  if(!can(q.ctx.role,'dashboard.view'))return deny(r);
  const [scans,accounts,users]=await Promise.all([findMany('scans',tenantFilter(q),{sort:{startedAt:-1}}),findMany('accounts',tenantFilter(q)),findMany('users')]);
  r.json(list(scans.map(s=>({...s,accountName:accounts.find(a=>a.id===s.accountId)?.name||s.accountId,provider:accounts.find(a=>a.id===s.accountId)?.provider||'aws',requestedByName:users.find(u=>u.id===s.requestedBy)?.name||'Schedule'}))));
});
app.get('/v1/scans/:id',async(q,r)=>{
  if(!can(q.ctx.role,'dashboard.view'))return deny(r);
  const scan=await findOne('scans',scoped(q,{id:q.params.id}));
  if(!scan)return err(r,404,'not_found','Scan not found.');
  const [account,user]=await Promise.all([findOne('accounts',scoped(q,{id:scan.accountId})),scan.requestedBy?findOne('users',{id:scan.requestedBy}):null]);
  const results=await findMany('scanResults',scoped(q,{scanId:scan.id}));
  r.json(item({scan,account,requestedByName:user?.name||'Schedule',results}));
});
app.get('/v1/scans/:id/results',async(q,r)=>{if(!can(q.ctx.role,'dashboard.view'))return deny(r);const scan=await findOne('scans',scoped(q,{id:q.params.id}));if(!scan)return err(r,404,'not_found','Scan not found.');r.json(list(await findMany('scanResults',scoped(q,{scanId:scan.id}))));});

app.get('/v1/findings',async(q,r)=>{
  if(!can(q.ctx.role,'findings.view'))return deny(r);
  const [findings,accounts,users,resources]=await Promise.all([findMany('findings',tenantFilter(q),{sort:{firstSeen:-1}}),findMany('accounts',tenantFilter(q)),findMany('users'),findMany('resources',tenantFilter(q))]);
  const rows=findings.map(f=>{const rule=CHECKS.find(x=>x.id===f.checkId),account=accounts.find(x=>x.id===f.accountId);const due=Date.parse(f.firstSeen)+(rule?.severity==='critical'?7:rule?.severity==='high'?30:90)*86400000;return {...f,history:[],checkTitle:rule?.title||f.checkId,provider:account?.provider||rule?.provider||'aws',service:rule?.service||'Cloud configuration',resourceName:resources.find(x=>x.id===f.resourceId)?.name||f.resourceId||account?.name||f.accountId,resourceType:rule?.resourceType||'Cloud resource',assigneeName:users.find(u=>u.id===f.assigneeId)?.name,due:new Date(f.dueOverride||due).toISOString(),overdue:f.status!=='resolved'&&due<Date.now(),open:f.status!=='resolved'&&f.status!=='risk_accepted'};});
  r.json(list(rows));
});
app.patch('/v1/findings',async(q,r)=>{
  if(!can(q.ctx.role,'findings.assign')&&!can(q.ctx.role,'findings.status')&&!can(q.ctx.role,'findings.status_own'))return deny(r);
  const ids=Array.isArray(q.body.ids)?q.body.ids:[];
  if(!ids.length)return err(r,422,'validation_failed','Choose at least one finding.');
  const findings=await Promise.all(ids.map(id=>findOne('findings',scoped(q,{id}))));
  if(findings.some(f=>!f))return err(r,404,'not_found','One or more findings were not found.');
  if(Object.hasOwn(q.body,'assigneeId')||Object.hasOwn(q.body,'dueOverride'))if(!can(q.ctx.role,'findings.assign'))return deny(r,'Your role cannot assign findings or change due dates.');
  if(q.body.assigneeId){const assignee=await findOne('users',{id:q.body.assigneeId,status:'active'});const membership=assignee?.memberships?.find(m=>m.tenantId===q.ctx.tenantId);if(!membership||!['owner','security_engineer','cloud_engineer'].includes(membership.role))return err(r,422,'invalid_assignee','Choose an active owner, security engineer, or cloud engineer in this organization.');}
  if(q.body.dueOverride!==undefined&&q.body.dueOverride!==null&&!Number.isFinite(Date.parse(q.body.dueOverride)))return err(r,422,'invalid_due_date','Enter a valid due date.');
  if(Object.hasOwn(q.body,'status')||q.body.comment){for(const f of findings){const owns=await ownsFinding(q,f);if(!canOn(q.ctx.role,'findings.status',owns))return deny(r,'You can update only findings assigned to you or in accounts you own.');}}
  if(q.body.status&&!['open','in_progress','remediation_applied','resolved','risk_accepted'].includes(q.body.status))return err(r,422,'validation_failed','The requested finding status is invalid.');
  let updated=0;
  for(const findingId of ids){
    const finding=await findOne('findings',scoped(q,{id:findingId}));
    if(!finding)continue;
    const changes={};
    for(const key of ['status','assigneeId','dueOverride'])if(Object.hasOwn(q.body,key))changes[key]=q.body[key];
    if(q.body.comment)changes.history=[...(finding.history||[]),{at:now(),by:q.ctx.user.id,type:'comment',text:String(q.body.comment).slice(0,2000)}];
    if(Object.keys(changes).length){await update('findings',{id:findingId,tenantId:q.ctx.tenantId},changes);updated++;}
  }
  r.json(item({updated}));
});
app.get('/v1/checks',async(q,r)=>{if(!can(q.ctx.role,'frameworks.view'))return deny(r);const providers=new Set((await findMany('accounts',tenantFilter(q))).map(a=>a.provider));r.json(list(CHECKS.map(c=>({...c,enabled:true,applicable:providers.has(c.provider),passRate:null,failing:0,evaluated:0,controls:CONTROLS.filter(x=>x.checkIds.includes(c.id)).length}))));});
app.get('/v1/frameworks',async(q,r)=>{if(!can(q.ctx.role,'frameworks.view'))return deny(r);const org=await findOne('organizations',{id:q.ctx.tenantId});const allowed=new Set(org?.frameworks||[]);r.json(list(FRAMEWORKS.filter(f=>allowed.has(f.key))));});
app.get('/v1/remediation/queue',async(q,r)=>{if(!can(q.ctx.role,'remediation.generate')&&!can(q.ctx.role,'remediation.generate_own'))return deny(r);const findings=await findMany('findings',scoped(q,{status:{$in:['open','in_progress','remediation_applied']}}));const rows=[];for(const f of findings){if(can(q.ctx.role,'remediation.generate')||await ownsFinding(q,f))rows.push({...f,check:CHECKS.find(c=>c.id===f.checkId)});}r.json(list(rows));});
app.post('/v1/remediations/preview',async(q,r)=>{const check=CHECKS.find(c=>c.id===q.body.checkId);if(!check)return err(r,404,'not_found','Check was not found.');const ids=Array.isArray(q.body.findingIds)?q.body.findingIds:[];if(!ids.length)return err(r,422,'validation_failed','Choose at least one finding.');const findings=await Promise.all(ids.map(id=>findOne('findings',scoped(q,{id,checkId:check.id}))));if(findings.some(f=>!f))return err(r,404,'not_found','One or more findings were not found for that check.');for(const f of findings)if(!canOn(q.ctx.role,'remediation.generate',await ownsFinding(q,f)))return deny(r,'Your role cannot generate a remediation for these findings.');r.json(item({checkId:check.id,format:q.body.format||'terraform',script:`# SIMULATED PREVIEW ONLY\n# ${check.title}\n# No cloud API calls or infrastructure changes are performed.`}));});
app.post('/v1/remediations',async(q,r)=>{
  if(!can(q.ctx.role,'remediation.generate')&&!can(q.ctx.role,'remediation.generate_own'))return deny(r);
  const check=CHECKS.find(c=>c.id===q.body.checkId);
  if(!check||!Array.isArray(q.body.findingIds)||!q.body.findingIds.length)return err(r,422,'validation_failed','Choose a valid check and at least one finding.');
  const findings=await Promise.all(q.body.findingIds.map(id=>findOne('findings',scoped(q,{id}))));
  if(findings.some(f=>!f||f.checkId!==check.id))return err(r,404,'not_found','One or more findings were not found for that check.');
  for(const f of findings)if(!canOn(q.ctx.role,'remediation.generate',await ownsFinding(q,f)))return deny(r,'Your role cannot generate a remediation for these findings.');
  if(new Set(findings.map(f=>f.accountId)).size!==1)return err(r,422,'validation_failed','A remediation can include findings from only one account.');
  const remediation={id:await nextId('REM'),tenantId:q.ctx.tenantId,checkId:check.id,findingIds:q.body.findingIds,format:q.body.format||'terraform',script:`# SIMULATED ONLY\n# ${check.title}\n# This preview is not executable and never calls a cloud provider.`,status:'generated',generatedBy:q.ctx.user.id,generatedAt:now()};
  await insert('remediations',remediation);r.status(201).json(item(remediation));
});
app.post('/v1/remediations/:id/applied',async(q,r)=>{
  if(!can(q.ctx.role,'remediation.apply')&&!can(q.ctx.role,'remediation.apply_own'))return deny(r);
  const remediation=await findOne('remediations',scoped(q,{id:q.params.id}));
  if(!remediation)return err(r,404,'not_found','Remediation was not found.');
  if(remediation.status!=='generated')return err(r,409,'invalid_state','Only a generated remediation can be marked applied.');
  const findings=await findMany('findings',scoped(q,{id:{$in:remediation.findingIds}}));
  if(findings.length!==remediation.findingIds.length)return err(r,409,'invalid_state','The remediation no longer matches its findings.');
  for(const f of findings)if(!canOn(q.ctx.role,'remediation.apply',await ownsFinding(q,f)))return deny(r,'Your role cannot apply this remediation.');
  await update('remediations',{id:remediation.id,tenantId:q.ctx.tenantId},{status:'applied',appliedBy:q.ctx.user.id,appliedAt:now()});
  for(const finding of findings)await update('findings',{id:finding.id,tenantId:q.ctx.tenantId},{status:'remediation_applied',remediationId:remediation.id,history:[...(finding.history||[]),{at:now(),by:q.ctx.user.id,type:'remediation',text:'Simulated remediation marked applied; a rescan is required to verify.'}]});
  const account=await findOne('accounts',scoped(q,{id:findings[0]?.accountId}));
  if(account){account.checkOverrides={...(account.checkOverrides||{}),[remediation.checkId]:'passed'};await replace('accounts',account);}
  r.json(item({ok:true,remediationId:remediation.id}));
});
app.get('/v1/evidence',async(q,r)=>{if(!can(q.ctx.role,'packages.view')&&!can(q.ctx.role,'evidence.add'))return deny(r);r.json(list(await findMany('evidence',tenantFilter(q),{sort:{collectedAt:-1}})));});
app.post('/v1/evidence',async(q,r)=>{
  if(!can(q.ctx.role,'evidence.add'))return deny(r);
  const input=q.body||{};
  if(!Array.isArray(input.controlIds)||!input.controlIds.length||String(input.title||'').trim().length<4)return err(r,422,'validation_failed','Evidence needs a title and at least one control.');
  if(Date.parse(input.periodEnd)<Date.parse(input.periodStart))return err(r,422,'validation_failed','Evidence period end must not be before its start.');
  const evidence={id:await nextId('EVD'),tenantId:q.ctx.tenantId,controlIds:input.controlIds,title:String(input.title).trim(),kind:'manual',description:String(input.description||''),collectedAt:now(),periodStart:input.periodStart,periodEnd:input.periodEnd,sha256:input.sha256,fileName:input.fileName,fileSize:input.fileSize,collectorId:q.ctx.user.id,versions:[{version:1,at:now(),status:'submitted',submittedBy:q.ctx.user.id}]};
  await insert('evidence',evidence);r.status(201).json(item(evidence));
});
app.get('/v1/dashboard',async(q,r)=>{
  if(!can(q.ctx.role,'dashboard.view'))return deny(r);
  const [findings,scans,accounts]=await Promise.all([findMany('findings',tenantFilter(q)),findMany('scans',tenantFilter(q),{sort:{startedAt:-1}}),findMany('accounts',tenantFilter(q))]);
  const open=findings.filter(f=>f.status!=='resolved'&&f.status!=='risk_accepted');
  const latest= [...scans].sort((a,b)=>Date.parse(b.finishedAt||b.startedAt)-Date.parse(a.finishedAt||a.startedAt))[0];
  const summary=latest?.resultSummary||{passed:0,failed:0,pending:0,excluded:0};
  const eligible=summary.passed+summary.failed;
  r.json(item({score:eligible?Math.round(summary.passed/eligible*100):0,checks:{...summary,total:summary.passed+summary.failed+summary.pending+summary.excluded},findings:open,scans,accounts,latestScanId:latest?.id}));
});
app.post('/v1/workspace/reset',(_q,r)=>err(r,409,'reset_requires_seed_command','Use the reviewed explicit seed workflow; the API does not reset shared demo data.'));
app.use((error,_q,r,_next)=>{console.error(error);err(r,500,'internal_error','Unexpected server error.');});

export default app;
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  const port=Number(process.env.PORT||4000);
  app.listen(port,()=>console.log(`AuditTrail demo API listening on ${port}`));
}
process.on('SIGTERM',()=>{void closeRepositories();});
