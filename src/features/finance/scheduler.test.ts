import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  deterministicAutoPostKey,
  isJobDue,
  isSchedulerEnabled,
  parseRetentionDays,
} from './scheduler';

describe('in-app scheduler helpers', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('produces deterministic RFC 4122 UUIDv4 idempotency keys for auto-posted recurring items', () => {
    const first = deterministicAutoPostKey('507f1f77bcf86cd799439011', '2026-12-01T00:00:00.000Z');
    const second = deterministicAutoPostKey('507f1f77bcf86cd799439011', '2026-12-01T00:00:00.000Z');
    const differentDate = deterministicAutoPostKey(
      '507f1f77bcf86cd799439011',
      '2027-01-01T00:00:00.000Z',
    );

    expect(first).toBe(second);
    expect(first).not.toBe(differentDate);
    expect(first).toMatch(/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i);
  });

  it('parses recycle bin retention days with safe defaults and bounds', () => {
    expect(parseRetentionDays(undefined)).toBe(90);
    expect(parseRetentionDays('')).toBe(90);
    expect(parseRetentionDays('0')).toBe(0);
    expect(parseRetentionDays('30')).toBe(30);
    expect(parseRetentionDays('-5')).toBe(90);
    expect(parseRetentionDays('99999')).toBe(3650);
  });

  it('determines when a job is due based on lastRunAt and interval', () => {
    const now = new Date('2026-12-31T12:00:00.000Z');
    expect(isJobDue(null, 900_000, now)).toBe(true);
    expect(isJobDue(new Date('2026-12-31T11:50:00.000Z'), 900_000, now)).toBe(false);
    expect(isJobDue(new Date('2026-12-31T11:45:00.000Z'), 900_000, now)).toBe(true);
  });

  it('respects environment flags for enabling or disabling the scheduler', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('MONGODB_URI', 'mongodb://127.0.0.1:27017/fintrack');
    vi.stubEnv('FINTRACK_SCHEDULER_ENABLED', '');
    expect(isSchedulerEnabled()).toBe(true);

    vi.stubEnv('FINTRACK_SCHEDULER_ENABLED', 'false');
    expect(isSchedulerEnabled()).toBe(false);

    vi.stubEnv('FINTRACK_SCHEDULER_ENABLED', 'true');
    vi.stubEnv('MONGODB_URI', '');
    expect(isSchedulerEnabled()).toBe(false);
  });
});
