import { getFinancePrincipal, requireFinanceAdmin } from '@/features/finance/authorization';
import {
  assertSameOrigin,
  errorResponse,
  jsonResponse,
  readObjectJson,
} from '@/features/finance/http';
import { listBudgets, upsertBudget } from '@/features/finance/repository';
import { InputValidationError, parseBudgetInput } from '@/features/finance/validation';

export async function GET(request: Request) {
  const month = new URL(request.url).searchParams.get('month') ?? undefined;
  try {
    if (month && !/^\d{4}-\d{2}$/.test(month)) {
      throw new InputValidationError('Choose a valid month (YYYY-MM).');
    }
    const principal = await getFinancePrincipal();
    return jsonResponse({ budgets: await listBudgets(principal.subject, month) });
  } catch (error) {
    return errorResponse(error, 'budgets.list');
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const principal = await requireFinanceAdmin();
    const input = parseBudgetInput(await readObjectJson(request));
    const budget = await upsertBudget(principal.subject, input);
    return jsonResponse({ budget }, 201);
  } catch (error) {
    return errorResponse(error, 'budgets.upsert');
  }
}
