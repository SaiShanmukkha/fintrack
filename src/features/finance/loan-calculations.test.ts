import { describe, expect, it } from 'vitest';
import {
  allocateLoanPayment,
  calculateEstimatedMonthlyPaymentMinorUnits,
  calculateMonthlyInterestMinorUnits,
} from './loan-calculations';

describe('loan calculations', () => {
  it('calculates monthly APR interest with exact minor-unit rounding', () => {
    expect(calculateMonthlyInterestMinorUnits(1_000_000, 600)).toBe(5_000);
    expect(calculateMonthlyInterestMinorUnits(600, 100)).toBe(1);
    expect(calculateMonthlyInterestMinorUnits(600, 99)).toBe(0);
  });

  it('estimates a fixed monthly payment for zero and non-zero APR loans', () => {
    expect(calculateEstimatedMonthlyPaymentMinorUnits(100_000, 0, 10)).toBe(10_000);
    expect(calculateEstimatedMonthlyPaymentMinorUnits(1, 0, 600)).toBe(1);
    expect(calculateEstimatedMonthlyPaymentMinorUnits(10_000_000, 600, 360)).toBe(59_955);
  });

  it('splits a payment into interest and principal and rejects overpayment', () => {
    expect(allocateLoanPayment(30_000, 5_000, 1_000_000)).toEqual({
      principalMinorUnits: 25_000,
      interestMinorUnits: 5_000,
    });
    expect(allocateLoanPayment(5_000, 5_000, 1_000_000)).toEqual({
      principalMinorUnits: 0,
      interestMinorUnits: 5_000,
    });
    expect(() => allocateLoanPayment(30_000, 0, 20_000)).toThrow(
      'Loan payment exceeds the remaining principal.',
    );
  });
});
