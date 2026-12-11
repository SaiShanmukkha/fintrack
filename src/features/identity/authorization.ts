import 'server-only';

import {
  AuthenticationNotConfiguredError,
  AuthenticationRequiredError,
  ForbiddenError,
} from '@/features/finance/authorization';
import { isIdentityAdminAuthConfigured } from '@/auth-config';
import { isIdentitySessionRevoked } from './session-revocation';

export class IdentityAdminAuthNotConfiguredError extends AuthenticationNotConfiguredError {
  constructor() {
    super();
    this.message =
      'Identity administration is unavailable until its Keycloak client is configured.';
    this.name = 'IdentityAdminAuthNotConfiguredError';
  }
}

export async function requireIdentityAdministrator() {
  if (!isIdentityAdminAuthConfigured()) throw new IdentityAdminAuthNotConfiguredError();
  const { auth } = await import('@/auth');
  const session = await auth();
  if (!session?.user?.id) throw new AuthenticationRequiredError();
  if (session.user.identityAdmin !== true) throw new ForbiddenError();
  if (
    typeof session.user.sessionIssuedAt !== 'number' ||
    (await isIdentitySessionRevoked(session.user.id, session.user.sessionIssuedAt))
  ) {
    throw new AuthenticationRequiredError();
  }
  return { subject: session.user.id };
}
