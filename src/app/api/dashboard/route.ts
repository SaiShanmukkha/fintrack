import { connection } from 'next/server';
import { getFinancePrincipal } from '@/features/finance/authorization';
import { errorResponse, jsonResponse } from '@/features/finance/http';
import { getFinancialReport } from '@/features/finance/reports';
import {
  listAccounts,
  listRecurringSchedules,
  listTransactions,
} from '@/features/finance/repository';

export async function GET() {
  await connection();
  try {
    const principal = await getFinancePrincipal();
    const [report, accounts, ledger, schedules] = await Promise.all([
      getFinancialReport(principal.subject, 'this-month'),
      listAccounts(principal.subject),
      listTransactions(principal.subject, { page: 1, pageSize: 5, includeVoided: false }),
      listRecurringSchedules(principal.subject),
    ]);

    const upcoming = schedules
      .filter((schedule) => schedule.status === 'active')
      .sort((left, right) => left.nextDueDate.localeCompare(right.nextDueDate))
      .slice(0, 3);

    return jsonResponse({
      report,
      accountCount: accounts.length,
      recentTransactions: ledger.transactions,
      upcomingSchedules: upcoming,
    });
  } catch (error) {
    return errorResponse(error, 'dashboard.get');
  }
}
