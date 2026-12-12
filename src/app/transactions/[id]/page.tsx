import type { Metadata } from 'next';
import { FinancePage } from '@/features/finance/finance-page';
import { TransactionDetail } from '@/features/finance/transaction-detail';

export const metadata: Metadata = {
  title: 'Transaction Details | FinTrack',
  description: 'Inspect transaction details, markdown notes, receipts, and full change ledger.',
};

export default async function TransactionDetailRoute({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <FinancePage>
      <TransactionDetail transactionId={id} />
    </FinancePage>
  );
}
