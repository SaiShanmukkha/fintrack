import type { Metadata } from 'next';
import { FinanceShell } from '@/components/finance-shell';
import { ReportManagement } from '@/features/finance/report-management';
import { requireFinancePageAccess } from '@/features/finance/page-access';

export const metadata: Metadata = {
  title: 'Reports | FinTrack',
  robots: { index: false, follow: false },
};
export default async function ReportsPage() {
  await requireFinancePageAccess();
  return (
    <FinanceShell>
      <ReportManagement />
    </FinanceShell>
  );
}
