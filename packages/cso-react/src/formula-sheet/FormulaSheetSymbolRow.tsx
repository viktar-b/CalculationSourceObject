import {
  getValueNodeByKey,
  isSheetLiteralEmpty,
  sheetLiteralToDisplayString,
} from '@cs-object/core';
import type { NumericKind, SheetDocument, SheetSymbol } from '@cs-object/core';
import type { ReactElement, ReactNode } from 'react';
import { GlyphMathBlock } from '../mathml/GlyphMathBlock.tsx';
import { UnitMathBlock } from '../mathml/UnitMathBlock.tsx';
import { FormulaSheetCommentCell } from './cells/FormulaSheetCommentCell.tsx';
import { FormulaSheetDescriptionCell } from './cells/FormulaSheetDescriptionCell.tsx';
import { FormulaSheetSpacerCell } from './cells/FormulaSheetSpacerCell.tsx';
import { FormulaSheetSymbolCell } from './cells/FormulaSheetSymbolCell.tsx';
import { FormulaSheetUnitCell } from './cells/FormulaSheetUnitCell.tsx';
import { FormulaSheetValueCell } from './cells/FormulaSheetValueCell.tsx';
import { FormulaSheetItemIndex } from './FormulaSheetItemIndex.tsx';
import type { FormulaSheetRowProps } from './FormulaSheetRowProps.ts';
import { FormulaSheetValueTree } from './FormulaSheetValueTree.tsx';
import { NumericalValue } from './NumericalValue.tsx';
import { type SymbolDomain, SymbolDomainView } from './SymbolDomainView.tsx';
import { FORMULA_SHEET_ROW_BORDER_CLASS } from './tokens.ts';

export type FormulaSheetSymbolRowProps = FormulaSheetRowProps<SheetSymbol> & {
  readonly symbolicOnly?: boolean;
  readonly showFormula?: boolean;
  readonly numericKind?: NumericKind;
  readonly compactBinding?: boolean;
  readonly bindingOrigin?: ReactNode;
  readonly domain?: SymbolDomain;
  readonly role?: 'input' | 'output';
};

export const isTrivialAlias = (
  sheet: SheetDocument,
  symbol: SheetSymbol,
): boolean => {
  const root = getValueNodeByKey(symbol.valueTree, symbol.valueTree.rootKey);
  if (root.kind !== 'symbol') return false;
  return sheet.symbols.some(
    (candidate) =>
      candidate.id === root.symbolId && candidate.id !== symbol.id,
  );
};

export const bindingOrigin = ({
  sheet,
  symbol,
  label,
  computedReference = false,
}: {
  sheet: FormulaSheetRowProps<SheetSymbol>['sheet'];
  symbol: SheetSymbol;
  label?: string;
  computedReference?: boolean;
}): ReactNode => {
  const root = getValueNodeByKey(symbol.valueTree, symbol.valueTree.rootKey);
  const source =
    root.kind === 'symbol'
      ? sheet.symbols.find((item) => item.id === root.symbolId)
      : computedReference && root.kind === 'function'
        ? symbol
        : undefined;
  if (root.kind === 'symbol' && !source)
    throw new Error(`Missing binding origin '${root.symbolId}'`);
  if (source)
    return (
      <span data-binding-origin={source.id} data-binding-call={label}>
        {label ? `${label}: ` : ''}From <GlyphMathBlock glyph={source.glyph} />
      </span>
    );
  if (root.kind === 'literal' && root.value.kind === 'number')
    return (
      <span data-binding-origin="literal" data-binding-call={label}>
        {label ? `${label}: ` : ''}Given{' '}
        {root.draft ||
          (Object.is(root.value.value, -0) ? '-0' : String(root.value.value))}
      </span>
    );
  return undefined;
};

export const FormulaSheetSymbolRow = ({
  sheet,
  sheetItemIndex,
  item: symbol,
  symbolicOnly = false,
  showFormula = true,
  numericKind,
  compactBinding = false,
  bindingOrigin: suppliedOrigin,
  domain,
  role,
}: FormulaSheetSymbolRowProps): ReactElement => {
  const { glyph: symbolGlyph } = symbol;
  const symbolUnit = symbol.unit ?? '';
  const symbolDescription = symbol.description;
  const symbolComment = symbol.comment ?? '';
  const rootNode = getValueNodeByKey(
    symbol.valueTree,
    symbol.valueTree.rootKey,
  );
  const symbolIsSolidLiteral = rootNode.kind === 'literal';
  const origin =
    suppliedOrigin ??
    (compactBinding ? bindingOrigin({ sheet, symbol }) : undefined);
  const resolvedDomain: SymbolDomain | undefined =
    domain ??
    (symbol.bounds
      ? {
          kind: 'bounds',
          bounds: symbol.bounds,
          value:
            symbol.valueTree.result.kind === 'number'
              ? symbol.valueTree.result.value
              : undefined,
          glyph: symbol.glyph,
          unit: symbolUnit,
          symbolicOnly,
        }
      : undefined);
  const result = symbol.valueTree.result;
  const resolvedNumericKind =
    numericKind ??
    (result.kind === 'number' ? result.numericKind : undefined);
  const formattedValue =
    result.kind === 'number' ? (
      <NumericalValue
        value={result.value}
        numericKind={resolvedNumericKind}
      />
    ) : (
      sheetLiteralToDisplayString(result)
    );
  const matchedChoiceLabel = (() => {
    if (symbolicOnly || !symbol.choices?.length || result.kind === 'empty') {
      return undefined;
    }
    const actual = result.value;
    const match = symbol.choices.find((choice) => {
      const expected: number | string | boolean = choice.value;
      return typeof expected === 'number' && typeof actual === 'number'
        ? Object.is(expected, actual)
        : expected === actual;
    });
    return match?.label && match.label.length > 0 ? match.label : undefined;
  })();
  const hasDerivation =
    showFormula &&
    !origin &&
    (!symbolIsSolidLiteral ||
      (symbolicOnly &&
        rootNode.kind === 'literal' &&
        rootNode.value.kind !== 'empty'));
  const roleClass =
    role === 'input'
      ? ' cso-symbol-row--input'
      : role === 'output'
        ? ' cso-symbol-row--output'
        : '';
  const valueCellClass = 'cso-quantity-value';
  const derivationBlock = hasDerivation ? (
    <div className="flex min-w-0" data-derivation="true">
      <div className="w-full min-w-0 overflow-visible border-t border-dashed border-slate-200 text-[14px]">
        <div className="my-2 flex min-w-0">
          <FormulaSheetSpacerCell />
          <div className="min-w-0 max-w-full flex-1 overflow-visible">
            <FormulaSheetValueTree
              sheet={sheet}
              symbol={symbol}
              symbolicOnly={symbolicOnly}
            />
          </div>
        </div>
      </div>
    </div>
  ) : null;

  return (
    <div className={`cso-symbol-row flex min-w-0 flex-col${roleClass}`}>
      <div className="min-w-0">
        <div
          className={`cso-quantity-cells flex min-w-0 ${FORMULA_SHEET_ROW_BORDER_CLASS}${hasDerivation ? ' cso-quantity-cells--derived' : ''}`}
        >
          <FormulaSheetSpacerCell className="cso-quantity-spacer" />
          <FormulaSheetDescriptionCell className="cso-quantity-description">
            <span>
              <FormulaSheetItemIndex index={sheetItemIndex} />{' '}
              {symbolDescription}
            </span>
          </FormulaSheetDescriptionCell>

          <FormulaSheetSymbolCell>
            <GlyphMathBlock
              glyph={symbolGlyph}
              mathProps={{ className: 'shrink-0' }}
            />
          </FormulaSheetSymbolCell>

          <FormulaSheetValueCell className={valueCellClass}>
            {symbolicOnly ? (
              <span
                className="cso-symbolic-value"
                role="img"
                aria-label="Value not yet defined"
              >
                {'\u2014'}
              </span>
            ) : isSheetLiteralEmpty(result) ? (
              <span className="rounded-sm bg-orange-500 px-1.5 py-0 text-black opacity-70">
                NaN
              </span>
            ) : matchedChoiceLabel ? (
              <span
                className={
                  matchedChoiceLabel.length <= 10
                    ? 'cso-value-stack'
                    : 'cso-value-stack cso-value-stack--stacked'
                }
              >
                <span>{formattedValue}</span>
                <span
                  className="cso-choice-pill"
                  data-choice-label={matchedChoiceLabel}
                >
                  <span className="cso-choice-sep" aria-hidden="true">
                    {'\u00b7 '}
                  </span>
                  {matchedChoiceLabel}
                </span>
              </span>
            ) : (
              formattedValue
            )}
          </FormulaSheetValueCell>

          <FormulaSheetUnitCell>
            <UnitMathBlock unit={symbolUnit} optional={true} />
          </FormulaSheetUnitCell>
          <FormulaSheetCommentCell className="cso-quantity-comment">
            {origin ? <div>{origin}</div> : null}
            {resolvedDomain ? (
              <SymbolDomainView domain={resolvedDomain} />
            ) : null}
            {symbolComment}
          </FormulaSheetCommentCell>
        </div>

        {derivationBlock}
      </div>
    </div>
  );
};
