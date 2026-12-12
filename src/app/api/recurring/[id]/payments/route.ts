import { requireFinanceAdmin } from '@/features/finance/authorization';
import {
  assertSameOrigin,
  errorResponse,
  jsonResponse,
  readObjectJson,
} from '@/features/finance/http';
import { recordRecurringPayment } from '@/features/finance/repository';
import { InputValidationError, parseRecurringPaymentInput } from '@/features/finance/validation';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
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
    const payment = parseRecurringPaymentInput(await readObjectJson(request));
    const transaction = await recordRecurringPayment(
      principal.subject,
      id,
      payment.dueDate,
      payment.transactionDate,
      idempotencyKey,
      { id: principal.subject, name: principal.name },
    );
    return jsonResponse({ transaction }, 201);
  } catch (error) {
    return errorResponse(error, 'recurring.payment.create');
  }
}
