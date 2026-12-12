import { getFinancePrincipal, requireFinanceAdmin } from '@/features/finance/authorization';
import { assertSameOrigin, errorResponse, jsonResponse } from '@/features/finance/http';
import {
  deleteTransactionReceipt,
  getTransactionReceiptForDownload,
} from '@/features/finance/repository';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string; receiptId: string }> },
) {
  try {
    const principal = await getFinancePrincipal();
    const { id, receiptId } = await params;
    const result = await getTransactionReceiptForDownload(principal.subject, id, receiptId);
    if (!result) return jsonResponse({ error: 'Receipt not found.' }, 404);
    const download = new URL(request.url).searchParams.get('download') === 'true';
    const safeDispositionName = result.receipt.fileName.replace(/["\\\r\n]/g, '_');
    return new Response(Buffer.from(result.body), {
      status: 200,
      headers: {
        'Content-Type': result.receipt.contentType,
        'Content-Length': String(result.body.byteLength),
        'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${safeDispositionName}"`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store, max-age=0',
      },
    });
  } catch (error) {
    return errorResponse(error, 'transactions.receipts.get');
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string; receiptId: string }> },
) {
  try {
    assertSameOrigin(request);
    const principal = await requireFinanceAdmin();
    const { id, receiptId } = await params;
    const deleted = await deleteTransactionReceipt(principal.subject, id, receiptId, {
      id: principal.subject,
      name: principal.name,
    });
    return deleted
      ? jsonResponse({ success: true })
      : jsonResponse({ error: 'Receipt not found.' }, 404);
  } catch (error) {
    return errorResponse(error, 'transactions.receipts.delete');
  }
}
