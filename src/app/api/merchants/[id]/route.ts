import { requireFinanceAdmin } from '@/features/finance/authorization';
import {
  assertSameOrigin,
  errorResponse,
  jsonResponse,
  readObjectJson,
} from '@/features/finance/http';
import {
  moveMerchantToRecycleBin,
  permanentlyDeleteRecycledMerchant,
  restoreMerchantFromRecycleBin,
  setMerchantArchived,
  updateMerchant,
} from '@/features/finance/repository';
import { InputValidationError, parseUpdateMerchantInput } from '@/features/finance/validation';

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const principal = await requireFinanceAdmin();
    const { id } = await params;
    const body = (await readObjectJson(request)) as Record<string, unknown>;

    if (typeof body.recycled === 'boolean') {
      const updated = body.recycled
        ? await moveMerchantToRecycleBin(principal.subject, id)
        : await restoreMerchantFromRecycleBin(principal.subject, id);
      return updated
        ? jsonResponse({ success: true })
        : jsonResponse({ error: 'Merchant not found.' }, 404);
    }

    if (typeof body.archived === 'boolean') {
      const updated = await setMerchantArchived(principal.subject, id, body.archived);
      return updated
        ? jsonResponse({ success: true })
        : jsonResponse({ error: 'Merchant not found.' }, 404);
    }

    if (body.name !== undefined) {
      const patch = parseUpdateMerchantInput(body);
      const merchant = await updateMerchant(principal.subject, id, patch);
      return merchant
        ? jsonResponse({ merchant })
        : jsonResponse({ error: 'Merchant not found.' }, 404);
    }

    throw new InputValidationError('Choose a merchant update action.');
  } catch (error) {
    return errorResponse(error, 'merchants.update');
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const principal = await requireFinanceAdmin();
    const { id } = await params;
    const deleted = await permanentlyDeleteRecycledMerchant(principal.subject, id);
    return deleted
      ? jsonResponse({ success: true })
      : jsonResponse({ error: 'Merchant not found.' }, 404);
  } catch (error) {
    return errorResponse(error, 'merchants.delete');
  }
}
