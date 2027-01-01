import { requireFinanceAdmin } from '@/features/finance/authorization';
import { assertSameOrigin, errorResponse, jsonResponse } from '@/features/finance/http';
import { deletePaycheckTemplate } from '@/features/finance/repository';

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const principal = await requireFinanceAdmin();
    const { id } = await params;
    const deleted = await deletePaycheckTemplate(principal.subject, id);
    return deleted
      ? jsonResponse({ success: true })
      : jsonResponse({ error: 'Paycheck template not found.' }, 404);
  } catch (error) {
    return errorResponse(error, 'paycheckTemplates.delete');
  }
}
