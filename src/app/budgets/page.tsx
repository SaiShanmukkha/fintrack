import type { Metadata } from 'next';
import { BudgetManagement } from '@/features/finance/budget-management';
import { FinancePage } from '@/features/finance/finance-page';

export const metadata: Metadata = {
  title: 'Budgets | FinTrack',
  robots: { index: false, follow: false },
};

export default function BudgetsPage() {
  return (
    <FinancePage>
      <BudgetManagement />
    </FinancePage>
  );
}
