/**
 * Structured MathML renderers for special value-tree functions.
 *
 * Most functions can render as binary operators or plain function calls. The
 * helpers in this file cover the functions whose notation needs real MathML
 * structure: fractions, powers, square roots, unary minus, and condition tables.
 */

import type { ReactElement, ReactNode } from 'react';

interface SpecialValueFunctionRenderProps {
  readonly functionId: string;
  readonly argReactNodes: readonly ReactNode[];
}

export type PiecewiseBranchState = 'active' | 'inactive' | 'neutral';

export interface PiecewiseBranch {
  readonly key?: string;
  readonly value: ReactNode;
  readonly condition?: ReactNode;
  readonly conditionHasIf?: boolean;
  readonly state: PiecewiseBranchState;
}

interface PiecewiseFunctionMathmlProps {
  readonly branches: readonly PiecewiseBranch[];
}

interface ConditionalFunctionMathmlProps {
  readonly argCnd: ReactNode;
  readonly argTrue: ReactNode;
  readonly argFalse: ReactNode;
}

const baseStyle = { textAlign: 'left' as const };
const valueCellStyle = {
  ...baseStyle,
  paddingBlock: '0.35em',
  paddingRight: '0.6em',
  verticalAlign: 'top' as const,
};
const conditionCellStyle = {
  ...baseStyle,
  paddingBlock: '0.35em',
  verticalAlign: 'top' as const,
};

const rowClassName = (state: PiecewiseBranchState): string | undefined =>
  state === 'active'
    ? 'cso-cnd-row--active'
    : state === 'inactive'
      ? 'cso-cnd-row--inactive'
      : undefined;

export const PiecewiseFunctionMathml = ({
  branches,
}: PiecewiseFunctionMathmlProps): ReactElement => {
  return (
    <mrow style={baseStyle}>
      <mo stretchy="true" fence="true">
        {'{'}
      </mo>
      <mtable className="cso-cnd-table" columnalign="left" style={baseStyle}>
        {branches.map((branch, index) => (
          <mtr
            key={branch.key ?? `branch-${index}`}
            className={rowClassName(branch.state)}
          >
            <mtd style={valueCellStyle}>{branch.value}</mtd>
            <mtd className="cso-cnd-cond" style={conditionCellStyle}>
              {branch.condition !== undefined ? (
                <mrow>
                  {!branch.conditionHasIf && (
                    <>
                      <mtext>if</mtext>
                      <mspace width="0.4em" />
                    </>
                  )}
                  {branch.condition}
                  {branch.state === 'active' && (
                    <>
                      <mspace width="0.35em" />
                      <mo className="cso-cnd-marker">◂</mo>
                    </>
                  )}
                </mrow>
              ) : branch.state === 'active' ? (
                <mrow>
                  <mtext>otherwise</mtext>
                  <mspace width="0.35em" />
                  <mo className="cso-cnd-marker">◂</mo>
                </mrow>
              ) : (
                <mtext>otherwise</mtext>
              )}
            </mtd>
          </mtr>
        ))}
      </mtable>
    </mrow>
  );
};

const ConditionalFunctionMathml = ({
  argCnd,
  argTrue,
  argFalse,
}: ConditionalFunctionMathmlProps): ReactElement => (
  <PiecewiseFunctionMathml
    branches={[
      { key: 'then', value: argTrue, condition: argCnd, state: 'neutral' },
      { key: 'else', value: argFalse, state: 'neutral' },
    ]}
  />
);

const FractionFunctionMathml = ({
  numerator,
  denominator,
}: {
  readonly numerator: ReactNode;
  readonly denominator: ReactNode;
}): ReactElement => {
  return (
    <mfrac>
      <mrow style={{ fontSize: '1em' }}>{numerator}</mrow>
      <mrow style={{ fontSize: '1em' }}>{denominator}</mrow>
    </mfrac>
  );
};

const PowerFunctionMathml = ({
  base,
  exponent,
}: {
  readonly base: ReactNode;
  readonly exponent: ReactNode;
}): ReactElement => {
  return (
    <msup>
      <mrow>{base}</mrow>
      <mrow>{exponent}</mrow>
    </msup>
  );
};

const SquareRootFunctionMathml = ({
  value,
}: {
  readonly value: ReactNode;
}): ReactElement => {
  return (
    <msqrt>
      <mstyle style={{ padding: '0.2em' }}>{value}</mstyle>
    </msqrt>
  );
};

const AbsoluteValueFunctionMathml = ({
  value,
}: {
  readonly value: ReactNode;
}): ReactElement => {
  return (
    <mrow>
      <mo fence="true" stretchy="true">
        |
      </mo>
      {value}
      <mo fence="true" stretchy="true">
        |
      </mo>
    </mrow>
  );
};

const UnaryMinusFunctionMathml = ({
  value,
}: {
  readonly value: ReactNode;
}): ReactElement => {
  return (
    <mrow>
      <mo>{'\u2212'}</mo>
      {value}
    </mrow>
  );
};

export const renderSpecialValueFunction = ({
  functionId,
  argReactNodes,
}: SpecialValueFunctionRenderProps): ReactElement | undefined => {
  if (functionId === 'fg.not' && argReactNodes.length === 1) {
    return (
      <mrow>
        <mo form="prefix" rspace="0.3em">
          not
        </mo>
        <mrow>
          <mo fence="true">(</mo>
          {argReactNodes[0]}
          <mo fence="true">)</mo>
        </mrow>
      </mrow>
    );
  }

  if (functionId === 'fg.xor' && argReactNodes.length === 2) {
    return (
      <mrow>
        <mrow>
          <mo fence="true">(</mo>
          {argReactNodes[0]}
          <mo fence="true">)</mo>
        </mrow>
        <mo form="infix" lspace="0.3em" rspace="0.3em">
          xor
        </mo>
        <mrow>
          <mo fence="true">(</mo>
          {argReactNodes[1]}
          <mo fence="true">)</mo>
        </mrow>
      </mrow>
    );
  }

  if (functionId === 'fg.abs' && argReactNodes.length === 1) {
    return <AbsoluteValueFunctionMathml value={argReactNodes[0]} />;
  }

  if (functionId === 'fg.sqrt' && argReactNodes.length === 1) {
    return <SquareRootFunctionMathml value={argReactNodes[0]} />;
  }

  if (functionId === 'fg.uminus' && argReactNodes.length === 1) {
    return <UnaryMinusFunctionMathml value={argReactNodes[0]} />;
  }

  if (functionId === 'fg.cnd' && argReactNodes.length === 3) {
    return (
      <ConditionalFunctionMathml
        argCnd={argReactNodes[0]}
        argTrue={argReactNodes[1]}
        argFalse={argReactNodes[2]}
      />
    );
  }

  if (functionId === 'fg.divide' && argReactNodes.length === 2) {
    return (
      <FractionFunctionMathml
        numerator={argReactNodes[0]}
        denominator={argReactNodes[1]}
      />
    );
  }

  if (functionId === 'fg.pow' && argReactNodes.length === 2) {
    return (
      <PowerFunctionMathml
        base={argReactNodes[0]}
        exponent={argReactNodes[1]}
      />
    );
  }

  return undefined;
};
