import { requireFinanceAdmin } from '@/features/finance/authorization';
import { assertSameOrigin, errorResponse, jsonResponse } from '@/features/finance/http';
import {
  isReceiptStorageConfigured,
  maximumReceiptSizeBytes,
  ReceiptStorageNotConfiguredError,
} from '@/features/finance/receipt-storage';
import { addTransactionReceipt } from '@/features/finance/repository';
import { InputValidationError } from '@/features/finance/validation';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const principal = await requireFinanceAdmin();
    if (!isReceiptStorageConfigured()) {
      throw new ReceiptStorageNotConfiguredError();
    }
    const { id } = await params;
    const formData = await request.formData();
    const file = formData.get('file');
    if (!(file instanceof File)) {
      throw new InputValidationError('Choose a receipt file to upload.');
    }
    if (file.size > maximumReceiptSizeBytes) {
      throw new InputValidationError('Receipt files must be 5 MB or smaller.');
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const receipt = await addTransactionReceipt(
      principal.subject,
      id,
      {
        fileName: file.name,
        declaredMimeType: file.type,
        bytes,
      },
      { id: principal.subject, name: principal.name },
    );
    return jsonResponse({ receipt }, 201);
  } catch (error) {
    return errorResponse(error, 'transactions.receipts.upload');
  }
}
