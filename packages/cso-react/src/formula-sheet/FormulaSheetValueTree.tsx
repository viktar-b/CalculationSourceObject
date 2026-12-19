import {
  type SheetDocument,
  SheetOperatorPriority,
  type SheetSymbol,
  type SheetValueTree,
  getFunctionBinaryOperatorById,
  getSymbolById,
  getValueNodeByKeyOrUndefined,
} from '@cs-object/core';
import { Fragment, type ReactElement } from 'react';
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

const tryBuildLookupTable = (
  symbol: SheetSymbol,
): FlattenedConditional | undefined => {
  if (symbol.conditional !== 'table') {
    return undefined;
  }
  const tree = symbol.valueTree;
  const rootNode = getValueNodeByKeyOrUndefined(tree, tree.rootKey);
  if (
    rootNode?.kind !== 'function' ||
    rootNode.functionId !== 'fg.cnd' ||
    rootNode.argKeys.length !== 3
  ) {
    return undefined;
  }
  return flattenConditionalChain(tree, rootNode, new Set());
};

export const FormulaSheetValueTree = ({
  sheet,
  symbol,
  symbolicOnly = false,
}: FormulaSheetValueTreeProps): ReactElement => {
  const flattened = tryBuildLookupTable(symbol);
  if (flattened) {
    const branchMap = symbolicOnly
      ? undefined
      : resolveSheetBranchMap(sheet, symbol.valueTree);
    const activeIndex = resolveActiveBranchIndex(flattened.clauses, branchMap);
    const valueNodes = [
      ...flattened.clauses.map((clause) => clause.valueNode),
      flattened.otherwiseNode,
    ];
    const activeValueNode =
      !symbolicOnly && activeIndex !== undefined
        ? valueNodes[activeIndex]
        : undefined;
    const effectiveActiveNode =
      activeValueNode !== undefined
        ? resolveEffectiveValueNode(
            symbol.valueTree,
            activeValueNode,
            true,
            branchMap,
          )
        : undefined;
    const showActiveSubstitution =
      effectiveActiveNode?.kind === 'function' &&
      hasActiveSymbol({
        ...symbol.valueTree,
        rootKey: effectiveActiveNode.key,
      });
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
                      viewOptions={{
                        literalsAsDrafts: true,
                        ...(branchMap ? { branchMap } : {}),
                      }}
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
                          ...(activeIndex === index && branchMap
                            ? { branchMap }
                            : {}),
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
        {showActiveSubstitution && effectiveActiveNode ? (
          <div className="cso-lookup-sub">
            <math {...defaultMathBlockProps} display="inline">
              <mrow>
                <mo form="infix" lspace="0" rspace="0.25em">
                  =
                </mo>
                <SymbolValueMathmlView
                  sheet={sheet}
                  valueTree={{
                    ...symbol.valueTree,
                    rootKey: effectiveActiveNode.key,
                  }}
                  noRootContainer={true}
                  viewOptions={{
                    literalsAsDrafts: true,
                    numerical: true,
                    ...(branchMap ? { branchMap } : {}),
                  }}
                />
              </mrow>
            </math>
          </div>
        ) : null}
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
                  <Fragment key={`${index}-${rootKey}`}>
                    {index > 0 && <wbr />}
                    <span className="cso-formula-term">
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
                  </Fragment>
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
