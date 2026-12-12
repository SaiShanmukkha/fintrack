import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const authMock = vi.hoisted(() => vi.fn());
const isIdentitySessionRevokedMock = vi.hoisted(() => vi.fn());
vi.mock('@/auth', () => ({ auth: authMock }));
vi.mock('@/features/identity/session-revocation', () => ({
  isIdentitySessionRevoked: isIdentitySessionRevokedMock,
}));

import {
  AuthenticationNotConfiguredError,
  AuthenticationRequiredError,
  ForbiddenError,
  getFinancePrincipal,
  requireFinanceAdmin,
} from './authorization';

const configuration = {
  AUTH_SECRET: 'test-only-auth-secret-with-at-least-32-characters',
  AUTH_KEYCLOAK_ID: 'fintrack-web',
  AUTH_KEYCLOAK_SECRET: 'test-only-client-secret',
  AUTH_KEYCLOAK_ISSUER: 'http://localhost:8080/realms/fintrack',
};

beforeEach(() => {
  vi.stubEnv('NODE_ENV', 'test');
  for (const [key, value] of Object.entries(configuration)) vi.stubEnv(key, value);
  authMock.mockReset();
  isIdentitySessionRevokedMock.mockReset().mockResolvedValue(false);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('finance authorization', () => {
  it('maps the verified Keycloak subject and admin role to a finance principal', async () => {
    authMock.mockResolvedValue({
      user: { id: 'keycloak-admin-subject', roles: ['fintrack-admin'], sessionIssuedAt: 1_000 },
    });

    await expect(getFinancePrincipal()).resolves.toEqual({
      subject: 'keycloak-admin-subject',
      roles: ['fintrack-admin'],
    });
  });

  it('allows authenticated viewers to read their finance data', async () => {
    authMock.mockResolvedValue({
      user: { id: 'keycloak-viewer-subject', roles: ['fintrack-viewer'], sessionIssuedAt: 1_000 },
    });

    await expect(getFinancePrincipal()).resolves.toEqual({
      subject: 'keycloak-viewer-subject',
      roles: ['fintrack-viewer'],
    });
  });

  it('rejects unauthenticated requests', async () => {
    authMock.mockResolvedValue(null);

    await expect(getFinancePrincipal()).rejects.toBeInstanceOf(AuthenticationRequiredError);
  });

  it('rejects sessions with no recognized application role', async () => {
    authMock.mockResolvedValue({
      user: { id: 'unassigned-subject', roles: ['realm-user'], sessionIssuedAt: 1_000 },
    });

    await expect(getFinancePrincipal()).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('prevents viewers from making finance changes', async () => {
    authMock.mockResolvedValue({
      user: { id: 'keycloak-viewer-subject', roles: ['fintrack-viewer'], sessionIssuedAt: 1_000 },
    });

    await expect(requireFinanceAdmin()).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('requires Keycloak configuration outside the CI-only E2E identity', async () => {
    vi.stubEnv('AUTH_KEYCLOAK_SECRET', '');
    authMock.mockResolvedValue(null);

    await expect(getFinancePrincipal()).rejects.toBeInstanceOf(AuthenticationNotConfiguredError);
    expect(authMock).not.toHaveBeenCalled();
  });

  it('uses a run-scoped administrator only for the matching GitHub Actions E2E run', async () => {
    vi.stubEnv('GITHUB_ACTIONS', 'true');
    vi.stubEnv('GITHUB_RUN_ID', '123456');
    vi.stubEnv('GITHUB_RUN_ATTEMPT', '2');
    vi.stubEnv('FINTRACK_E2E_RUN_ID', '123456:2');

    await expect(getFinancePrincipal()).resolves.toEqual({
      subject: 'fintrack-e2e-123456-2',
      roles: ['fintrack-admin'],
      name: 'E2E Admin',
    });
    expect(authMock).not.toHaveBeenCalled();
  });

  it('rejects an application session revoked by user administration', async () => {
    authMock.mockResolvedValue({
      user: { id: 'revoked-subject', roles: ['fintrack-admin'], sessionIssuedAt: 1_000 },
    });
    isIdentitySessionRevokedMock.mockResolvedValue(true);

    await expect(getFinancePrincipal()).rejects.toBeInstanceOf(AuthenticationRequiredError);
    expect(isIdentitySessionRevokedMock).toHaveBeenCalledWith('revoked-subject', 1_000);
  });
});
