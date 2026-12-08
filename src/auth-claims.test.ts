import { describe, expect, it } from 'vitest';
import { authSessionMaxAgeSeconds, isAuthSessionExpired } from './auth-claims';

describe('authentication session age', () => {
  it('allows sessions younger than the absolute maximum age', () => {
    expect(isAuthSessionExpired(1_000, 1_000 + authSessionMaxAgeSeconds - 1)).toBe(false);
  });

  it('expires sessions at the absolute maximum age even when their cookie is renewed', () => {
    expect(isAuthSessionExpired(1_000, 1_000 + authSessionMaxAgeSeconds)).toBe(true);
  });

  it('fails closed for missing or invalid authentication timestamps', () => {
    expect(isAuthSessionExpired(undefined, 1_000)).toBe(true);
    expect(isAuthSessionExpired(Number.NaN, 1_000)).toBe(true);
  });
});
