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
  createIdentityUser,
  identityUserExists,
  listIdentityUsers,
} from '@/features/identity/keycloak-admin';

const validFinanceRoles = new Set(['fintrack-admin', 'fintrack-viewer']);

export async function GET(request: Request) {
  try {
    const actor = await requireIdentityAdministrator();
    const rawFirst = new URL(request.url).searchParams.get('first') ?? '0';
    if (!/^\d+$/.test(rawFirst) || Number(rawFirst) > 100_000)
      throw new InputValidationError('Invalid user page.');
    const result = await listIdentityUsers(Number(rawFirst));
    logger.info(
      {
        event: 'identity.users.list',
        'user.sub': actor.subject,
        result_count: result.users.length,
        page_start: result.first,
      },
      'Identity users listed',
    );
    return jsonResponse(result);
  } catch (error) {
    return errorResponse(error, 'identity.users.list');
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const actor = await requireIdentityAdministrator();
    const body = (await readObjectJson(request)) as Record<string, unknown>;
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const firstName = typeof body.firstName === 'string' ? body.firstName.trim() : '';
    const lastName = typeof body.lastName === 'string' ? body.lastName.trim() : '';
    const temporaryPassword =
      typeof body.temporaryPassword === 'string' ? body.temporaryPassword : '';
    const financeRole = body.financeRole;

    if (!/^[a-zA-Z0-9._-]{3,60}$/.test(username))
      throw new InputValidationError(
        'Username must be 3 to 60 letters, numbers, dots, dashes, or underscores.',
      );
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      throw new InputValidationError('Enter a valid email address.');
    if (!firstName || firstName.length > 80 || !lastName || lastName.length > 80)
      throw new InputValidationError(
        'First and last names are required and must be under 80 characters.',
      );
    if (temporaryPassword.length < 16 || temporaryPassword.length > 128)
      throw new InputValidationError('Temporary password must be 16 to 128 characters.');
    if (typeof financeRole !== 'string' || !validFinanceRoles.has(financeRole))
      throw new InputValidationError('Choose a supported finance role.');

    if (await identityUserExists(username, email)) {
      return jsonResponse({ error: 'A user with that username or email already exists.' }, 409);
    }
    const created = await createIdentityUser({
      username,
      email,
      firstName,
      lastName,
      temporaryPassword,
      financeRole: financeRole as 'fintrack-admin' | 'fintrack-viewer',
    });
    logger.info(
      {
        event: 'identity.users.create',
        'user.sub': actor.subject,
        target_user_id: created.id,
        finance_role: financeRole,
      },
      'Identity user created',
    );
    return jsonResponse({ user: created }, 201);
  } catch (error) {
    return errorResponse(error, 'identity.users.create');
  }
}
