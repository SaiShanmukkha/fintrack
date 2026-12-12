import 'server-only';

import { isFinanceRole, type FinanceRole } from './roles';

export type FinancePrincipal = { subject: string; roles: FinanceRole[]; name?: string };

export class AuthenticationRequiredError extends Error {
  constructor() {
    super('Sign in to access your finance data.');
    this.name = 'AuthenticationRequiredError';
  }
}

export class AuthenticationNotConfiguredError extends Error {
  constructor() {
    super('Finance access is unavailable until Keycloak authentication is configured.');
    this.name = 'AuthenticationNotConfiguredError';
  }
}

export class ForbiddenError extends Error {
  constructor() {
    super('You do not have permission to make this change.');
    this.name = 'ForbiddenError';
  }
}

function getCiE2ePrincipal(): FinancePrincipal | undefined {
  const runId = process.env.GITHUB_RUN_ID;
  const runAttempt = process.env.GITHUB_RUN_ATTEMPT;
  const configuredRun = process.env.FINTRACK_E2E_RUN_ID;

  if (
    process.env.GITHUB_ACTIONS !== 'true' ||
    !runId ||
    !runAttempt ||
    configuredRun !== `${runId}:${runAttempt}`
  ) {
    return undefined;
  }

  return {
    subject: `fintrack-e2e-${runId}-${runAttempt}`,
    roles: ['fintrack-admin'],
    name: 'E2E Admin',
  };
}

export async function getFinancePrincipal(): Promise<FinancePrincipal> {
  const ciE2ePrincipal = getCiE2ePrincipal();
  if (ciE2ePrincipal) return ciE2ePrincipal;

  if (
    !process.env.AUTH_SECRET ||
    !process.env.AUTH_KEYCLOAK_ID ||
    !process.env.AUTH_KEYCLOAK_SECRET ||
    !process.env.AUTH_KEYCLOAK_ISSUER
  ) {
    throw new AuthenticationNotConfiguredError();
  }

  const { auth } = await import('@/auth');
  const session = await auth();
  if (!session?.user?.id) throw new AuthenticationRequiredError();
  if (!session.user.sessionIssuedAt) throw new AuthenticationRequiredError();
  const { isIdentitySessionRevoked } = await import('@/features/identity/session-revocation');
  if (await isIdentitySessionRevoked(session.user.id, session.user.sessionIssuedAt)) {
    throw new AuthenticationRequiredError();
  }
  const roles = [...new Set(session.user.roles.filter(isFinanceRole))];
  if (roles.length === 0) throw new ForbiddenError();
  return {
    subject: session.user.id,
    roles,
    ...(session.user.name ? { name: session.user.name } : {}),
  };
}

export async function requireFinanceAdmin(): Promise<FinancePrincipal> {
  const principal = await getFinancePrincipal();
  if (!principal.roles.includes('fintrack-admin')) throw new ForbiddenError();
  return principal;
}
