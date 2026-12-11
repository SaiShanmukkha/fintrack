import { getFinancePrincipal, requireFinanceAdmin } from '@/features/finance/authorization';
import {
  assertSameOrigin,
  errorResponse,
  jsonResponse,
  readObjectJson,
} from '@/features/finance/http';
import { createRecurringSchedule, listRecurringSchedules } from '@/features/finance/repository';
import { InputValidationError, parseRecurringScheduleInput } from '@/features/finance/validation';

export async function GET() {
  try {
    const principal = await getFinancePrincipal();
    const schedules = await listRecurringSchedules(principal.subject);
    return jsonResponse({ schedules });
  } catch (error) {
    return errorResponse(error, 'recurring.list');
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
    const input = parseRecurringScheduleInput(await readObjectJson(request));
    const schedule = await createRecurringSchedule(principal.subject, input, idempotencyKey);
    return jsonResponse({ schedule }, 201);
  } catch (error) {
    return errorResponse(error, 'recurring.create');
  }
}
