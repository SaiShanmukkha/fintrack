import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const authMock = vi.hoisted(() => vi.fn());
const isIdentitySessionRevokedMock = vi.hoisted(() => vi.fn());
vi.mock('@/auth', () => ({ auth: authMock }));
vi.mock('./session-revocation', () => ({
  isIdentitySessionRevoked: isIdentitySessionRevokedMock,
}));

import { AuthenticationRequiredError, ForbiddenError } from '@/features/finance/authorization';
import { IdentityAdminAuthNotConfiguredError, requireIdentityAdministrator } from './authorization';

describe('identity administrator authorization', () => {
  beforeEach(() => {
    vi.stubEnv('AUTH_SECRET', 'test-only-auth-secret-with-at-least-32-characters');
    vi.stubEnv('AUTH_KEYCLOAK_ISSUER', 'http://localhost:8080/realms/fintrack');
    vi.stubEnv('AUTH_KEYCLOAK_ADMIN_ID', 'fintrack-identity-admin');
    vi.stubEnv('AUTH_KEYCLOAK_ADMIN_SECRET', 'test-only-admin-client-secret');
    authMock.mockReset();
    isIdentitySessionRevokedMock.mockReset().mockResolvedValue(false);
  });

  afterEach(() => vi.unstubAllEnvs());

  it('accepts a session from the identity-admin client', async () => {
    authMock.mockResolvedValue({
      user: { id: 'identity-subject', identityAdmin: true, roles: [], sessionIssuedAt: 1_000 },
    });
    await expect(requireIdentityAdministrator()).resolves.toEqual({ subject: 'identity-subject' });
  });

  it('rejects finance administrators from the identity console', async () => {
    authMock.mockResolvedValue({
      user: { id: 'finance-subject', identityAdmin: false, roles: ['fintrack-admin'] },
    });
    await expect(requireIdentityAdministrator()).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('rejects anonymous sessions', async () => {
    authMock.mockResolvedValue(null);
    await expect(requireIdentityAdministrator()).rejects.toBeInstanceOf(
      AuthenticationRequiredError,
    );
  });

  it('fails closed when the separate identity client is not configured', async () => {
    vi.stubEnv('AUTH_KEYCLOAK_ADMIN_SECRET', '');
    await expect(requireIdentityAdministrator()).rejects.toBeInstanceOf(
      IdentityAdminAuthNotConfiguredError,
    );
    expect(authMock).not.toHaveBeenCalled();
  });

  it('rejects an identity administrator session after its subject is revoked', async () => {
    authMock.mockResolvedValue({
      user: { id: 'identity-subject', identityAdmin: true, roles: [], sessionIssuedAt: 1_000 },
    });
    isIdentitySessionRevokedMock.mockResolvedValue(true);
    await expect(requireIdentityAdministrator()).rejects.toBeInstanceOf(
      AuthenticationRequiredError,
    );
  });
});
