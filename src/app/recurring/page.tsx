import type { Metadata } from 'next';
import { FinanceShell } from '@/components/finance-shell';
import { RecurringManagement } from '@/features/finance/recurring-management';
import { requireFinancePageAccess } from '@/features/finance/page-access';

export const metadata: Metadata = {
  title: 'Recurring payments | FinTrack',
  robots: { index: false, follow: false },
};
export default async function RecurringPage() {
  await requireFinancePageAccess();
  return (
    <FinanceShell>
      <RecurringManagement />
    </FinanceShell>
  );
}
