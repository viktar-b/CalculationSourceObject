import { AsciiMathView } from '../ascii-math/AsciiMathView.tsx';
import type { MathMathMLAttributes } from './attributes.ts';
import { mergeMathBlockProps } from './props.ts';
import type { ReactElement } from 'react';

interface IProps {
  readonly unit: string;
  readonly mathProps?: MathMathMLAttributes;
  readonly optional?: boolean;
}

export const UnitMathBlock = ({
  unit,
  mathProps,
  optional,
}: IProps): ReactElement | null => {
  if (optional && unit.length === 0) {
    return null;
  }
  return (
    <math {...mergeMathBlockProps(mathProps, 'cso-math--unit')}>
      <AsciiMathView
        expression={unit}
        identifierMathVariant="normal"
        optional={optional}
        fractionStyle="inline"
      />
    </math>
  );
};
