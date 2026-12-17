import {
  type SheetDocument,
  SheetOperatorPriority,
  type SheetSymbol,
  type SheetValueTree,
  getFunctionBinaryOperatorById,
} from '@cs-object/core';
import type { ReactElement } from 'react';
import { AsciiMathView } from '../ascii-math/AsciiMathView.tsx';
import { defaultMathBlockProps } from '../mathml/props.ts';
import { SymbolValueMathBlock } from '../mathml/SymbolValueMathBlock.tsx';
import { SymbolValueMathmlView } from '../mathml/symbol-value/SymbolValueMathmlView.tsx';
import {
  resolveEffectiveValueNode,
  resolveSheetBranchMap,
} from '../mathml/symbol-value/ValueTreeMathmlRenderer.tsx';
import { requiresExplicitOperandGroup } from '../mathml/symbol-value/operand-grouping.ts';

interface FormulaSheetValueTreeProps {
  readonly sheet: SheetDocument;
  readonly symbol: SheetSymbol;
  readonly symbolicOnly?: boolean;
}

// Split only a left-associated addition chain. Each term keeps its original
// tree and grouping; subtraction and right-nested expressions stay intact.
const additionTerms = (
  tree: SheetValueTree,
  key: string,
  ancestors = new Set<string>(),
): string[] => {
  if (ancestors.has(key)) {
    throw new Error(`Recursive formula node '${key}'`);
  }
  const node = tree.nodes.find((node) => node.key === key);
  if (
    node?.kind !== 'function' ||
    node.functionId !== 'fg.add' ||
    node.argKeys.length !== 2
  ) {
    return [key];
  }
  const [left, right] = node.argKeys;
  if (!(left && right)) {
    return [key];
  }
  return [...additionTerms(tree, left, new Set([...ancestors, key])), right];
};

const hasActiveSymbol = (tree: SheetValueTree): boolean => {
  const nodes = new Map(tree.nodes.map((node) => [node.key, node]));
  const pending = [tree.rootKey];
  const visited = new Set<string>();
  while (pending.length > 0) {
    const key = pending.pop();
    if (key === undefined || visited.has(key)) continue;
    visited.add(key);
    const node = nodes.get(key);
    if (node?.kind === 'symbol') return true;
    if (node?.kind === 'function') pending.push(...node.argKeys);
  }
  return false;
};

export const FormulaSheetValueTree = ({
  sheet,
  symbol,
  symbolicOnly = false,
}: FormulaSheetValueTreeProps): ReactElement => {
  const showSymbolic = hasActiveSymbol(symbol.valueTree);
  const terms = additionTerms(symbol.valueTree, symbol.valueTree.rootKey);
  if (terms.length > 4) {
    const branchMap = symbolicOnly
      ? undefined
      : resolveSheetBranchMap(sheet, symbol.valueTree);
    const passes = symbolicOnly
      ? [false]
      : showSymbolic
        ? [false, true]
        : [true];
    return (
      <div className="cso-long-formula cso-eq-grid">
        <div className="cso-eq-lhs">
          <math {...defaultMathBlockProps} display="inline">
            <mrow>
              <AsciiMathView expression={symbol.glyph} />
            </mrow>
          </math>
        </div>
        <div className="cso-eq-rhs">
          {passes.map((numerical) => (
            // biome-ignore lint/a11y/useSemanticElements: This labels a formula group, not a fieldset of form controls.
            <div
              key={String(numerical)}
              className="cso-formula-terms"
              role="group"
              aria-label={numerical ? 'Substitution' : 'Formula'}
            >
              {terms.map((rootKey, index) => {
                const node = symbol.valueTree.nodes.find(
                  (node) => node.key === rootKey,
                );
                const effectiveNode =
                  node !== undefined
                    ? resolveEffectiveValueNode(
                        symbol.valueTree,
                        node,
                        numerical,
                        branchMap,
                      )
                    : undefined;
                const operator =
                  effectiveNode?.kind === 'function'
                    ? getFunctionBinaryOperatorById(effectiveNode.functionId)
                    : undefined;
                const grouped =
                  (operator !== undefined &&
                    (operator.priority < SheetOperatorPriority.AddSubtract ||
                      (index > 0 &&
                        operator.priority ===
                          SheetOperatorPriority.AddSubtract))) ||
                  (effectiveNode !== undefined &&
                    requiresExplicitOperandGroup({
                      sheet,
                      node: effectiveNode,
                      numerical,
                      literalsAsDrafts: true,
                      parentFunctionId: 'fg.add',
                      argumentIndex: index === 0 ? 0 : 1,
                    }));
                return (
                  <span
                    className="cso-formula-term"
                    key={`${index}-${rootKey}`}
                  >
                    <math {...defaultMathBlockProps} display="inline">
                      {index === 0 ? (
                        <mo form="infix" lspace="0.25em" rspace="0.25em">
                          =
                        </mo>
                      ) : (
                        <mo form="infix" lspace="0.22em" rspace="0.22em">
                          +
                        </mo>
                      )}
                      {grouped && <mo>(</mo>}
                      <SymbolValueMathmlView
                        sheet={sheet}
                        valueTree={{ ...symbol.valueTree, rootKey }}
                        noRootContainer={true}
                        groupLeadingNegative={
                          index > 0 &&
                          effectiveNode?.kind === 'function' &&
                          effectiveNode.functionId === 'fg.multiply'
                        }
                        viewOptions={{
                          numerical,
                          literalsAsDrafts: true,
                          branchMap,
                        }}
                      />
                      {grouped && <mo>)</mo>}
                    </math>
                  </span>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    );
  }
  return (
    <SymbolValueMathBlock
      sheet={sheet}
      symbol={symbol}
      showGlyph={true}
      showSymbolic={symbolicOnly || showSymbolic}
      showNumeric={!symbolicOnly}
    />
  );
};
