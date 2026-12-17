import { AsciiMathView } from '../ascii-math/AsciiMathView.tsx';
import type { MathMathMLAttributes } from './attributes.ts';
import { mergeMathBlockProps } from './props.ts';
import { SymbolValueMathmlView } from './symbol-value/SymbolValueMathmlView.tsx';
import type { SheetDocument, SheetSymbol } from '@cs-object/core';
import type { ReactElement } from 'react';

interface IProps {
  readonly sheet: SheetDocument;
  readonly symbol: SheetSymbol;
  readonly showGlyph?: boolean;
  readonly mathProps?: MathMathMLAttributes;
}

/** A symbolic formula that flows inside a line of text. */
export const InlineFormulaMath = ({
  sheet,
  symbol,
  showGlyph = true,
  mathProps,
}: IProps): ReactElement => (
  <math {...mergeMathBlockProps(mathProps)} display="inline">
    <mrow>
      {showGlyph ? (
        <>
          <AsciiMathView expression={symbol.glyph} />
          <mo>=</mo>
        </>
      ) : null}
      <SymbolValueMathmlView
        sheet={sheet}
        valueTree={symbol.valueTree}
        noRootContainer={true}
        viewOptions={{ literalsAsDrafts: true }}
      />
    </mrow>
  </math>
);
