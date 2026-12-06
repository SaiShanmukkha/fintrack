import 'server-only';

export type FinanceRole = 'fintrack-admin' | 'fintrack-viewer';
export type FinancePrincipal = { subject: string; roles: FinanceRole[] };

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

export async function getFinancePrincipal(): Promise<FinancePrincipal> {
  if (process.env.NODE_ENV !== 'development') throw new AuthenticationNotConfiguredError();

  return {
    subject: 'local-development-user',
    roles: ['fintrack-admin'],
  };
}

export async function requireFinanceAdmin(): Promise<FinancePrincipal> {
  const principal = await getFinancePrincipal();
  if (!principal.roles.includes('fintrack-admin')) throw new ForbiddenError();
  return principal;
}
