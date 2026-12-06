import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthenticationNotConfiguredError, getFinancePrincipal } from './authorization';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('finance authorization', () => {
  it('uses the local administrator in development', async () => {
    vi.stubEnv('NODE_ENV', 'development');

    await expect(getFinancePrincipal()).resolves.toEqual({
      subject: 'local-development-user',
      roles: ['fintrack-admin'],
    });
  });

  it('uses a run-scoped administrator only for the matching GitHub Actions E2E run', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('GITHUB_ACTIONS', 'true');
    vi.stubEnv('GITHUB_RUN_ID', '123456');
    vi.stubEnv('GITHUB_RUN_ATTEMPT', '2');
    vi.stubEnv('FINTRACK_E2E_RUN_ID', '123456:2');

    await expect(getFinancePrincipal()).resolves.toEqual({
      subject: 'fintrack-e2e-123456-2',
      roles: ['fintrack-admin'],
    });
  });

  it('fails closed in production when the test run identity does not match', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('GITHUB_ACTIONS', 'true');
    vi.stubEnv('GITHUB_RUN_ID', '123456');
    vi.stubEnv('GITHUB_RUN_ATTEMPT', '2');
    vi.stubEnv('FINTRACK_E2E_RUN_ID', 'other-run');

    await expect(getFinancePrincipal()).rejects.toBeInstanceOf(AuthenticationNotConfiguredError);
  });
});
