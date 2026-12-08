import { describe, expect, it } from 'vitest';
import {
  hasIdentityAdminRole,
  canSignInToFinance,
  keycloakSubjectFromAccount,
  rolesFromKeycloakProfile,
} from './roles';

describe('Keycloak finance roles', () => {
  it('uses Keycloak account subject as the stable application identity', () => {
    expect(
      keycloakSubjectFromAccount({ provider: 'keycloak', providerAccountId: 'stable-subject' }),
    ).toBe('stable-subject');
    expect(
      keycloakSubjectFromAccount({
        provider: 'keycloak-admin',
        providerAccountId: 'admin-subject',
      }),
    ).toBe('admin-subject');
    expect(
      keycloakSubjectFromAccount({ provider: 'keycloak', providerAccountId: '' }),
    ).toBeUndefined();
    expect(
      keycloakSubjectFromAccount({ provider: 'other', providerAccountId: 'other-subject' }),
    ).toBeUndefined();
  });
  it('maps only supported realm roles and removes duplicates', () => {
    expect(
      rolesFromKeycloakProfile({
        realm_access: {
          roles: ['offline_access', 'fintrack-viewer', 'fintrack-admin', 'fintrack-viewer'],
        },
      }),
    ).toEqual(['fintrack-viewer', 'fintrack-admin']);
  });

  it('returns no roles when the Keycloak profile has no realm role claim', () => {
    expect(rolesFromKeycloakProfile({ sub: 'subject-1' })).toEqual([]);
    expect(rolesFromKeycloakProfile(null)).toEqual([]);
  });

  it('keeps identity admin authorization independent from finance roles', () => {
    expect(hasIdentityAdminRole({ realm_access: { roles: ['fintrack-user-admin'] } })).toBe(true);
    expect(rolesFromKeycloakProfile({ realm_access: { roles: ['fintrack-user-admin'] } })).toEqual(
      [],
    );
    expect(hasIdentityAdminRole({ realm_access: { roles: ['fintrack-admin'] } })).toBe(false);
    expect(
      canSignInToFinance({ realm_access: { roles: ['fintrack-admin', 'fintrack-user-admin'] } }),
    ).toBe(false);
    expect(canSignInToFinance({ realm_access: { roles: ['fintrack-viewer'] } })).toBe(true);
  });
});
