import { InputValidationError } from '@/features/finance/validation';
import {
  assertSameOrigin,
  errorResponse,
  jsonResponse,
  readObjectJson,
} from '@/features/finance/http';
import { logger } from '@/lib/logger';
import { requireIdentityAdministrator } from '@/features/identity/authorization';
import {
  setIdentityUserEnabled,
  setIdentityUserFinanceRole,
} from '@/features/identity/keycloak-admin';

export async function PATCH(request: Request, { params }: RouteContext<'/api/admin/users/[id]'>) {
  try {
    assertSameOrigin(request);
    const actor = await requireIdentityAdministrator();
    const { id } = await params;
    if (!id || id.length > 128) throw new InputValidationError('Invalid user identifier.');
    if (id === actor.subject)
      throw new InputValidationError('You cannot modify your own administrator account here.');
    const body = (await readObjectJson(request)) as Record<string, unknown>;
    if (typeof body.enabled === 'boolean') {
      await setIdentityUserEnabled(id, body.enabled);
      logger.info(
        {
          event: 'identity.users.enabled.update',
          'user.sub': actor.subject,
          target_user_id: id,
          enabled: body.enabled,
        },
        'Identity user status changed',
      );
      return jsonResponse({ updated: true });
    }
    if (body.financeRole === 'fintrack-admin' || body.financeRole === 'fintrack-viewer') {
      await setIdentityUserFinanceRole(id, body.financeRole);
      logger.info(
        {
          event: 'identity.users.role.update',
          'user.sub': actor.subject,
          target_user_id: id,
          finance_role: body.financeRole,
        },
        'Identity user finance role changed',
      );
      return jsonResponse({ updated: true });
    }
    throw new InputValidationError('Provide an enabled flag or supported finance role.');
  } catch (error) {
    return errorResponse(error, 'identity.users.update');
  }
}
