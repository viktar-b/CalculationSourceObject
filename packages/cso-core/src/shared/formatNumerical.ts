const THIN_SPACE = '\u2009';

export const groupThousands = (integerDigits: string): string => {
  const negative = integerDigits.startsWith('-');
  const digits = negative ? integerDigits.slice(1) : integerDigits;
  if (digits.length < 5) {
    return integerDigits;
  }
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/gu, THIN_SPACE);
  return negative ? `-${grouped}` : grouped;
};

const stripTrailingFractionZeros = (text: string): string =>
  text.includes('.') ? text.replace(/\.?0+$/u, '') : text;

const formatFixedGrouped = (value: number, decimals: number): string => {
  const trimmed = stripTrailingFractionZeros(value.toFixed(decimals));
  if (trimmed === '-0') {
    return '0';
  }
  const dotIndex = trimmed.indexOf('.');
  if (dotIndex === -1) {
    return groupThousands(trimmed);
  }
  return `${groupThousands(trimmed.slice(0, dotIndex))}${trimmed.slice(dotIndex)}`;
};

export const formatNumerical = (value: number): string => {
  if (Number.isNaN(value)) {
    return 'NaN';
  }
  if (!Number.isFinite(value)) {
    return value < 0 ? '-Infinity' : 'Infinity';
  }
  if (value === 0) {
    return '0';
  }

  const abs = Math.abs(value);
  if (abs >= 1_000_000 || abs < 0.0001) {
    const exponential = value.toExponential(3);
    const eIndex = exponential.indexOf('e');
    const mantissa = stripTrailingFractionZeros(exponential.slice(0, eIndex));
    const normalized = mantissa === '-0' ? '0' : mantissa;
    return `(${normalized}${exponential.slice(eIndex)})`;
  }
  if (abs >= 100_000) {
    return groupThousands(Math.round(value).toString());
  }
  if (abs >= 10_000) {
    return formatFixedGrouped(value, 1);
  }
  if (abs >= 1) {
    return formatFixedGrouped(value, 2);
  }
  return formatFixedGrouped(value, 5);
};
