import { requireFinanceAdmin } from '@/features/finance/authorization';
import {
  assertSameOrigin,
  errorResponse,
  jsonResponse,
  readObjectJson,
} from '@/features/finance/http';
import { createRefund } from '@/features/finance/repository';
import { InputValidationError, parseRefundInput } from '@/features/finance/validation';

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
    const input = parseRefundInput(await readObjectJson(request));
    const refund = await createRefund(principal.subject, id, input, idempotencyKey, {
      id: principal.subject,
      name: principal.name,
    });
    return jsonResponse({ transaction: refund }, 201);
  } catch (error) {
    return errorResponse(error, 'transactions.refund.create');
  }
}
