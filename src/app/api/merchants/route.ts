import { getFinancePrincipal, requireFinanceAdmin } from '@/features/finance/authorization';
import {
  assertSameOrigin,
  errorResponse,
  jsonResponse,
  readObjectJson,
} from '@/features/finance/http';
import {
  createMerchant,
  listMerchants,
  listRecycledMerchants,
} from '@/features/finance/repository';
import { parseMerchantInput } from '@/features/finance/validation';

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const includeArchived = params.get('includeArchived') === 'true';
  const recycled = params.get('recycled') === 'true';
  try {
    const principal = await getFinancePrincipal();
    if (recycled) {
      return jsonResponse({ merchants: await listRecycledMerchants(principal.subject) });
    }
    const [merchants, recycledMerchants] = await Promise.all([
      listMerchants(principal.subject, includeArchived),
      listRecycledMerchants(principal.subject),
    ]);
    return jsonResponse({ merchants, recycledCount: recycledMerchants.length });
  } catch (error) {
    return errorResponse(error, 'merchants.list');
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const principal = await requireFinanceAdmin();
    const input = parseMerchantInput(await readObjectJson(request));
    const merchant = await createMerchant(principal.subject, input);
    return jsonResponse({ merchant }, 201);
  } catch (error) {
    return errorResponse(error, 'merchants.create');
  }
}
