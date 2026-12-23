// MongoDB collection contracts. Provisioning is explicit via `npm run db:schema`.
const object = (required, properties) => ({
  bsonType: 'object',
  ...(required.length ? { required } : {}),
  additionalProperties: true,
  properties,
});
const string = { bsonType: 'string' };
const strings = { bsonType: 'array', items: string };
const idProps = { id: string };
const tenantProps = { tenantId: string };

export const documentSchemas = {
  organizations: object(['id','name','slug','frameworks'], { ...idProps, name:string, slug:string, industry:string, staff:{bsonType:'int'}, frameworks:strings, createdAt:string, initials:string }),
  users: object(['id','name','email','memberships','status'], { ...idProps, name:string, email:string, password:string, title:string, status:string, emailVerified:{bsonType:'bool'}, memberships:{bsonType:'array',items:object(['tenantId','role'],{...tenantProps,role:string})}, preferences:object([],{theme:string,reduceMotion:{bsonType:'bool'}}) }),
  accounts: object(['id','tenantId','provider','name','nativeId','environment','regions','status','ownerId'], { ...idProps,...tenantProps, provider:string,name:string,nativeId:string,environment:string,regions:strings,status:string,ownerId:string,connection:{bsonType:'object'},configurations:{bsonType:'object'},scanCadenceHours:{bsonType:'int'} }),
  resources: object(['id','tenantId','accountId','type','name','region'], { ...idProps,...tenantProps,accountId:string,type:string,name:string,region:string,tags:{bsonType:'object'} }),
  scans: object(['id','tenantId','accountId','trigger','status','startedAt'], { ...idProps,...tenantProps,accountId:string,trigger:string,status:string,startedAt:string,finishedAt:string,log:{bsonType:'array'} }),
  scan_results: object(['id','tenantId','scanId','accountId','checkId','status','evaluatedAt'], { ...idProps,...tenantProps,scanId:string,accountId:string,checkId:string,status:string,evaluatedAt:string,findingId:string }),
  findings: object(['id','tenantId','checkId','accountId','severity','status','firstSeen'], { ...idProps,...tenantProps,checkId:string,resourceId:string,accountId:string,severity:string,status:string,assigneeId:string,history:{bsonType:'array'} }),
  remediations: object(['id','tenantId','checkId','findingIds','format','status'], { ...idProps,...tenantProps,checkId:string,findingIds:strings,format:string,script:string,status:string }),
  exceptions: object(['id','tenantId','checkId','findingIds','justification','status'], { ...idProps,...tenantProps,checkId:string,findingIds:strings,justification:string,status:string,expiresAt:string }),
  evidence: object(['id','tenantId','controlIds','title','kind','collectedAt'], { ...idProps,...tenantProps,controlIds:strings,title:string,kind:string,collectedAt:string,versions:{bsonType:'array'} }),
  packages: object(['id','tenantId','framework','name','status','createdAt'], { ...idProps,...tenantProps,framework:string,name:string,status:string,createdAt:string,periodStart:string,periodEnd:string }),
  audit_events: object(['id','tenantId','at','actorId','action','entity'], { ...idProps,...tenantProps,at:string,actorId:string,action:string,entity:string,summary:string }),
  notifications: object(['id','tenantId','userId','at','title','body','read'], { ...idProps,...tenantProps,userId:string,at:string,title:string,body:string,read:{bsonType:'bool'} }),
  settings: object(['tenantId'], { ...tenantProps,sla:{bsonType:'object'},notifyOn:{bsonType:'object'} }),
  reports: object(['id','tenantId','reportKey','title','generatedAt'], { ...idProps,...tenantProps,reportKey:string,title:string,generatedAt:string,format:string }),
  verifications: object(['email','code','expiresAt'], { email:string,code:string,expiresAt:string }),
  reset_tokens: object(['email','token','expiresAt','used'], { email:string,token:string,expiresAt:string,used:{bsonType:'bool'},createdAt:string,usedAt:string }),
  sessions: object(['id','userId','tenantId','csrfToken','issuedAt','lastActivityAt','expiresAt'], { ...idProps,userId:string,tenantId:string,csrfToken:string,issuedAt:string,lastActivityAt:string,expiresAt:string,revokedAt:string }),
  invitations: object(['id','email','tenantId','role','tokenHash','expiresAt','createdAt'], { ...idProps,email:string,tenantId:string,role:string,tokenHash:string,expiresAt:string,createdAt:string,usedAt:string,invitedBy:string }),
  rate_limits: object(['_id','count','expiresAt'], { _id:string,count:{bsonType:['int','long']},expiresAt:{bsonType:'date'} }),
  workspace_meta: object(['_id'], { _id:string,counters:{bsonType:'object'},disabledChecks:{bsonType:'object'} }),
};

export const collectionIndexes = {
  organizations:[{key:{id:1},options:{unique:true}},{key:{slug:1},options:{unique:true}}],
  users:[{key:{id:1},options:{unique:true}},{key:{email:1},options:{unique:true,collation:{locale:'en',strength:2}}}],
  accounts:[{key:{id:1},options:{unique:true}},{key:{tenantId:1,provider:1,nativeId:1},options:{unique:true}},{key:{tenantId:1,status:1}}],
  resources:[{key:{id:1},options:{unique:true}},{key:{tenantId:1,accountId:1,region:1}}],
  scans:[{key:{id:1},options:{unique:true}},{key:{tenantId:1,accountId:1,startedAt:-1}},{key:{tenantId:1,status:1}}],
  scan_results:[{key:{id:1},options:{unique:true}},{key:{tenantId:1,scanId:1,checkId:1},options:{unique:true}},{key:{tenantId:1,accountId:1,checkId:1,evaluatedAt:-1}}],
  findings:[{key:{id:1},options:{unique:true}},{key:{tenantId:1,status:1,severity:1}},{key:{tenantId:1,accountId:1}}],
  remediations:[{key:{id:1},options:{unique:true}},{key:{tenantId:1,status:1}}],
  exceptions:[{key:{id:1},options:{unique:true}},{key:{tenantId:1,status:1,expiresAt:1}}],
  evidence:[{key:{id:1},options:{unique:true}},{key:{tenantId:1,collectedAt:-1}},{key:{tenantId:1,controlIds:1}}],
  packages:[{key:{id:1},options:{unique:true}},{key:{tenantId:1,status:1,periodEnd:1}}],
  audit_events:[{key:{id:1},options:{unique:true}},{key:{tenantId:1,at:-1}}],
  notifications:[{key:{id:1},options:{unique:true}},{key:{tenantId:1,userId:1,read:1,at:-1}}],
  settings:[{key:{tenantId:1},options:{unique:true}}],
  reports:[{key:{id:1},options:{unique:true}},{key:{tenantId:1,generatedAt:-1}}],
  verifications:[{key:{email:1},options:{unique:true}}],
  reset_tokens:[{key:{token:1},options:{unique:true}},{key:{email:1,used:1}},{key:{expiresAt:1}}],
  sessions:[{key:{id:1},options:{unique:true}},{key:{userId:1,expiresAt:1}},{key:{expiresAt:1}}],
  invitations:[{key:{id:1},options:{unique:true}},{key:{tokenHash:1},options:{unique:true}},{key:{tenantId:1,email:1,usedAt:1}}],
  rate_limits:[{key:{expiresAt:1},options:{expireAfterSeconds:0,name:'rate_limits_expiry'}}],
};

export const stateCollections = {
  organizations:'organizations',users:'users',accounts:'accounts',resources:'resources',scans:'scans',scanResults:'scan_results',findings:'findings',
  remediations:'remediations',exceptions:'exceptions',evidence:'evidence',packages:'packages',auditLog:'audit_events',
  notifications:'notifications',settings:'settings',reports:'reports',verifications:'verifications',resetTokens:'reset_tokens',sessions:'sessions',invitations:'invitations',
};
export const stateKeys = { settings:'tenantId', verifications:'email', resetTokens:'token' };
