import type { Metadata } from 'next';
import { AccountManagement } from '@/features/finance/account-management';
import { FinancePage } from '@/features/finance/finance-page';

export const metadata: Metadata = {
  title: 'Accounts | FinTrack',
  robots: { index: false, follow: false },
};
export default function AccountsPage() {
  return (
    <FinancePage>
      <AccountManagement />
    </FinancePage>
  );
}
