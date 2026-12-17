import { formatNumerical, type NumericKind } from '@cs-object/core';
import type { ReactElement, ReactNode } from 'react';

export const formatNumericalDisplay = (
  value: number,
  numericKind?: NumericKind,
): string =>
  Object.is(value, -0)
    ? '-0'
    : numericKind === 'int'
      ? String(value)
      : formatNumerical(value);

const parseScientific = (
  formatted: string,
): { readonly mantissa: string; readonly exponent: string } | undefined => {
  const text =
    formatted.startsWith('(') && formatted.endsWith(')')
      ? formatted.slice(1, -1)
      : formatted;
  const match = /^(-?[\d.]+)e([+-]?\d+)$/u.exec(text);
  return match
    ? { mantissa: match[1], exponent: String(Number(match[2])) }
    : undefined;
};

export const renderNumericalMathmlContent = (
  value: number,
  numericKind?: NumericKind,
): ReactElement => {
  const formatted = formatNumericalDisplay(value, numericKind);
  const scientific = parseScientific(formatted);
  return scientific ? (
    <mrow>
      <mn>{scientific.mantissa}</mn>
      <mo lspace="0.15em" rspace="0.15em">
        ×
      </mo>
      <msup>
        <mn>10</mn>
        <mn>{scientific.exponent}</mn>
      </msup>
    </mrow>
  ) : (
    <mn>{formatted}</mn>
  );
};

/** Display formatting only; the captured number and its kind remain unchanged. */
export const NumericalValue = ({
  value,
  numericKind,
}: {
  value: number;
  numericKind?: NumericKind;
}): ReactNode => {
  const formatted = formatNumericalDisplay(value, numericKind);
  return parseScientific(formatted) ? (
    <math style={{ fontSize: 'inherit', fontFamily: 'inherit' }}>
      {renderNumericalMathmlContent(value, numericKind)}
    </math>
  ) : (
    formatted
  );
};
