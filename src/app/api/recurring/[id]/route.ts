import { requireFinanceAdmin } from '@/features/finance/authorization';
import {
  assertSameOrigin,
  errorResponse,
  jsonResponse,
  readObjectJson,
} from '@/features/finance/http';
import { setRecurringScheduleStatus } from '@/features/finance/repository';
import { InputValidationError } from '@/features/finance/validation';
import { recurringStatuses, type RecurringStatus } from '@/features/finance/types';

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const principal = await requireFinanceAdmin();
    const body = (await readObjectJson(request)) as Record<string, unknown>;
    if (
      typeof body.status !== 'string' ||
      !recurringStatuses.includes(body.status as RecurringStatus)
    ) {
      throw new InputValidationError('Choose active or paused.');
    }
    const { id } = await params;
    const updated = await setRecurringScheduleStatus(
      principal.subject,
      id,
      body.status as RecurringStatus,
    );
    if (!updated) throw new InputValidationError('Recurring schedule was not found.');
    return jsonResponse({ updated: true });
  } catch (error) {
    return errorResponse(error, 'recurring.update');
  }
}
