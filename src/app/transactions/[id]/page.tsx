import type { Metadata } from 'next';
import { FinancePage } from '@/features/finance/finance-page';
import { TransactionDetail } from '@/features/finance/transaction-detail';

export const metadata: Metadata = {
  title: 'Transaction Details | FinTrack',
  description: 'Inspect transaction details, markdown notes, receipts, and full change ledger.',
};

export default function TransactionDetailRoute({ params }: { params: Promise<{ id: string }> }) {
  return (
    <FinancePage>
      <TransactionDetailContent params={params} />
    </FinancePage>
  );
}

async function TransactionDetailContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <TransactionDetail transactionId={id} />;
}
