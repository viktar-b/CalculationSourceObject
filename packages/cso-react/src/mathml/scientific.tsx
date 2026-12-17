import type { ReactElement } from 'react';

const MINUS_SIGN = '\u2212';
const SCIENTIFIC_PATTERN = /^([\u2212-]?\d+(?:\.\d+)?)[eE]([+\u2212-]?\d+)$/u;

export const toUnicodeMinus = (text: string): string =>
  text.replace(/-/gu, MINUS_SIGN);

export const parseScientific = (
  text: string,
): { readonly mantissa: string; readonly exponent: string } | null => {
  const unwrapped =
    text.startsWith('(') && text.endsWith(')') ? text.slice(1, -1) : text;
  const match = SCIENTIFIC_PATTERN.exec(unwrapped);
  if (!match) {
    return null;
  }
  const [, rawMantissa, rawExponent] = match;
  const strippedMantissa = rawMantissa.includes('.')
    ? rawMantissa.replace(/\.?0+$/u, '')
    : rawMantissa;
  const mantissa =
    strippedMantissa === '-0' || strippedMantissa === `${MINUS_SIGN}0`
      ? '0'
      : toUnicodeMinus(strippedMantissa);
  const exponentNegative =
    rawExponent.startsWith('-') || rawExponent.startsWith(MINUS_SIGN);
  const exponentDigits = rawExponent
    .replace(/^[+\u2212-]/u, '')
    .replace(/^0+(?=\d)/u, '');
  const exponent =
    exponentNegative && exponentDigits !== '0'
      ? `${MINUS_SIGN}${exponentDigits}`
      : exponentDigits;
  return { mantissa, exponent };
};

export const renderScientificMathml = (
  text: string,
  key?: string,
): ReactElement => {
  const parsed = parseScientific(text);
  if (!parsed) {
    return <mn key={key}>{toUnicodeMinus(text)}</mn>;
  }
  return (
    <mrow key={key}>
      <mn>{parsed.mantissa}</mn>
      <mo lspace="0.15em" rspace="0.15em">
        ×
      </mo>
      <msup>
        <mn>10</mn>
        <mn>{parsed.exponent}</mn>
      </msup>
    </mrow>
  );
};
