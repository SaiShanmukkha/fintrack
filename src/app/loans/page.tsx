import type { Metadata } from 'next';
import { LoanManagement } from '@/features/finance/loan-management';
import { FinancePage } from '@/features/finance/finance-page';

export const metadata: Metadata = {
  title: 'Loans | FinTrack',
  robots: { index: false, follow: false },
};
export default function LoansPage() {
  return (
    <FinancePage>
      <LoanManagement />
    </FinancePage>
  );
}
