import { getFinancePrincipal, requireFinanceAdmin } from '@/features/finance/authorization';
import {
  assertSameOrigin,
  errorResponse,
  jsonResponse,
  readObjectJson,
} from '@/features/finance/http';
import { createAccount, listAccounts } from '@/features/finance/repository';
import { parseAccountInput, parseMoneyInput } from '@/features/finance/validation';

export async function GET(request: Request) {
  try {
    const principal = await getFinancePrincipal();
    const includeArchived = new URL(request.url).searchParams.get('includeArchived') === 'true';
    return jsonResponse({ accounts: await listAccounts(principal.subject, includeArchived) });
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
    const input = parseAccountInput({
      ...body,
      openingBalanceMinorUnits: parseMoneyInput(body.openingBalance, currency),
    });
    const account = await createAccount(principal.subject, input);
    return jsonResponse({ account }, 201);
  } catch (error) {
    return errorResponse(error, 'accounts.create');
  }
}
