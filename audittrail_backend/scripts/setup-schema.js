import { MongoClient } from 'mongodb';
import { collectionIndexes, documentSchemas } from '../src/schema.js';

if (!process.env.MONGODB_URI) throw new Error('Set MONGODB_URI in .env before running schema setup.');
const client = new MongoClient(process.env.MONGODB_URI);
await client.connect();
try {
  const db = client.db(process.env.MONGODB_DB_NAME || 'audittrail_dev');
  for (const [name, validator] of Object.entries(documentSchemas)) {
    const exists = await db.listCollections({ name }, { nameOnly: true }).hasNext();
    if (!exists) await db.createCollection(name, { validator: { $jsonSchema: validator }, validationLevel: 'moderate' });
    else await db.command({ collMod: name, validator: { $jsonSchema: validator }, validationLevel: 'moderate' });
    for (const index of collectionIndexes[name] || []) await db.collection(name).createIndex(index.key, index.options);
    console.log(`Schema ready: ${name}`);
  }
} finally { await client.close(); }
