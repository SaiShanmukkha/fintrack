import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  class TestForbiddenError extends Error {}
  class TestAuthenticationNotConfiguredError extends Error {}

  return {
    getFinancePrincipal: vi.fn(),
    requireFinanceAdmin: vi.fn(),
    listRecurringSchedules: vi.fn(),
    createRecurringSchedule: vi.fn(),
    ForbiddenError: TestForbiddenError,
    AuthenticationNotConfiguredError: TestAuthenticationNotConfiguredError,
  };
});

vi.mock('@/features/finance/authorization', () => ({
  getFinancePrincipal: mocks.getFinancePrincipal,
  requireFinanceAdmin: mocks.requireFinanceAdmin,
  ForbiddenError: mocks.ForbiddenError,
  AuthenticationNotConfiguredError: mocks.AuthenticationNotConfiguredError,
}));

vi.mock('@/features/finance/repository', () => ({
  listRecurringSchedules: mocks.listRecurringSchedules,
  createRecurringSchedule: mocks.createRecurringSchedule,
}));

import { GET } from './route';

describe('GET /api/recurring', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getFinancePrincipal.mockResolvedValue({
      subject: 'viewer-123',
      roles: ['fintrack-viewer'],
    });
    mocks.requireFinanceAdmin.mockRejectedValue(new mocks.ForbiddenError());
    mocks.listRecurringSchedules.mockResolvedValue([{ id: 'schedule-1' }]);
  });

  it('allows viewers to read owner-scoped schedules', async () => {
    const response = await GET();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ schedules: [{ id: 'schedule-1' }] });
    expect(mocks.getFinancePrincipal).toHaveBeenCalledOnce();
    expect(mocks.listRecurringSchedules).toHaveBeenCalledWith('viewer-123');
    expect(mocks.requireFinanceAdmin).not.toHaveBeenCalled();
  });
});
