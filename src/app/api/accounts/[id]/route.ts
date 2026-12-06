import { requireFinanceAdmin } from '@/features/finance/authorization';
import {
  assertSameOrigin,
  errorResponse,
  jsonResponse,
  readObjectJson,
} from '@/features/finance/http';
import { setAccountArchived } from '@/features/finance/repository';
import { InputValidationError } from '@/features/finance/validation';

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const principal = await requireFinanceAdmin();
    const { id } = await params;
    const body = (await readObjectJson(request)) as Record<string, unknown>;
    if (typeof body.archived !== 'boolean')
      throw new InputValidationError('Choose an archive state.');
    const updated = await setAccountArchived(principal.subject, id, body.archived);
    return updated
      ? jsonResponse({ success: true })
      : jsonResponse({ error: 'Account not found.' }, 404);
  } catch (error) {
    return errorResponse(error, 'accounts.archive');
  }
}
