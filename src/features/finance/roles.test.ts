import { describe, expect, it } from 'vitest';
import { rolesFromKeycloakProfile } from './roles';

describe('Keycloak finance roles', () => {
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
});
