import { getFinancePrincipal, requireFinanceAdmin } from '@/features/finance/authorization';
import { assertSameOrigin, errorResponse, jsonResponse } from '@/features/finance/http';
import { createLoan, listLoans } from '@/features/finance/repository';
import {
  InputValidationError,
  parseLoanInput,
  parseObjectJson,
} from '@/features/finance/validation';

export async function GET() {
  try {
    const principal = await getFinancePrincipal();
    const loans = await listLoans(principal.subject);
    return jsonResponse({ loans });
  } catch (error) {
    return errorResponse(error, 'loans.list');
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
    const input = parseLoanInput(parseObjectJson(await request.text()));
    const loan = await createLoan(principal.subject, input, idempotencyKey);
    return jsonResponse({ loan }, 201);
  } catch (error) {
    return errorResponse(error, 'loans.create');
  }
}
