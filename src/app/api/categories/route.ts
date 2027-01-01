import { getFinancePrincipal, requireFinanceAdmin } from '@/features/finance/authorization';
import {
  assertSameOrigin,
  errorResponse,
  jsonResponse,
  readObjectJson,
} from '@/features/finance/http';
import {
  createCategory,
  listCategories,
  listRecycledCategories,
} from '@/features/finance/repository';
import { parseCategoryInput } from '@/features/finance/validation';

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const includeArchived = params.get('includeArchived') === 'true';
  const recycled = params.get('recycled') === 'true';
  try {
    const principal = await getFinancePrincipal();
    if (recycled) {
      return jsonResponse({ categories: await listRecycledCategories(principal.subject) });
    }
    const [categories, recycledCategories] = await Promise.all([
      listCategories(principal.subject, includeArchived),
      listRecycledCategories(principal.subject),
    ]);
    return jsonResponse({ categories, recycledCount: recycledCategories.length });
  } catch (error) {
    return errorResponse(error, 'categories.list');
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const principal = await requireFinanceAdmin();
    const input = parseCategoryInput(await readObjectJson(request));
    const category = await createCategory(principal.subject, input);
    return jsonResponse({ category }, 201);
  } catch (error) {
    return errorResponse(error, 'categories.create');
  }
}
