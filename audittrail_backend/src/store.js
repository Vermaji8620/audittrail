import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoClient } from 'mongodb';

const here = path.dirname(fileURLToPath(import.meta.url));
const dataFile = process.env.DEMO_DB_FILE || path.join(here, '..', 'data', 'demo.json');
const stamp = (days = 0) => new Date(Date.now() - days * 86400000).toISOString();
const organizations = [
  { id:'ORG-1042', name:'Lumenpath Payments', role:'owner', frameworks:['SOC2','CIS-AWS'] },
  { id:'ORG-2117', name:'Corvane Freight Systems', role:'security_engineer', frameworks:['ISO27001','CIS-AZ','CIS-GCP'] },
  { id:'ORG-3308', name:'Northstar Analytics', role:'auditor', frameworks:['SOC2','ISO27001'] },
];
function seed() {
  const accounts = organizations.flatMap((o, i) => [
    { id:`ACC-${i+1}01`, tenantId:o.id, provider:'aws', name:`${i ? 'demo' : 'lp'}-payments-prod`, nativeId:`00000000000${i+1}`, environment:'production', regions:['us-east-1'], status:'connected', ownerId:'USR-0001', scanCadenceHours:24, configurations:{ publicStorage:false, encryption:true, auditLogging:true } },
    { id:`ACC-${i+1}02`, tenantId:o.id, provider:i===1?'azure':'gcp', name:`${o.name.split(' ')[0].toLowerCase()}-analytics`, nativeId:`demo-project-${i+1}`, environment:'staging', regions:[i===1?'westeurope':'us-central1'], status:'connected', ownerId:'USR-0001', scanCadenceHours:24, configurations:{ publicStorage:true, encryption:true, auditLogging:false } },
  ]);
  const checks = [
    {id:'CHK-001',title:'Storage must not allow public access',provider:'aws',severity:'high',control:'SOC2 CC6.1',configKey:'publicStorage',expected:false},
    {id:'CHK-002',title:'Data stores must be encrypted at rest',provider:'aws',severity:'critical',control:'CIS 2.1.1',configKey:'encryption',expected:true},
    {id:'CHK-003',title:'Audit logging must be enabled',provider:'aws',severity:'medium',control:'SOC2 CC7.2',configKey:'auditLogging',expected:true},
  ];
  return { version:1, organizations, users:[{id:'USR-0001',name:'Demo Reviewer',email:'reviewer@audittrail.demo',password:'Trail-2026!',memberships:organizations.map(o=>({tenantId:o.id,role:o.role}))}], accounts,
    checks, scans:[], findings:accounts.filter(a=>a.configurations.publicStorage||!a.configurations.auditLogging).map((a,i)=>({id:`FND-${String(i+1).padStart(4,'0')}`,tenantId:a.tenantId,accountId:a.id,checkId:a.configurations.publicStorage?'CHK-001':'CHK-003',severity:a.configurations.publicStorage?'high':'medium',status:'open',assigneeId:'USR-0001',firstSeen:stamp(12),lastSeen:stamp(1),history:[]})), evidence:[], auditLog:[], notifications:[], counters:{scan:0,report:0} };
}
let state;
let client;
let collection;
let dirty = false;
let flushPromise;
export async function initializeStore(){
  if (state) return;
  if (process.env.MONGODB_URI) {
    client = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
    await client.connect();
    const database = client.db(process.env.MONGODB_DB_NAME || 'audittrail_demo');
    collection = database.collection(process.env.MONGODB_COLLECTION || 'workspace_state');
    const saved = await collection.findOne({ _id: 'demo-workspace' });
    state = saved?.state || seed();
    if (!saved) { await collection.insertOne({ _id: 'demo-workspace', state, updatedAt: new Date() }); }
    return;
  }
  try { state=JSON.parse(fs.readFileSync(dataFile,'utf8')); } catch { state=seed(); persistFile(); }
}
export function load(){ if(!state) throw new Error('Demo store has not been initialized.'); return state; }
function persistFile(){ fs.mkdirSync(path.dirname(dataFile),{recursive:true}); const tmp=`${dataFile}.tmp`; fs.writeFileSync(tmp,JSON.stringify(state,null,2)); fs.renameSync(tmp,dataFile); }
export function save(){ dirty = true; if (!collection) { persistFile(); dirty = false; } }
export async function flushStore(){
  if (!collection || !dirty) return;
  if (!flushPromise) flushPromise = collection.replaceOne({ _id: 'demo-workspace' }, { _id: 'demo-workspace', state, updatedAt: new Date() }, { upsert: true }).then(() => { dirty = false; }).finally(() => { flushPromise = undefined; });
  await flushPromise;
}
export function reset(){ state=seed(); save(); return state; }
export const now=()=>new Date().toISOString();
export const dateDays=stamp;
