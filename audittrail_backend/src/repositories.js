import { AsyncLocalStorage } from 'node:async_hooks';
import { MongoClient } from 'mongodb';

const collectionNames = {
  organizations:'organizations',users:'users',accounts:'accounts',resources:'resources',scans:'scans',scanResults:'scan_results',findings:'findings',
  remediations:'remediations',exceptions:'exceptions',evidence:'evidence',packages:'packages',auditEvents:'audit_events',
  notifications:'notifications',settings:'settings',reports:'reports',verifications:'verifications',resetTokens:'reset_tokens',rateLimits:'rate_limits',sessions:'sessions',invitations:'invitations',meta:'workspace_meta',
};
const transactions = new AsyncLocalStorage();
const optionsFor = options => ({...options, session: transactions.getStore()});
export async function atomic(work) {
  if (testAdapter) return testAdapter.atomic ? testAdapter.atomic(work) : work();
  if (transactions.getStore()) return work();
  return client.withSession(session => session.withTransaction(() => transactions.run(session, work)));
}
let client;
let database;
let opening;
let testAdapter;
const clean = ({_id,...doc}) => doc;
const keyFor = (name,doc) => name==='verifications'?doc.email:name==='resetTokens'?doc.token:name==='settings'?doc.tenantId:doc.id;

export async function connectRepositories() {
  if(testAdapter)return;
  if(database) return;
  if(opening) return opening;
  opening=(async()=>{
    if(!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required.');
    client=new MongoClient(process.env.MONGODB_URI,{serverSelectionTimeoutMS:10000,ignoreUndefined:true});
    await client.connect();
    const connectedDatabase=client.db(process.env.MONGODB_DB_NAME||'audittrail_dev');
    await connectedDatabase.collection(collectionNames.rateLimits).createIndex({expiresAt:1},{expireAfterSeconds:0,name:'rate_limits_expiry'});
    database=connectedDatabase;
  })();
  try{await opening;}catch(error){opening=undefined;throw error;}
}

function collection(name){
  if(!database) throw new Error('Mongo repositories are not connected.');
  const mapped=collectionNames[name];
  if(!mapped) throw new Error(`Unknown repository: ${name}`);
  return database.collection(mapped);
}
export function setTestRepositoryAdapter(adapter){if(process.env.NODE_ENV!=='test')throw new Error('Test repositories are available only in NODE_ENV=test.');testAdapter=adapter;}
export async function findMany(name,filter={},options={}){if(testAdapter)return testAdapter.findMany(name,filter,options);return (await collection(name).find(filter,optionsFor(options)).toArray()).map(clean);}
export async function findOne(name,filter){if(testAdapter)return testAdapter.findOne(name,filter);const doc=await collection(name).findOne(filter,optionsFor());return doc?clean(doc):null;}
export async function insert(name,doc){if(testAdapter)return testAdapter.insert(name,doc);const id=keyFor(name,doc);await collection(name).insertOne({...doc,_id:id},optionsFor());return doc;}
export async function replace(name,doc){if(testAdapter)return testAdapter.replace(name,doc);const id=keyFor(name,doc);await collection(name).replaceOne({_id:id},{...doc,_id:id},optionsFor({upsert:true}));return doc;}
export async function update(name,filter,changes){if(testAdapter)return testAdapter.update(name,filter,changes);return collection(name).updateOne(filter,Object.hasOwn(changes,'$set')?changes:{$set:changes},optionsFor());}
export async function updateMany(name,filter,changes){if(testAdapter)return testAdapter.updateMany(name,filter,changes);return collection(name).updateMany(filter,Object.hasOwn(changes,'$set')?changes:{$set:changes},optionsFor());}
export async function findRateLimit(id){if(testAdapter)return testAdapter.findOne('rateLimits',{id});return collection('rateLimits').findOne({_id:id});}
export async function incrementRateLimit(id,expiresAt){
  if(testAdapter){const existing=await testAdapter.findOne('rateLimits',{id});if(existing){await testAdapter.update('rateLimits',{id},{count:existing.count+1});return testAdapter.findOne('rateLimits',{id});}return testAdapter.insert('rateLimits',{id,count:1,expiresAt});}
  const target=collection('rateLimits');
  try{return await target.findOneAndUpdate({_id:id},{$inc:{count:1},$setOnInsert:{expiresAt}},optionsFor({upsert:true,returnDocument:'after'}));}
  catch(error){if(error?.code!==11000)throw error;await target.updateOne({_id:id},{$inc:{count:1}});return target.findOne({_id:id});}
}
export async function remove(name,filter){return collection(name).deleteOne(filter);}
const idCollections={SCN:'scans',FND:'findings',REM:'remediations',EXC:'exceptions',EVD:'evidence',AUD:'packages',LOG:'auditEvents',NTF:'notifications',RPT:'reports'};
export async function nextId(prefix){
  if(testAdapter)return testAdapter.nextId(prefix);
  const entityName=idCollections[prefix];
  if(!entityName)throw new Error(`Unknown ID prefix: ${prefix}`);
  const counters=collection('meta');
  while(true){
    const result=await counters.findOneAndUpdate({_id:'counters'},{$inc:{[`value.${prefix}`]:1}},optionsFor({upsert:true,returnDocument:'after'}));
    // MongoDB driver versions may return the document directly or wrap it in a result.
    const document=result?.value?._id?result.value:result;
    const value=document?.value?.[prefix];
    if(!Number.isSafeInteger(value)||value<1)throw new Error(`Could not allocate an ID for ${prefix}.`);
    const id=`${prefix}-${String(value).padStart(4,'0')}`;
    // A stale counter can point at IDs already present from a prior seed or deployment.
    // The atomic counter keeps concurrent allocations distinct; skip any occupied IDs.
    if(!await collection(entityName).findOne({_id:id},optionsFor({projection:{_id:1}})))return id;
  }
}
export async function closeRepositories(){if(client)await client.close();client=undefined;database=undefined;opening=undefined;}
