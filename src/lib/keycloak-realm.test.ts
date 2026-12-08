import realm from '../../docker/keycloak/realm/fintrack-realm.json';
import { keycloakAuthorizationParams } from '../auth-config';
import { describe, expect, it } from 'vitest';

describe('development Keycloak realm', () => {
  it('requests only the OpenID Connect scope supported by the realm', () => {
    expect(keycloakAuthorizationParams).toEqual({ scope: 'openid' });
  });

  it('provides the required user claims through the dedicated identity scope', () => {
    const web = realm.clients.find(({ clientId }) => clientId === 'fintrack-web');
    const identityAdmin = realm.clients.find(
      ({ clientId }) => clientId === 'fintrack-identity-admin',
    );
    const identityClaims = realm.clientScopes.find(
      ({ name }) => name === 'fintrack-identity-claims',
    );

    expect(web?.defaultClientScopes).toContain('fintrack-identity-claims');
    expect(identityAdmin?.defaultClientScopes).toContain('fintrack-identity-claims');
    expect(identityClaims?.protocolMappers.map(({ name }) => name)).toEqual(
      expect.arrayContaining(['fintrack-user-name', 'fintrack-user-email', 'fintrack-username']),
    );
  });

  it('keeps finance roles separate from identity administration', () => {
    expect(realm.roles.realm.map(({ name }) => name)).toEqual([
      'fintrack-admin',
      'fintrack-viewer',
      'fintrack-user-admin',
    ]);
    expect(realm.roles.realm[2].description).toMatch(/no finance application access/i);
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
    expect(audienceScope?.protocolMappers[0]).toMatchObject({
      config: { 'included.client.audience': 'fintrack-api' },
    });
  });

  it('defines a separate confidential identity-admin client and callback', () => {
    const admin = realm.clients.find(({ clientId }) => clientId === 'fintrack-identity-admin');
    expect(admin).toMatchObject({
      publicClient: false,
      standardFlowEnabled: true,
      directAccessGrantsEnabled: false,
      redirectUris: ['http://localhost:3000/api/auth/callback/keycloak-admin'],
      secret: '${FINTRACK_IDENTITY_ADMIN_CLIENT_SECRET}',
    });
  });

  it('uses a service account for directory management and scopes it to the Admin REST API', () => {
    const adminApi = realm.clients.find(({ clientId }) => clientId === 'fintrack-admin-api');
    expect(adminApi).toMatchObject({
      publicClient: false,
      serviceAccountsEnabled: true,
      standardFlowEnabled: false,
      directAccessGrantsEnabled: false,
      defaultClientScopes: ['kc-admin-api'],
    });
  });

  it('seeds non-production users with environment-injected passwords and distinct roles', () => {
    const serviceAccount = realm.users.find(
      ({ username }) => username === 'service-account-fintrack-admin-api',
    );
    expect(serviceAccount).toMatchObject({
      serviceAccountClientId: 'fintrack-admin-api',
      clientRoles: { 'realm-management': ['manage-users', 'view-users', 'query-users'] },
    });
    expect(realm.users.find(({ username }) => username === 'dev-identity-admin')).toMatchObject({
      credentials: [{ value: '${FINTRACK_IDENTITY_ADMIN_PASSWORD}' }],
      realmRoles: ['fintrack-user-admin'],
    });
    expect(realm.users.find(({ username }) => username === 'dev-admin')).toMatchObject({
      credentials: [{ value: '${FINTRACK_ADMIN_PASSWORD}' }],
      realmRoles: ['fintrack-admin'],
    });
    expect(realm.users.find(({ username }) => username === 'dev-viewer')).toMatchObject({
      credentials: [{ value: '${FINTRACK_VIEWER_PASSWORD}' }],
      realmRoles: ['fintrack-viewer'],
    });
  });
});
