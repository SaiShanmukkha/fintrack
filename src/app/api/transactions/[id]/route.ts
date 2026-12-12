import { getFinancePrincipal, requireFinanceAdmin } from '@/features/finance/authorization';
import {
  assertSameOrigin,
  errorResponse,
  jsonResponse,
  readObjectJson,
} from '@/features/finance/http';
import { getTransactionDetail, updateTransaction } from '@/features/finance/repository';
import { parseUpdateTransactionInput } from '@/features/finance/validation';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const principal = await getFinancePrincipal();
    const { id } = await params;
    const detail = await getTransactionDetail(principal.subject, id);
    if (!detail) return jsonResponse({ error: 'Transaction not found.' }, 404);
    return jsonResponse(detail);
  } catch (error) {
    return errorResponse(error, 'transactions.get');
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const principal = await requireFinanceAdmin();
    const { id } = await params;
    const patch = parseUpdateTransactionInput(await readObjectJson(request));
    const detail = await updateTransaction(principal.subject, id, patch, {
      id: principal.subject,
      name: principal.name,
    });
    if (!detail) return jsonResponse({ error: 'Transaction not found.' }, 404);
    return jsonResponse(detail);
  } catch (error) {
    return errorResponse(error, 'transactions.update');
  }
}
