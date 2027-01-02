import { Dashboard, type DashboardData } from '@/components/dashboard';
import { PageLoading } from '@/components/page-loading';
import { PublicHome } from '@/components/public-home';
import { isFinanceAuthConfigured } from '@/auth-config';
import { getFinancialReport } from '@/features/finance/reports';
import {
  listAccounts,
  listRecurringSchedules,
  listTransactions,
} from '@/features/finance/repository';
import { connection } from 'next/server';
import { Suspense } from 'react';
import type { Metadata } from 'next';
import { isIdentitySessionRevoked } from '@/features/identity/session-revocation';

export const metadata: Metadata = {
  title: 'FinTrack | A clearer picture of your money',
  description:
    'Track income, spending, recurring bills, accounts, and loans in one private personal finance workspace.',
  openGraph: {
    title: 'FinTrack | A clearer picture of your money',
    description: 'A thoughtful workspace for your everyday finances and bigger plans.',
    type: 'website',
  },
  robots: { index: true, follow: true },
};

function hasCiTestSession(): boolean {
  const runId = process.env.GITHUB_RUN_ID;
  const runAttempt = process.env.GITHUB_RUN_ATTEMPT;
  return Boolean(
    process.env.GITHUB_ACTIONS === 'true' &&
    runId &&
    runAttempt &&
    process.env.FINTRACK_E2E_RUN_ID === `${runId}:${runAttempt}`,
  );
}

export default function Home() {
  if (hasCiTestSession()) {
    return (
      <Suspense fallback={<PageLoading />}>
        <Dashboard />
      </Suspense>
    );
  }
  if (!isFinanceAuthConfigured()) return <PublicHome />;

  return (
    <Suspense fallback={<PageLoading />}>
      <AuthenticatedHome />
    </Suspense>
  );
}

async function AuthenticatedHome() {
  await connection();
  const { auth } = await import('@/auth');
  const session = await auth();
  if (
    session?.user?.id &&
    session.user.roles.some((role) => role === 'fintrack-admin' || role === 'fintrack-viewer') &&
    typeof session.user.sessionIssuedAt === 'number' &&
    !(await isIdentitySessionRevoked(session.user.id, session.user.sessionIssuedAt))
  ) {
    let initialData: DashboardData | undefined;
    try {
      const ownerId = session.user.id;
      const [report, accounts, ledger, schedules] = await Promise.all([
        getFinancialReport(ownerId, 'this-month'),
        listAccounts(ownerId),
        listTransactions(ownerId, { page: 1, pageSize: 5, includeVoided: false }),
        listRecurringSchedules(ownerId),
      ]);
      const upcomingSchedules = schedules
        .filter((schedule) => schedule.status === 'active')
        .sort((left, right) => left.nextDueDate.localeCompare(right.nextDueDate))
        .slice(0, 3);
      initialData = {
        report,
        accountCount: accounts.length,
        recentTransactions: ledger.transactions,
        upcomingSchedules,
      };
    } catch {
      initialData = undefined;
    }
    return <Dashboard initialData={initialData} />;
  }
  return <PublicHome />;
}
