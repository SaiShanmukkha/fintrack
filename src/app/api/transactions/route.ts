import { getFinancePrincipal, requireFinanceAdmin } from '@/features/finance/authorization';
import { assertSameOrigin, errorResponse, jsonResponse } from '@/features/finance/http';
import { createTransaction, listTransactions } from '@/features/finance/repository';
import {
  InputValidationError,
  parseObjectJson,
  parseTransactionFilters,
  parseTransactionInput,
} from '@/features/finance/validation';

export async function GET(request: Request) {
  try {
    const principal = await getFinancePrincipal();
    const url = new URL(request.url);
    const result = await listTransactions(
      principal.subject,
      parseTransactionFilters(url.searchParams),
    );
    return jsonResponse(result);
  } catch (error) {
    return errorResponse(error, 'transactions.list');
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const principal = await requireFinanceAdmin();
    const idempotencyKey = request.headers.get('idempotency-key')?.trim();
    if (
      !idempotencyKey ||
      !/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(idempotencyKey)
    ) {
      throw new InputValidationError('A valid idempotency key is required for this request.');
    }
    const input = parseTransactionInput(parseObjectJson(await request.text()));
    const transaction = await createTransaction(principal.subject, input, idempotencyKey);
    return jsonResponse({ transaction }, 201);
  } catch (error) {
    return errorResponse(error, 'transactions.create');
  }
}
