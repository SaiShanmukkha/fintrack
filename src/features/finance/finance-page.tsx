import { Suspense, type ReactNode } from 'react';
import { FinanceShell } from '@/components/finance-shell';
import { PageLoading } from '@/components/page-loading';
import { requireFinancePageAccess } from './page-access';

export function FinancePage({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<PageLoading />}>
      <AuthorizedFinancePage>{children}</AuthorizedFinancePage>
    </Suspense>
  );
}

async function AuthorizedFinancePage({ children }: { children: ReactNode }) {
  await requireFinancePageAccess();

  return <FinanceShell>{children}</FinanceShell>;
}
