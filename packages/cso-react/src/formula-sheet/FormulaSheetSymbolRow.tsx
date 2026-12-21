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
import { FormulaSheetSymbolValueCell } from './cells/FormulaSheetSymbolValueCell.tsx';
import { FormulaSheetUnitCell } from './cells/FormulaSheetUnitCell.tsx';
import { FormulaSheetItemIndex } from './FormulaSheetItemIndex.tsx';
import type { FormulaSheetRowProps } from './FormulaSheetRowProps.ts';
import { FormulaSheetValueTree } from './FormulaSheetValueTree.tsx';
import { NumericalValue } from './NumericalValue.tsx';
import {
  type SymbolDomain,
  SymbolDomainView,
  hasSignedZeroPair,
} from './SymbolDomainView.tsx';
import { FORMULA_SHEET_ROW_BORDER_CLASS } from './tokens.ts';

export type FormulaSheetSymbolRowProps = FormulaSheetRowProps<SheetSymbol> & {
  readonly symbolicOnly?: boolean;
  readonly showFormula?: boolean;
  readonly numericKind?: NumericKind;
  readonly compactBinding?: boolean;
  readonly bindingOrigin?: ReactNode;
  readonly domain?: SymbolDomain;
  readonly role?: 'input' | 'constant' | 'output';
  readonly showConstantBadge?: boolean;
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
  showConstantBadge = false,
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
  const result = symbol.valueTree.result;
  const numericValue = result.kind === 'number' ? result.value : undefined;
  const resolvedNumericKind =
    numericKind ??
    (result.kind === 'number' ? result.numericKind : undefined);
  const resolvedDomain: SymbolDomain | undefined =
    domain ??
    (symbol.bounds
      ? {
          kind: 'bounds',
          bounds: symbol.bounds,
          value: numericValue,
          glyph: symbol.glyph,
          unit: symbolUnit,
          symbolicOnly,
        }
      : !origin && symbol.choices?.length
        ? {
            kind: 'choices',
            choices: symbol.choices,
            value: numericValue,
            glyph: symbol.glyph,
            symbolicOnly,
            numericKind: resolvedNumericKind,
          }
        : undefined);
  const formattedValue =
    result.kind === 'number' ? (
      Object.is(result.value, -0) &&
      resolvedDomain?.kind === 'choices' &&
      hasSignedZeroPair(resolvedDomain.choices) ? (
        '-0.0'
      ) : (
        <NumericalValue
          value={result.value}
          numericKind={resolvedNumericKind}
        />
      )
    ) : (
      sheetLiteralToDisplayString(result)
    );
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
      : role === 'constant'
        ? ' cso-symbol-row--constant'
        : role === 'output'
          ? ' cso-symbol-row--output'
          : '';
  const choicesBlock =
    !origin &&
    resolvedDomain?.kind === 'choices' &&
    resolvedDomain.choices.length > 0 ? (
      <div className="cso-domain-sub">
        <div className="cso-domain-sub-body">
          <SymbolDomainView domain={resolvedDomain} />
        </div>
      </div>
    ) : null;
  const derivationBlock = hasDerivation ? (
    <div className="cso-derivation flex min-w-0" data-derivation="true">
      <div className="w-full min-w-0 overflow-visible border-t border-[#e8ecf2] text-[14px]">
        <div className="my-2 flex min-w-0 pl-[6px]">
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
          className={`cso-quantity-cells flex min-w-0 ${FORMULA_SHEET_ROW_BORDER_CLASS}`}
        >
          <FormulaSheetDescriptionCell className="cso-quantity-description">
            <span>
              <FormulaSheetItemIndex index={sheetItemIndex} />{' '}
              {symbolDescription}
            </span>
          </FormulaSheetDescriptionCell>

          <FormulaSheetSymbolValueCell className="cso-quantity-symbol-value">
            <span className="cso-quantity-sv">
              <span className="cso-quantity-symbol">
                <GlyphMathBlock
                  glyph={symbolGlyph}
                  mathProps={{ className: 'shrink-0' }}
                />
              </span>
              <span className="cso-quantity-eq" aria-hidden="true">
                =
              </span>
              <span className="cso-quantity-value">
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
                ) : (
                  formattedValue
                )}
              </span>
            </span>
          </FormulaSheetSymbolValueCell>

          <FormulaSheetUnitCell className="cso-quantity-unit">
            <UnitMathBlock unit={symbolUnit} optional={true} />
          </FormulaSheetUnitCell>
          <FormulaSheetCommentCell className="cso-quantity-comment">
            {origin ? <div>{origin}</div> : null}
            {resolvedDomain?.kind === 'bounds' ? (
              <SymbolDomainView domain={resolvedDomain} />
            ) : null}
            {role === 'constant' && showConstantBadge ? (
              <span>
                <span className="cso-constant-badge">Const</span>
                {symbolComment}
              </span>
            ) : (
              symbolComment
            )}
          </FormulaSheetCommentCell>
        </div>

        {choicesBlock}
        {derivationBlock}
      </div>
    </div>
  );
};
