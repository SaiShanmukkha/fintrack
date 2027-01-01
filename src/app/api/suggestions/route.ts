import { connection } from 'next/server';
import { getFinancePrincipal } from '@/features/finance/authorization';
import { errorResponse, jsonResponse } from '@/features/finance/http';
import { getSuggestions } from '@/features/finance/repository';

export async function GET() {
  await connection();
  try {
    const principal = await getFinancePrincipal();
    const suggestions = await getSuggestions(principal.subject);
    return jsonResponse(suggestions);
  } catch (error) {
    return errorResponse(error, 'suggestions.list');
  }
}
