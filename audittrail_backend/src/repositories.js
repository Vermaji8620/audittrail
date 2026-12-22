import { MongoClient } from 'mongodb';

const collectionNames = {
  organizations:'organizations',users:'users',accounts:'accounts',resources:'resources',scans:'scans',scanResults:'scan_results',findings:'findings',
  remediations:'remediations',exceptions:'exceptions',evidence:'evidence',packages:'packages',auditEvents:'audit_events',
  notifications:'notifications',settings:'settings',reports:'reports',verifications:'verifications',resetTokens:'reset_tokens',meta:'workspace_meta',
};
let client;
let database;
let opening;
const clean = ({_id,...doc}) => doc;
const keyFor = (name,doc) => name==='verifications'?doc.email:name==='resetTokens'?doc.token:name==='settings'?doc.tenantId:doc.id;

export async function connectRepositories() {
  if(database) return;
  if(opening) return opening;
  opening=(async()=>{
    if(!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required.');
    client=new MongoClient(process.env.MONGODB_URI,{serverSelectionTimeoutMS:10000,ignoreUndefined:true});
    await client.connect();
    database=client.db(process.env.MONGODB_DB_NAME||'audittrail_dev');
  })();
  try{await opening;}catch(error){opening=undefined;throw error;}
}

function collection(name){
  if(!database) throw new Error('Mongo repositories are not connected.');
  const mapped=collectionNames[name];
  if(!mapped) throw new Error(`Unknown repository: ${name}`);
  return database.collection(mapped);
}
export async function findMany(name,filter={},options={}){return (await collection(name).find(filter,options).toArray()).map(clean);}
export async function findOne(name,filter){const doc=await collection(name).findOne(filter);return doc?clean(doc):null;}
export async function insert(name,doc){const id=keyFor(name,doc);await collection(name).insertOne({...doc,_id:id});return doc;}
export async function replace(name,doc){const id=keyFor(name,doc);await collection(name).replaceOne({_id:id},{...doc,_id:id},{upsert:true});return doc;}
export async function update(name,filter,changes){return collection(name).updateOne(filter,{$set:changes});}
export async function remove(name,filter){return collection(name).deleteOne(filter);}
export async function nextId(prefix){
  const result=await collection('meta').findOneAndUpdate({_id:'counters'},{$inc:{[`value.${prefix}`]:1}},{upsert:true,returnDocument:'after'});
  // MongoDB Node driver 6 returns the document directly unless metadata is requested.
  const value=result?.[prefix]??result?.value?.[prefix]??1;
  return `${prefix}-${String(value).padStart(4,'0')}`;
}
export async function closeRepositories(){if(client)await client.close();client=undefined;database=undefined;opening=undefined;}
