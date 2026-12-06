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
  };
}

export async function getFinancePrincipal(): Promise<FinancePrincipal> {
  if (process.env.NODE_ENV === 'development') {
    return {
      subject: 'local-development-user',
      roles: ['fintrack-admin'],
    };
  }

  const ciE2ePrincipal = getCiE2ePrincipal();
  if (ciE2ePrincipal) return ciE2ePrincipal;

  throw new AuthenticationNotConfiguredError();
}

export async function requireFinanceAdmin(): Promise<FinancePrincipal> {
  const principal = await getFinancePrincipal();
  if (!principal.roles.includes('fintrack-admin')) throw new ForbiddenError();
  return principal;
}
