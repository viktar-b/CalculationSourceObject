import { parseNotation } from '@cs-object/core';
import type { MathMathMLAttributes } from '../mathml/attributes.ts';
import type { ReactElement } from 'react';
import { NotationMathmlView } from './NotationMathmlView.tsx';

interface AsciiMathViewProps extends MathMathMLAttributes {
  readonly expression: string;
  readonly identifierMathVariant?: 'normal';
  readonly optional?: boolean;
  readonly fractionStyle?: 'stacked' | 'inline';
}

export const AsciiMathView = ({
  expression,
  identifierMathVariant,
  optional,
  fractionStyle = 'stacked',
  ...mathProps
}: AsciiMathViewProps): ReactElement | null => {
  if (optional && expression.length === 0) {
    return null;
  }

  const parsed = parseNotation(expression);

  if (!parsed.ok) {
    return (
      <mi mathcolor="red" {...mathProps}>
        ?
      </mi>
    );
  }

  return (
    <NotationMathmlView
      expression={parsed.value}
      identifierMathVariant={identifierMathVariant}
      fractionStyle={fractionStyle}
      {...mathProps}
    />
  );
};
