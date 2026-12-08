import 'server-only';

import { getDatabase } from '@/features/finance/mongodb';
import { applyFinanceMigrations } from '@/features/finance/migrations';

type RevocationDocument = { subject: string; revokedAt: Date; schemaVersion: 1 };

async function revocationCollection() {
  const db = await getDatabase();
  await applyFinanceMigrations(db);
  return db.collection<RevocationDocument>('identity_session_revocations');
}

export async function revokeIdentitySessions(subject: string) {
  const collection = await revocationCollection();
  await collection.updateOne(
    { subject },
    {
      $max: { revokedAt: new Date() },
      $setOnInsert: { subject, schemaVersion: 1 },
    },
    { upsert: true },
  );
}

export async function isIdentitySessionRevoked(subject: string, sessionIssuedAt: number) {
  const collection = await revocationCollection();
  const record = await collection.findOne({ subject }, { projection: { revokedAt: 1 } });
  return Boolean(record && sessionIssuedAt <= record.revokedAt.getTime());
}
