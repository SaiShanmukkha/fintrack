import { connection } from 'next/server';
import { getFinancePrincipal } from '@/features/finance/authorization';
import { errorResponse, jsonResponse } from '@/features/finance/http';
import { isReceiptStorageConfigured } from '@/features/finance/receipt-storage';
import { getProfileSummary } from '@/features/finance/repository';

export async function GET() {
  await connection();
  try {
    const principal = await getFinancePrincipal();
    const summary = await getProfileSummary(principal.subject);
    return jsonResponse({
      summary,
      receiptStorageConfigured: isReceiptStorageConfigured(),
    });
  } catch (error) {
    return errorResponse(error, 'profile.get');
  }
}
