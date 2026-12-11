export function calculateMonthlyInterestMinorUnits(
  principalMinorUnits: number,
  annualRateBasisPoints: number,
): number {
  if (
    !Number.isSafeInteger(principalMinorUnits) ||
    principalMinorUnits < 0 ||
    !Number.isSafeInteger(annualRateBasisPoints) ||
    annualRateBasisPoints < 0
  ) {
    throw new RangeError('Loan principal and annual rate must be non-negative safe integers.');
  }

  const numerator = BigInt(principalMinorUnits) * BigInt(annualRateBasisPoints);
  const denominator = BigInt(120_000);
  const roundedInterest = (numerator + denominator / BigInt(2)) / denominator;
  const interestMinorUnits = Number(roundedInterest);
  if (!Number.isSafeInteger(interestMinorUnits)) {
    throw new RangeError('Calculated loan interest exceeds the supported precision.');
  }
  return interestMinorUnits;
}

export function calculateEstimatedMonthlyPaymentMinorUnits(
  principalMinorUnits: number,
  annualRateBasisPoints: number,
  termMonths: number,
): number {
  if (
    !Number.isSafeInteger(principalMinorUnits) ||
    principalMinorUnits <= 0 ||
    !Number.isSafeInteger(annualRateBasisPoints) ||
    annualRateBasisPoints < 0 ||
    !Number.isSafeInteger(termMonths) ||
    termMonths < 1
  ) {
    throw new RangeError('Loan principal, rate, and term must be valid positive values.');
  }
  if (annualRateBasisPoints === 0) {
    return Math.max(1, Math.round(principalMinorUnits / termMonths));
  }

  const monthlyRate = annualRateBasisPoints / 120_000;
  const payment = Math.round(
    (principalMinorUnits * monthlyRate) / (1 - (1 + monthlyRate) ** -termMonths),
  );
  if (!Number.isSafeInteger(payment) || payment <= 0) {
    throw new RangeError('Estimated monthly payment exceeds the supported precision.');
  }
  return payment;
}

export function allocateLoanPayment(
  amountMinorUnits: number,
  interestMinorUnits: number,
  outstandingPrincipalMinorUnits: number,
): { principalMinorUnits: number; interestMinorUnits: number } {
  if (
    !Number.isSafeInteger(amountMinorUnits) ||
    amountMinorUnits <= 0 ||
    !Number.isSafeInteger(interestMinorUnits) ||
    interestMinorUnits < 0 ||
    interestMinorUnits > amountMinorUnits ||
    !Number.isSafeInteger(outstandingPrincipalMinorUnits) ||
    outstandingPrincipalMinorUnits < 0
  ) {
    throw new RangeError('Loan payment amounts must be valid non-negative safe integers.');
  }

  const principalMinorUnits = amountMinorUnits - interestMinorUnits;
  if (principalMinorUnits > outstandingPrincipalMinorUnits) {
    throw new RangeError('Loan payment exceeds the remaining principal.');
  }
  return { principalMinorUnits, interestMinorUnits };
}
