export const financeRoles = ['fintrack-admin', 'fintrack-viewer'] as const;

export type FinanceRole = (typeof financeRoles)[number];

export function isFinanceRole(value: unknown): value is FinanceRole {
  return typeof value === 'string' && financeRoles.includes(value as FinanceRole);
}

export function rolesFromKeycloakProfile(profile: unknown): FinanceRole[] {
  if (!profile || typeof profile !== 'object') return [];
  const realmAccess = (profile as { realm_access?: { roles?: unknown } }).realm_access;
  if (!realmAccess || !Array.isArray(realmAccess.roles)) return [];
  return [...new Set(realmAccess.roles.filter(isFinanceRole))];
}
