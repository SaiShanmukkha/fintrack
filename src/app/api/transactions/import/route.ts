import { requireFinanceAdmin } from '@/features/finance/authorization';
import {
  assertSameOrigin,
  errorResponse,
  jsonResponse,
  readObjectJson,
} from '@/features/finance/http';
import { importCsvTransactions } from '@/features/finance/repository';
import { parseCsvImportInput } from '@/features/finance/validation';

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const principal = await requireFinanceAdmin();
    const rows = parseCsvImportInput(await readObjectJson(request, 524_288));
    const result = await importCsvTransactions(principal.subject, rows, {
      id: principal.subject,
      name: principal.name,
    });
    return jsonResponse(result, 201);
  } catch (error) {
    return errorResponse(error, 'transactions.import');
  }
}
