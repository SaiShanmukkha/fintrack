export const financeRoles = ['fintrack-admin', 'fintrack-viewer'] as const;
export const identityAdminRole = 'fintrack-user-admin';

export type FinanceRole = (typeof financeRoles)[number];

export function keycloakSubjectFromAccount(account: unknown): string | undefined {
  if (!account || typeof account !== 'object') return undefined;
  const candidate = account as { provider?: unknown; providerAccountId?: unknown };
  if (
    (candidate.provider !== 'keycloak' && candidate.provider !== 'keycloak-admin') ||
    typeof candidate.providerAccountId !== 'string' ||
    candidate.providerAccountId.length === 0
  ) {
    return undefined;
  }
  return candidate.providerAccountId;
}
export function isFinanceRole(value: unknown): value is FinanceRole {
  return typeof value === 'string' && financeRoles.includes(value as FinanceRole);
}

export function rolesFromKeycloakProfile(profile: unknown): FinanceRole[] {
  if (!profile || typeof profile !== 'object') return [];
  const realmAccess = (profile as { realm_access?: { roles?: unknown } }).realm_access;
  if (!realmAccess || !Array.isArray(realmAccess.roles)) return [];
  return [...new Set(realmAccess.roles.filter(isFinanceRole))];
}

export function hasIdentityAdminRole(profile: unknown): boolean {
  if (!profile || typeof profile !== 'object') return false;
  const realmAccess = (profile as { realm_access?: { roles?: unknown } }).realm_access;
  return Boolean(
    realmAccess &&
    Array.isArray(realmAccess.roles) &&
    realmAccess.roles.includes(identityAdminRole),
  );
}

export function canSignInToFinance(profile: unknown): boolean {
  return rolesFromKeycloakProfile(profile).length > 0 && !hasIdentityAdminRole(profile);
}
