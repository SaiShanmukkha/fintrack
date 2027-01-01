import { connection } from 'next/server';
import { isFinanceAuthConfigured } from '@/auth-config';
import { getDatabase } from '@/features/finance/mongodb';
import { isReceiptStorageConfigured } from '@/features/finance/receipt-storage';

export async function GET() {
  await connection();
  let database: 'connected' | 'unreachable' | 'unconfigured' = 'unconfigured';
  if (process.env.MONGODB_URI) {
    try {
      const db = await getDatabase();
      await db.command({ ping: 1 });
      database = 'connected';
    } catch {
      database = 'unreachable';
    }
  }

  const healthy = database === 'connected';
  return Response.json(
    {
      status: healthy ? 'ok' : 'degraded',
      database,
      authConfigured: isFinanceAuthConfigured(),
      receiptStorageConfigured: isReceiptStorageConfigured(),
    },
    {
      status: healthy ? 200 : 503,
      headers: { 'Cache-Control': 'no-store' },
    },
  );
}
