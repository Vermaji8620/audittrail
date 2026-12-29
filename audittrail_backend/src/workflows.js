import { createHash } from 'node:crypto';
import { atomic, findMany, findOne, insert, nextId, update, updateMany } from './repositories.js';
import { can, canOn } from './permissions.js';
import { CHECKS, matchesResource } from './catalog.js';

export const now = () => new Date().toISOString();
export const scope = (q, fields = {}) => ({...fields, tenantId:q.ctx.tenantId});
export const members = q => findMany('users', {status:'active','memberships.tenantId':q.ctx.tenantId});
export const roleOf = (q,u) => u.memberships.find(m=>m.tenantId===q.ctx.tenantId)?.role;
export const nameOf = (users,id) => users.find(u=>u.id===id)?.name || id || '';
export const uniqueIds = ids => Array.isArray(ids) && ids.length>0 && ids.length<=100 && ids.every(id=>typeof id==='string' && id.trim()) && new Set(ids).size===ids.length;
export function fail(status,message,code) {
  throw Object.assign(new Error(message),{status,code:code||({403:'forbidden',404:'not_found',409:'invalid_state',422:'validation_failed'})[status]});
}
export function requireRole(q,action) {
  if(!can(q.ctx.role,action)) fail(403,'Your role cannot perform this action.');
}
export function route(handler,{write=false,created=false,listing=false}={}) {
  return async(q,r,next)=>{
    try {
      const data = await (write ? atomic(()=>handler(q)) : handler(q));
        const page=Math.max(1,Number.parseInt(q.query.page||'1',10)||1);
        const pageSize=q.query.page!==undefined||q.query.pageSize!==undefined?Math.min(100,Math.max(1,Number.parseInt(q.query.pageSize||'10',10)||10)):Math.max(1,data.length);
        r.status(created?201:200).json(listing ? {data:data.slice((page-1)*pageSize,page*pageSize),meta:{page,pageSize,total:data.length}} : {data});
    } catch(error) {
      if(error.code===11000) return r.status(409).json({status:409,code:'duplicate',message:'This operation was already recorded.'});
      if(error.status && error.code) return r.status(error.status).json({status:error.status,code:error.code,message:error.message});
      next(error);
    }
  };
}
export async function audit(q,action,entity,summary) {
  await insert('auditEvents',scope(q,{id:await nextId('LOG'),at:now(),actorId:q.ctx.user.id,action,entity,summary}));
}
export async function notify(q,users,kind,title,body,href) {
  for(const userId of new Set(users.filter(Boolean))) {
    await insert('notifications',scope(q,{id:await nextId('NTF'),at:now(),userId,kind,title,body,href,read:false}));
  }
}
export const reviewers = async q => (await members(q)).filter(u=>u.id!==q.ctx.user.id && can(roleOf(q,u),'exceptions.decide')).map(u=>u.id);
export function effectiveException(e,at=Date.now()) {
  return ['requested','approved'].includes(e.status) && Date.parse(e.expiresAt)<=at ? {...e,status:'expired'} : e;
}
export function activeException(f,exceptions,at=Date.now()) {
  return exceptions.find(e=>['approved','expired'].includes(e.status) && e.findingIds?.includes(f.id) &&
    Date.parse(e.decidedAt||e.requestedAt||0)<=at && Date.parse(e.expiresAt)>at);
}
export function effectiveFinding(f,exceptions) {
  if(f.status==='resolved') return f;
  if(activeException(f,exceptions)) return {...f,status:'risk_accepted'};
  if(f.status==='risk_accepted' && exceptions.some(e=>e.findingIds?.includes(f.id) && ['approved','expired'].includes(e.status)))
    return {...f,status:f.beforeException||'open'};
  return f;
}
export const dueAt = (f,settings) => Date.parse(f.dueOverride||f.firstSeen)+(f.dueOverride?0:(settings?.sla?.[f.severity]??({critical:7,high:30,medium:90,low:180})[f.severity]??90)*86400000);
export function validDate(value) {
  return typeof value==='string' && /^\d{4}-\d\d-\d\d(?:T\d\d:\d\d:\d\d(?:\.\d{1,3})?Z)?$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value.slice(0,10);
}
export async function changeFinding(q,f,changes,type,text) {
  const entry={at:now(),by:q.ctx.user.id,type,text};
  const result=await update('findings',scope(q,{id:f.id}),{...changes,history:[...(f.history||[]),entry]});
  if(!result.matchedCount) fail(409,'The finding changed. Refresh and try again.');
  await audit(q,'finding.'+type,f.id,text);
}
async function selected(q,ids,action) {
  if(!uniqueIds(ids)) fail(422,'Choose distinct findings.');
  if(!can(q.ctx.role,action)&&!can(q.ctx.role,action+'_own'))fail(403,'Your role cannot perform this action.');
  const exceptions=await findMany('exceptions',scope(q));
  const rows=[];
  for(const id of ids) {
    const source=await findOne('findings',scope(q,{id}));
    if(!source) fail(404,'Finding was not found.');
    const account=await findOne('accounts',scope(q,{id:source.accountId}));
    if(!account) fail(404,'Account was not found.');
    if(!CHECKS.some(c=>c.id===source.checkId&&c.provider===account.provider)||!await findOne('resources',scope(q,{id:source.resourceId,accountId:account.id})))fail(404,'Finding resource or check was not found.');
    const owns=source.assigneeId===q.ctx.user.id||account.ownerId===q.ctx.user.id;
    if(!canOn(q.ctx.role,action,owns)) fail(403,'Your role cannot act on these findings.');
    rows.push(effectiveFinding(source,exceptions));
  }
  return rows;
}
async function patchFindings(q) {
  const body=q.body||{};
  const keys=Object.keys(body).filter(k=>k!=='ids');
  if(keys.some(k=>['assigneeId','dueOverride'].includes(k))) requireRole(q,'findings.assign');
  if(keys.includes('status')) {
    const action=body.status==='risk_accepted'?'exceptions.decide':'findings.status';
    if(!can(q.ctx.role,action)&&!can(q.ctx.role,action+'_own')) fail(403,'Your role cannot perform this action.');
  }
  if(keys.includes('comment')&&!can(q.ctx.role,'findings.status')&&!can(q.ctx.role,'findings.status_own')) fail(403,'Your role cannot perform this action.');
  if(!keys.length&&!can(q.ctx.role,'findings.status')&&!can(q.ctx.role,'findings.status_own')) fail(403,'Your role cannot perform this action.');
  if(!keys.length||keys.some(k=>!['status','assigneeId','dueOverride','comment'].includes(k))) fail(422,'Choose valid finding changes.');
  const risk=body.status==='risk_accepted';
  if(keys.includes('status')&&!['open','in_progress','risk_accepted'].includes(body.status)) fail(422,'Use remediation and a successful rescan to resolve findings.');
  if(keys.includes('comment')&&(typeof body.comment!=='string'||!body.comment.trim()||body.comment.length>2000)) fail(422,'Enter a comment of up to 2,000 characters.');
  if(keys.includes('dueOverride')&&body.dueOverride!==null&&!validDate(body.dueOverride)) fail(422,'Enter a valid due date.','invalid_due_date');
  const users=await members(q);
  if(keys.includes('assigneeId')&&body.assigneeId!==null&&!users.some(u=>u.id===body.assigneeId&&['owner','security_engineer','cloud_engineer'].includes(roleOf(q,u)))) fail(422,'Choose an eligible active member.','invalid_assignee');
  const rows=await selected(q,body.ids,risk&&keys.length===1?'exceptions.decide':'findings.status');
  const exceptions=await findMany('exceptions',scope(q));
  for(const f of rows) {
    if(risk&&!activeException(f,exceptions)) fail(409,'An active approved exception is required.','approved_exception_required');
    if(f.status==='resolved'||(!risk&&f.status==='risk_accepted')||(f.status==='remediation_applied'&&keys.includes('status'))) fail(409,'This finding is closed or awaiting verification.');
  }
  for(const f of rows) {
    const changes={},history=[...(f.history||[])];
    for(const key of keys) {
      const value=body[key];
      if(key!=='comment'&&f[key]===value) continue;
      const type=({assigneeId:'assigned',dueOverride:'due_date',status:'status',comment:'comment'})[key];
      const label=v=>key==='assigneeId'?nameOf(users,v)||'Unassigned':v||'SLA';
      const text=key==='comment'?value.trim():key+' changed from '+label(f[key])+' to '+label(value)+'.';
      if(key!=='comment') changes[key]=value;
      history.push({at:now(),by:q.ctx.user.id,type,text,previous:f[key]??null,value});
      await audit(q,'finding.'+type,f.id,text);
    }
    if(history.length!==(f.history||[]).length) {
      const unset={};
      for(const key of ['assigneeId','dueOverride']) if(changes[key]===null){unset[key]='';delete changes[key];}
      await update('findings',scope(q,{id:f.id}),{$set:{...changes,history},$unset:unset});
    }
    if(body.assigneeId&&body.assigneeId!==f.assigneeId) await notify(q,[body.assigneeId],'finding','Finding assigned',f.id+' was assigned to you.','/findings/'+f.id);
  }
  return {updated:rows.length};
}
async function requestException(q) {
  const {findingIds,justification,compensatingControl,expiresAt}=q.body||{};
  const fs=await selected(q,findingIds,'exceptions.request');
  if(fs.some(f=>f.accountId!==fs[0].accountId||f.checkId!==fs[0].checkId)) fail(422,'Choose findings for one check and account.');
  if(fs.some(f=>!['open','in_progress'].includes(f.status))) fail(409,'Choose actionable findings.');
  if(typeof justification!=='string'||justification.trim().length<30||justification.length>4000||typeof compensatingControl!=='string'||compensatingControl.trim().length<15||compensatingControl.length>2000) fail(422,'Enter at least 30 characters for justification and 15 for compensating controls.');
  const duration=Date.parse(expiresAt)-Date.now();
  if(!validDate(expiresAt)||duration<=86400000||duration>366*86400000) fail(422,'Choose an expiry more than one day and at most 366 days away.');
  const existing=await findMany('exceptions',scope(q));
  if(existing.some(e=>effectiveException(e).status==='requested'&&e.findingIds.some(id=>findingIds.includes(id)))) fail(409,'A request is already pending.');
  const e=scope(q,{id:await nextId('EXC'),accountId:fs[0].accountId,checkId:fs[0].checkId,scope:'resources',findingIds,justification:justification.trim(),compensatingControl:compensatingControl.trim(),expiresAt:new Date(expiresAt).toISOString(),requesterId:q.ctx.user.id,requestedAt:now(),status:'requested'});
  await insert('exceptions',e);
  for(const f of fs) await changeFinding(q,f,{exceptionId:e.id},'exception',e.id+' requested.');
  await audit(q,'exception.requested',e.id,'Requested an exception for '+e.checkId);
  await notify(q,await reviewers(q),'exception','Exception awaiting review',e.id+' needs a decision.','/exceptions/'+e.id);
  return e;
}
async function decideException(q) {
  requireRole(q,'exceptions.decide');
  const e=await findOne('exceptions',scope(q,{id:q.params.id}));
  if(!e) fail(404,'Exception was not found.');
  if(e.requesterId===q.ctx.user.id) fail(403,'Another reviewer must decide this request.','self_approval');
  if(effectiveException(e).status!=='requested') fail(409,'This request is no longer pending.');
  const {decision,note=''}=q.body||{};
  if(!['approved','rejected'].includes(decision)||typeof note!=='string'||note.length>2000||(decision==='rejected'&&note.trim().length<5)) fail(422,'Choose a decision and provide a reason for rejection.');
  const fs=await selected(q,e.findingIds,'exceptions.decide');
  if(fs.some(f=>f.exceptionId!==e.id||f.checkId!==e.checkId||f.accountId!==e.accountId||!['open','in_progress'].includes(f.status))) fail(409,'The linked findings changed.');
  await update('exceptions',scope(q,{id:e.id,status:'requested'}),{status:decision,approverId:q.ctx.user.id,decidedAt:now(),decisionNote:note.trim()});
  for(const f of fs) await changeFinding(q,f,decision==='approved'?{status:'risk_accepted',beforeException:f.status}:{},'exception',e.id+' '+decision+'.');
  await audit(q,'exception.'+decision,e.id,'Exception '+decision+'.');
  await notify(q,[e.requesterId],'exception','Exception '+decision,e.id+' was '+decision+'.','/exceptions/'+e.id);
  return {ok:true};
}

export function simulatedResult(account,resourceId,rule,defaultValue) {
  return account.resourceOverrides?.[resourceId]?.[rule.id]??account.checkOverrides?.[rule.id]??defaultValue;
}
async function remediationTargets(q,account,check,findings) {
  const targets=[];
  for(const finding of findings){
    const resource=await findOne('resources',scope(q,{id:finding.resourceId,accountId:account.id}));
    if(!resource)fail(404,'Resource was not found.');
    if(!matchesResource(check,account,resource)){
      fail(409,check.id+' requires '+check.resourceType+'. Check the resource linked to '+finding.id+'.','resource_type_mismatch');
    }
    const current=simulatedResult(account,resource.id,check,'failed');
    targets.push(resource.name+' ('+resource.id+') '+current+' → passed');
  }
  return targets;
}
async function preview(q,create=false) {
  const {findingIds,checkId,format='terraform',previewHash}=q.body||{};
  const fs=await selected(q,findingIds,'remediation.generate');
  const check=CHECKS.find(c=>c.id===checkId);
  if(!check||fs.some(f=>f.checkId!==checkId||f.accountId!==fs[0].accountId)) fail(422,'Choose one check and account.');
  if(!check.remediation)fail(422,'This check does not support automated remediation.');
  if(!['terraform',({aws:'aws_cli',azure:'az_cli',gcp:'gcloud'})[check.provider]].includes(format)) fail(422,'Choose a format for this provider.');
  const account=await findOne('accounts',scope(q,{id:fs[0].accountId}));
  if(account.provider!==check.provider||account.status==='disconnected'||fs.some(f=>!['open','in_progress'].includes(f.status))) fail(409,'These findings are unavailable for remediation.');
  const targets=await remediationTargets(q,account,check,fs);
  const script=['# Simulated '+format+' change for '+account.name,'# '+check.title,...targets,'# Rescan to verify the simulated change.'].join('\n');
  const hash=createHash('sha256').update(JSON.stringify([script,fs.map(f=>[f.id,f.status,f.assigneeId,f.lastSeen,f.remediationId])])).digest('hex');
  if(!create) return {script,checkId,format,previewHash:hash};
  if(previewHash!==undefined&&previewHash!==hash) fail(409,'The preview changed. Generate a fresh preview.');
  const remediation=scope(q,{id:await nextId('REM'),checkId,findingIds,format,script,previewHash:hash,targets,status:'generated',generatedAt:now(),generatedBy:q.ctx.user.id});
  await insert('remediations',remediation);
  for(const f of fs) await changeFinding(q,f,{remediationId:remediation.id},'remediation',remediation.id+' generated.');
  await audit(q,'remediation.generated',remediation.id,'Generated a simulated fix for '+checkId);
  return remediation;
}
async function apply(q) {
  const rem=await findOne('remediations',scope(q,{id:q.params.id}));
  if(!rem) fail(404,'Remediation was not found.');
  const fs=await selected(q,rem.findingIds,'remediation.apply');
  if(rem.status!=='generated'||fs.some(f=>f.checkId!==rem.checkId||f.accountId!==fs[0].accountId||!['open','in_progress'].includes(f.status)||f.remediationId&&f.remediationId!==rem.id)) fail(409,'The remediation is no longer applicable.');
  const account=await findOne('accounts',scope(q,{id:fs[0].accountId}));
  const check=CHECKS.find(c=>c.id===rem.checkId&&c.provider===account.provider&&c.remediation);
  if(!check)fail(409,'The check is no longer available.');
  if(account.status==='disconnected') fail(409,'Reconnect this account first.');
  const targets=await remediationTargets(q,account,check,fs);
  if(!Array.isArray(rem.targets)||rem.targets.length!==targets.length||targets.some((target,i)=>target!==rem.targets[i])){
    fail(409,'The remediation targets changed or are missing. Generate a new preview.');
  }
  const resourceOverrides=structuredClone(account.resourceOverrides||{});
  for(const f of fs) {
    resourceOverrides[f.resourceId]={...resourceOverrides[f.resourceId],[rem.checkId]:'passed'};
    await changeFinding(q,f,{status:'remediation_applied',remediationId:rem.id},'remediation',rem.id+' applied. A rescan is required.');
  }
  await update('accounts',scope(q,{id:account.id}),{resourceOverrides});
  await update('remediations',scope(q,{id:rem.id,status:'generated'}),{status:'applied',appliedAt:now(),appliedBy:q.ctx.user.id});
  await audit(q,'remediation.applied',rem.id,'Applied simulated changes.');
  return {ok:true,remediationId:rem.id,accounts:[account.id]};
}
export function registerWorkflows(app,visibleFindings) {
  const write={write:true},create={write:true,created:true},listing={listing:true};
  app.patch('/v1/findings',route(patchFindings,write));
  app.post('/v1/exceptions',route(requestException,create));
  app.post('/v1/exceptions/:id/decision',route(decideException,write));
  async function exceptions(q) {
    const rows=await visibleFindings(q);
    const users=await members(q);
    const entries=await findMany('exceptions',scope(q),{sort:{requestedAt:-1}});
    return entries.filter(e=>e.findingIds?.length&&e.findingIds.every(id=>rows.some(f=>f.id===id))).map(source=>{
      const e=effectiveException(source);
      const first=rows.find(f=>f.id===e.findingIds[0]);
      return {...e,checkTitle:first.checkTitle,accountName:first.accountName,requesterName:nameOf(users,e.requesterId),approverName:nameOf(users,e.approverId)};
    });
  }
  app.get('/v1/exceptions',route(exceptions,listing));
  app.get('/v1/exceptions/:id',route(async q=>{
    const exception=(await exceptions(q)).find(e=>e.id===q.params.id);
    if(!exception) fail(404,'Exception was not found.');
    return {exception,check:CHECKS.find(c=>c.id===exception.checkId),findings:(await visibleFindings(q)).filter(f=>exception.findingIds.includes(f.id))};
  }));
  app.get('/v1/remediation/queue',route(async q=>{
    if(!can(q.ctx.role,'remediation.generate_own')) requireRole(q,'remediation.generate');
    const rows=await visibleFindings(q);
    const users=await members(q);
    const groups=new Map();
    for(const f of rows) {
      const check=CHECKS.find(c=>c.id===f.checkId);
      if(!check?.remediation||!['open','in_progress'].includes(f.status)) continue;
      const key=f.accountId+':'+check.id;
      if(!groups.has(key)) groups.set(key,{key,check,findings:[]});
      groups.get(key).findings.push(f);
    }
    const allHistory=(await findMany('remediations',scope(q),{sort:{generatedAt:-1}})).filter(r=>r.findingIds.every(id=>rows.some(f=>f.id===id))).map(r=>({...r,generatedByName:nameOf(users,r.generatedBy),appliedByName:nameOf(users,r.appliedBy)}));
    const page=Math.max(1,Number.parseInt(q.query.page||'1',10)||1),pageSize=Math.min(100,Math.max(1,Number.parseInt(q.query.pageSize||'10',10)||10));
    return {groups:[...groups.values()],history:allHistory.slice((page-1)*pageSize,page*pageSize),historyMeta:{page,pageSize,total:allHistory.length}};
  }));
  app.post('/v1/remediations/preview',route(q=>preview(q)));
  app.post('/v1/remediations',route(q=>preview(q,true),create));
  app.post('/v1/remediations/:id/applied',route(apply,write));
  app.get('/v1/audit-log',route(async q=>{
    requireRole(q,'activity.view');
    const users=await members(q);
    const filter=scope(q);
    for(const key of ['action','actorId','entity']) if(typeof q.query[key]==='string') filter[key]=q.query[key];
    return (await findMany('auditEvents',filter,{sort:{at:-1,id:-1}})).map(e=>({...e,actorName:nameOf(users,e.actorId)}));
  },listing));
  const recipient=q=>scope(q,{userId:q.ctx.user.id});
  app.get('/v1/notifications',route(async q=>{
    const rows=await findMany('notifications',recipient(q),{sort:{at:-1,id:-1}});
    if(!can(q.ctx.role,'findings.view')&&!can(q.ctx.role,'findings.view_own')) {
      const packages=await findMany('packages',scope(q));
      return rows.filter(n=>n.kind==='audit'&&packages.some(p=>n.href==='/audits/'+p.id&&['shared','closed'].includes(p.status)&&p.auditorUserIds?.includes(q.ctx.user.id)));
    }
    const settings=await findOne('settings',scope(q));
    for(const f of await visibleFindings(q)) {
      if(!f.overdue||f.assigneeId!==q.ctx.user.id) continue;
      const id='NTF-'+createHash('sha256').update(JSON.stringify([q.ctx.tenantId,q.ctx.user.id,f.id,dueAt(f,settings)])).digest('hex');
      if(rows.some(n=>n.id===id)) continue;
      const entry={...recipient(q),id,at:now(),kind:'finding',title:'Overdue finding',body:f.id+' is past its due date.',href:'/findings/'+f.id,read:false};
      try { await insert('notifications',entry); rows.unshift(entry); } catch(e) { if(e.code!==11000) throw e; }
    }
    return rows;
  },listing));
  app.post('/v1/notifications/:id/read',route(async q=>{
    const result=await update('notifications',{...recipient(q),id:q.params.id},{read:true});
    if(!result.matchedCount) fail(404,'Notification was not found.');
    return {ok:true};
  },write));
  app.post('/v1/notifications/read-all',route(async q=>{
    await updateMany('notifications',{...recipient(q),read:false},{read:true});
    return {ok:true};
  },write));
}

