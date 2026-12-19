import type { SheetDocument, SheetSymbol } from '@cs-object/core';
import type { ReactElement } from 'react';
import { AsciiMathView } from '../ascii-math/AsciiMathView.tsx';
import type { MathMathMLAttributes } from './attributes.ts';
import { mergeMathBlockProps } from './props.ts';
import {
  ValueTreeMathmlRenderer,
  resolveSheetBranchMap,
} from './symbol-value/ValueTreeMathmlRenderer.tsx';

interface IProps {
  readonly sheet: SheetDocument;
  readonly symbol: SheetSymbol;
  // TODO: review type
  readonly mathProps?: MathMathMLAttributes;
  readonly showGlyph?: boolean;
  readonly showSymbolic?: boolean;
  readonly showNumeric?: boolean;
}

const equalsOperator = (
  <>
    <mo form="infix" lspace="0.2em" rspace="0">
      =
    </mo>
    <mspace width="0.25em" />
  </>
);

export const SymbolValueMathBlock = ({
  sheet,
  symbol,
  mathProps,
  showGlyph,
  showSymbolic,
  showNumeric,
}: IProps): ReactElement => {
  const baseMathProps: MathMathMLAttributes = {
    ...mergeMathBlockProps(mathProps),
    // Use MathML display attribute (not CSS) for cross-browser compatibility
    display: 'inline',
  };
  const branchMap = showNumeric
    ? resolveSheetBranchMap(sheet, symbol.valueTree)
    : undefined;
  const hasRhs = Boolean(showSymbolic || showNumeric);

  // Safari and Firefox don't support CSS flexbox on MathML elements (mrow),
  // and WebKit overestimates the intrinsic width of stretchy fences inside
  // flex/inline-block containers. Flow inline parts with <wbr /> inside a
  // two-column equation grid so wrapped substitutions align under the leading
  // equals sign without inflating stretchy operators.
  return (
    <div className="cso-eq-grid">
      {showGlyph && (
        <div className="cso-eq-lhs">
          <math {...baseMathProps}>
            <mrow>
              <AsciiMathView expression={symbol.glyph} />
            </mrow>
          </math>
        </div>
      )}

      {hasRhs && (
        <div className="cso-eq-rhs">
          {showSymbolic && (
            <span className="cso-eq-part">
              <math {...baseMathProps}>
                <mrow>
                  {showGlyph && equalsOperator}
                  <ValueTreeMathmlRenderer
                    sheet={sheet}
                    valueTree={symbol.valueTree}
                    noRootContainer={true}
                    viewOptions={{ literalsAsDrafts: true }}
                    branchMap={branchMap}
                  />
                </mrow>
              </math>
            </span>
          )}

          {showSymbolic && showNumeric && <wbr />}

          {showNumeric && (
            <span className="cso-eq-part">
              <math {...baseMathProps}>
                <mrow>
                  {(showGlyph || showSymbolic) && equalsOperator}
                  <ValueTreeMathmlRenderer
                    sheet={sheet}
                    valueTree={symbol.valueTree}
                    noRootContainer={true}
                    viewOptions={{ numerical: true, literalsAsDrafts: true }}
                    branchMap={branchMap}
                  />
                </mrow>
              </math>
            </span>
          )}
        </div>
      )}
    </div>
  );
};
