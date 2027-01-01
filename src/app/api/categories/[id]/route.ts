import { requireFinanceAdmin } from '@/features/finance/authorization';
import {
  assertSameOrigin,
  errorResponse,
  jsonResponse,
  readObjectJson,
} from '@/features/finance/http';
import {
  categoryExistsForOwner,
  hasCategoryName,
  moveCategoryToRecycleBin,
  permanentlyDeleteRecycledCategory,
  restoreCategoryFromRecycleBin,
  updateCategory,
} from '@/features/finance/repository';
import { parseCategoryInput } from '@/features/finance/validation';

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const principal = await requireFinanceAdmin();
    const { id } = await params;
    const body = (await readObjectJson(request)) as Record<string, unknown>;
    if (typeof body.recycled === 'boolean') {
      const updated = body.recycled
        ? await moveCategoryToRecycleBin(principal.subject, id)
        : await restoreCategoryFromRecycleBin(principal.subject, id);
      return updated
        ? jsonResponse({ success: true })
        : jsonResponse({ error: 'Category not found.' }, 404);
    }
    if (typeof body.archived === 'boolean') {
      if (!(await categoryExistsForOwner(principal.subject, id))) {
        return jsonResponse({ error: 'Category not found.' }, 404);
      }
      const updated = await updateCategory(principal.subject, id, { archived: body.archived });
      return updated
        ? jsonResponse({ success: true })
        : jsonResponse({ error: 'Category not found.' }, 404);
    }

    const input = parseCategoryInput(body);
    const category = await categoryExistsForOwner(principal.subject, id);
    if (!category) return jsonResponse({ error: 'Category not found.' }, 404);
    const existingName = Object.prototype.hasOwnProperty.call(body, 'name')
      ? await hasCategoryName(principal.subject, input.type, input.name, id)
      : false;
    if (existingName)
      return jsonResponse({ error: 'A category with that name already exists.' }, 409);
    const updated = await updateCategory(principal.subject, id, input);
    return updated
      ? jsonResponse({ success: true })
      : jsonResponse({ error: 'Category not found.' }, 404);
  } catch (error) {
    return errorResponse(error, 'categories.update');
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const principal = await requireFinanceAdmin();
    const { id } = await params;
    const deleted = await permanentlyDeleteRecycledCategory(principal.subject, id);
    return deleted
      ? jsonResponse({ success: true })
      : jsonResponse({ error: 'Category not found.' }, 404);
  } catch (error) {
    return errorResponse(error, 'categories.delete');
  }
}
