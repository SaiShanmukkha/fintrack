import type { Metadata } from 'next';
import { FinanceShell } from '@/components/finance-shell';
import { TransactionManagement } from '@/features/finance/transaction-management';
import { requireFinancePageAccess } from '@/features/finance/page-access';

export const metadata: Metadata = {
  title: 'Transactions | FinTrack',
  robots: { index: false, follow: false },
};
export default async function TransactionsPage() {
  await requireFinancePageAccess();
  return (
    <FinanceShell>
      <TransactionManagement />
    </FinanceShell>
  );
}
