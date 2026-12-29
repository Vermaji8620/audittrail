import { registerWorkflows, effectiveFinding, effectiveException, activeException, dueAt, audit, notify, changeFinding, simulatedResult, route, fail } from './workflows.js';
import { registerEvidence } from './evidence.js';
import express from 'express';
import cors from 'cors';
import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DEMO_SCAN_RULES } from './demo-rules.js';
import { CATALOG_VERSION, CHECKS, CONTROLS, FRAMEWORKS, matchesResource } from './catalog.js';
import { closeRepositories, connectRepositories, findMany, findOne, findRateLimit, incrementRateLimit, insert, nextId, replace, update, updateMany } from './repositories.js';
import { can, canDelegateRole, canOn } from './permissions.js';
import { assessmentCounts, assessmentScore, aggregateCheckStatus, resultStatusAt } from './scoring.js';

const app=express();
app.disable('x-powered-by');
const allowedOrigins=(process.env.CORS_ORIGINS||'http://localhost:3000').split(',').map(x=>x.trim()).filter(Boolean);
app.use(cors({origin(origin,cb){if(!origin||allowedOrigins.includes(origin))return cb(null,true);return cb(new Error(`Origin is not allowed by CORS: ${origin}`));},methods:['GET','POST','PATCH','PUT','DELETE','OPTIONS'],allowedHeaders:['Content-Type','X-CSRF-Token'],credentials:true}));
app.use(express.json({limit:'1mb'}));
app.use(async(_req,_res,next)=>{try{await connectRepositories();next();}catch(error){next(error);}});

const item=data=>({data});
const list=data=>({data,meta:{total:data.length,page:1,pageSize:data.length||1}});
const paged=(data,q)=>{
  const requested=q.query.page!==undefined||q.query.pageSize!==undefined;
  const page=Math.max(1,Number.parseInt(q.query.page||'1',10)||1);
  const pageSize=requested?Math.min(100,Math.max(1,Number.parseInt(q.query.pageSize||'10',10)||10)):Math.max(1,data.length);
  const start=(page-1)*pageSize;
  return {data:data.slice(start,start+pageSize),meta:{total:data.length,page,pageSize}};
};
const err=(res,status,code,message,fields)=>res.status(status).json({status,code,message,...(fields?{fields}:{})});
const now=()=>new Date().toISOString();
const reportSnapshotId=data=>createHash('sha256').update(JSON.stringify(data)).digest('hex');
const cookieName=process.env.NODE_ENV==='production'?'__Host-audittrail_session':'audittrail_session';
const production=process.env.NODE_ENV==='production';
const cookieOptions={httpOnly:true,secure:production,sameSite:production?'none':'lax',path:'/',maxAge:8*60*60*1000};
const tokenHash=token=>createHash('sha256').update(token).digest('hex');
const rateLimitIdentity=value=>createHmac('sha256',process.env.RATE_LIMIT_SECRET||process.env.MONGODB_URI).update(String(value)).digest('hex');
const clientIp=req=>String(req.get('x-vercel-forwarded-for')||req.get('x-forwarded-for')||req.ip||'unknown').split(',')[0].trim().slice(0,128)||'unknown';
const rateWindow=(scope,subject,windowMs,limit)=>{const current=Date.now(),windowStart=Math.floor(current/windowMs)*windowMs;return {id:`${scope}:${rateLimitIdentity(subject)}:${windowStart}`,limit,expiresAt:new Date(windowStart+windowMs),retryAt:windowStart+windowMs};};
async function isRateLimited(res,rules){
  let retryAt=0;
  for(const rule of rules){const doc=await findRateLimit(rule.id);if((doc?.count||0)>=rule.limit)retryAt=Math.max(retryAt,rule.retryAt);}
  if(!retryAt)return false;
  const retryAfter=Math.max(1,Math.ceil((retryAt-Date.now())/1000));res.set('Retry-After',String(retryAfter));err(res,429,'rate_limited','Too many attempts. Try again later.');return true;
}
async function recordRateLimits(rules){for(const rule of rules)await incrementRateLimit(rule.id,rule.expiresAt);}
function rateLimitedResponse(res,retryAt){const retryAfter=Math.max(1,Math.ceil((retryAt-Date.now())/1000));res.set('Retry-After',String(retryAfter));return err(res,429,'rate_limited','Too many attempts. Try again later.');}
function cookies(req){return Object.fromEntries(String(req.headers.cookie||'').split(';').map(x=>x.trim()).filter(Boolean).map(x=>{const i=x.indexOf('=');return i<0?[x,'']:[x.slice(0,i),decodeURIComponent(x.slice(i+1))];}));}
function passwordDigest(password,salt=randomBytes(16).toString('hex')){return `scrypt$${salt}$${scryptSync(password,salt,64).toString('hex')}`;}
function passwordMatches(user,password){
  if(typeof user.passwordHash==='string'){
    const [scheme,salt,digest]=user.passwordHash.split('$');if(scheme!=='scrypt'||!salt||!digest)return false;
    const expected=Buffer.from(digest,'hex'),actual=scryptSync(password,salt,64);return expected.length===actual.length&&timingSafeEqual(expected,actual);
  }
  return typeof user.password==='string'&&user.password===password;
}
async function context(req,res,next){
  try{
    const token=cookies(req)[cookieName];
    if(!token)return err(res,401,'unauthenticated','Sign in to continue.');
    const session=await findOne('sessions',{id:tokenHash(token)});
    const current=Date.now();
    if(!session||session.revokedAt||Date.parse(session.expiresAt)<=current||current-Date.parse(session.lastActivityAt)>60*60*1000)return err(res,401,'session_expired','Your session has expired. Sign in again.');
    const user=await findOne('users',{id:session.userId});
    const tenantId=session.tenantId;
    const membership=user?.memberships?.find(m=>m.tenantId===tenantId);
    if(!user||user.status!=='active'||user.emailVerified===false||!membership)return err(res,401,'unauthenticated','This account is not active.');
    if(!['GET','HEAD','OPTIONS'].includes(req.method)){
      const origin=req.get('origin');
      if(!origin||!allowedOrigins.includes(origin)||req.get('x-csrf-token')!==session.csrfToken)return err(res,403,'csrf_failed','Request verification failed. Refresh and try again.');
    }
    const lastActivityAt=now();await update('sessions',{id:session.id},{lastActivityAt});
    req.ctx={user,tenantId,role:membership.role,session:{...session,lastActivityAt}};
    next();
  }catch(error){next(error);}
}
const tenantFilter=req=>({tenantId:req.ctx.tenantId});
const scoped=(req,filter={})=>({...tenantFilter(req),...filter});
const deny=(res,message='Your role cannot perform this action.')=>err(res,403,'forbidden',message);
const ownsAccount=async(req,account)=>Boolean(account&&account.ownerId===req.ctx.user.id);
const ownsFinding=async(req,finding)=>Boolean(finding&&(finding.assigneeId===req.ctx.user.id||await ownsAccount(req,await findOne('accounts',scoped(req,{id:finding.accountId})))));
const assignedToAccount=async(req,accountId)=>{
  const assigned=await findMany('findings',scoped(req,{accountId,assigneeId:req.ctx.user.id}));
  const exceptions=await findMany('exceptions',tenantFilter(req));
  return assigned.some(f=>!['resolved','risk_accepted'].includes(effectiveFinding(f,exceptions).status));
};
const canAccessAccount=async(req,account)=>can(req.ctx.role,'accounts.read')||canOn(req.ctx.role,'accounts.read',await ownsAccount(req,account)||await assignedToAccount(req,account.id));
const canAccessScan=async(req,scan)=>{
  const account=await findOne('accounts',scoped(req,{id:scan.accountId}));
  return Boolean(account&&await canAccessAccount(req,account));
};
const latestScanAt=scans=>scans.reduce((latest,scan)=>{
  const candidate=scan.finishedAt||scan.startedAt||null;
  return candidate&&(!latest||Date.parse(candidate)>Date.parse(latest))?candidate:latest;
},null);

app.get('/health',(_q,r)=>r.json({status:'ok',service:'AuditTrail demo API',mode:'simulated'}));
app.get('/v1/catalog',(_q,r)=>r.json(item({version:CATALOG_VERSION,frameworks:FRAMEWORKS,controls:CONTROLS,checks:CHECKS})));
app.get('/v1/auth/quick-access',async(_q,r)=>{if(production)return err(r,404,'not_found','Not found.');const users=await findMany('users',{status:'active'});r.json(item(users.filter(u=>u.memberships?.length).map(u=>({role:u.memberships[0].role,name:u.name,email:u.email,title:u.title}))));});
app.post('/v1/auth/sessions',async(q,r)=>{
  const email=String(q.body.email||'').trim().toLowerCase();
  const ip=clientIp(q),loginRules=[rateWindow('signin-pair',`${email}\0${ip}`,15*60*1000,5),rateWindow('signin-ip',ip,15*60*1000,30)];
  if(await isRateLimited(r,loginRules))return;
  const user=await findOne('users',{email});
  if(!user||!passwordMatches(user,String(q.body.password||''))){await recordRateLimits(loginRules);return err(r,401,'invalid_credentials','Email or password is incorrect.');}
  if(user.status!=='active'||user.emailVerified===false){await recordRateLimits(loginRules);return err(r,403,'account_inactive','This account is not active.');}
  const membership=user.memberships?.[0];
  if(!membership){await recordRateLimits(loginRules);return err(r,403,'no_membership','This demo user has no organization membership.');}
  const time=now();
  const raw=randomBytes(32).toString('base64url'),csrfToken=randomBytes(32).toString('base64url');
  const session={id:tokenHash(raw),userId:user.id,tenantId:membership.tenantId,csrfToken,issuedAt:time,lastActivityAt:time,expiresAt:new Date(Date.now()+8*60*60*1000).toISOString()};
  const updatedUser={...user,lastActiveAt:time};
  if(!user.passwordHash){updatedUser.passwordHash=passwordDigest(String(q.body.password));delete updatedUser.password;}
  await replace('users',updatedUser);
  await insert('sessions',session);r.cookie(cookieName,raw,cookieOptions);
  r.json(item({session:{userId:user.id,tenantId:membership.tenantId,issuedAt:time,lastActivityAt:time},csrfToken,role:membership.role,needsOnboarding:false}));
});
app.post('/v1/auth/invitations/accept',async(q,r)=>{
  const token=String(q.body.token||''),email=String(q.body.email||'').trim().toLowerCase(),name=String(q.body.name||'').trim(),password=String(q.body.password||'');
  const invitation=await findOne('invitations',{tokenHash:tokenHash(token),email});
  if(!invitation||invitation.usedAt||Date.parse(invitation.expiresAt)<Date.now())return err(r,410,'invitation_expired','This invitation is invalid or has expired.');
  if(name.length<2||password.length<12)return err(r,422,'validation_failed','Enter your name and a password of at least 12 characters.');
  let user=await findOne('users',{email});
  if(!user){user={id:`USR-${randomBytes(6).toString('hex')}`,name,email,title:'',memberships:[{tenantId:invitation.tenantId,role:invitation.role}],status:'active',emailVerified:true,createdAt:now(),preferences:{theme:'system',reduceMotion:false}};}
  else if(user.status!=='invited'||!user.memberships?.some(m=>m.tenantId===invitation.tenantId&&m.role===invitation.role))return err(r,409,'invitation_mismatch','This invitation no longer matches an invited account.');
  user={...user,name,passwordHash:passwordDigest(password),status:'active',emailVerified:true,lastActiveAt:now()};delete user.password;await replace('users',user);
  await update('invitations',{id:invitation.id},{usedAt:now()});
  const issuedAt=now(),raw=randomBytes(32).toString('base64url'),csrfToken=randomBytes(32).toString('base64url');
  await insert('sessions',{id:tokenHash(raw),userId:user.id,tenantId:invitation.tenantId,csrfToken,issuedAt,lastActivityAt:issuedAt,expiresAt:new Date(Date.now()+8*60*60*1000).toISOString()});
  r.cookie(cookieName,raw,cookieOptions);r.status(201).json(item({session:{userId:user.id,tenantId:invitation.tenantId,issuedAt,lastActivityAt:issuedAt},csrfToken,role:invitation.role,needsOnboarding:false}));
});
app.delete('/v1/auth/sessions/current',async(q,r)=>{const token=cookies(q)[cookieName];if(token)await update('sessions',{id:tokenHash(token),revokedAt:{$exists:false}},{revokedAt:now()});r.clearCookie(cookieName,{...cookieOptions,maxAge:undefined});r.json(item({ok:true}));});
app.post('/v1/auth/password-resets',async(q,r)=>{
  const email=String(q.body.email||'').trim().toLowerCase();
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return err(r,422,'validation_failed','Enter a valid email.',{email:'Enter a valid email.'});
  const ip=clientIp(q),resetRules=[rateWindow('reset-pair',`${email}\0${ip}`,60*60*1000,3),rateWindow('reset-ip',ip,60*60*1000,10)];
  if(await isRateLimited(r,resetRules))return;
  await recordRateLimits(resetRules);
  const user=await findOne('users',{email,status:'active'});
  const base=(process.env.NEXT_PUBLIC_APP_URL||allowedOrigins[0]||'').replace(/\/$/,'');
  if(user&&process.env.RESEND_API_KEY&&process.env.RESEND_FROM_EMAIL&&base){
    const raw=randomBytes(32).toString('base64url'),createdAt=now();
    await insert('resetTokens',{token:tokenHash(raw),email,expiresAt:new Date(Date.now()+30*60*1000).toISOString(),used:false,createdAt});
    const link=`${base}/reset-password?token=${encodeURIComponent(raw)}`;
    try{
      const sent=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:`Bearer ${process.env.RESEND_API_KEY}`,'Content-Type':'application/json'},body:JSON.stringify({from:process.env.RESEND_FROM_EMAIL,to:[email],subject:'Reset your AuditTrail password',html:`<p>We received a request to reset your AuditTrail password.</p><p><a href="${link}">Choose a new password</a></p><p>This one-time link expires in 30 minutes. If you did not request it, you can ignore this email.</p>`})});
      if(!sent.ok){await update('resetTokens',{token:tokenHash(raw),used:false},{used:true,usedAt:now()});console.error('Password reset email delivery failed.',{status:sent.status});}
      else await updateMany('resetTokens',{email,used:false,token:{$ne:tokenHash(raw)}},{used:true,usedAt:now()});
    }catch(error){await update('resetTokens',{token:tokenHash(raw),used:false},{used:true,usedAt:now()});console.error('Password reset email delivery failed.',error);}
  }else if(user){
    console.error('Password reset email delivery is not configured.');
  }
  r.status(202).json(item({requested:true}));
});
app.get('/v1/auth/password-resets/:token',async(q,r)=>{
  const token=String(q.params.token||'');
  if(token.length<32||token.length>128)return err(r,410,'invalid_token','This reset link is invalid or has expired.');
  const reset=await findOne('resetTokens',{token:tokenHash(token),used:false,expiresAt:{$gt:now()}});
  if(!reset)return err(r,410,'invalid_token','This reset link is invalid or has expired.');
  r.json(item({valid:true}));
});
app.post('/v1/auth/password-resets/:token',async(q,r)=>{
  const ip=clientIp(q),completeRules=[rateWindow('reset-complete-ip',ip,15*60*1000,10)];
  if(await isRateLimited(r,completeRules))return;
  await recordRateLimits(completeRules);
  const token=String(q.params.token||''),password=String(q.body.password||'');
  if(password.length<12||!/[a-z]/.test(password)||!/[A-Z]/.test(password)||!/[0-9]/.test(password)||!/[^A-Za-z0-9]/.test(password))return err(r,422,'validation_failed',"Password doesn't meet every rule.",{password:"Password doesn't meet every rule."});
  const reset=await findOne('resetTokens',{token:tokenHash(token),used:false,expiresAt:{$gt:now()}});
  if(!reset)return err(r,410,'invalid_token','This reset link is invalid or has expired.');
  const user=await findOne('users',{email:reset.email,status:'active'});
  if(!user)return err(r,410,'invalid_token','This reset link is invalid or has expired.');
  const consumed=await update('resetTokens',{token:reset.token,used:false,expiresAt:{$gt:now()}},{used:true,usedAt:now()});
  if(consumed.modifiedCount!==1)return err(r,410,'invalid_token','This reset link is invalid or has expired.');
  const updated={...user,passwordHash:passwordDigest(password),lastPasswordResetAt:now()};delete updated.password;await replace('users',updated);
  await updateMany('sessions',{userId:user.id,revokedAt:{$exists:false}},{revokedAt:now()});
  for(const membership of user.memberships||[])await insert('auditEvents',{id:await nextId('LOG'),tenantId:membership.tenantId,at:now(),actorId:user.id,action:'user.password_reset',entity:user.id,summary:`${user.name} reset their password.`});
  r.json(item({ok:true}));
});
app.use('/v1',context);

app.get('/v1/me',async(q,r)=>{
  const {password,passwordHash,...user}=q.ctx.user;
  const orgIds=user.memberships.map(m=>m.tenantId);
  const tenants=await findMany('organizations',{id:{$in:orgIds}});
  r.json(item({user,tenants,role:q.ctx.role,memberRole:q.ctx.role,session:{userId:q.ctx.user.id,tenantId:q.ctx.tenantId,issuedAt:q.ctx.session.issuedAt,lastActivityAt:q.ctx.session.lastActivityAt},csrfToken:q.ctx.session.csrfToken}));
});
app.post('/v1/me/tenant',async(q,r)=>{
  const tenantId=typeof q.body?.tenantId==='string'?q.body.tenantId.trim():'';
  if(!tenantId)return err(r,422,'validation_failed','A valid organization is required.');
  const membership=q.ctx.user.memberships.find(m=>m.tenantId===tenantId);
  if(!membership)return err(r,403,'forbidden','Organization access denied.');
  const switched=await update('sessions',{id:q.ctx.session.id,userId:q.ctx.user.id,revokedAt:{$exists:false}},{tenantId});
  if(switched.matchedCount!==1)return err(r,401,'session_expired','Your session has expired. Sign in again.');
  r.json(item({tenantId,role:membership.role}));
});
app.post('/v1/users/invitations',async(q,r)=>{
  if(!can(q.ctx.role,'users.manage'))return deny(r);
  const email=String(q.body.email||'').trim().toLowerCase(),role=String(q.body.role||''),validRoles=['owner','compliance_manager','security_engineer','cloud_engineer','auditor','viewer'];
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!validRoles.includes(role))return err(r,422,'validation_failed','A valid email and role are required.');
  if(!canDelegateRole(q.ctx.role,role))return deny(r,'Your role cannot delegate organization memberships.');
  const ip=clientIp(q),inviteRules=[rateWindow('invite-owner-ip',`${q.ctx.user.id}\0${ip}`,60*60*1000,10)];
  if(await isRateLimited(r,inviteRules))return;
  await recordRateLimits(inviteRules);
  const existing=await findOne('users',{email});
  if(existing?.status==='active')return err(r,409,'already_active','An active account already uses this email.');
  if(existing?.memberships?.some(m=>m.tenantId===q.ctx.tenantId))return err(r,409,'already_invited','This person is already a member of the organization.');
  const token=randomBytes(32).toString('base64url'),id=`INV-${randomBytes(8).toString('hex')}`,invitation={id,email,tenantId:q.ctx.tenantId,role,tokenHash:tokenHash(token),expiresAt:new Date(Date.now()+7*86400000).toISOString(),createdAt:now(),invitedBy:q.ctx.user.id};
  await insert('invitations',invitation);
  const base=(process.env.NEXT_PUBLIC_APP_URL||allowedOrigins[0]||'').replace(/\/$/,'');
  if(!process.env.RESEND_API_KEY||!process.env.RESEND_FROM_EMAIL||!base){await update('invitations',{id},{usedAt:now()});return err(r,503,'email_unconfigured','Invitation email delivery is not configured.');}
  const link=`${base}/sign-up?email=${encodeURIComponent(email)}&token=${encodeURIComponent(token)}`;
  const sent=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:`Bearer ${process.env.RESEND_API_KEY}`,'Content-Type':'application/json'},body:JSON.stringify({from:process.env.RESEND_FROM_EMAIL,to:[email],subject:'You are invited to AuditTrail',html:`<p>You have been invited to join an AuditTrail organization.</p><p><a href="${link}">Accept invitation</a></p><p>This link expires in 7 days.</p>`})});
  if(!sent.ok){await update('invitations',{id},{usedAt:now()});return err(r,502,'email_delivery_failed','The invitation email could not be sent.');}
  r.status(201).json(item({email,role,expiresAt:invitation.expiresAt}));
});
app.get('/v1/users',async(q,r)=>{
  if(!can(q.ctx.role,'users.manage'))return deny(r);
  const [users,invitations]=await Promise.all([findMany('users',{'memberships.tenantId':q.ctx.tenantId}),findMany('invitations',{tenantId:q.ctx.tenantId,usedAt:{$exists:false},expiresAt:{$gt:now()}})]);
  const rows=users.map(user=>{
    const membership=user.memberships.find(m=>m.tenantId===q.ctx.tenantId);
    return {id:user.id,name:user.name,email:user.email,title:user.title||'',status:user.status,lastActiveAt:user.lastActiveAt,role:membership.role,auditorFirm:user.auditorFirm,isSelf:user.id===q.ctx.user.id};
  });
  const knownEmails=new Set(rows.map(user=>user.email.toLowerCase()));
  for(const invitation of invitations){
    if(knownEmails.has(invitation.email.toLowerCase()))continue;
    rows.push({id:invitation.id,name:invitation.email.split('@')[0],email:invitation.email,title:'',status:'invited',role:invitation.role,isSelf:false});
    knownEmails.add(invitation.email.toLowerCase());
  }
  rows.sort((a,b)=>a.name.localeCompare(b.name));
  r.json(paged(rows,q));
});
app.patch('/v1/users/:id',async(q,r)=>{
  if(!can(q.ctx.role,'users.manage'))return deny(r);
  const patch=q.body||{},keys=Object.keys(patch),validRoles=['owner','compliance_manager','security_engineer','cloud_engineer','auditor','viewer'];
  if(!keys.length||keys.some(key=>!['role','status'].includes(key))||('role'in patch&&!validRoles.includes(patch.role))||('status'in patch&&!['active','deactivated'].includes(patch.status)))return err(r,422,'validation_failed','A valid role or status change is required.');
  if(q.params.id===q.ctx.user.id)return err(r,409,'self','You can\'t change your own role or status.');
  const user=await findOne('users',{id:q.params.id,'memberships.tenantId':q.ctx.tenantId});
  if(!user)return err(r,404,'not_found','User was not found.');
  const membership=user.memberships.find(m=>m.tenantId===q.ctx.tenantId);
  if(!canDelegateRole(q.ctx.role,patch.role||membership.role)||membership.role==='owner')return deny(r,'You can manage only members at a lower privilege level.');
  if(patch.status&&user.memberships.length>1)return err(r,409,'multi_organization_account','Account status is shared across organizations. Manage this member from a single-organization account.');
  const owners=await findMany('users',{status:'active','memberships.tenantId':q.ctx.tenantId});
  const activeOwners=owners.filter(x=>x.memberships.some(m=>m.tenantId===q.ctx.tenantId&&m.role==='owner'));
  const removingLastOwner=membership.role==='owner'&&activeOwners.length<=1&&((patch.role&&patch.role!=='owner')||patch.status==='deactivated');
  if(removingLastOwner)return err(r,409,'last_owner','Every workspace needs at least one active owner.');
  if(patch.role)await update('users',{id:user.id,'memberships.tenantId':q.ctx.tenantId},{$set:{'memberships.$.role':patch.role}});
  if(patch.status)await update('users',{id:user.id},{status:patch.status});
  if(patch.status==='deactivated')await updateMany('sessions',{userId:user.id,revokedAt:{$exists:false}},{revokedAt:now()});
  const action=patch.role?'user.role_changed':'user.status_changed';
  const roleNames={owner:'Administrator',compliance_manager:'Compliance manager',security_engineer:'Security engineer',cloud_engineer:'Team member',auditor:'Auditor',viewer:'Team member'};
  const summary=patch.role?`Changed ${user.name}'s role to ${roleNames[patch.role]}.`:`${patch.status==='deactivated'?'Deactivated':'Reactivated'} ${user.name}.`;
  await insert('auditEvents',{id:await nextId('LOG'),tenantId:q.ctx.tenantId,at:now(),actorId:q.ctx.user.id,action,entity:user.id,summary});
  r.json(item({ok:true}));
});

app.get('/v1/accounts',async(q,r)=>{
  if(!can(q.ctx.role,'accounts.read')&&!can(q.ctx.role,'accounts.read_own'))return deny(r);
  const [accounts,users,findings,resources,exceptions,scans]=await Promise.all([findMany('accounts',tenantFilter(q)),findMany('users',{'memberships.tenantId':q.ctx.tenantId}),findMany('findings',tenantFilter(q)),findMany('resources',tenantFilter(q)),findMany('exceptions',tenantFilter(q)),findMany('scans',tenantFilter(q))]);
  const visibleAccounts=[];for(const account of accounts)if(await canAccessAccount(q,account))visibleAccounts.push(account);
  const open=f=>!['resolved','risk_accepted'].includes(effectiveFinding(f,exceptions).status);
  r.json(paged(visibleAccounts.map(a=>({...a,lastScanAt:latestScanAt(scans.filter(s=>s.accountId===a.id)),ownerName:users.find(u=>u.id===a.ownerId&&u.memberships?.some(m=>m.tenantId===q.ctx.tenantId))?.name||a.ownerId,resourceCount:resources.filter(x=>x.accountId===a.id).length,openFindings:findings.filter(f=>f.accountId===a.id&&open(f)).length})),q));
});
app.get('/v1/accounts/:id',async(q,r)=>{
  if(!can(q.ctx.role,'accounts.read')&&!can(q.ctx.role,'accounts.read_own'))return deny(r);
  const account=await findOne('accounts',scoped(q,{id:q.params.id}));
  if(!account||!await canAccessAccount(q,account))return err(r,404,'not_found','Account was not found.');
  const [resources,scans,findings,users,exceptions]=await Promise.all([findMany('resources',scoped(q,{accountId:account.id})),findMany('scans',scoped(q,{accountId:account.id})),findMany('findings',scoped(q,{accountId:account.id})),findMany('users',{'memberships.tenantId':q.ctx.tenantId}),findMany('exceptions',tenantFilter(q))]);
  const open=f=>f.status!=='resolved'&&f.status!=='risk_accepted'&&!exceptions.some(e=>e.status==='approved'&&e.findingIds?.includes(f.id)&&Date.parse(e.expiresAt)>Date.now());
  const members=users.filter(u=>u.status==='active'&&u.memberships?.some(m=>m.tenantId===q.ctx.tenantId));
  const orderedScans=[...scans].sort((a,b)=>Date.parse(b.finishedAt||b.startedAt)-Date.parse(a.finishedAt||a.startedAt));
  const scanPage=paged(orderedScans.map(s=>({...s,accountName:account.name,provider:account.provider,requestedByName:users.find(u=>u.id===s.requestedBy)?.name||'Schedule'})),q);
  r.json(item({account:{...account,lastScanAt:latestScanAt(scans),ownerName:members.find(u=>u.id===account.ownerId)?.name||account.ownerId},resources:resources.map(x=>({...x,openFindings:findings.filter(f=>f.resourceId===x.id&&open(f)).length})),scans:scanPage.data,scansMeta:scanPage.meta,openFindings:findings.filter(open).length,owners:members.filter(u=>['owner','security_engineer','cloud_engineer'].includes(u.memberships.find(m=>m.tenantId===q.ctx.tenantId).role)).map(u=>({id:u.id,name:u.name}))}));
});

const accountProviders=['aws','azure','gcp'];
const accountEnvironments=['production','staging','development'];
const accountRegions={aws:new Set(['us-east-1','us-east-2','us-west-1','us-west-2','eu-west-1','eu-west-2','eu-central-1','ap-southeast-1','ap-southeast-2']),azure:new Set(['eastus','eastus2','westus','westus2','centralus','westeurope','northeurope','uksouth','southeastasia']),gcp:new Set(['us-east1','us-central1','us-west1','europe-west1','europe-west2','asia-east1','asia-southeast1'])};
const validNativeId=(provider,value)=>provider==='aws'?/^\d{12}$/.test(value):provider==='azure'?/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value):/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(value);
const connectionMethod={aws:'Cross-account IAM role',azure:'Service principal',gcp:'Service account'};
function validateAccountInput(body,{create=false}={}){
  const patch=body&&typeof body==='object'&&!Array.isArray(body)?body:{};
  const allowed=create?['provider','name','nativeId','reference','externalId','environment','regions','scanCadenceHours']:['name','environment','scanCadenceHours','ownerId'];
  if(Object.keys(patch).some(key=>!allowed.includes(key)))return {message:'Only supported account fields may be changed.'};
  if(create){
    if(!accountProviders.includes(patch.provider))return {field:'provider',message:'Choose AWS, Azure or GCP.'};
    if(typeof patch.name!=='string'||!/^[a-z0-9][a-z0-9-]{2,62}$/.test(patch.name.trim()))return {field:'name',message:'Use 3–63 lowercase letters, digits or hyphens.'};
    if(typeof patch.nativeId!=='string'||!validNativeId(patch.provider,patch.nativeId.trim()))return {field:'nativeId',message:'Enter a valid provider account identifier.'};
    if(typeof patch.reference!=='string'||patch.reference.trim().length<6)return {field:'reference',message:'Enter a valid read-only connection reference.'};
    const reference=patch.reference.trim();
    if(patch.provider==='aws'&&!/^arn:aws:iam::\d{12}:role\/[\w+=,.@-]+$/.test(reference))return {field:'reference',message:'Enter a valid AWS role ARN.'};
    if(patch.provider==='azure'&&!/^[0-9a-f-]{36}$/i.test(reference))return {field:'reference',message:'Enter a valid Azure directory ID.'};
    if(patch.provider==='gcp'&&!/^[a-z0-9-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com$/.test(reference))return {field:'reference',message:'Enter a valid GCP service account email.'};
    if(patch.provider==='aws'&&(typeof patch.externalId!=='string'||patch.externalId.length<8||patch.externalId.length>128))return {field:'externalId',message:'A valid AWS external ID is required.'};
    if(!accountEnvironments.includes(patch.environment))return {field:'environment',message:'Choose a valid environment.'};
    if(!Array.isArray(patch.regions)||patch.regions.length<1||patch.regions.some(region=>typeof region!=='string'||!accountRegions[patch.provider].has(region))||new Set(patch.regions).size!==patch.regions.length)return {field:'regions',message:'Choose one or more valid, unique provider regions.'};
  }else{
    if(Object.hasOwn(patch,'name')&&(typeof patch.name!=='string'||!/^[a-z0-9][a-z0-9-]{2,62}$/.test(patch.name.trim())))return {field:'name',message:'Use 3–63 lowercase letters, digits or hyphens.'};
    if(Object.hasOwn(patch,'environment')&&!accountEnvironments.includes(patch.environment))return {field:'environment',message:'Choose a valid environment.'};
    if(Object.hasOwn(patch,'scanCadenceHours')&&![6,12,24].includes(patch.scanCadenceHours))return {field:'scanCadenceHours',message:'Choose a scan schedule of 6, 12 or 24 hours.'};
    if(Object.hasOwn(patch,'ownerId')&&(typeof patch.ownerId!=='string'||!patch.ownerId.trim()))return {field:'ownerId',message:'Choose an active organization member.'};
    if(!Object.keys(patch).length)return {message:'Provide at least one supported account field.'};
  }
  if(create&&![6,12,24].includes(patch.scanCadenceHours))return {field:'scanCadenceHours',message:'Choose a scan schedule of 6, 12 or 24 hours.'};
  return null;
}
const accountValidationError=(res,problem)=>err(res,422,'validation_failed',problem.message,problem.field?{[problem.field]:problem.message}:undefined);
const accountAudit=async(req,account,action,summary)=>insert('auditEvents',{id:await nextId('LOG'),tenantId:req.ctx.tenantId,at:now(),actorId:req.ctx.user.id,action,entity:account.id,summary});
app.post('/v1/accounts',async(q,r)=>{
  if(!can(q.ctx.role,'accounts.manage'))return deny(r);
  const invalid=validateAccountInput(q.body,{create:true});if(invalid)return accountValidationError(r,invalid);
  const body=q.body,provider=body.provider,nativeId=body.nativeId.trim(),name=body.name.trim();
  if(await findOne('accounts',scoped(q,{provider,nativeId})))return err(r,409,'account_exists','This provider account is already connected to the organization.',{nativeId:'This provider account is already connected.'});
  const account={id:`ACC-${randomBytes(6).toString('hex')}`,tenantId:q.ctx.tenantId,provider,name,nativeId,environment:body.environment,regions:[...body.regions],connection:{method:connectionMethod[provider],reference:body.reference.trim(),...(provider==='aws'?{externalId:body.externalId.trim()}:{})},status:'connected',ownerId:q.ctx.user.id,scanCadenceHours:body.scanCadenceHours,connectedAt:now()};
  try{await insert('accounts',account);}catch(error){if(error?.code===11000)return err(r,409,'account_exists','This provider account is already connected to the organization.',{nativeId:'This provider account is already connected.'});throw error;}
  await accountAudit(q,account,'account.connected',`Connected ${account.name}.`);
  r.status(201).json(item(account));
});
app.patch('/v1/accounts/:id',async(q,r)=>{
  if(!can(q.ctx.role,'accounts.manage'))return deny(r);
  const invalid=validateAccountInput(q.body);if(invalid)return accountValidationError(r,invalid);
  const account=await findOne('accounts',scoped(q,{id:q.params.id}));if(!account)return err(r,404,'not_found','Account was not found.');
  const patch={...q.body};if(typeof patch.name==='string')patch.name=patch.name.trim();
  if(patch.ownerId){const owner=await findOne('users',{id:patch.ownerId,status:'active','memberships.tenantId':q.ctx.tenantId});const membership=owner?.memberships?.find(m=>m.tenantId===q.ctx.tenantId);if(!owner||!['owner','security_engineer','cloud_engineer'].includes(membership?.role))return err(r,422,'validation_failed','Choose an active account owner in this organization.',{ownerId:'Choose an active organization member who can own accounts.'});}
  await update('accounts',scoped(q,{id:account.id}),patch);
  await accountAudit(q,account,'account.updated',`Updated settings for ${account.name}.`);
  r.json(item({ok:true}));
});
app.post('/v1/accounts/:id/disconnect',async(q,r)=>{
  if(!can(q.ctx.role,'accounts.manage'))return deny(r);
  const account=await findOne('accounts',scoped(q,{id:q.params.id}));if(!account)return err(r,404,'not_found','Account was not found.');
  if(account.status==='disconnected')return err(r,409,'account_disconnected','This account is already disconnected.');
  await update('accounts',scoped(q,{id:account.id}),{status:'disconnected',statusNote:'Disconnected by an organization administrator.'});
  await accountAudit(q,account,'account.disconnected',`Disconnected ${account.name}.`);
  r.json(item({ok:true}));
});
app.post('/v1/accounts/:id/reconnect',async(q,r)=>{
  if(!can(q.ctx.role,'accounts.manage'))return deny(r);
  const account=await findOne('accounts',scoped(q,{id:q.params.id}));if(!account)return err(r,404,'not_found','Account was not found.');
  if(account.status!=='disconnected')return err(r,409,'account_connected','This account is already connected.');
  await update('accounts',scoped(q,{id:account.id}),{$set:{status:'connected',connectedAt:now()},$unset:{statusNote:''}});
  await accountAudit(q,account,'account.reconnected',`Reconnected ${account.name}.`);
  r.json(item({ok:true}));
});

async function canRunScanForAccount(q,account){
  return can(q.ctx.role,'scans.run')||canOn(q.ctx.role,'scans.run',await ownsAccount(q,account)||await assignedToAccount(q,account.id));
}
async function runSimulatedScan(q,account,{retryOf}={}){
  const startedAt=now(),scanId=await nextId('SCN');
  if(account.status==='degraded'&&!retryOf){
    const scan={id:scanId,tenantId:q.ctx.tenantId,accountId:account.id,trigger:'on_demand',status:'failed',startedAt,finishedAt:now(),durationSec:0,pagesFetched:0,throttled:0,resourcesEvaluated:0,checksRun:0,opened:0,resolved:0,log:[{t:startedAt,level:'error',msg:'A transient provider error prevented this scan from starting.'}],errorMessage:'A transient provider error prevented the scan. Retry to run it again.',requestedBy:q.ctx.user.id,progress:100,resultSummary:{passed:0,failed:0,pending:0,excluded:0},...(retryOf?{retryOf}:{})};
    await insert('scans',scan);
    await audit(q,'scan.failed',scan.id,'Simulated scan failed.');
    await notify(q,[q.ctx.user.id,account.ownerId],'scan','Scan failed',scan.id+' can be retried.','/scans/'+scan.id);
    return scan;
  }
  const rules=account.id==='ACC-0001'?CHECKS.filter(rule=>rule.provider===account.provider).slice(0,20):DEMO_SCAN_RULES.filter(rule=>rule.provider===account.provider);
  const applied=await findMany('remediations',scoped(q,{status:'applied'}));
  const pending=await findMany('findings',scoped(q,{accountId:account.id,status:'remediation_applied'}));
  for(const f of pending){
    if(!applied.some(r=>r.id===f.remediationId)||rules.some(r=>r.id===f.checkId))continue;
    const rule=CHECKS.find(c=>c.id===f.checkId&&c.provider===account.provider);
    if(rule)rules.push(rule);
  }
  let opened=0,resolved=0;
  const results=[],verified=new Set();
  const resources=await findMany('resources',scoped(q,{accountId:account.id}));
  const evaluatedResources=new Set();
  const counts={passed:0,failed:0,pending:0,excluded:0};
  for(const rule of rules){
    const targets=resources.filter(resource=>matchesResource(rule,account,resource));
    if(!targets.length){
      // The AWS walkthrough has explicit IAM outcomes even when its inventory only contains a bucket.
      const recordedPass=account.id==='ACC-0001' && account.checkOverrides?.[rule.id]==='passed';
      const status=recordedPass?'passed':'pending';
      counts[status]++;
      results.push({id:scanId+':'+rule.id,tenantId:q.ctx.tenantId,scanId,accountId:account.id,
        checkId:rule.id,status,evaluatedAt:startedAt,source:recordedPass?'stored_demo_configuration':'missing_resource'});
      continue;
    }
    const simpleRule=DEMO_SCAN_RULES.find(x=>x.id===rule.id);
    const fallback=!simpleRule&&account.id!=='ACC-0001'?'pending':simpleRule&&account.configurations?.[simpleRule.configKey]!==simpleRule.expected?'failed':'passed';
    const outcomes=[];
    for(const resource of targets){
      evaluatedResources.add(resource.id);
      const status=simulatedResult(account,resource.id,rule,fallback);
      if(!Object.hasOwn(counts,status))fail(422,'Unsupported simulated check result.');
      const old=await findOne('findings',scoped(q,{accountId:account.id,resourceId:resource.id,checkId:rule.id,status:{$ne:'resolved'}}));
      let findingId=old?.id;
      if(status==='failed'&&!old){
        const finding={id:await nextId('FND'),tenantId:q.ctx.tenantId,checkId:rule.id,resourceId:resource.id,accountId:account.id,severity:rule.severity,status:'open',firstSeen:startedAt,lastSeen:startedAt,history:[{at:startedAt,by:'system',type:'opened',text:'Simulated scan detected a configuration issue.'}]};
        await insert('findings',finding);
        await audit(q,'finding.opened',finding.id,'Detected by '+scanId);
        findingId=finding.id;
        opened++;
      }else if(status==='passed'&&old){
        await changeFinding(q,old,{status:'resolved',resolvedAt:startedAt,lastSeen:startedAt,resolvedScanId:scanId},'resolved','Verified by '+scanId);
        if(old.remediationId) verified.add(old.remediationId);
        resolved++;
      }else if(status==='failed'&&old){
        await update('findings',scoped(q,{id:old.id}),{lastSeen:startedAt});
      }
      outcomes.push(status);
      results.push({id:scanId+':'+rule.id+(targets.length>1?':'+resource.id:''),tenantId:q.ctx.tenantId,scanId,accountId:account.id,resourceId:resource.id,checkId:rule.id,status,evaluatedAt:startedAt,findingId,source:account.checkOverrides?.[rule.id]||account.resourceOverrides?.[resource.id]?.[rule.id]?'stored_demo_configuration':'simulated_rule'});
    }
    counts[aggregateCheckStatus(outcomes)]++;
  }
  for(const id of verified){
    const rem=await findOne('remediations',scoped(q,{id,status:'applied'}));
    if(!rem)continue;
    const linked=await findMany('findings',scoped(q,{id:{$in:rem.findingIds}}));
    if(linked.length===rem.findingIds.length&&linked.every(f=>f.status==='resolved'&&f.remediationId===id&&f.resolvedAt>=rem.appliedAt)){
      await update('remediations',scoped(q,{id}),{status:'verified',verifiedAt:startedAt,verifiedBy:q.ctx.user.id,verifiedScanId:scanId});
      await audit(q,'remediation.verified',id,'Verified by '+scanId);
    }
  }
  const scan={id:scanId,tenantId:q.ctx.tenantId,accountId:account.id,trigger:'on_demand',status:'completed',startedAt,finishedAt:now(),durationSec:2,pagesFetched:1,throttled:0,resourcesEvaluated:evaluatedResources.size,checksRun:rules.length,opened,resolved,log:[{t:startedAt,level:'info',msg:'Simulated provider configuration scan completed.'}],requestedBy:q.ctx.user.id,progress:100,resultSummary:counts,...(retryOf?{retryOf}:{})};
  await audit(q,'scan.completed',scanId,'Completed simulated scan for '+account.id);
  await insert('scans',scan);
  for(const result of results)await insert('scanResults',result);
  return scan;
}
app.post('/v1/accounts/:id/scans',route(async q=>{
  if(!can(q.ctx.role,'scans.run')&&!can(q.ctx.role,'scans.run_own'))fail(403,'Your role cannot run scans.');
  const account=await findOne('accounts',scoped(q,{id:q.params.id}));
  if(!account)fail(404,'Account was not found.');
  if(!await canRunScanForAccount(q,account))fail(403,'Cloud engineers can scan only accounts they own or accounts with findings assigned to them.');
  if(account.status==='disconnected')fail(409,'Reconnect this fictional account before scanning.','account_disconnected');
  return runSimulatedScan(q,account);
},{write:true,created:true}));
app.get('/v1/scans',async(q,r)=>{
  if(!can(q.ctx.role,'scans.read')&&!can(q.ctx.role,'scans.read_own'))return deny(r);
  const [scans,accounts,users]=await Promise.all([findMany('scans',tenantFilter(q),{sort:{startedAt:-1}}),findMany('accounts',tenantFilter(q)),findMany('users',{'memberships.tenantId':q.ctx.tenantId})]);
  const visible=[];for(const scan of scans)if(await canAccessScan(q,scan))visible.push(scan);
  r.json(paged(visible.map(s=>({...s,accountName:accounts.find(a=>a.id===s.accountId)?.name||s.accountId,provider:accounts.find(a=>a.id===s.accountId)?.provider||'aws',requestedByName:users.find(u=>u.id===s.requestedBy)?.name||'Schedule'})),q));
});
app.get('/v1/scans/:id',async(q,r)=>{
  if(!can(q.ctx.role,'scans.read')&&!can(q.ctx.role,'scans.read_own'))return deny(r);
  const scan=await findOne('scans',scoped(q,{id:q.params.id}));
  if(!scan||!await canAccessScan(q,scan))return err(r,404,'not_found','Scan not found.');
  const [account,user]=await Promise.all([findOne('accounts',scoped(q,{id:scan.accountId})),scan.requestedBy?findOne('users',{id:scan.requestedBy,'memberships.tenantId':q.ctx.tenantId}):null]);
  const results=await findMany('scanResults',scoped(q,{scanId:scan.id}));
  const canRetry=scan.status==='failed'&&account.status!=='disconnected'&&await canRunScanForAccount(q,account);
  r.json(item({scan,account,requestedByName:user?.name||'Schedule',results,canRetry}));
});
app.post('/v1/scans/:id/retry',route(async q=>{
  if(!can(q.ctx.role,'scans.run')&&!can(q.ctx.role,'scans.run_own'))fail(403,'Your role cannot run scans.');
  const scan=await findOne('scans',scoped(q,{id:q.params.id}));
  if(!scan||!await canAccessScan(q,scan))fail(404,'Scan not found.');
  if(scan.status!=='failed')fail(409,'Only failed scans can be retried.','scan_not_failed');
  const account=await findOne('accounts',scoped(q,{id:scan.accountId}));
  if(!account)fail(404,'Account was not found.');
  if(!await canRunScanForAccount(q,account))fail(403,'Cloud engineers can retry only scans for accounts they own or accounts with findings assigned to them.');
  if(account.status==='disconnected')return err(r,409,'account_disconnected','Reconnect this fictional account before retrying.');
  return runSimulatedScan(q,account,{retryOf:scan.id});
},{write:true,created:true}));
app.get('/v1/scans/:id/results',async(q,r)=>{if(!can(q.ctx.role,'scans.read')&&!can(q.ctx.role,'scans.read_own'))return deny(r);const scan=await findOne('scans',scoped(q,{id:q.params.id}));if(!scan||!await canAccessScan(q,scan))return err(r,404,'not_found','Scan not found.');r.json(list(await findMany('scanResults',scoped(q,{scanId:scan.id}))));});

async function visibleFindings(q){
  if(!can(q.ctx.role,'findings.view')&&!can(q.ctx.role,'findings.view_own'))fail(403,'Your role cannot view findings.');
  const [findings,accounts,users,resources,settings,exceptions]=await Promise.all([findMany('findings',tenantFilter(q),{sort:{firstSeen:-1}}),findMany('accounts',tenantFilter(q)),findMany('users',{'memberships.tenantId':q.ctx.tenantId}),findMany('resources',tenantFilter(q)),findOne('settings',{tenantId:q.ctx.tenantId}),findMany('exceptions',tenantFilter(q))]);
  const accountMap=new Map(accounts.map(x=>[x.id,x]));
  const isOpen=f=>!['resolved','risk_accepted'].includes(f.status);
  const rows=findings.map(f=>effectiveFinding(f,exceptions)).filter(f=>{const account=accountMap.get(f.accountId),check=CHECKS.find(c=>c.id===f.checkId);return Boolean(account&&check&&account.provider===check.provider);}).map(f=>{const rule=CHECKS.find(x=>x.id===f.checkId),account=accountMap.get(f.accountId);const sla=settings?.sla||{critical:7,high:30,medium:90,low:180};const due=dueAt(f,settings);const open=isOpen(f);return {...f,history:[],checkTitle:rule?.title||f.checkId,provider:account?.provider||rule?.provider||'aws',service:rule?.service||'Cloud configuration',resourceName:resources.find(x=>x.id===f.resourceId)?.name||f.resourceId||account?.name||f.accountId,resourceType:resources.find(x=>x.id===f.resourceId)?.type||'Unknown',accountName:account?.name||f.accountId,assigneeName:users.find(u=>u.id===f.assigneeId)?.name,due:new Date(due).toISOString(),overdue:open&&due<Date.now(),open};});
  return rows.filter(f=>canOn(q.ctx.role,'findings.view',f.assigneeId===q.ctx.user.id||accountMap.get(f.accountId)?.ownerId===q.ctx.user.id));
}
app.get('/v1/findings',route(visibleFindings,{listing:true}));
app.get('/v1/findings/:id',async(q,r)=>{
  if(!can(q.ctx.role,'findings.view')&&!can(q.ctx.role,'findings.view_own'))return deny(r);
  let finding=await findOne('findings',scoped(q,{id:q.params.id}));
  if(!finding||!canOn(q.ctx.role,'findings.view',await ownsFinding(q,finding)))return err(r,404,'not_found','Finding was not found.');
  const [account,resource,users,exceptions,remediations,organization,settings]=await Promise.all([findOne('accounts',scoped(q,{id:finding.accountId})),findOne('resources',scoped(q,{id:finding.resourceId})),findMany('users',{'memberships.tenantId':q.ctx.tenantId}),findMany('exceptions',tenantFilter(q)),findMany('remediations',tenantFilter(q)),findOne('organizations',{id:q.ctx.tenantId}),findOne('settings',{tenantId:q.ctx.tenantId})]);
  if(!account||!resource||resource.accountId!==account.id)return err(r,404,'not_found','Finding resources were not found.');
  finding=effectiveFinding(finding,exceptions);
  const check=CHECKS.find(c=>c.id===finding.checkId&&c.provider===account.provider);
  if(!check)return err(r,404,'not_found','Finding check was not found.');
  const sla=settings?.sla||{critical:7,high:30,medium:90,low:180};
  const due=dueAt(finding,settings);
  const linked=activeException(finding,exceptions)||exceptions.find(e=>e.id===finding.exceptionId);
  const exception=linked?effectiveException(linked):undefined;
  const memberUsers=users.filter(u=>u.status==='active'&&u.memberships?.some(m=>m.tenantId===q.ctx.tenantId));
  const owns=finding.assigneeId===q.ctx.user.id||account.ownerId===q.ctx.user.id;
  const history=(finding.history||[]).map(h=>({...h,byName:users.find(u=>u.id===h.by)?.name||h.by}));
  const remediation=remediations.find(x=>x.id===finding.remediationId&&x.findingIds.every(id=>id===finding.id||can(q.ctx.role,'findings.view')));
  r.json(item({finding:{...finding,assigneeName:users.find(u=>u.id===finding.assigneeId)?.name,history,checkTitle:check.title,provider:account.provider,service:check.service,resourceName:resource.name,resourceType:resource.type,accountName:account.name,due:new Date(due).toISOString(),overdue:!['resolved','risk_accepted'].includes(finding.status)&&due<Date.now(),open:!['resolved','risk_accepted'].includes(finding.status)},check,resource,account,controls:CONTROLS.filter(c=>c.checkIds.includes(check.id)&&organization.frameworks.includes(c.framework)),exception,remediation,assignees:memberUsers.filter(u=>['owner','security_engineer','cloud_engineer'].includes(u.memberships.find(m=>m.tenantId===q.ctx.tenantId).role)).map(u=>({id:u.id,name:u.name})),owns}));
});
registerWorkflows(app,visibleFindings);
registerEvidence(app);
app.get('/v1/checks',async(q,r)=>{
  if(!can(q.ctx.role,'checks.view'))return deny(r);
  const [accounts,resources,findings,exceptions,organization]=await Promise.all([
    findMany('accounts',tenantFilter(q)),
    findMany('resources',tenantFilter(q)),
    findMany('findings',tenantFilter(q)),
    findMany('exceptions',tenantFilter(q)),
    findOne('organizations',{id:q.ctx.tenantId}),
  ]);
  const providers=new Set(accounts.map(a=>a.provider));
  const frameworks=new Set(organization?.frameworks||[]);
  const nowMs=Date.now();
  r.json(paged(CHECKS.map(c=>{
    const applicableAccounts=accounts.filter(a=>a.provider===c.provider);
    const accountIds=new Set(applicableAccounts.map(a=>a.id));
    const evaluated=resources.filter(resource=>accountIds.has(resource.accountId)&&resource.type===c.resourceType&&Date.parse(resource.firstSeen)<=nowMs).length;
    const failingResources=new Set(findings.filter(f=>{
      if(f.checkId!==c.id||!accountIds.has(f.accountId)||Date.parse(f.firstSeen)>nowMs)return false;
      return !['resolved','risk_accepted'].includes(effectiveFinding(f,exceptions).status);
    }).map(f=>f.resourceId));
    const failing=Math.min(evaluated,failingResources.size);
    return {
      ...c,
      enabled:true,
      applicable:providers.has(c.provider),
      passRate:evaluated?Math.round(((evaluated-failing)/evaluated)*1000)/10:null,
      failing,
      evaluated,
      controls:CONTROLS.filter(control=>frameworks.has(control.framework)&&control.checkIds.includes(c.id)).length,
    };
  }),q));
});
app.get('/v1/frameworks',async(q,r)=>{if(!can(q.ctx.role,'frameworks.view'))return deny(r);const org=await findOne('organizations',{id:q.ctx.tenantId});const allowed=new Set(org?.frameworks||[]);r.json(paged(FRAMEWORKS.filter(f=>allowed.has(f.key)),q));});
app.get('/v1/dashboard',async(q,r)=>{
  if(!can(q.ctx.role,'dashboard.view'))return deny(r);
  const [findings,scans,scanResults,accounts,resources,evidence,packages,settings,exceptions,organization]=await Promise.all([findMany('findings',tenantFilter(q)),findMany('scans',tenantFilter(q),{sort:{startedAt:-1}}),findMany('scanResults',tenantFilter(q)),findMany('accounts',tenantFilter(q)),findMany('resources',tenantFilter(q)),findMany('evidence',tenantFilter(q)),findMany('packages',tenantFilter(q)),findOne('settings',{tenantId:q.ctx.tenantId}),findMany('exceptions',tenantFilter(q)),findOne('organizations',{id:q.ctx.tenantId})]);
  const nowMs=Date.now();
  const currentMonth=`${new Date().getUTCFullYear()}-${String(new Date().getUTCMonth()+1).padStart(2,'0')}`;
  const requestedPeriod=String(q.query.period||currentMonth),periodMatch=requestedPeriod.match(/^(\d{4})-(\d{2})$/);
  if(!periodMatch||Number(periodMatch[2])<1||Number(periodMatch[2])>12)return err(r,422,'invalid_period','Choose a valid dashboard month.');
  if(Date.UTC(Number(periodMatch[1]),Number(periodMatch[2])-1,1)>nowMs)return err(r,422,'invalid_period','Dashboard periods cannot start in the future.');
  const period=reportPeriod(requestedPeriod),{start,end}=period;
  const [year,month]=period.key.split('-').map(Number);

  const openAt=at=>findings.filter(f=>Date.parse(f.firstSeen)<=at&&(!f.resolvedAt||Date.parse(f.resolvedAt)>at)&&!activeException(f,exceptions,at)&&!(f.status==='risk_accepted'&&!exceptions.some(e=>e.findingIds?.includes(f.id)&&['approved','expired'].includes(e.status))));
  const open=openAt(end);
  const severity={critical:0,high:0,medium:0,low:0};for(const f of open)if(Object.hasOwn(severity,f.severity))severity[f.severity]++;
  const sla=settings?.sla||{critical:7,high:30,medium:90,low:180};
  const overdueAt=at=>openAt(at).filter(f=>dueAt(f,settings)<at).length;
  const overdue=overdueAt(end);
  const frameworks=organization?.frameworks||[];
  const latestStatus=resultStatusAt(scans,scanResults);
  const resultCountsAt=(framework,at=end)=>{
    const checkIds=new Set(CONTROLS.filter(c=>c.framework===framework).flatMap(c=>c.checkIds||[]));
    const statuses=[];
    for(const account of accounts)for(const id of checkIds){const check=CHECKS.find(x=>x.id===id&&x.provider===account.provider);if(!check)continue;
      statuses.push(latestStatus(account.id,id,at));
    }
    return assessmentCounts(statuses);
  };
  const scoreAt=(framework,at=end)=>assessmentScore(resultCountsAt(framework,at));
  const scores=frameworks.map(framework=>({...resultCountsAt(framework),framework,score:scoreAt(framework),prev:scoreAt(framework,start-1)}));
  const accountBrief=accounts.map(a=>({id:a.id,name:a.name,provider:a.provider,status:a.status}));
  const byProvider={};for(const a of accounts)byProvider[a.provider]??={critical:0,high:0,medium:0,low:0};for(const f of open){const a=accounts.find(x=>x.id===f.accountId);if(a&&byProvider[a.provider])byProvider[a.provider][f.severity]++;}
  const topMap=new Map();for(const f of open){const current=topMap.get(f.checkId)||{count:0,resources:new Set()};current.count++;if(f.resourceId)current.resources.add(f.resourceId);topMap.set(f.checkId,current);}
  const severityRank={critical:0,high:1,medium:2,low:3};
  const top=[...topMap.entries()].map(([id,value])=>{const check=CHECKS.find(c=>c.id===id);return check?{check,count:value.count,resources:value.resources.size,controls:CONTROLS.filter(c=>c.checkIds?.includes(id)&&frameworks.includes(c.framework)).slice(0,3).map(c=>c.framework.startsWith('CIS')?`CIS ${c.ref}`:c.ref)}:null;}).filter(Boolean).sort((a,b)=>severityRank[a.check.severity]-severityRank[b.check.severity]||b.count-a.count).slice(0,6);
  const coverControls=CONTROLS.filter(c=>frameworks.includes(c.framework));
  const fresh=(ev,at)=>at-Date.parse(ev.collectedAt)<=(ev.kind==='manual'?(settings?.manualFreshnessDays||365):(settings?.automatedFreshnessDays||30))*86400000;
  let current=0,stale=0,missing=0;for(const c of coverControls){const items=evidence.filter(e=>e.versions?.at(-1)?.status==='approved'&&e.controlIds?.includes(c.id)&&e.kind!=='scan_export'&&Date.parse(e.collectedAt)<=end);if(!items.length)missing++;else if(items.some(e=>fresh(e,end)))current++;else stale++;}
  const coverage={pct:coverControls.length?Math.round(current/coverControls.length*1000)/10:0,current,stale,missing,total:coverControls.length};
  const series=[];for(let i=11;i>=0;i--){const d=new Date(Date.UTC(year,month-1-i,1)),monthStart=d.getTime(),monthEnd=Math.min(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,1)-1,nowMs);if(monthStart>nowMs)continue;const pointFindings=findings.filter(f=>Date.parse(f.firstSeen)>=monthStart&&Date.parse(f.firstSeen)<=monthEnd);const pointScores={};for(const fw of frameworks)pointScores[fw]=scoreAt(fw,monthEnd);series.push({key:`${d.getUTCFullYear()}-${String(d.getUTCMonth()+1).padStart(2,'0')}`,label:d.toLocaleString('en-US',{month:'short',timeZone:'UTC'}),opened:pointFindings.length,resolved:findings.filter(f=>f.resolvedAt&&Date.parse(f.resolvedAt)>=monthStart&&Date.parse(f.resolvedAt)<=monthEnd).length,open:openAt(monthEnd).length,scores:pointScores});}
  const selectedPackage=packages.filter(p=>p.status!=='closed').sort((a,b)=>String(a.periodEnd).localeCompare(String(b.periodEnd)))[0];
  let nextPackage=null;if(selectedPackage){const packageControls=CONTROLS.filter(c=>c.framework===selectedPackage.framework&&!selectedPackage.excludedControlIds?.includes(c.id));let covered=0,acknowledged=0;for(const c of packageControls){const items=evidence.flatMap(e=>{if(!e.controlIds?.includes(c.id)||e.kind==='scan_export'||e.packageId&&e.packageId!==selectedPackage.id||Date.parse(e.periodStart)>Date.parse(selectedPackage.periodEnd)+86400000-1||Date.parse(e.periodEnd)<Date.parse(selectedPackage.periodStart))return [];const versions=['closed','shared'].includes(selectedPackage.status)?(e.versions||[]).filter(v=>selectedPackage.evidenceVersions?.some(ref=>ref.id===e.id&&ref.version===v.version)):[e.versions?.at(-1)].filter(Boolean);return versions.filter(v=>v.status==='approved').map(v=>({...e,version:v}));});if(items.some(e=>fresh(e,nowMs)))covered++;else if(selectedPackage.gapNotes?.[c.id])acknowledged++;}nextPackage={...selectedPackage,readiness:{pct:packageControls.length?Math.round(covered/packageControls.length*1000)/10:0,gaps:packageControls.length-covered,acknowledged,total:packageControls.length,covered}};}
  const previousStart=Date.UTC(year,month-2,1),previousEnd=start-1;
  const resolvedPeriod=findings.filter(f=>f.resolvedAt&&Date.parse(f.resolvedAt)>=start&&Date.parse(f.resolvedAt)<=end);
  const mttr=resolvedPeriod.length?Math.round(resolvedPeriod.reduce((sum,f)=>sum+(Date.parse(f.resolvedAt)-Date.parse(f.firstSeen))/86400000,0)/resolvedPeriod.length*10)/10:null;
  const priorResolved=findings.filter(f=>f.resolvedAt&&Date.parse(f.resolvedAt)>=previousStart&&Date.parse(f.resolvedAt)<=previousEnd);
  const mttrPrev=priorResolved.length?Math.round(priorResolved.reduce((sum,f)=>sum+(Date.parse(f.resolvedAt)-Date.parse(f.firstSeen))/86400000,0)/priorResolved.length*10)/10:null;
  const hoursSaved=Math.round(evidence.filter(e=>e.kind!=='manual'&&Date.parse(e.collectedAt)>=start&&Date.parse(e.collectedAt)<=end).length*(settings?.minutesPerEvidenceItem||20)/6)/10;
  const latest=[...scans].sort((a,b)=>Date.parse(b.finishedAt||b.startedAt)-Date.parse(a.finishedAt||a.startedAt))[0];
  r.json(item({scores,open:open.length,severity,overdue,overduePrev:overdueAt(previousEnd),mttr,mttrPrev,coverage,hoursSaved,accounts:accountBrief,series,top,byProvider,nextPackage,lastScanAt:latest?.finishedAt||latest?.startedAt||null,checksEvaluated:CHECKS.filter(c=>accounts.some(a=>a.provider===c.provider)).length,period}));
});
const reportPeriod=value=>{
  const match=String(value||'').match(/^(\d{4})-(\d{2})$/);
  if(!match||Number(match[2])<1||Number(match[2])>12)fail(422,'Choose a valid report month.','invalid_period');
  const year=Number(match[1]),month=Number(match[2]),start=Date.UTC(year,month-1,1),end=Math.min(Date.UTC(year,month,1)-1,Date.now());
  if(start>Date.now())fail(422,'Report periods cannot start in the future.','invalid_period');
  return {key:`${year}-${String(month).padStart(2,'0')}`,label:new Date(start).toLocaleString('en-US',{month:'long',year:'numeric',timeZone:'UTC'}),start,end,timezone:'UTC'};
};
app.get('/v1/reports/history',route(async q=>{
  if(!can(q.ctx.role,'reports.export')&&!can(q.ctx.role,'reports.export_shared'))fail(403,'Your role cannot open reports.');
  const users=await findMany('users',{'memberships.tenantId':q.ctx.tenantId});
  const reports=await findMany('reports',tenantFilter(q),{sort:{generatedAt:-1}});
  if(!can(q.ctx.role,'reports.export')){const packages=await findMany('packages',tenantFilter(q));const ids=new Set(packages.filter(p=>['shared','closed'].includes(p.status)&&p.auditorUserIds?.includes(q.ctx.user.id)).map(p=>p.id));return reports.filter(x=>x.reportKey==='evidence-index'&&ids.has(x.packageId)).map(x=>({...x,generatedByName:users.find(u=>u.id===x.generatedBy)?.name||x.generatedBy}));}
  return reports.map(x=>({...x,generatedByName:users.find(u=>u.id===x.generatedBy)?.name||x.generatedBy}));
},{listing:true}));
app.post('/v1/reports/history',route(async q=>{
  const b=q.body||{};
  const general=can(q.ctx.role,'reports.export');
  if(!general&&(!can(q.ctx.role,'reports.export_shared')||b.reportKey!=='evidence-index'||typeof b.packageId!=='string'||b.final!==false))fail(403,'Your role cannot export this report.');
  if(typeof b.reportKey!=='string'||!['executive','framework','findings','remediation','exceptions','evidence-index','cis'].includes(b.reportKey)||typeof b.title!=='string'||!b.title.trim()||typeof b.period!=='string'||!['pdf','csv'].includes(b.format)||typeof b.fileName!=='string'||b.fileName.length>180||typeof b.final!=='boolean'||typeof b.sourceSnapshotId!=='string'||!/^[a-f0-9]{64}$/.test(b.sourceSnapshotId))fail(422,'Enter a valid report record.','invalid_report');
  reportPeriod(b.period);
  const filters=b.filters??{};
  if(!filters||typeof filters!=='object'||Array.isArray(filters)||Object.keys(filters).some(key=>!['framework','packageId'].includes(key))||filters.framework!==(b.framework??undefined)||filters.packageId!==(b.packageId??undefined))fail(422,'Report filters must match the selected scope.','invalid_report');
  if(b.final&&(!general||!can(q.ctx.role,'reports.finalize')))fail(403,'Only compliance managers and owners can issue final reports.');
  const org=await findOne('organizations',{id:q.ctx.tenantId});
  if(b.framework!==undefined&&(!Array.isArray(org?.frameworks)||!org.frameworks.includes(b.framework)))fail(422,'Choose a framework enabled for this organization.','invalid_framework');
  if(b.packageId!==undefined){const pkg=await findOne('packages',scoped(q,{id:b.packageId}));if(!pkg)fail(404,'Package was not found.');if(!general&&(!['shared','closed'].includes(pkg.status)||!pkg.auditorUserIds?.includes(q.ctx.user.id)))fail(404,'Package was not found.');}
  const report={id:await nextId('RPT'),tenantId:q.ctx.tenantId,reportKey:b.reportKey,title:b.title.trim(),period:b.period,format:b.format,generatedBy:q.ctx.user.id,generatedAt:now(),final:b.final,fileName:b.fileName,filters,sourceSnapshotId:b.sourceSnapshotId,...(b.framework?{framework:b.framework}:{}),...(b.packageId?{packageId:b.packageId}:{})};
  await insert('reports',report);await audit(q,'report.generated',report.id,`Downloaded ${b.final?'final':'draft'} ${report.title} (${report.format.toUpperCase()}, ${report.period}).`);
  await notify(q,[q.ctx.user.id],'report',`Report ${b.final?'issued':'downloaded'}`,`${report.title} (${report.format.toUpperCase()}, ${report.period}) is ready.`, '/reports');
  return report;
},{write:true,created:true}));
app.get('/v1/reports/periods',route(async q=>{
  if(!can(q.ctx.role,'reports.export'))fail(403,'Your role cannot open reports.');
  const [findings,scans,exceptions,remediations,evidence,packages,reports]=await Promise.all([
    findMany('findings',tenantFilter(q)),findMany('scans',tenantFilter(q)),findMany('exceptions',tenantFilter(q)),
    findMany('remediations',tenantFilter(q)),findMany('evidence',tenantFilter(q)),findMany('packages',tenantFilter(q)),findMany('reports',tenantFilter(q)),
  ]);
  const dates=[...findings.map(x=>x.firstSeen),...scans.map(x=>x.startedAt),...exceptions.map(x=>x.requestedAt),...remediations.map(x=>x.generatedAt),...evidence.map(x=>x.collectedAt),...packages.map(x=>x.periodStart),...reports.map(x=>`${x.period}-01T00:00:00Z`)];
  const timestamps=dates.map(Date.parse).filter(Number.isFinite),current=new Date(),first=timestamps.length?new Date(Math.min(...timestamps)):current;
  const cursor=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth(),1)),last=Date.UTC(current.getUTCFullYear(),current.getUTCMonth(),1),periods=[];
  while(cursor.getTime()<=last){periods.push(`${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth()+1).padStart(2,'0')}`);cursor.setUTCMonth(cursor.getUTCMonth()+1);}
  return periods.reverse();
}));
app.get('/v1/reports/data',route(async q=>{
  if(!can(q.ctx.role,'reports.export')&&!can(q.ctx.role,'reports.export_shared'))fail(403,'Your role cannot open reports.');
  const period=reportPeriod(q.query.period),auditorOnly=!can(q.ctx.role,'reports.export');
  const [org,accounts,resources,findings,exceptions,remediations,evidence,packages,users,settings]=await Promise.all([
    findOne('organizations',{id:q.ctx.tenantId}),findMany('accounts',tenantFilter(q)),findMany('resources',tenantFilter(q)),findMany('findings',tenantFilter(q)),findMany('exceptions',tenantFilter(q)),findMany('remediations',tenantFilter(q)),findMany('evidence',tenantFilter(q)),findMany('packages',tenantFilter(q)),findMany('users',{'memberships.tenantId':q.ctx.tenantId}),findOne('settings',{tenantId:q.ctx.tenantId})]);
  if(!org)fail(404,'Organization was not found.');
  const shared=packages.filter(p=>['shared','closed'].includes(p.status)&&p.auditorUserIds?.includes(q.ctx.user.id));
  const visiblePackages=auditorOnly?shared:packages;
  const approved=(e,v)=>v?.status==='approved';
  const packageControls=p=>CONTROLS.filter(c=>c.framework===p.framework&&!(p.excludedControlIds||[]).includes(c.id));
  const withinPackage=(e,p)=>Date.parse(e.periodStart)<=Date.parse(p.periodEnd)+86400000-1&&Date.parse(e.periodEnd)>=Date.parse(p.periodStart);
  const packageRows=visiblePackages.map(p=>{const pinnedSnapshot=['shared','closed'].includes(p.status);const controls=packageControls(p).map(c=>{const items=evidence.flatMap(e=>{
    if(e.tenantId!==q.ctx.tenantId||!e.controlIds?.includes(c.id)||e.kind==='scan_export'||e.packageId&&e.packageId!==p.id||!withinPackage(e,p))return [];
    const versions=pinnedSnapshot?(e.versions||[]).filter(v=>p.evidenceVersions?.some(ref=>ref.id===e.id&&ref.version===v.version)):[e.versions?.at(-1)].filter(Boolean);
    return versions.filter(v=>approved(e,v)).map(v=>({id:e.id,title:e.title,collectedAt:e.collectedAt,sha256:v.sha256||e.sha256,kind:e.kind}));
  });const fresh=items.some(e=>Date.now()-Date.parse(e.collectedAt)<=(e.kind==='manual'?(settings?.manualFreshnessDays||365):(settings?.automatedFreshnessDays||30))*86400000);return {ref:c.ref,title:c.title,state:fresh?'current':items.length?'stale':'missing',acknowledged:Boolean(p.gapNotes?.[c.id]),items};});const covered=controls.filter(c=>c.state==='current').length;const output={...p,readiness:{pct:controls.length?Math.round(covered/controls.length*100):0,total:controls.length,covered,gaps:controls.length-covered},controls};if(auditorOnly){delete output.evidenceVersions;delete output.gapNotes;delete output.auditorUserIds;}return output;});
  if(auditorOnly){const dataset={tenant:{id:org.id,name:org.name},period,auditorOnly:true,summary:null,frameworks:[],openFindings:[],resolvedInPeriod:[],remediations:[],exceptions:[],packages:packageRows};return {...dataset,sourceSnapshotId:reportSnapshotId(dataset),generatedAt:now()};}
  const accountMap=new Map(accounts.map(a=>[a.id,a])),resourceMap=new Map(resources.map(x=>[x.id,x]));
  const openAt=at=>findings.filter(f=>Date.parse(f.firstSeen)<=at&&(!f.resolvedAt||Date.parse(f.resolvedAt)>at)&&!activeException(f,exceptions,at)&&!(f.status==='risk_accepted'&&!exceptions.some(e=>e.findingIds?.includes(f.id)&&['approved','expired'].includes(e.status))));
  const makeFinding=f=>{const a=accountMap.get(f.accountId),c=CHECKS.find(x=>x.id===f.checkId);return {...f,checkTitle:c?.title||f.checkId,provider:a?.provider||c?.provider,accountName:a?.name||f.accountId,resourceName:resourceMap.get(f.resourceId)?.name||f.resourceId,assigneeName:users.find(u=>u.id===f.assigneeId)?.name,due:new Date(dueAt(f,settings)).toISOString()};};
  const openFindings=openAt(period.end).map(makeFinding),resolvedInPeriod=findings.filter(f=>f.resolvedAt&&Date.parse(f.resolvedAt)>=period.start&&Date.parse(f.resolvedAt)<=period.end).map(makeFinding);
  const severity={critical:0,high:0,medium:0,low:0};for(const f of openFindings)if(severity[f.severity]!==undefined)severity[f.severity]++;
  const [scanResults,scans]=await Promise.all([findMany('scanResults',tenantFilter(q)),findMany('scans',tenantFilter(q))]);
  const latestStatus=resultStatusAt(scans,scanResults);
  const scores=(org.frameworks||[]).map(framework=>{
    const controls=CONTROLS.filter(c=>c.framework===framework);let passing=0,failing=0,partial=0,manual=0;
    const rows=controls.map(c=>{
      const checks=c.checkIds.map(id=>CHECKS.find(x=>x.id===id)).filter(x=>x&&accounts.some(a=>a.provider===x.provider));
      if(!checks.length){manual++;return {ref:c.ref,title:c.title,domain:c.domain,status:'manual',ratio:null,open:0,pending:0,excluded:0};}
      const counts=assessmentCounts(checks.flatMap(ch=>accounts.filter(a=>a.provider===ch.provider).map(account=>latestStatus(account.id,ch.id,period.end))));
      const {passed,failed,pending,excluded}=counts,ratio=assessmentScore(counts)===null?null:assessmentScore(counts)/100,status=passed+failed===0?'not_assessed':failed===0?'passing':passed===0?'failing':'partial';
      if(status==='passing')passing++;else if(status==='failing')failing++;else if(status==='partial')partial++;
      return {ref:c.ref,title:c.title,domain:c.domain,status,ratio,open:openFindings.filter(f=>c.checkIds.includes(f.checkId)).length,pending,excluded};
    });
    const checkIds=new Set(controls.flatMap(c=>c.checkIds||[]));
    const total=assessmentCounts([...checkIds].flatMap(id=>accounts.filter(account=>CHECKS.some(c=>c.id===id&&c.provider===account.provider)).map(account=>latestStatus(account.id,id,period.end))));
    return {framework:{key:framework,name:FRAMEWORKS.find(f=>f.key===framework)?.name||framework,shortName:framework,version:''},score:{...total,score:assessmentScore(total),passing,partial,failing,manual},controls:rows};
  });
  const scoreAt=(framework,at)=>{
    const checkIds=new Set(CONTROLS.filter(c=>c.framework===framework).flatMap(c=>c.checkIds||[]));
    return assessmentScore(assessmentCounts([...checkIds].flatMap(id=>accounts.filter(account=>CHECKS.some(c=>c.id===id&&c.provider===account.provider)).map(account=>latestStatus(account.id,id,at)))));
  };
  const current=evidence.filter(e=>e.versions?.at(-1)?.status==='approved'&&e.kind!=='scan_export'&&Date.parse(e.collectedAt)<=period.end);
  const cover=CONTROLS.filter(c=>(org.frameworks||[]).includes(c.framework));const covered=cover.filter(c=>current.some(e=>e.controlIds?.includes(c.id)&&period.end-Date.parse(e.collectedAt)<=(e.kind==='manual'?(settings?.manualFreshnessDays||365):(settings?.automatedFreshnessDays||30))*86400000)).length;
  const resolved=resolvedInPeriod,mttr=resolved.length?Math.round(resolved.reduce((s,f)=>s+Math.max(0,Date.parse(f.resolvedAt)-Date.parse(f.firstSeen))/86400000,0)/resolved.length*10)/10:null;
  const summary={scores:scores.map(x=>({framework:x.framework.key,score:x.score.score,prev:scoreAt(x.framework.key,period.start-1),passed:x.score.passed,failed:x.score.failed,pending:x.score.pending,excluded:x.score.excluded,passing:x.score.passing,partial:x.score.partial,failing:x.score.failing,manual:x.score.manual})),open:openFindings.length,overdue:openFindings.filter(f=>Date.parse(f.due)<period.end).length,mttr,coverage:{pct:cover.length?Math.round(covered/cover.length*1000)/10:0,current:covered,total:cover.length},severity,hoursSaved:0};
  const dataset={tenant:{id:org.id,name:org.name},period,auditorOnly:false,summary,frameworks:scores,openFindings,resolvedInPeriod,remediations:remediations.filter(x=>Date.parse(x.generatedAt)>=period.start&&Date.parse(x.generatedAt)<=period.end).map(x=>({...x,generatedByName:users.find(u=>u.id===x.generatedBy)?.name||x.generatedBy})),exceptions:exceptions.filter(e=>Date.parse(e.requestedAt)<=period.end).map(e=>({...e,requesterName:users.find(u=>u.id===e.requesterId)?.name||e.requesterId,approverName:users.find(u=>u.id===e.approverId)?.name||''})),packages:packageRows};
  return {...dataset,sourceSnapshotId:reportSnapshotId(dataset),generatedAt:now()};
}));
app.post('/v1/workspace/reset',(_q,r)=>err(r,409,'reset_requires_seed_command','Use the reviewed explicit seed workflow; the API does not reset shared demo data.'));
app.use((error,_q,r,_next)=>{if(error.type==='entity.too.large')return err(r,413,'too_large','File or request too large.');if(error.type==='entity.parse.failed')return err(r,400,'invalid_json','Invalid JSON.');console.error(error);err(r,500,'internal_error','Unexpected server error.');});

export default app;
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  const port=Number(process.env.PORT||4000);
  app.listen(port,()=>console.log(`AuditTrail demo API listening on ${port}`));
}
process.on('SIGTERM',()=>{void closeRepositories();});
