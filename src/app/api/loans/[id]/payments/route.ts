import { getFinancePrincipal, requireFinanceAdmin } from '@/features/finance/authorization';
import {
  assertSameOrigin,
  errorResponse,
  jsonResponse,
  readObjectJson,
} from '@/features/finance/http';
import { createLoanPayment, listLoanPayments } from '@/features/finance/repository';
import { InputValidationError, parseLoanPaymentInput } from '@/features/finance/validation';

export async function GET(_request: Request, { params }: RouteContext<'/api/loans/[id]/payments'>) {
  try {
    const principal = await getFinancePrincipal();
    const { id } = await params;
    const payments = await listLoanPayments(principal.subject, id);
    return jsonResponse({ payments });
  } catch (error) {
    return errorResponse(error, 'loans.payments.list');
  }
}

export async function POST(request: Request, { params }: RouteContext<'/api/loans/[id]/payments'>) {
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
    const { id } = await params;
    const input = parseLoanPaymentInput(await readObjectJson(request));
    const transaction = await createLoanPayment(principal.subject, id, input, idempotencyKey, {
      id: principal.subject,
      name: principal.name,
    });
    return jsonResponse({ transaction }, 201);
  } catch (error) {
    return errorResponse(error, 'loans.payment.create');
  }
}
