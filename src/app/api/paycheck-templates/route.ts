import { connection } from 'next/server';
import { getFinancePrincipal, requireFinanceAdmin } from '@/features/finance/authorization';
import {
  assertSameOrigin,
  errorResponse,
  jsonResponse,
  readObjectJson,
} from '@/features/finance/http';
import { createPaycheckTemplate, listPaycheckTemplates } from '@/features/finance/repository';
import { parsePaycheckTemplateInput } from '@/features/finance/validation';

export async function GET() {
  await connection();
  try {
    const principal = await getFinancePrincipal();
    return jsonResponse({ templates: await listPaycheckTemplates(principal.subject) });
  } catch (error) {
    return errorResponse(error, 'paycheckTemplates.list');
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const principal = await requireFinanceAdmin();
    const input = parsePaycheckTemplateInput(await readObjectJson(request));
    const template = await createPaycheckTemplate(principal.subject, input);
    return jsonResponse({ template }, 201);
  } catch (error) {
    return errorResponse(error, 'paycheckTemplates.create');
  }
}
