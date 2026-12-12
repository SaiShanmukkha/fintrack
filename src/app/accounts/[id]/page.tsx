import type { Metadata } from 'next';
import { FinancePage } from '@/features/finance/finance-page';
import { AccountDetail } from '@/features/finance/account-detail';

export const metadata: Metadata = {
  title: 'Account Details | FinTrack',
  description: 'Inspect account balances, metadata, and related ledger transactions.',
};

export default async function AccountDetailRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <FinancePage>
      <AccountDetail accountId={id} />
    </FinancePage>
  );
}
