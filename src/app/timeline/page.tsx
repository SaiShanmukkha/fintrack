import type { Metadata } from 'next';
import { FinancePage } from '@/features/finance/finance-page';
import { TimelineManagement } from '@/features/finance/timeline-management';

export const metadata: Metadata = {
  title: 'Timeline | FinTrack',
  robots: { index: false, follow: false },
};

export default function TimelinePage() {
  return (
    <FinancePage>
      <TimelineManagement />
    </FinancePage>
  );
}
