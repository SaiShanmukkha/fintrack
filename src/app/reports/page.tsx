import type { Metadata } from 'next';
import { ReportManagement } from '@/features/finance/report-management';
import { FinancePage } from '@/features/finance/finance-page';

export const metadata: Metadata = {
  title: 'Reports | FinTrack',
  robots: { index: false, follow: false },
};
export default function ReportsPage() {
  return (
    <FinancePage>
      <ReportManagement />
    </FinancePage>
  );
}
