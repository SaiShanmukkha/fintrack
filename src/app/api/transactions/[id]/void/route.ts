import { requireFinanceAdmin } from '@/features/finance/authorization';
import {
  assertSameOrigin,
  errorResponse,
  jsonResponse,
  readObjectJson,
} from '@/features/finance/http';
import { voidTransaction } from '@/features/finance/repository';
import { parseVoidReason } from '@/features/finance/validation';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const principal = await requireFinanceAdmin();
    const { id } = await params;
    const body = await readObjectJson(request).catch(() => ({}));
    const reason = parseVoidReason(body);
    const detail = await voidTransaction(principal.subject, id, reason, {
      id: principal.subject,
      name: principal.name,
    });
    if (!detail) return jsonResponse({ error: 'Transaction not found.' }, 404);
    return jsonResponse(detail);
  } catch (error) {
    return errorResponse(error, 'transactions.void');
  }
}
