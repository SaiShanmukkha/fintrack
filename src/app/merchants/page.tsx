import type { Metadata } from 'next';
import { FinancePage } from '@/features/finance/finance-page';
import { MerchantManagement } from '@/features/finance/merchant-management';

export const metadata: Metadata = {
  title: 'Merchants | FinTrack',
  robots: { index: false, follow: false },
};

export default function MerchantsPage() {
  return (
    <FinancePage>
      <MerchantManagement />
    </FinancePage>
  );
}
