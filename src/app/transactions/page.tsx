import type { Metadata } from 'next';
import { TransactionManagement } from '@/features/finance/transaction-management';
import { FinancePage } from '@/features/finance/finance-page';

export const metadata: Metadata = {
  title: 'Transactions | FinTrack',
  robots: { index: false, follow: false },
};
export default function TransactionsPage() {
  return (
    <FinancePage>
      <TransactionManagement />
    </FinancePage>
  );
}
