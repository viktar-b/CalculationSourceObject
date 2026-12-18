/**
 * Recursive value-tree to MathML renderer.
 *
 * This is the one place where SheetValueTree nodes are walked. It renders
 * literals, symbol references, binary operators, grouped function calls, and
 * special MathML structures using the concrete leaf components in this folder.
 */

import type {
  SheetDocument,
  SheetValueNode,
  SheetValueTree,
} from '@cs-object/core';
import {
  emptyLiteral,
  getFunctionBinaryOperatorById,
  getFunctionSpec,
  getSymbolById,
  getValueNodeByKey,
  getValueNodeByKeyOrUndefined,
  parseNotation,
  reproduceSheetBranches,
} from '@cs-object/core';
import type { ReactElement } from 'react';
import {
  NotationNodeMathmlView,
  flattenTransparentGroups,
} from '../../ascii-math/NotationMathmlView.tsx';
import {
  type PiecewiseBranch,
  PiecewiseFunctionMathml,
  renderSpecialValueFunction,
} from '../function-renderers.tsx';
import {
  SymbolValueBinaryOperatorMathmlView,
  SymbolValueDraftMathmlView,
  SymbolValueGlyphMathmlView,
  SymbolValueGroupMathmlView,
  SymbolValueLiteralMathmlView,
  SymbolValueRootMathmlView,
} from './components.tsx';
import { displayedLiteralDraft } from './literal-display.ts';
import {
  isNegativeOperand,
  requiresExplicitOperandGroup,
} from './operand-grouping.ts';

export interface SymbolValueViewOptions {
  readonly literalsAsDrafts?: boolean;
  readonly numerical?: boolean;
  readonly branchMap?: ReadonlyMap<string, boolean>;
}

interface ValueTreeMathmlRendererProps {
  readonly sheet: SheetDocument;
  readonly valueTree: SheetValueTree;
  readonly viewOptions: SymbolValueViewOptions;
  readonly noRootContainer?: boolean;
  readonly groupLeadingNegative?: boolean;
  readonly branchMap?: ReadonlyMap<string, boolean>;
  readonly logicalLeadLabel?: string;
}

interface ValueTreeNodeMathmlViewProps {
  readonly sheet: SheetDocument;
  readonly valueTree: SheetValueTree;
  readonly node: SheetValueNode;
  readonly viewOptions: SymbolValueViewOptions;
  readonly ancestors: ReadonlySet<string>;
  readonly groupLeadingNegative?: boolean;
  readonly branchMap?: ReadonlyMap<string, boolean>;
  readonly logicalLeadLabel?: string;
}

type FunctionValueNode = Extract<SheetValueNode, { kind: 'function' }>;

export interface ConditionalClause {
  readonly cndKey: string;
  readonly conditionNode: SheetValueNode;
  readonly valueNode: SheetValueNode;
  readonly ancestors: ReadonlySet<string>;
}

export interface FlattenedConditional {
  readonly clauses: readonly ConditionalClause[];
  readonly otherwiseNode: SheetValueNode;
  readonly otherwiseAncestors: ReadonlySet<string>;
}

const emptyAncestors: ReadonlySet<string> = new Set();

const isLogicalFunction = (functionId: string): boolean =>
  functionId === 'fg.and' || functionId === 'fg.or';

export const resolveSheetBranchMap = (
  sheet: SheetDocument,
  valueTree: SheetValueTree,
): ReadonlyMap<string, boolean> | undefined => {
  if (
    !valueTree.nodes.some(
      (node) => node.kind === 'function' && node.functionId === 'fg.cnd',
    )
  ) {
    return undefined;
  }
  const branches = reproduceSheetBranches(
    valueTree.nodes,
    valueTree.rootKey,
    sheet.symbols,
  );
  if (!branches) {
    return undefined;
  }
  return new Map(branches.map((branch) => [branch.nodeKey, branch.value]));
};

export const resolveEffectiveValueNode = (
  valueTree: SheetValueTree,
  node: SheetValueNode,
  numerical: boolean,
  branchMap: ReadonlyMap<string, boolean> | undefined,
): SheetValueNode => {
  if (!numerical || !branchMap) {
    return node;
  }
  let current = node;
  const seen = new Set<string>();
  while (
    current.kind === 'function' &&
    current.functionId === 'fg.cnd' &&
    current.argKeys.length === 3 &&
    !seen.has(current.key)
  ) {
    const taken = branchMap.get(current.key);
    if (taken === undefined) {
      break;
    }
    seen.add(current.key);
    current = getValueNodeByKey(valueTree, current.argKeys[taken ? 1 : 2]);
  }
  return current;
};

export const flattenConditionalChain = (
  valueTree: SheetValueTree,
  rootNode: FunctionValueNode,
  ancestors: ReadonlySet<string>,
): FlattenedConditional => {
  const clauses: ConditionalClause[] = [];
  let current = rootNode;
  let chainAncestors = ancestors;
  while (true) {
    if (chainAncestors.has(current.key)) {
      throw new Error(`Recursive formula node '${current.key}'`);
    }
    const next = new Set(chainAncestors);
    next.add(current.key);
    const conditionNode = getValueNodeByKey(valueTree, current.argKeys[0]);
    const valueNode = getValueNodeByKey(valueTree, current.argKeys[1]);
    const elseNode = getValueNodeByKey(valueTree, current.argKeys[2]);
    clauses.push({
      cndKey: current.key,
      conditionNode,
      valueNode,
      ancestors: next,
    });
    if (
      elseNode.kind === 'function' &&
      elseNode.functionId === 'fg.cnd' &&
      elseNode.argKeys.length === 3
    ) {
      current = elseNode;
      chainAncestors = next;
    } else {
      return { clauses, otherwiseNode: elseNode, otherwiseAncestors: next };
    }
  }
};

export const resolveActiveBranchIndex = (
  clauses: readonly ConditionalClause[],
  branchMap: ReadonlyMap<string, boolean> | undefined,
): number | undefined => {
  if (!branchMap) {
    return undefined;
  }
  for (let index = 0; index < clauses.length; index += 1) {
    const result = branchMap.get(clauses[index].cndKey);
    if (result === undefined) {
      return undefined;
    }
    if (result) {
      return index;
    }
  }
  return clauses.length;
};

export const ValueTreeMathmlRenderer = ({
  sheet,
  valueTree,
  viewOptions,
  noRootContainer,
  groupLeadingNegative = false,
  branchMap,
}: ValueTreeMathmlRendererProps): ReactElement => {
  const rootNode = getValueNodeByKeyOrUndefined(valueTree, valueTree.rootKey);

  if (!rootNode) {
    return <>{'Empty Value'}</>;
  }

  const resolvedBranchMap = branchMap ?? viewOptions.branchMap;
  const rootValue = (
    <ValueTreeNodeMathmlView
      sheet={sheet}
      valueTree={valueTree}
      node={rootNode}
      viewOptions={viewOptions}
      ancestors={emptyAncestors}
      groupLeadingNegative={groupLeadingNegative}
      branchMap={resolvedBranchMap}
    />
  );

  return noRootContainer ? (
    rootValue
  ) : (
    <SymbolValueRootMathmlView>{rootValue}</SymbolValueRootMathmlView>
  );
};

const ValueTreeNodeMathmlView = ({
  sheet,
  valueTree,
  node,
  viewOptions,
  ancestors,
  groupLeadingNegative = false,
  branchMap,
  logicalLeadLabel,
}: ValueTreeNodeMathmlViewProps): ReactElement => {
  if (ancestors.has(node.key)) {
    throw new Error(`Recursive formula node '${node.key}'`);
  }

  if (node.kind === 'literal') {
    const draft = displayedLiteralDraft({
      node,
      literalsAsDrafts: viewOptions.literalsAsDrafts,
    });
    if (draft !== undefined) {
      return <SymbolValueDraftMathmlView draft={draft} />;
    }
    return <SymbolValueLiteralMathmlView literal={node.value} />;
  }

  if (node.kind === 'symbol') {
    const nodeSymbol = getSymbolById(sheet, node.symbolId);
    if (!viewOptions.numerical) {
      return <SymbolValueGlyphMathmlView glyph={nodeSymbol?.glyph || ''} />;
    }

    return (
      <SymbolValueLiteralMathmlView
        literal={nodeSymbol?.valueTree.result ?? emptyLiteral()}
      />
    );
  }

  if (node.kind === 'function') {
    return (
      <ValueTreeFunctionMathmlView
        sheet={sheet}
        valueTree={valueTree}
        node={node}
        viewOptions={viewOptions}
        ancestors={ancestors}
        groupLeadingNegative={groupLeadingNegative}
        branchMap={branchMap}
        logicalLeadLabel={logicalLeadLabel}
      />
    );
  }

  return <>{'Error (Unknown value-tree node)'}</>;
};

const ValueTreeFunctionMathmlView = ({
  sheet,
  valueTree,
  node,
  viewOptions,
  ancestors,
  groupLeadingNegative = false,
  branchMap,
  logicalLeadLabel,
}: ValueTreeNodeMathmlViewProps): ReactElement => {
  if (node.kind !== 'function') {
    return <>{'Error (Expected function value-tree node)'}</>;
  }

  const numerical = Boolean(viewOptions.numerical);
  if (node.functionId === 'fg.cnd' && node.argKeys.length === 3) {
    const flattened = flattenConditionalChain(valueTree, node, ancestors);
    const activeIndex = resolveActiveBranchIndex(flattened.clauses, branchMap);
    if (numerical && activeIndex !== undefined) {
      const selected =
        activeIndex < flattened.clauses.length
          ? {
              node: flattened.clauses[activeIndex].valueNode,
              ancestors: flattened.clauses[activeIndex].ancestors,
            }
          : {
              node: flattened.otherwiseNode,
              ancestors: flattened.otherwiseAncestors,
            };
      return (
        <ValueTreeNodeMathmlView
          sheet={sheet}
          valueTree={valueTree}
          node={selected.node}
          viewOptions={viewOptions}
          ancestors={selected.ancestors}
          groupLeadingNegative={groupLeadingNegative}
          branchMap={branchMap}
        />
      );
    }

    const branches: PiecewiseBranch[] = [
      ...flattened.clauses.map((clause, index) => {
        const stackedCondition =
          clause.conditionNode.kind === 'function' &&
          clause.conditionNode.argKeys.length >= 2 &&
          isLogicalFunction(clause.conditionNode.functionId);
        return {
          key: clause.cndKey,
          value: (
            <ValueTreeNodeMathmlView
              sheet={sheet}
              valueTree={valueTree}
              node={clause.valueNode}
              viewOptions={viewOptions}
              ancestors={clause.ancestors}
              branchMap={activeIndex === index ? branchMap : undefined}
            />
          ),
          condition: (
            <ValueTreeNodeMathmlView
              sheet={sheet}
              valueTree={valueTree}
              node={clause.conditionNode}
              viewOptions={viewOptions}
              ancestors={clause.ancestors}
              branchMap={branchMap}
              logicalLeadLabel={stackedCondition ? 'if' : undefined}
            />
          ),
          conditionHasIf: stackedCondition,
          state:
            activeIndex === undefined
              ? ('neutral' as const)
              : activeIndex === index
                ? ('active' as const)
                : ('inactive' as const),
        };
      }),
      {
        key: `${flattened.otherwiseNode.key}-otherwise`,
        value: (
          <ValueTreeNodeMathmlView
            sheet={sheet}
            valueTree={valueTree}
            node={flattened.otherwiseNode}
            viewOptions={viewOptions}
            ancestors={flattened.otherwiseAncestors}
            branchMap={
              activeIndex === flattened.clauses.length ? branchMap : undefined
            }
          />
        ),
        state:
          activeIndex === undefined
            ? ('neutral' as const)
            : activeIndex === flattened.clauses.length
              ? ('active' as const)
              : ('inactive' as const),
      },
    ];
    return <PiecewiseFunctionMathml branches={branches} />;
  }

  const nextAncestors = new Set(ancestors);
  nextAncestors.add(node.key);
  const argNodes = node.argKeys.map((argKey) =>
    getValueNodeByKey(valueTree, argKey),
  );
  const effectiveArgNodes = argNodes.map((argNode) =>
    resolveEffectiveValueNode(valueTree, argNode, numerical, branchMap),
  );
  const literalsAsDrafts = Boolean(viewOptions.literalsAsDrafts);
  const argGrouped = argNodes.map((_, index) => {
    const effectiveNode = effectiveArgNodes[index];
    return (
      requiresExplicitOperandGroup({
        sheet,
        node: effectiveNode,
        numerical,
        literalsAsDrafts,
        parentFunctionId: node.functionId,
        argumentIndex: index,
      }) ||
      (groupLeadingNegative &&
        index === 0 &&
        node.functionId === 'fg.multiply' &&
        isNegativeOperand({
          sheet,
          node: effectiveNode,
          numerical,
          literalsAsDrafts,
        }))
    );
  });
  const argReactNodes = argNodes.map((argNode, index) => {
    const effectiveNode = effectiveArgNodes[index];
    const childGroupLeadingNegative =
      ((node.functionId === 'fg.add' || node.functionId === 'fg.subtract') &&
        index >= 1 &&
        effectiveNode.kind === 'function' &&
        effectiveNode.functionId === 'fg.multiply') ||
      (groupLeadingNegative &&
        index === 0 &&
        node.functionId === 'fg.multiply' &&
        effectiveNode.kind === 'function' &&
        effectiveNode.functionId === 'fg.multiply');
    const rendered = (
      <ValueTreeNodeMathmlView
        key={argNode.key}
        sheet={sheet}
        valueTree={valueTree}
        node={argNode}
        viewOptions={viewOptions}
        ancestors={nextAncestors}
        groupLeadingNegative={childGroupLeadingNegative}
        branchMap={branchMap}
      />
    );
    return argGrouped[index] ? (
      <SymbolValueGroupMathmlView key={argNode.key} cursor={undefined}>
        {[rendered]}
      </SymbolValueGroupMathmlView>
    ) : (
      rendered
    );
  });

  if (
    node.functionId === 'fg.pow' &&
    argNodes.length === 2 &&
    !numerical &&
    !argGrouped[0] &&
    argNodes[0]?.kind === 'symbol'
  ) {
    const baseSymbol = getSymbolById(sheet, argNodes[0].symbolId);
    const parsed = baseSymbol?.glyph
      ? parseNotation(baseSymbol.glyph)
      : undefined;
    if (parsed?.ok) {
      const flat = flattenTransparentGroups(parsed.value);
      const only = flat[0];
      if (flat.length === 1 && only?.kind === 'subscript') {
        return (
          <msubsup>
            <NotationNodeMathmlView node={only.base} />
            <NotationNodeMathmlView node={only.subscript} />
            <mrow>{argReactNodes[1]}</mrow>
          </msubsup>
        );
      }
    }
  }

  const specialFunction = renderSpecialValueFunction({
    functionId: node.functionId,
    argReactNodes,
  });
  if (specialFunction) {
    return specialFunction;
  }

  const operator = getFunctionBinaryOperatorById(node.functionId);
  if (operator && argNodes.length >= 2 && isLogicalFunction(node.functionId)) {
    return (
      <mtable
        columnalign="left"
        data-logical-lines="true"
        style={{ textAlign: 'start', verticalAlign: 'top' }}
      >
        {argReactNodes.map((argument, index) => {
          const originalChild = argNodes[index];
          const child = effectiveArgNodes[index];
          const childOperator =
            child.kind === 'function'
              ? getFunctionBinaryOperatorById(child.functionId)
              : undefined;
          const grouped =
            childOperator !== undefined &&
            (childOperator.priority < operator.priority ||
              (isLogicalFunction(childOperator.id) &&
                childOperator.id !== node.functionId) ||
              (index > 0 && childOperator.priority === operator.priority));
          return (
            <mtr key={originalChild.key}>
              <mtd className="cso-logical-cell" style={{ textAlign: 'start' }}>
                <mrow>
                  {index === 0 && logicalLeadLabel && (
                    <>
                      <mtext>{logicalLeadLabel}</mtext>
                      <mspace width="0.4em" />
                    </>
                  )}
                  {index > 0 && (
                    <mo form="infix" lspace="0" rspace="0.3em">
                      {operator.glyph}
                    </mo>
                  )}
                  {grouped ? (
                    <SymbolValueGroupMathmlView
                      cursor={undefined}
                      stretchy={true}
                    >
                      {[argument]}
                    </SymbolValueGroupMathmlView>
                  ) : (
                    argument
                  )}
                </mrow>
              </mtd>
            </mtr>
          );
        })}
      </mtable>
    );
  }
  if (operator && argNodes.length === 2) {
    const [argOperatorLeft, argOperatorRight] = effectiveArgNodes.map(
      (argNode) =>
        argNode.kind === 'function'
          ? getFunctionBinaryOperatorById(argNode.functionId)
          : undefined,
    );

    const implicitParenthesisLeft =
      argOperatorLeft && argOperatorLeft.priority < operator.priority;
    const implicitParenthesisRight =
      argOperatorRight && argOperatorRight.priority <= operator.priority;

    const argLeft = implicitParenthesisLeft ? (
      <SymbolValueGroupMathmlView cursor={undefined}>
        {[argReactNodes[0]]}
      </SymbolValueGroupMathmlView>
    ) : (
      argReactNodes[0]
    );
    const argRight = implicitParenthesisRight ? (
      <SymbolValueGroupMathmlView cursor={undefined}>
        {[argReactNodes[1]]}
      </SymbolValueGroupMathmlView>
    ) : (
      argReactNodes[1]
    );

    return (
      <SymbolValueBinaryOperatorMathmlView
        operator={operator}
        argLeft={argLeft}
        argRight={argRight}
      />
    );
  }

  const nodeFunction = getFunctionSpec(node.functionId);
  const functionNameGlyph = nodeFunction?.glyph || '';
  const groupPrefix =
    node.functionId === 'fg.noop' ? (
      ''
    ) : node.functionId === 'fg.stub' ? (
      <SymbolValueDraftMathmlView draft="" />
    ) : (
      <SymbolValueGlyphMathmlView glyph={functionNameGlyph} />
    );

  return (
    <SymbolValueGroupMathmlView
      prefix={groupPrefix}
      cursor={undefined}
      empty={
        node.functionId === 'fg.pi' ||
        node.functionId === 'fg.noop' ||
        node.functionId === 'fg.stub'
          ? 'omit'
          : 'fence'
      }
    >
      {node.argKeys
        .map((key) => getValueNodeByKey(valueTree, key))
        .map((argNode) => (
          <ValueTreeNodeMathmlView
            key={`${argNode.key}`}
            sheet={sheet}
            valueTree={valueTree}
            node={argNode}
            viewOptions={viewOptions}
            ancestors={nextAncestors}
            branchMap={branchMap}
          />
        ))}
    </SymbolValueGroupMathmlView>
  );
};
