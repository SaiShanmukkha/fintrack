import { getFinancePrincipal } from '@/features/finance/authorization';
import { errorResponse, jsonResponse } from '@/features/finance/http';
import { getFinancialReport, parseReportQuery } from '@/features/finance/reports';

export async function GET(request: Request) {
  const url = new URL(request.url);
  try {
    const principal = await getFinancePrincipal();
    const query = parseReportQuery(url.searchParams);
    return jsonResponse(await getFinancialReport(principal.subject, query));
  } catch (error) {
    return errorResponse(error, 'reports.get');
  }
}
