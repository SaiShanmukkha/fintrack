import type { Metadata } from 'next';
import { RecurringManagement } from '@/features/finance/recurring-management';
import { FinancePage } from '@/features/finance/finance-page';

export const metadata: Metadata = {
  title: 'Recurring payments | FinTrack',
  robots: { index: false, follow: false },
};
export default function RecurringPage() {
  return (
    <FinancePage>
      <RecurringManagement />
    </FinancePage>
  );
}
