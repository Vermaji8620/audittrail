import { MongoClient } from 'mongodb';
import { createSeedState } from '../src/store.js';
import { stateCollections, stateKeys } from '../src/schema.js';

const state = createSeedState();
const rows = Object.entries(stateCollections).flatMap(([field, collection]) => (state[field] || []).map(doc => ({ collection, id:doc[stateKeys[field]||'id'], doc })));
if (process.argv.includes('--dry-run')) {
  const counts = rows.reduce((groups,row)=>{(groups[row.collection]??=[]).push(row);return groups;},{});
  for (const [name, docs] of Object.entries(counts)) console.log(`${name}: ${docs.length} fictional records`);
  console.log(`Dry run only: ${rows.length} records; no database connection made.`);
} else {
  if (!process.env.MONGODB_URI) throw new Error('Set MONGODB_URI in .env before running the seed script.');
  const client = new MongoClient(process.env.MONGODB_URI,{ignoreUndefined:true});
  await client.connect();
  try {
    const db = client.db(process.env.MONGODB_DB_NAME || 'audittrail_dev');
    const grouped=rows.reduce((groups,row)=>{(groups[row.collection]??=[]).push(row);return groups;},{});
    for (const [name, docs] of Object.entries(grouped)) {
      const collection = db.collection(name);
      await collection.bulkWrite(docs.map(({id,doc})=>({updateOne:{filter:{_id:id},update:{$setOnInsert:{...doc,_id:id}},upsert:true}})),{ordered:false});
      console.log(`Seed checked: ${name} (${docs.length} baseline records; existing records preserved)`);
    }
    await db.collection('workspace_meta').updateOne({_id:'counters'},{$setOnInsert:{value:state.counters}},{upsert:true});
    await db.collection('workspace_meta').updateOne({_id:'disabledChecks'},{$setOnInsert:{value:state.disabledChecks}},{upsert:true});
  } finally { await client.close(); }
}
