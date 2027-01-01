import { requireFinanceAdmin } from '@/features/finance/authorization';
import {
  assertSameOrigin,
  errorResponse,
  jsonResponse,
  readObjectJson,
} from '@/features/finance/http';
import { updateRecurringScheduleSettings } from '@/features/finance/repository';
import { InputValidationError } from '@/features/finance/validation';
import { recurringStatuses, type RecurringStatus } from '@/features/finance/types';

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const principal = await requireFinanceAdmin();
    const body = (await readObjectJson(request)) as Record<string, unknown>;
    const updates: { status?: RecurringStatus; autoPost?: boolean } = {};

    if (body.status !== undefined) {
      if (
        typeof body.status !== 'string' ||
        !recurringStatuses.includes(body.status as RecurringStatus)
      ) {
        throw new InputValidationError('Choose active or paused.');
      }
      updates.status = body.status as RecurringStatus;
    }

    if (body.autoPost !== undefined) {
      if (typeof body.autoPost !== 'boolean') {
        throw new InputValidationError('Auto-post must be true or false.');
      }
      updates.autoPost = body.autoPost;
    }

    if (updates.status === undefined && updates.autoPost === undefined) {
      throw new InputValidationError('Provide status or autoPost to update.');
    }

    const { id } = await params;
    const updated = await updateRecurringScheduleSettings(principal.subject, id, updates);
    if (!updated) throw new InputValidationError('Recurring schedule was not found.');
    return jsonResponse({ updated: true });
  } catch (error) {
    return errorResponse(error, 'recurring.update');
  }
}
