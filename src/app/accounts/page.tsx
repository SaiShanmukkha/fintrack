import type { Metadata } from 'next';
import { FinanceShell } from '@/components/finance-shell';
import { AccountManagement } from '@/features/finance/account-management';
import { requireFinancePageAccess } from '@/features/finance/page-access';

export const metadata: Metadata = {
  title: 'Accounts | FinTrack',
  robots: { index: false, follow: false },
};
export default async function AccountsPage() {
  await requireFinancePageAccess();
  return (
    <FinanceShell>
      <AccountManagement />
    </FinanceShell>
  );
}
