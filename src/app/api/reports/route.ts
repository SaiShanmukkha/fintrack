import { getFinancePrincipal } from '@/features/finance/authorization';
import { errorResponse, jsonResponse } from '@/features/finance/http';
import { getFinancialReport, parseReportPeriod } from '@/features/finance/reports';

export async function GET(request: Request) {
  const url = new URL(request.url);
  try {
    const principal = await getFinancePrincipal();
    const period = parseReportPeriod(url.searchParams.get('period'));
    return jsonResponse(await getFinancialReport(principal.subject, period));
  } catch (error) {
    return errorResponse(error, 'reports.get');
  }
}
