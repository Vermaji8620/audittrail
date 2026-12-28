import { CHECKS, CONTROLS, matchesResource } from './catalog.js';

const stamp = (days = 0) => new Date(Date.now() - days * 86400000).toISOString();
const organizations = [
  { id:'ORG-1042',name:'Lumenpath Payments',slug:'lumenpath',industry:'Payments SaaS',staff:180,frameworks:['SOC2','CIS-AWS'],createdAt:stamp(430),initials:'LP' },
  { id:'ORG-2117',name:'Corvane Freight Systems',slug:'corvane',industry:'Logistics software',staff:450,frameworks:['ISO27001','CIS-AZ','CIS-GCP'],createdAt:stamp(425),initials:'CF' },
  { id:'ORG-3308',name:'Northstar Analytics',slug:'northstar',industry:'Analytics software',staff:75,frameworks:['SOC2','ISO27001'],createdAt:stamp(300),initials:'NA' },
];

export function createSeedState() {
  const roles = ['owner','compliance_manager','security_engineer','cloud_engineer','auditor','viewer'];
  const people = [
    ['Daniel Osei','daniel.osei@lumenpath.io'],['Maya Kessler','maya.kessler@lumenpath.io'],
    ['Priya Raman','priya.raman@lumenpath.io'],['Tomas Lindqvist','tomas.lindqvist@lumenpath.io'],
    ['Graham Pell','graham.pell@whitfieldcrane.example'],['Hannah Cho','hannah.cho@lumenpath.io'],
  ];
  const users = people.map(([name,email],i)=>({id:`USR-${String(i+1).padStart(4,'0')}`,name,email,password:'Trail-2026!',title:roles[i].replaceAll('_',' '),status:'active',emailVerified:true,memberships:organizations.map(o=>({tenantId:o.id,role:o.id==='ORG-3308'?'auditor':roles[i]})),preferences:{theme:'system',reduceMotion:false}}));
  const providers = ['aws','azure','gcp'];
  const accounts = organizations.flatMap((org,oi)=>providers.map((provider,pi)=>({
    id:`ACC-${String(oi*3+pi+1).padStart(4,'0')}`,tenantId:org.id,provider,
    name:`${org.slug}-${provider}-${pi===0?'prod':'staging'}`,nativeId:provider==='aws'?`10000000000${oi}`:`${org.slug}-${provider}-${oi+1}`,
    environment:pi===0?'production':'staging',regions:[provider==='aws'?'us-east-1':provider==='azure'?'westeurope':'us-central1'],
    connection:{method:'simulated',reference:`demo-${org.slug}-${provider}`},status:'connected',ownerId:`USR-${String(oi===1?3:1).padStart(4,'0')}`,scanCadenceHours:24,connectedAt:stamp(60+oi*20),
    configurations:{publicStorage:pi===2,encryption:true,auditLogging:pi!==2},
    checkOverrides:org.id==='ORG-1042'&&provider==='aws'?Object.fromEntries(CHECKS.filter(c=>c.provider==='aws').slice(0,20).map((c,i)=>[c.id,i<18?'passed':'failed'])):undefined,
  })));
  const resources = accounts.map((a,i)=>({id:`RES-${a.id}-01`,tenantId:a.tenantId,accountId:a.id,type:a.provider==='aws'?'S3 bucket':a.provider==='azure'?'Storage account':'Cloud Storage bucket',name:`${a.name}-records`,region:a.regions[0],tags:{environment:a.environment},firstSeen:stamp(180-i*4)}));
  function resourceForCheck(account,check){
    const existing=resources.find(resource=>matchesResource(check,account,resource));
    if(existing)return existing;
    const number=resources.filter(resource=>resource.accountId===account.id).length+1;
    const resource={
      id:`RES-${account.id}-${String(number).padStart(2,'0')}`,
      tenantId:account.tenantId,accountId:account.id,type:check.resourceType,
      name:`${account.name}-${check.resourceType.toLowerCase().replaceAll(' ','-')}`,
      region:['Account','Entra ID tenant','Project'].includes(check.resourceType)?'global':account.regions[0],
      tags:{environment:account.environment},firstSeen:account.connectedAt,
    };
    resources.push(resource);
    return resource;
  }
  const findings=Array.from({length:36},(_,i)=>{const a=accounts[i%accounts.length],status=['open','in_progress','resolved','risk_accepted'][i%4],days=20+i*11,providerChecks=CHECKS.filter(c=>c.provider===a.provider),check=providerChecks[i%providerChecks.length];return {id:`FND-${String(i+1).padStart(4,'0')}`,tenantId:a.tenantId,checkId:check.id,resourceId:resourceForCheck(a,check).id,accountId:a.id,severity:check.severity,status,assigneeId:i%5===0?undefined:a.ownerId,firstSeen:stamp(days+25),lastSeen:stamp(days),resolvedAt:status==='resolved'?stamp(days-5):undefined,history:[{at:stamp(days+25),by:'system',type:'opened',text:'A configuration issue was detected.'}]};});
  const scans=[];
  accounts.forEach((a,ai)=>[720,540,360,180].forEach((days,si)=>scans.push({id:`SCN-${String(ai*4+si+1).padStart(4,'0')}`,tenantId:a.tenantId,accountId:a.id,trigger:si===3?'scheduled':'on_demand',status:si===0&&ai===2?'partial':'completed',startedAt:stamp(days),finishedAt:stamp(days),durationSec:30+ai*3,pagesFetched:4,throttled:si===0&&ai===2?2:0,resourcesEvaluated:1,checksRun:20,opened:si%2,resolved:si?1:0,log:[{t:stamp(days),level:'info',msg:'Historical simulated scan snapshot.'}],requestedBy:'USR-0003',progress:100,resultSummary:{passed:18+(si>1?1:0),failed:2-(si>1?1:0),pending:0,excluded:0},scenarioKey:ai===0?'walkthrough':undefined})));
  scans.push({id:'SCN-0040',tenantId:organizations[0].id,accountId:accounts[0].id,trigger:'on_demand',status:'completed',startedAt:stamp(14),finishedAt:stamp(14),durationSec:28,pagesFetched:4,throttled:0,resourcesEvaluated:1,checksRun:20,opened:2,resolved:0,log:[{t:stamp(14),level:'info',msg:'Walkthrough baseline: 18 passed, 2 failed.'}],requestedBy:'USR-0003',progress:100,resultSummary:{passed:18,failed:2,pending:0,excluded:0},scenarioKey:'walkthrough'});
  scans.sort((a,b)=>Date.parse(b.startedAt)-Date.parse(a.startedAt));
  const scanResults=scans.flatMap(scan=>{
    const account=accounts.find(a=>a.id===scan.accountId);
    const checks=CHECKS.filter(c=>c.provider===account.provider).slice(0,20);
    const evaluated=new Set();
    const results=checks.map((check,i)=>{
      const resource=resourceForCheck(account,check);
      evaluated.add(resource.id);
      const failed=i>=scan.resultSummary.passed;
      const finding=failed&&findings.find(f=>f.accountId===account.id&&f.checkId===check.id&&
        f.resourceId===resource.id&&f.firstSeen<=scan.finishedAt&&(!f.resolvedAt||f.resolvedAt>scan.finishedAt));
      return {id:scan.id+':'+check.id,tenantId:scan.tenantId,scanId:scan.id,accountId:account.id,
        checkId:check.id,resourceId:resource.id,status:failed?'failed':'passed',evaluatedAt:scan.finishedAt,
        findingId:finding?.id,source:scan.scenarioKey?'walkthrough_fixture':'seeded_outcome'};
    });
    scan.resourcesEvaluated=evaluated.size;
    return results;
  });
  const evidence=Array.from({length:30},(_,i)=>{const org=organizations[i%3],days=30+i*18,control=CONTROLS[i%CONTROLS.length];return {id:`EVD-${String(i+1).padStart(4,'0')}`,tenantId:org.id,controlIds:[control.id],title:['Access review export','Cloud configuration snapshot','Incident response exercise','Encryption control evidence'][i%4],kind:i%3===0?'config_snapshot':'manual',description:'Fictional evidence for the AuditTrail demo.',collectedAt:stamp(days),periodStart:stamp(days+30),periodEnd:stamp(days),sha256:String(i+1).padStart(64,'0'),collectorId:users[i%users.length].id,fileName:`audit-evidence-${i+1}.pdf`,fileSize:12000+i*97,versions:[{version:1,at:stamp(days),status:i%5===0?'rejected':'approved',submittedBy:users[i%users.length].id,reviewedBy:users[(i+1)%users.length].id}]};});
  const packages=Array.from({length:6},(_,i)=>({id:`AUD-${String(i+1).padStart(4,'0')}`,tenantId:organizations[i%3].id,framework:['SOC2','ISO27001','CIS-AWS'][i%3],auditType:i%2?'Type II':'Internal readiness',name:`${organizations[i%3].name} ${2024+i%3} audit`,periodStart:stamp(760-i*90),periodEnd:stamp(400-i*90),auditorFirm:'Whitfield & Crane LLP',auditorContact:'Graham Pell',auditorUserIds:['USR-0005'],status:['closed','shared','in_review','ready','draft','closed'][i],createdBy:'USR-0002',createdAt:stamp(420-i*45),updatedAt:stamp(390-i*40),gapNotes:{},excludedControlIds:[]}));
  const exceptions=Array.from({length:9},(_,i)=>({id:`EXC-${String(i+1).padStart(4,'0')}`,tenantId:organizations[i%3].id,checkId:findings[i].checkId,findingIds:[findings[i].id],scope:'resources',justification:'Temporary documented business exception for the fictional demo.',compensatingControl:'Monthly owner review and alert monitoring.',requesterId:'USR-0002',approverId:i%3?'USR-0001':undefined,status:['approved','requested','rejected'][i%3],requestedAt:stamp(100+i*8),decidedAt:i%3?undefined:stamp(90+i*8),expiresAt:stamp(-30)}));
  const remediations=Array.from({length:12},(_,i)=>{const finding=findings[i],status=['generated','applied','verified'][i%3];return {id:`REM-${String(i+1).padStart(4,'0')}`,tenantId:finding.tenantId,checkId:finding.checkId,findingIds:[finding.id],format:['terraform','aws_cli','az_cli','gcloud'][i%4],script:'# DEMO ONLY: simulated remediation preview; never executed against real infrastructure.',status,generatedBy:users[i%users.length].id,generatedAt:stamp(35+i*5),appliedBy:status==='generated'?undefined:users[2].id,appliedAt:status==='generated'?undefined:stamp(20+i*3),verifiedAt:status==='verified'?stamp(10+i):undefined};});
  const auditLog=Array.from({length:75},(_,i)=>({id:`LOG-${String(i+1).padStart(5,'0')}`,tenantId:organizations[i%3].id,at:stamp(i*5),actorId:users[i%users.length].id,action:['scan.completed','finding.assigned','evidence.added','exception.requested'][i%4],entity:`${i%2?'FND':'SCN'}-${String(i+1).padStart(4,'0')}`,summary:'Fictional historical audit event.'}));
  const notifications=Array.from({length:24},(_,i)=>({id:`NTF-${String(i+1).padStart(4,'0')}`,tenantId:organizations[i%3].id,userId:users[i%users.length].id,at:stamp(i*2),title:['Scan completed','Evidence needs review','Finding is overdue'][i%3],body:'Fictional demo notification.',read:i%3===0,kind:['scan','evidence','finding'][i%3]}));
  const settings=organizations.map(o=>({tenantId:o.id,sla:{critical:7,high:30,medium:90,low:180},automatedFreshnessDays:30,manualFreshnessDays:365,minutesPerEvidenceItem:20,defaultScanCadenceHours:24,sessionTimeoutMinutes:60,notifyOn:{critical:true,exceptions:true,scans:true,evidence:true}}));
  const reports=Array.from({length:9},(_,i)=>({id:`RPT-${String(i+1).padStart(4,'0')}`,tenantId:organizations[i%3].id,reportKey:`audit-readiness-${i+1}`,title:'Audit readiness report',period:`2024-${String(i%12+1).padStart(2,'0')}`,format:i%2?'csv':'pdf',generatedBy:users[i%users.length].id,generatedAt:stamp(i*21),final:i%3===0,fileName:`audit-readiness-${i+1}.${i%2?'csv':'pdf'}`}));
  return {version:1,seedVersion:1,organizations,users,accounts,resources,checks:[],frameworks:[],controls:[],scans,scanResults,findings,remediations,exceptions,evidence,packages,auditLog,notifications,settings,reports,disabledChecks:{},verifications:[],resetTokens:[],counters:{SCN:scans.length,FND:findings.length,REM:remediations.length,EXC:exceptions.length,EVD:evidence.length,AUD:packages.length,LOG:auditLog.length,NTF:notifications.length,RPT:reports.length}};
}

export const now=()=>new Date().toISOString();
export const dateDays=stamp;
