import { getFinancePrincipal, requireFinanceAdmin } from '@/features/finance/authorization';
import { assertSameOrigin, errorResponse, jsonResponse } from '@/features/finance/http';
import { createCategory, listCategories } from '@/features/finance/repository';
import { parseCategoryInput, parseObjectJson } from '@/features/finance/validation';

export async function GET(request: Request) {
  try {
    const principal = await getFinancePrincipal();
    const includeArchived = new URL(request.url).searchParams.get('includeArchived') === 'true';
    return jsonResponse({ categories: await listCategories(principal.subject, includeArchived) });
  } catch (error) {
    return errorResponse(error, 'categories.list');
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const principal = await requireFinanceAdmin();
    const input = parseCategoryInput(parseObjectJson(await request.text()));
    const category = await createCategory(principal.subject, input);
    return jsonResponse({ category }, 201);
  } catch (error) {
    return errorResponse(error, 'categories.create');
  }
}
