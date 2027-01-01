import { requireFinanceAdmin } from '@/features/finance/authorization';
import { assertSameOrigin, errorResponse, jsonResponse } from '@/features/finance/http';
import {
  isReceiptStorageConfigured,
  maximumStatementSizeBytes,
  ReceiptStorageNotConfiguredError,
} from '@/features/finance/receipt-storage';
import { addAccountMonthStatement } from '@/features/finance/repository';
import { InputValidationError } from '@/features/finance/validation';

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const principal = await requireFinanceAdmin();
    if (!isReceiptStorageConfigured()) {
      throw new ReceiptStorageNotConfiguredError();
    }
    const formData = await request.formData();
    const accountId = String(formData.get('accountId') ?? '').trim();
    const yearMonth = String(formData.get('yearMonth') ?? '').trim();
    const file = formData.get('file');
    if (!(file instanceof File)) {
      throw new InputValidationError('Choose a statement file to upload.');
    }
    if (file.size > maximumStatementSizeBytes) {
      throw new InputValidationError('Statement files must be 10 MB or smaller.');
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const statement = await addAccountMonthStatement(
      principal.subject,
      accountId,
      yearMonth,
      {
        fileName: file.name,
        declaredMimeType: file.type,
        bytes,
      },
      { id: principal.subject, name: principal.name },
    );
    return jsonResponse({ statement }, 201);
  } catch (error) {
    return errorResponse(error, 'timeline.statements.upload');
  }
}
