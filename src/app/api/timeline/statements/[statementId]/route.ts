import { getFinancePrincipal, requireFinanceAdmin } from '@/features/finance/authorization';
import { assertSameOrigin, errorResponse, jsonResponse } from '@/features/finance/http';
import {
  deleteAccountMonthStatement,
  getAccountMonthStatementForDownload,
} from '@/features/finance/repository';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ statementId: string }> },
) {
  try {
    const principal = await getFinancePrincipal();
    const { statementId } = await params;
    const result = await getAccountMonthStatementForDownload(principal.subject, statementId);
    if (!result) return jsonResponse({ error: 'Statement not found.' }, 404);
    const download = new URL(request.url).searchParams.get('download') === 'true';
    const safeDispositionName = result.statement.fileName.replace(/["\\\r\n]/g, '_');
    return new Response(Buffer.from(result.body), {
      status: 200,
      headers: {
        'Content-Type': result.statement.contentType,
        'Content-Length': String(result.body.byteLength),
        'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${safeDispositionName}"`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store, max-age=0',
      },
    });
  } catch (error) {
    return errorResponse(error, 'timeline.statements.get');
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ statementId: string }> },
) {
  try {
    assertSameOrigin(request);
    const principal = await requireFinanceAdmin();
    const { statementId } = await params;
    const deleted = await deleteAccountMonthStatement(principal.subject, statementId);
    return deleted
      ? jsonResponse({ success: true })
      : jsonResponse({ error: 'Statement not found.' }, 404);
  } catch (error) {
    return errorResponse(error, 'timeline.statements.delete');
  }
}
