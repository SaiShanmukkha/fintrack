import { connection } from 'next/server';
import { getFinancePrincipal, requireFinanceAdmin } from '@/features/finance/authorization';
import {
  assertSameOrigin,
  errorResponse,
  jsonResponse,
  readObjectJson,
} from '@/features/finance/http';
import {
  getAccountTimeline,
  listAccounts,
  upsertAccountMonthReconciliation,
} from '@/features/finance/repository';
import { isReceiptStorageConfigured } from '@/features/finance/receipt-storage';
import { InputValidationError, parseMonthReconciliationInput } from '@/features/finance/validation';

export async function GET(request: Request) {
  await connection();
  try {
    const principal = await getFinancePrincipal();
    const url = new URL(request.url);
    const requestedAccountId = url.searchParams.get('accountId');
    if (requestedAccountId && !/^[a-f\d]{24}$/i.test(requestedAccountId)) {
      throw new InputValidationError('Choose a valid account.');
    }
    const limitParam = url.searchParams.get('limit');
    let limit = 6;
    if (limitParam !== null) {
      const parsed = Number(limitParam);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 120) {
        throw new InputValidationError('Choose a valid timeline page size between 1 and 120.');
      }
      limit = parsed;
    }
    const beforeMonthParam = url.searchParams.get('beforeMonth');
    if (beforeMonthParam && !/^\d{4}-\d{2}$/.test(beforeMonthParam)) {
      throw new InputValidationError('Choose a valid month cursor (YYYY-MM).');
    }
    const beforeMonth = beforeMonthParam ?? undefined;
    const accounts = await listAccounts(principal.subject, true);
    const targetAccountId =
      requestedAccountId || accounts.find((acc) => !acc.archived)?.id || accounts[0]?.id;
    if (!targetAccountId) {
      return jsonResponse({
        accounts,
        timeline: null,
        statementStorageConfigured: isReceiptStorageConfigured(),
      });
    }
    const timeline = await getAccountTimeline(principal.subject, targetAccountId, {
      limit,
      beforeMonth,
    });
    if (!timeline) {
      return jsonResponse({ error: 'Account not found.' }, 404);
    }
    return jsonResponse({
      accounts,
      timeline,
      statementStorageConfigured: isReceiptStorageConfigured(),
    });
  } catch (error) {
    return errorResponse(error, 'timeline.get');
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const principal = await requireFinanceAdmin();
    const rawBody = (await readObjectJson(request)) as Record<string, unknown>;
    const input = parseMonthReconciliationInput(rawBody);
    const rawLimit = typeof rawBody.limit === 'number' ? rawBody.limit : 6;
    const limit = Number.isInteger(rawLimit) ? Math.min(120, Math.max(6, rawLimit)) : 6;
    const reconciliation = await upsertAccountMonthReconciliation(principal.subject, input);
    const timeline = await getAccountTimeline(principal.subject, input.accountId, { limit });
    return jsonResponse({ reconciliation, timeline });
  } catch (error) {
    return errorResponse(error, 'timeline.reconcile');
  }
}
