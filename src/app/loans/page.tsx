import type { Metadata } from 'next';
import { FinanceShell } from '@/components/finance-shell';
import { LoanManagement } from '@/features/finance/loan-management';
import { requireFinancePageAccess } from '@/features/finance/page-access';

export const metadata: Metadata = {
  title: 'Loans | FinTrack',
  robots: { index: false, follow: false },
};
export default async function LoansPage() {
  await requireFinancePageAccess();
  return (
    <FinanceShell>
      <LoanManagement />
    </FinanceShell>
  );
}
