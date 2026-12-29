import {createHash} from 'node:crypto';
import {findOne,findMany,insert,update,nextId} from './repositories.js';
import {can} from './permissions.js';
import {CONTROLS,FRAMEWORKS} from './catalog.js';
import {audit,fail,members,nameOf,notify,now,requireRole,reviewers,roleOf,route,scope,uniqueIds,validDate} from './workflows.js';

const day=86400000;
const latest=e=>e.versions?.at(-1);
const approved=e=>latest(e)?.status==='approved';
const isShared=(q,p)=>['shared','closed'].includes(p.status)&&p.auditorUserIds?.includes(q.ctx.user.id);
const visiblePackage=(q,p)=>can(q.ctx.role,'packages.view')||can(q.ctx.role,'packages.view_shared')&&isShared(q,p);
const within=(e,p)=>Date.parse(e.periodStart)<=Date.parse(p.periodEnd)+day-1&&Date.parse(e.periodEnd)>=Date.parse(p.periodStart);
const controlsFor=(e,p)=>CONTROLS.filter(c=>c.framework===p.framework&&e.controlIds.includes(c.id)&&!p.excludedControlIds?.includes(c.id));
const pinned=(e,p,v)=>p.evidenceVersions?.some(ref=>ref.id===e.id&&ref.version===v.version);
const allowedVersion=(q,e,v,packages)=>{
  if(v.status==='draft')return e.collectorId===q.ctx.user.id;
  if(can(q.ctx.role,'evidence.read'))return true;
  if(can(q.ctx.role,'evidence.read_own'))return e.collectorId===q.ctx.user.id;
  return can(q.ctx.role,'evidence.read_shared')&&v.status==='approved'&&packages.some(p=>isShared(q,p)&&pinned(e,p,v)&&within(e,p)&&controlsFor(e,p).length);
};
function metadata(e,v){
  const {content,...version}=v;
  return {...version,hasFile:Boolean(content),sha256:v.sha256||e.sha256||'',fileName:v.fileName||e.fileName,fileSize:v.fileSize||e.fileSize};
}
function show(q,e,packages,users){
  const versions=(e.versions||[]).filter(v=>allowedVersion(q,e,v,packages)).map(v=>({...metadata(e,v),submittedByName:nameOf(users,v.submittedBy),reviewedByName:nameOf(users,v.reviewedBy)}));
  if(!versions.length&&e.versions?.length)return null;
  if(!versions.length&&!can(q.ctx.role,'evidence.read')&&!(can(q.ctx.role,'evidence.read_own')&&e.collectorId===q.ctx.user.id))return null;
  const v=versions.at(-1);
  const {versions:ignored,...base}=e;
  const item={...base,versions,collectorName:nameOf(users,e.collectorId),sha256:v?.sha256||e.sha256||'',fileName:v?.fileName||e.fileName,fileSize:v?.fileSize||e.fileSize};
  if(can(q.ctx.role,'evidence.read_shared')){
    delete item.packageId;
    item.controlIds=[...new Set(packages.filter(p=>isShared(q,p)&&e.versions.some(v=>pinned(e,p,v)&&v.status==='approved')&&within(e,p)).flatMap(p=>controlsFor(e,p).map(c=>c.id)))];
    delete item.findingId;
    delete item.scanId;
    delete item.resultIds;
  }
  item.controlRefs=item.controlIds.map(id=>CONTROLS.find(c=>c.id===id)?.ref||id);
  return item;
}
function file(input) {
  if(input.content===undefined&&input.fileName===undefined)return {};
  const {fileName,content}=input;
  if(typeof fileName!=='string'||!/^[-\p{L}\p{N} _().]{1,120}\.(pdf|png|jpe?g|txt|csv)$/iu.test(fileName)||typeof content!=='string'||!content||content.length>800000)fail(422,'Choose a PDF, PNG, JPEG, TXT or CSV sample up to 600 KB.');
  const bytes=Buffer.from(content,'base64');
  if(bytes.toString('base64')!==content||bytes.length>600000)fail(422,'Invalid sample file.');
  const ext=fileName.split('.').at(-1).toLowerCase();
  const valid=ext==='pdf'?bytes.subarray(0,5).toString()==='%PDF-'&&bytes.subarray(-1024).toString().includes('%%EOF'):
    ext==='png'?bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a':
    ['jpg','jpeg'].includes(ext)?bytes.subarray(0,3).toString('hex')==='ffd8ff'&&bytes.subarray(-2).toString('hex')==='ffd9':
    !bytes.includes(0)&&Buffer.from(bytes.toString('utf8')).equals(bytes);
  if(!valid)fail(422,'File contents do not match the selected type.');
  return {fileName,content,fileSize:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};
}
async function create(q){
  requireRole(q,'evidence.add');
  const input=q.body||{};
  const {controlIds,title,description='',periodStart,periodEnd,findingId,scanId}=input;
  if(!uniqueIds(controlIds)||typeof title!=='string'||title.trim().length<4||title.length>200||typeof description!=='string'||description.length>600||!validDate(periodStart)||!validDate(periodEnd)||Date.parse(periodEnd)<Date.parse(periodStart))fail(422,'Enter a title, controls and a valid period.');
  const org=await findOne('organizations',{id:q.ctx.tenantId});
  const controls=CONTROLS.filter(c=>org.frameworks.includes(c.framework)&&controlIds.includes(c.id));
  if(controls.length!==controlIds.length)fail(422,'Choose controls enabled for this organization.','invalid_control');
  let resultIds;
  if(findingId!==undefined){
    if(typeof findingId!=='string')fail(422,'Choose a valid finding.');
    const f=await findOne('findings',scope(q,{id:findingId}));
    if(!f)fail(404,'Finding was not found.');
    const account=await findOne('accounts',scope(q,{id:f.accountId}));
    if(!account||!await findOne('resources',scope(q,{accountId:f.accountId,id:f.resourceId})))fail(404,'Finding resource was not found.');
    if(!can(q.ctx.role,'findings.view')&&f.assigneeId!==q.ctx.user.id&&account.ownerId!==q.ctx.user.id)fail(403,'This finding is outside your work.');
    if(controls.some(c=>!c.checkIds.includes(f.checkId)))fail(422,'Choose controls mapped to this finding.');
    if(scanId!==undefined){
      if(typeof scanId!=='string'||f.resolvedScanId!==scanId||f.status!=='resolved')fail(422,'Choose the verifying scan.');
      const scan=await findOne('scans',scope(q,{id:scanId,accountId:f.accountId,status:'completed'}));
      const result=await findOne('scanResults',scope(q,{scanId,checkId:f.checkId,findingId,resourceId:f.resourceId,status:'passed'}));
      if(!scan||!result||Date.parse(scan.startedAt)<Date.parse(periodStart)||Date.parse(scan.startedAt)>=Date.parse(periodEnd)+day)fail(422,'The verifying result must fall within the evidence period.');
      resultIds=[result.id];
    }
  }else if(scanId!==undefined)fail(422,'Select a finding for this scan.');
  if(input.packageId!==undefined){
    const p=await findOne('packages',scope(q,{id:input.packageId}));
    if(!p||!visiblePackage(q,p))fail(404,'Package was not found.');
    if(!within(input,p)||controlsFor(input,p).length!==controlIds.length)fail(422,'Choose controls and dates within the package scope.');
  }
  if(input.resourceId!==undefined||input.tenantId!==undefined||input.collectorId!==undefined)fail(422,'Use the selected finding and authenticated organization.');
  const at=now();
  const content=scanId?Buffer.from(JSON.stringify({findingId,scanId,resultIds,controlIds,periodStart,periodEnd},null,2)).toString('base64'):input.content;
  const sample=file(scanId?{fileName:scanId+'.txt',content}:input);
  const sha256=sample.sha256||createHash('sha256').update(JSON.stringify([title,description,periodStart,periodEnd,controlIds])).digest('hex');
  const status=input.draft===true?'draft':'submitted';
  const version={version:1,at,status,sha256,...sample,uploadedBy:q.ctx.user.id,...(status==='submitted'?{submittedBy:q.ctx.user.id,submittedAt:at}:{})};
  const e=scope(q,{id:await nextId('EVD'),title:title.trim(),description:description.trim(),controlIds,periodStart,periodEnd,kind:scanId?'config_snapshot':'manual',collectorId:q.ctx.user.id,collectedAt:at,sha256,fileName:sample.fileName,fileSize:sample.fileSize,versions:[version],findingId,scanId,resultIds,packageId:input.packageId});
  const duplicate=await findOne('evidence',scope(q,{collectorId:q.ctx.user.id,title:e.title,sha256:e.sha256,periodStart,periodEnd}));
  if(duplicate&&duplicate.findingId===findingId&&duplicate.packageId===input.packageId&&duplicate.controlIds.length===controlIds.length&&duplicate.controlIds.every(id=>controlIds.includes(id)))fail(409,'This evidence has already been recorded.');
  await insert('evidence',e);
  await audit(q,'evidence.'+status,e.id,'Evidence version 1 '+status+'.');
  if(status==='submitted')await notify(q,await reviewers(q),'evidence','Evidence awaiting review',e.id+' is ready for review.','/evidence?q='+e.id);
  return show(q,e,[],await members(q));
}
async function transition(q,action){
  if(action==='decision')requireRole(q,'evidence.review');
  else requireRole(q,'evidence.add');
  const e=await findOne('evidence',scope(q,{id:q.params.id}));
  if(!e)fail(404,'Evidence was not found.');
  const current=latest(e);
  if(!current||action!=='version'&&String(current.version)!==q.params.version)fail(409,'Refresh to see the current version.');
  const actor=q.ctx.user.id,at=now();
  if(action!=='decision'&&e.collectorId!==actor)fail(403,'Only the contributor can submit this evidence.');
  if(action==='version'){
    if(current.status!=='rejected'||q.body?.previousVersion!==current.version)fail(409,'Select the latest rejected version.');
    const sample=file(q.body);
    if(!sample.content||e.versions.length>=20)fail(422,'Upload a replacement sample. Up to 20 versions are supported.');
    e.versions.push({...sample,version:current.version+1,at,uploadedBy:actor,status:'draft'});
  }else if(action==='submit'){
    if(current.status!=='draft')fail(409,'Only drafts can be submitted.');
    Object.assign(current,{status:'submitted',submittedBy:actor,submittedAt:at});
  }else{
    if(current.status!=='submitted')fail(409,'Only submitted evidence can be reviewed.');
    if(current.submittedBy===actor)fail(403,'Another reviewer must decide this submission.');
    const {decision,note=''}=q.body||{};
    if(!['approved','rejected'].includes(decision)||typeof note!=='string'||note.length>2000||decision==='rejected'&&note.trim().length<5)fail(422,'Enter a decision and a reason for rejection.');
    Object.assign(current,{status:decision,reviewedBy:actor,reviewedAt:at,decisionNote:note.trim()});
  }
  const v=latest(e);
  await update('evidence',scope(q,{id:e.id}),{versions:e.versions,sha256:v.sha256,fileName:v.fileName,fileSize:v.fileSize});
  await audit(q,'evidence.'+v.status,e.id,'Version '+v.version+' '+v.status+'.');
  if(action!=='version')await notify(q,action==='submit'?await reviewers(q):[e.collectorId],'evidence','Evidence '+v.status,e.id+' version '+v.version+' was '+v.status+'.','/evidence?q='+e.id);
  return metadata(e,v);
}
function coverage(controls){
  const total=controls.length,current=controls.filter(c=>c.state==='current').length,stale=controls.filter(c=>c.state==='stale').length;
  return {total,current,stale,missing:total-current-stale,pct:total?Math.round(1000*current/total)/10:0};
}
function state(items,at,settings){
  if(!items.length)return 'missing';
  return items.some(e=>at-Date.parse(e.collectedAt)<=day*(e.kind==='manual'?settings?.manualFreshnessDays??365:settings?.automatedFreshnessDays??30))?'current':'stale';
}
async function library(q){
  const [evidence,packages,users,org,settings]=await Promise.all([findMany('evidence',scope(q),{sort:{collectedAt:-1}}),findMany('packages',scope(q)),members(q),findOne('organizations',{id:q.ctx.tenantId}),findOne('settings',scope(q))]);
  return {evidence,packages,users,org,settings};
}
function packageData(q,p,lib){
  const {evidence,users,settings}=lib;
  const shared=['closed','shared'].includes(p.status);
  const controls=CONTROLS.filter(c=>c.framework===p.framework&&!p.excludedControlIds?.includes(c.id)).map(c=>{
    const items=[];
    for(const e of evidence){
      if(!within(e,p)||!e.controlIds.includes(c.id)||e.kind==='scan_export'||e.packageId&&e.packageId!==p.id)continue;
      const v=shared?e.versions?.find(v=>pinned(e,p,v)):latest(e);
      if(v?.status!=='approved'||!allowedVersion(q,e,v,lib.packages))continue;
      const {version,sha256,fileName,hasFile}=metadata(e,v);
      items.push({id:e.id,title:e.title,kind:e.kind,collectedAt:e.collectedAt,version,sha256,fileName,hasFile});
    }
    const note=p.gapNotes?.[c.id];
    return {id:c.id,ref:c.ref,title:c.title,domain:c.domain,automated:c.automated,state:state(items,Date.now(),settings),acknowledged:Boolean(note),note,items};
  });
  const {total,current:covered,pct}=coverage(controls);
  const acknowledged=controls.filter(c=>c.state!=='current'&&c.acknowledged).length;
  const readiness={total,covered,pct,acknowledged,gaps:total-covered,canMarkReady:total>0&&total-covered===acknowledged};
  const auditors=can(q.ctx.role,'packages.manage')?users.filter(u=>roleOf(q,u)==='auditor').map(u=>({id:u.id,name:u.name,email:u.email,firm:u.auditorFirm})):[];
  const pkg={...p,createdByName:nameOf(users,p.createdBy)};
  if(can(q.ctx.role,'packages.view_shared')){
    delete pkg.auditorContact;
    pkg.auditorUserIds=[q.ctx.user.id];
    delete pkg.gapNotes;
    delete pkg.evidenceVersions;
    for(const c of controls)delete c.note;
  }
  return {pkg,controls,readiness,auditors,framework:FRAMEWORKS.find(f=>f.key===p.framework),excluded:CONTROLS.filter(c=>c.framework===p.framework&&p.excludedControlIds?.includes(c.id)).map(({id,ref,title})=>({id,ref,title}))};
}

async function packageCreate(q,preview){
  requireRole(q,'packages.manage');
  const {framework,periodStart,periodEnd,name,auditType,auditorFirm,auditorContact}=q.body||{};
  if(preview&&(!periodStart||!periodEnd))return null;
  const org=await findOne('organizations',{id:q.ctx.tenantId});
  if(!org.frameworks.includes(framework)||!validDate(periodStart)||!validDate(periodEnd)||Date.parse(periodStart)>=Date.parse(periodEnd))fail(422,'Choose an enabled framework and a valid period.');
  const p=scope(q,{framework,periodStart,periodEnd,gapNotes:{},excludedControlIds:[],auditorUserIds:[],status:'draft'});
  if(preview){
    const {controls,readiness}=packageData(q,p,await library(q));
    return {...readiness,automated:controls.filter(c=>c.automated).length,manual:controls.filter(c=>!c.automated).length};
  }
  if(typeof name!=='string'||name.trim().length<3||name.length>200||![auditType,auditorFirm,auditorContact].every(x=>typeof x==='string'&&x.length<=200)||auditorContact&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(auditorContact))fail(422,'Enter a package name and valid auditor details.');
  Object.assign(p,{name:name.trim(),auditType,auditorFirm,auditorContact,createdBy:q.ctx.user.id,createdAt:now(),updatedAt:now(),id:await nextId('AUD')});
  await insert('packages',p);
  await audit(q,'package.created',p.id,'Created evidence package.');
  return p;
}
async function changePackage(q,share){
  requireRole(q,share?'packages.share':'packages.manage');
  const lib=await library(q);
  const p=lib.packages.find(p=>p.id===q.params.id);
  if(!p)fail(404,'Package was not found.');
  if(p.status==='closed')fail(409,'This package is closed.');
  const {controls,readiness,auditors}=packageData(q,p,lib);
  const changes={updatedAt:now()};
  if(share){
    const ids=q.body?.auditorUserIds;
    if(!['ready','shared'].includes(p.status)||ids?.length&&!readiness.canMarkReady)fail(409,'Resolve or acknowledge every gap before sharing.');
    if(!Array.isArray(ids)||ids.length&&!uniqueIds(ids)||ids.some(id=>!auditors.some(a=>a.id===id)))fail(422,'Choose active auditors in this organization.');
    if(!ids.length&&p.status!=='shared')fail(422,'Choose an auditor.');
    changes.auditorUserIds=ids;
    changes.status=ids.length?'shared':'ready';
    changes.evidenceVersions=ids.length?[...new Map(controls.flatMap(c=>c.items).map(e=>[e.id,{id:e.id,version:e.version}])).values()]:[];
    if(ids.length)await notify(q,ids,'audit','Evidence package shared',p.name+' is available.','/audits/'+p.id);
  }else{
    const {status,gapNote,exclude}=q.body||{};
    if(Object.keys(q.body||{}).length!==1)fail(422,'Choose one package change.');
    if(status){
      if(!({draft:'in_review',in_review:'ready',shared:'closed'})[p.status]||({draft:'in_review',in_review:'ready',shared:'closed'})[p.status]!==status)fail(409,'Invalid package transition.');
      if(status==='ready'&&!readiness.canMarkReady)fail(409,'Resolve or acknowledge every gap.');
      changes.status=status;
    }else{
      if(p.status==='shared')fail(409,'Withdraw access before changing this package.');
      const id=(gapNote||exclude)?.controlId;
      if(!CONTROLS.some(c=>c.framework===p.framework&&c.id===id))fail(422,'Choose a control in this framework.');
      if(gapNote){
        const note=gapNote.note;
        if(note!==null&&(typeof note!=='string'||note.trim().length<10||note.length>2000))fail(422,'Enter a gap note of at least 10 characters.');
        changes.gapNotes={...p.gapNotes};
        if(note)changes.gapNotes[id]=note.trim();
        else delete changes.gapNotes[id];
      }else if(typeof exclude.excluded==='boolean'){
        changes.excludedControlIds=exclude.excluded?[...new Set([...(p.excludedControlIds||[]),id])]:(p.excludedControlIds||[]).filter(x=>x!==id);
      }else fail(422,'Invalid control change.');
      if(p.status==='ready')changes.status='in_review';
    }
  }
  await update('packages',scope(q,{id:p.id}),changes);
  await audit(q,share?'package.share':'package.updated',p.id,share?'Updated auditor access.':'Updated package scope or status.');
  return {ok:true};
}
export function registerEvidence(app){
  const write={write:true},createOptions={write:true,created:true};
  app.get('/v1/evidence',route(async q=>{
    const lib=await library(q);
    const {evidence,packages,users,org,settings}=lib;
    const period=q.query.period;
    if(period!==undefined&&!/^\d{4}-(0[1-9]|1[0-2])$/.test(period))fail(422,'Choose a valid month.');
    const cutoff=period?Math.min(Date.now(),Date.UTC(Number(period.slice(0,4)),Number(period.slice(5)),1)-1):Date.now();
    const items=evidence.filter(e=>!e.collectedAt||Date.parse(e.collectedAt)<=cutoff).map(e=>show(q,e,packages,users)).filter(Boolean).sort((a,b)=>Date.parse(b.collectedAt||0)-Date.parse(a.collectedAt||0));
    for(const item of items)item.state=state([item],cutoff,settings);
    const controls=CONTROLS.filter(c=>org.frameworks.includes(c.framework)&&(!can(q.ctx.role,'evidence.read_shared')||items.some(e=>e.controlIds.includes(c.id)))).map(c=>({
      id:c.id,ref:c.ref,title:c.title,framework:c.framework,state:state(items.filter(e=>approved(e)&&e.kind!=='scan_export'&&e.controlIds.includes(c.id)),cutoff,settings)
    }));
    const page=Math.max(1,Number.parseInt(q.query.page||'1',10)||1),pageSize=Math.min(100,Math.max(1,Number.parseInt(q.query.pageSize||'10',10)||10));
    const allControls=controls;
    return {items:items.slice((page-1)*pageSize,page*pageSize),itemsMeta:{page,pageSize,total:items.length},coverage:coverage(allControls),controls:allControls,frameworks:[...new Set(allControls.map(c=>c.framework))]};
  }));
  app.post('/v1/evidence',route(create,createOptions));
  app.get('/v1/evidence/:id',route(async q=>{
    const lib=await library(q);
    const e=lib.evidence.find(e=>e.id===q.params.id);
    const item=e&&show(q,e,lib.packages,lib.users);
    if(!item)fail(404,'Evidence was not found.');
    return item;
  }));
  app.get('/v1/evidence/:id/versions/:version/file',route(async q=>{
    const e=await findOne('evidence',scope(q,{id:q.params.id}));
    const v=e?.versions?.find(v=>String(v.version)===q.params.version);
    if(!v?.content||!allowedVersion(q,e,v,await findMany('packages',scope(q))))fail(404,'Sample file was not found.');
    return {content:v.content,fileName:v.fileName,sha256:v.sha256};
  }));
  app.post('/v1/evidence/:id/versions',route(q=>transition(q,'version'),createOptions));
  for(const action of ['submit','decision'])app.post('/v1/evidence/:id/versions/:version/'+action,route(q=>transition(q,action),write));
  app.get('/v1/packages',route(async q=>{
    const lib=await library(q);
    return lib.packages.filter(p=>visiblePackage(q,p)).map(p=>{const {pkg,readiness}=packageData(q,p,lib);return {...pkg,readiness};}).sort((a,b)=>Date.parse(b.createdAt||0)-Date.parse(a.createdAt||0));
  },{listing:true}));
  app.get('/v1/packages/:id',route(async q=>{
    const lib=await library(q);
    const p=lib.packages.find(p=>p.id===q.params.id&&visiblePackage(q,p));
    if(!p)fail(404,'Package was not found.');
    const detail=packageData(q,p,lib);
    const page=Math.max(1,Number.parseInt(q.query.page||'1',10)||1),pageSize=Math.min(100,Math.max(1,Number.parseInt(q.query.pageSize||'10',10)||10));
    detail.controlsMeta={page,pageSize,total:detail.controls.length};
    detail.controls=detail.controls.slice((page-1)*pageSize,page*pageSize);
    return detail;
  }));
  app.post('/v1/packages/preview',route(q=>packageCreate(q,true)));
  app.post('/v1/packages',route(q=>packageCreate(q,false),createOptions));
  app.patch('/v1/packages/:id',route(q=>changePackage(q,false),write));
  app.post('/v1/packages/:id/share',route(q=>changePackage(q,true),write));
}

