import { getFinancePrincipal, requireFinanceAdmin } from '@/features/finance/authorization';
import {
  assertSameOrigin,
  errorResponse,
  jsonResponse,
  readObjectJson,
} from '@/features/finance/http';
import { createAccount, listAccounts, listRecycledAccounts } from '@/features/finance/repository';
import { parseAccountInput, parseMoneyInput } from '@/features/finance/validation';

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const includeArchived = params.get('includeArchived') === 'true';
  const recycled = params.get('recycled') === 'true';
  try {
    const principal = await getFinancePrincipal();
    if (recycled) {
      return jsonResponse({ accounts: await listRecycledAccounts(principal.subject) });
    }
    const [accounts, recycledAccounts] = await Promise.all([
      listAccounts(principal.subject, includeArchived),
      listRecycledAccounts(principal.subject),
    ]);
    return jsonResponse({ accounts, recycledCount: recycledAccounts.length });
  } catch (error) {
    return errorResponse(error, 'accounts.list');
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const principal = await requireFinanceAdmin();
    const body = (await readObjectJson(request)) as Record<string, unknown>;
    const currency = typeof body.currency === 'string' ? body.currency.toUpperCase() : 'USD';
    const hasLatest = typeof body.latestBalance === 'string' && body.latestBalance.trim() !== '';
    const hasMonthStart =
      typeof body.monthStartBalance === 'string' && body.monthStartBalance.trim() !== '';

    let openingBalanceRaw = body.openingBalance;
    let openingBalanceDate = body.openingBalanceDate;
    let expectedClosingMinorUnits: number | null =
      typeof body.expectedClosingBalance === 'string' && body.expectedClosingBalance.trim()
        ? parseMoneyInput(body.expectedClosingBalance, currency)
        : null;

    if (hasLatest) {
      if (hasMonthStart) {
        openingBalanceRaw = body.monthStartBalance;
        expectedClosingMinorUnits = parseMoneyInput(body.latestBalance, currency);
        if (
          typeof openingBalanceDate === 'string' &&
          /^\d{4}-\d{2}-\d{2}$/.test(openingBalanceDate.trim())
        ) {
          openingBalanceDate = `${openingBalanceDate.trim().slice(0, 7)}-01`;
        } else {
          openingBalanceDate = `${new Date().toISOString().slice(0, 7)}-01`;
        }
      } else {
        openingBalanceRaw = body.latestBalance;
      }
    }

    const input = parseAccountInput({
      ...body,
      openingBalanceDate,
      openingBalanceMinorUnits: parseMoneyInput(openingBalanceRaw, currency),
      expectedClosingMinorUnits,
    });
    const account = await createAccount(principal.subject, input);
    return jsonResponse({ account }, 201);
  } catch (error) {
    return errorResponse(error, 'accounts.create');
  }
}
