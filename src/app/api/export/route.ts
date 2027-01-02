import { getFinancePrincipal } from '@/features/finance/authorization';
import { assertSameOrigin, errorResponse, readObjectJson } from '@/features/finance/http';
import {
  exportCsvImportGuideMarkdown,
  exportCsvImportTemplate,
  exportTaxSummaryCsv,
  exportTransactionsCsv,
} from '@/features/finance/repository';
import { InputValidationError, parseTransactionFilters } from '@/features/finance/validation';

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const principal = await getFinancePrincipal();
    const body = (await readObjectJson(request)) as Record<string, unknown>;
    const mode =
      body.mode === 'tax-summary' || body.mode === 'import-template' || body.mode === 'import-guide'
        ? body.mode
        : 'transactions';

    let content: string;
    let fileName: string;
    let contentType = 'text/csv; charset=utf-8';

    if (mode === 'import-template') {
      content = exportCsvImportTemplate();
      fileName = 'fintrack-import-template.csv';
    } else if (mode === 'import-guide') {
      content = await exportCsvImportGuideMarkdown(principal.subject);
      fileName = 'fintrack-csv-import-guide.md';
      contentType = 'text/markdown; charset=utf-8';
    } else if (mode === 'tax-summary') {
      const year = body.year !== undefined ? Number(body.year) : new Date().getUTCFullYear();
      if (!Number.isInteger(year) || year < 2000 || year > 2100) {
        throw new InputValidationError('Choose a valid tax year.');
      }
      content = await exportTaxSummaryCsv(principal.subject, year);
      fileName = `fintrack-tax-summary-${year}.csv`;
    } else {
      const params = new URLSearchParams();
      const rawFilters =
        body.filters && typeof body.filters === 'object'
          ? (body.filters as Record<string, unknown>)
          : {};
      for (const key of [
        'q',
        'type',
        'accountId',
        'categoryId',
        'merchantId',
        'flag',
        'tag',
        'paymentMethod',
        'from',
        'to',
        'includeVoided',
      ]) {
        const val = rawFilters[key];
        if (typeof val === 'string' && val.trim()) {
          params.set(key, val.trim());
        }
      }
      const filters = parseTransactionFilters(params);
      content = await exportTransactionsCsv(principal.subject, filters);
      fileName = `fintrack-transactions-${new Date().toISOString().slice(0, 10)}.csv`;
    }

    return new Response(content, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Disposition': `attachment; filename="${fileName}"`,
        'Cache-Control': 'private, no-store, max-age=0',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    return errorResponse(error, 'export.csv');
  }
}
