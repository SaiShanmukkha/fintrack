import { randomUUID } from 'node:crypto';
import { MongoClient } from 'mongodb';
import { afterAll, describe, expect, it } from 'vitest';

const uri = process.env.MONGODB_URI;

if (!uri) {
  throw new Error('Set MONGODB_URI and start the local MongoDB service before integration tests.');
}

const client = new MongoClient(uri, { serverSelectionTimeoutMS: 15_000 });

describe('MongoDB service', () => {
  afterAll(async () => {
    await client.close();
  });

  it('connects to the transaction-capable replica set', async () => {
    await client.connect();
    const hello = await client.db('admin').command({ hello: 1 });

    expect(hello.setName).toBe('rs0');
    expect(hello.isWritablePrimary).toBe(true);

    const database = client.db(`fintrack_integration_${randomUUID().replaceAll('-', '')}`);
    const session = client.startSession();

    try {
      await session.withTransaction(async () => {
        const collection = database.collection('transaction_probe');
        const { insertedId } = await collection.insertOne({ probe: true }, { session });
        await collection.deleteOne({ _id: insertedId }, { session });
      });

      expect(await database.collection('transaction_probe').countDocuments()).toBe(0);
    } finally {
      await session.endSession();
      await database.dropDatabase();
    }
  });
});
