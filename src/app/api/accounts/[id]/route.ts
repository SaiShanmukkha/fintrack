import { getFinancePrincipal, requireFinanceAdmin } from '@/features/finance/authorization';
import {
  assertSameOrigin,
  errorResponse,
  jsonResponse,
  readObjectJson,
} from '@/features/finance/http';
import {
  getAccountDetail,
  moveAccountToRecycleBin,
  permanentlyDeleteRecycledAccount,
  restoreAccountFromRecycleBin,
  setAccountArchived,
  updateAccount,
} from '@/features/finance/repository';
import {
  InputValidationError,
  parseMoneyInput,
  parseUpdateAccountInput,
} from '@/features/finance/validation';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const principal = await getFinancePrincipal();
    const { id } = await params;
    const detail = await getAccountDetail(principal.subject, id);
    if (!detail) return jsonResponse({ error: 'Account not found.' }, 404);
    return jsonResponse(detail);
  } catch (error) {
    return errorResponse(error, 'accounts.get');
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const principal = await requireFinanceAdmin();
    const { id } = await params;
    const body = (await readObjectJson(request)) as Record<string, unknown>;

    if (typeof body.recycled === 'boolean') {
      const updated = body.recycled
        ? await moveAccountToRecycleBin(principal.subject, id)
        : await restoreAccountFromRecycleBin(principal.subject, id);
      return updated
        ? jsonResponse({ success: true })
        : jsonResponse({ error: 'Account not found.' }, 404);
    }

    if (typeof body.archived === 'boolean') {
      const updated = await setAccountArchived(principal.subject, id, body.archived);
      return updated
        ? jsonResponse({ success: true })
        : jsonResponse({ error: 'Account not found.' }, 404);
    }

    if (
      body.name !== undefined ||
      body.institution !== undefined ||
      body.type !== undefined ||
      body.openingBalance !== undefined ||
      body.openingBalanceMinorUnits !== undefined ||
      body.openingBalanceDate !== undefined ||
      body.creditLimitMinorUnits !== undefined ||
      body.statementClosingDay !== undefined ||
      body.paymentDueDay !== undefined
    ) {
      const normalizedBody: Record<string, unknown> = { ...body };
      if (typeof body.openingBalance === 'string' && body.openingBalance.trim()) {
        const existing = await getAccountDetail(principal.subject, id);
        if (!existing) return jsonResponse({ error: 'Account not found.' }, 404);
        normalizedBody.openingBalanceMinorUnits = parseMoneyInput(
          body.openingBalance,
          existing.account.currency,
        );
      }
      const patch = parseUpdateAccountInput(normalizedBody);
      const account = await updateAccount(principal.subject, id, patch);
      return account
        ? jsonResponse({ account })
        : jsonResponse({ error: 'Account not found.' }, 404);
    }

    throw new InputValidationError('Choose an account update action.');
  } catch (error) {
    return errorResponse(error, 'accounts.update');
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const principal = await requireFinanceAdmin();
    const { id } = await params;
    const deleted = await permanentlyDeleteRecycledAccount(principal.subject, id);
    return deleted
      ? jsonResponse({ success: true })
      : jsonResponse({ error: 'Account not found.' }, 404);
  } catch (error) {
    return errorResponse(error, 'accounts.delete');
  }
}
