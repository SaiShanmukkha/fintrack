import 'server-only';

import { MongoClient, type Db } from 'mongodb';

const globalMongo = globalThis as typeof globalThis & {
  fintrackMongoClient?: MongoClient;
  fintrackMongoConnect?: Promise<MongoClient>;
};

export async function getMongoClient(): Promise<MongoClient> {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI is required to use finance features.');

  if (!globalMongo.fintrackMongoClient) {
    globalMongo.fintrackMongoClient = new MongoClient(uri, {
      appName: 'fintrack-web',
      maxPoolSize: 10,
      minPoolSize: 0,
      serverSelectionTimeoutMS: 5000,
    });
  }

  globalMongo.fintrackMongoConnect ??= globalMongo.fintrackMongoClient.connect();
  try {
    await globalMongo.fintrackMongoConnect;
  } catch (error) {
    globalMongo.fintrackMongoConnect = undefined;
    throw error;
  }

  return globalMongo.fintrackMongoClient;
}

export async function getDatabase(): Promise<Db> {
  const dbName = process.env.MONGODB_DB?.trim() || undefined;
  return (await getMongoClient()).db(dbName);
}

export async function closeDatabaseConnection(): Promise<void> {
  await globalMongo.fintrackMongoClient?.close();
  globalMongo.fintrackMongoClient = undefined;
  globalMongo.fintrackMongoConnect = undefined;
}
