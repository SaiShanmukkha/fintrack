import realm from '../../docker/keycloak/realm/fintrack-realm.json';
import { describe, expect, it } from 'vitest';

describe('development Keycloak realm', () => {
  it('retains the built-in OpenID Connect client scopes and mappers', () => {
    const web = realm.clients.find(({ clientId }) => clientId === 'fintrack-web');

    expect(realm.attributes.CreateDefaultClientScopes).toBe('true');
    expect(web?.defaultClientScopes).toEqual(
      expect.arrayContaining(['profile', 'email', 'roles', 'web-origins']),
    );
  });

  it('defines only the FinTrack admin and viewer application roles', () => {
    expect(realm.roles.realm.map(({ name }) => name)).toEqual([
      'fintrack-admin',
      'fintrack-viewer',
    ]);
  });

  it('uses a confidential server-side PKCE client and an API audience', () => {
    const web = realm.clients.find(({ clientId }) => clientId === 'fintrack-web');
    const api = realm.clients.find(({ clientId }) => clientId === 'fintrack-api');
    const audienceScope = realm.clientScopes.find(({ name }) => name === 'fintrack-api-audience');

    expect(web).toMatchObject({
      publicClient: false,
      clientAuthenticatorType: 'client-secret',
      secret: '${FINTRACK_WEB_CLIENT_SECRET}',
      standardFlowEnabled: true,
      directAccessGrantsEnabled: false,
      redirectUris: ['http://localhost:3000/api/auth/callback/keycloak'],
      attributes: { 'pkce.code.challenge.method': 'S256' },
    });
    expect(api).toMatchObject({ bearerOnly: true, standardFlowEnabled: false });
    expect(web?.defaultClientScopes).toContain('fintrack-api-audience');
    expect(audienceScope?.protocolMappers[0].config['included.client.audience']).toBe(
      'fintrack-api',
    );
  });

  it('seeds non-production users with environment-injected passwords and distinct roles', () => {
    expect(realm.users).toMatchObject([
      {
        username: 'dev-admin',
        credentials: [{ value: '${FINTRACK_ADMIN_PASSWORD}' }],
        realmRoles: ['fintrack-admin'],
      },
      {
        username: 'dev-viewer',
        credentials: [{ value: '${FINTRACK_VIEWER_PASSWORD}' }],
        realmRoles: ['fintrack-viewer'],
      },
    ]);
  });
});
