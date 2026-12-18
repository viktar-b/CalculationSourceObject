import {
  type SheetDocument,
  SheetOperatorPriority,
  type SheetSymbol,
  type SheetValueNode,
  type SheetValueTree,
  getFunctionBinaryOperatorById,
  getSymbolById,
  getValueNodeByKeyOrUndefined,
} from '@cs-object/core';
import type { ReactElement } from 'react';
import { AsciiMathView } from '../ascii-math/AsciiMathView.tsx';
import { GlyphMathBlock } from '../mathml/GlyphMathBlock.tsx';
import { defaultMathBlockProps } from '../mathml/props.ts';
import { SymbolValueMathBlock } from '../mathml/SymbolValueMathBlock.tsx';
import { SymbolValueMathmlView } from '../mathml/symbol-value/SymbolValueMathmlView.tsx';
import {
  type FlattenedConditional,
  flattenConditionalChain,
  resolveActiveBranchIndex,
  resolveEffectiveValueNode,
  resolveSheetBranchMap,
} from '../mathml/symbol-value/ValueTreeMathmlRenderer.tsx';
import { requiresExplicitOperandGroup } from '../mathml/symbol-value/operand-grouping.ts';
import { NumericalValue } from './NumericalValue.tsx';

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

const isSimpleLookupValue = (node: SheetValueNode): boolean =>
  node.kind === 'literal' || node.kind === 'symbol';

const countSubtreeNodes = (
  tree: SheetValueTree,
  key: string,
  limit = 8,
): number => {
  const nodes = new Map(tree.nodes.map((node) => [node.key, node]));
  const visit = (
    currentKey: string,
    remaining: number,
    ancestors: ReadonlySet<string>,
  ): number => {
    if (remaining <= 0 || ancestors.has(currentKey)) {
      return remaining;
    }
    const node = nodes.get(currentKey);
    if (!node) {
      return remaining;
    }
    if (node.kind !== 'function') {
      return 1;
    }
    const nextAncestors = new Set(ancestors);
    nextAncestors.add(currentKey);
    let total = 1;
    for (const argKey of node.argKeys) {
      total += visit(argKey, remaining - total, nextAncestors);
      if (total >= remaining) {
        return remaining;
      }
    }
    return total;
  };
  return visit(key, limit, new Set());
};

const containsConditional = (
  tree: SheetValueTree,
  rootKey: string,
): boolean => {
  const nodes = new Map(tree.nodes.map((node) => [node.key, node]));
  const pending = [rootKey];
  const visited = new Set<string>();
  while (pending.length > 0) {
    const key = pending.pop();
    if (key === undefined || visited.has(key)) continue;
    visited.add(key);
    const node = nodes.get(key);
    if (node?.kind !== 'function') continue;
    if (node.functionId === 'fg.cnd') return true;
    pending.push(...node.argKeys);
  }
  return false;
};

const tryBuildLookupTable = (
  tree: SheetValueTree,
): FlattenedConditional | undefined => {
  const rootNode = getValueNodeByKeyOrUndefined(tree, tree.rootKey);
  if (
    rootNode?.kind !== 'function' ||
    rootNode.functionId !== 'fg.cnd' ||
    rootNode.argKeys.length !== 3
  ) {
    return undefined;
  }
  const flattened = flattenConditionalChain(tree, rootNode, new Set());
  const branchCount = flattened.clauses.length + 1;
  if (branchCount < 4 || branchCount > 8) {
    return undefined;
  }
  if (
    !isSimpleLookupValue(flattened.otherwiseNode) ||
    flattened.clauses.some((clause) => !isSimpleLookupValue(clause.valueNode))
  ) {
    return undefined;
  }
  if (
    flattened.clauses.some(
      (clause) =>
        containsConditional(tree, clause.conditionNode.key) ||
        countSubtreeNodes(tree, clause.conditionNode.key) > 7,
    )
  ) {
    return undefined;
  }
  return flattened;
};

export const FormulaSheetValueTree = ({
  sheet,
  symbol,
  symbolicOnly = false,
}: FormulaSheetValueTreeProps): ReactElement => {
  const flattened = tryBuildLookupTable(symbol.valueTree);
  if (flattened) {
    const branchMap = symbolicOnly
      ? undefined
      : resolveSheetBranchMap(sheet, symbol.valueTree);
    const activeIndex = resolveActiveBranchIndex(flattened.clauses, branchMap);
    const valueNodes = [
      ...flattened.clauses.map((clause) => clause.valueNode),
      flattened.otherwiseNode,
    ];
    return (
      <div className="cso-lookup-wrap">
        <table className="cso-lookup-table">
          <thead>
            <tr>
              <th scope="col" className="cso-lookup-corner">
                Condition
              </th>
              {flattened.clauses.map((clause, index) => (
                <th
                  key={clause.cndKey}
                  scope="col"
                  className={
                    activeIndex === index ? 'cso-lookup-col--active' : undefined
                  }
                >
                  <math className="cso-math cso-math--lookup" display="inline">
                    <SymbolValueMathmlView
                      sheet={sheet}
                      valueTree={{
                        ...symbol.valueTree,
                        rootKey: clause.conditionNode.key,
                      }}
                      noRootContainer={true}
                      viewOptions={{ literalsAsDrafts: true }}
                    />
                  </math>
                </th>
              ))}
              <th
                scope="col"
                className={
                  activeIndex === flattened.clauses.length
                    ? 'cso-lookup-col--active'
                    : undefined
                }
              >
                otherwise
              </th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row" className="cso-lookup-corner">
                <GlyphMathBlock
                  glyph={symbol.glyph}
                  mathProps={{ className: 'cso-math--lookup' }}
                />
              </th>
              {valueNodes.map((valNode, index) => {
                const sym =
                  valNode.kind === 'symbol'
                    ? getSymbolById(sheet, valNode.symbolId)
                    : undefined;
                const numResult =
                  !symbolicOnly && sym?.valueTree.result.kind === 'number'
                    ? sym.valueTree.result
                    : undefined;
                return (
                  <td
                    key={`${index}-${valNode.key}`}
                    className={
                      activeIndex === index
                        ? 'cso-lookup-col--active'
                        : undefined
                    }
                  >
                    <math
                      className="cso-math cso-math--lookup"
                      display="inline"
                    >
                      <SymbolValueMathmlView
                        sheet={sheet}
                        valueTree={{
                          ...symbol.valueTree,
                          rootKey: valNode.key,
                        }}
                        noRootContainer={true}
                        viewOptions={{
                          literalsAsDrafts: true,
                          numerical: false,
                        }}
                      />
                    </math>
                    {numResult ? (
                      <div className="cso-lookup-num cso-font-value tabular-nums">
                        <NumericalValue
                          value={numResult.value}
                          numericKind={numResult.numericKind}
                        />
                      </div>
                    ) : null}
                  </td>
                );
              })}
            </tr>
          </tbody>
        </table>
      </div>
    );
  }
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
                      <mrow>
                        {index === 0 ? (
                          <mo form="infix" lspace="0" rspace="0.25em">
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
                      </mrow>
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
