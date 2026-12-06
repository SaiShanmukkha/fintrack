export function formatMoney(minorUnits: number, currency: string, locale = 'en-US'): string {
  if (!Number.isSafeInteger(minorUnits)) {
    throw new RangeError('minorUnits must be a safe integer');
  }

  const formatter = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
  const fractionDigits =
    new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
    }).resolvedOptions().maximumFractionDigits ?? 2;
  const amount = BigInt(minorUnits);
  const zero = BigInt(0);
  const scale = BigInt(10) ** BigInt(fractionDigits);
  const wholeUnits = amount / scale;
  const remainder = amount % scale;
  const fractionalUnits = amount < zero ? -remainder : remainder;
  const signedWholeUnits = wholeUnits === zero && amount < zero ? BigInt(-1) : wholeUnits;
  let parts = formatter.formatToParts(signedWholeUnits);

  if (fractionDigits === 0) {
    return formatter.format(amount);
  }

  if (wholeUnits === zero && amount < zero) {
    const zeroParts = formatter.formatToParts(zero);
    const zeroInteger = zeroParts.find((part) => part.type === 'integer');
    parts = formatter
      .formatToParts(BigInt(-1))
      .map((part) => (part.type === 'integer' && zeroInteger ? zeroInteger : part));
  }

  const decimal =
    new Intl.NumberFormat(locale, {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
      useGrouping: false,
    })
      .formatToParts(1.1)
      .find((part) => part.type === 'decimal')?.value ?? '.';
  const fraction = new Intl.NumberFormat(locale, {
    minimumIntegerDigits: fractionDigits,
    maximumFractionDigits: 0,
    useGrouping: false,
  }).format(fractionalUnits);
  const lastNumberPart = parts.findLastIndex(
    (part) => part.type === 'integer' || part.type === 'group',
  );
  parts.splice(
    lastNumberPart + 1,
    0,
    { type: 'decimal', value: decimal },
    { type: 'fraction', value: fraction },
  );

  return parts.map((part) => part.value).join('');
}
