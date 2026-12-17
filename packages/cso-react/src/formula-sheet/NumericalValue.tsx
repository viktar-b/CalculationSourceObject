import {
  formatNumerical,
  groupThousands,
  type NumericKind,
} from '@cs-object/core';
import type { ReactElement, ReactNode } from 'react';
import {
  parseScientific,
  renderScientificMathml,
  toUnicodeMinus,
} from '../mathml/scientific.tsx';

export const formatNumericalDisplay = (
  value: number,
  numericKind?: NumericKind,
): string => {
  if (value === 0) {
    return '0';
  }
  if (numericKind === 'int') {
    return groupThousands(String(value));
  }
  return formatNumerical(value);
};

export const renderNumericalMathmlContent = (
  value: number,
  numericKind?: NumericKind,
): ReactElement =>
  renderScientificMathml(formatNumericalDisplay(value, numericKind));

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
      {renderScientificMathml(formatted)}
    </math>
  ) : (
    toUnicodeMinus(formatted)
  );
};
