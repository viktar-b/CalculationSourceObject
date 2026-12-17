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
} from '@cs-object/core';
import type { ReactElement } from 'react';
import { renderSpecialValueFunction } from '../function-renderers.tsx';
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
}

interface ValueTreeMathmlRendererProps {
  readonly sheet: SheetDocument;
  readonly valueTree: SheetValueTree;
  readonly viewOptions: SymbolValueViewOptions;
  readonly noRootContainer?: boolean;
  readonly groupLeadingNegative?: boolean;
}

interface ValueTreeNodeMathmlViewProps {
  readonly sheet: SheetDocument;
  readonly valueTree: SheetValueTree;
  readonly node: SheetValueNode;
  readonly viewOptions: SymbolValueViewOptions;
  readonly ancestors: ReadonlySet<string>;
  readonly groupLeadingNegative?: boolean;
}

const emptyAncestors: ReadonlySet<string> = new Set();

export const ValueTreeMathmlRenderer = ({
  sheet,
  valueTree,
  viewOptions,
  noRootContainer,
  groupLeadingNegative = false,
}: ValueTreeMathmlRendererProps): ReactElement => {
  const rootNode = getValueNodeByKeyOrUndefined(valueTree, valueTree.rootKey);

  if (!rootNode) {
    return <>{'Empty Value'}</>;
  }

  const rootValue = (
    <ValueTreeNodeMathmlView
      sheet={sheet}
      valueTree={valueTree}
      node={rootNode}
      viewOptions={viewOptions}
      ancestors={emptyAncestors}
      groupLeadingNegative={groupLeadingNegative}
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
}: ValueTreeNodeMathmlViewProps): ReactElement => {
  if (node.kind !== 'function') {
    return <>{'Error (Expected function value-tree node)'}</>;
  }

  const nextAncestors = new Set(ancestors);
  nextAncestors.add(node.key);
  const argNodes = node.argKeys.map((argKey) =>
    getValueNodeByKey(valueTree, argKey),
  );
  const numerical = Boolean(viewOptions.numerical);
  const literalsAsDrafts = Boolean(viewOptions.literalsAsDrafts);
  const argReactNodes = argNodes.map((argNode, index) => {
    const childGroupLeadingNegative =
      ((node.functionId === 'fg.add' || node.functionId === 'fg.subtract') &&
        index >= 1 &&
        argNode.kind === 'function' &&
        argNode.functionId === 'fg.multiply') ||
      (groupLeadingNegative &&
        index === 0 &&
        node.functionId === 'fg.multiply' &&
        argNode.kind === 'function' &&
        argNode.functionId === 'fg.multiply');
    const rendered = (
      <ValueTreeNodeMathmlView
        key={argNode.key}
        sheet={sheet}
        valueTree={valueTree}
        node={argNode}
        viewOptions={viewOptions}
        ancestors={nextAncestors}
        groupLeadingNegative={childGroupLeadingNegative}
      />
    );
    const grouped =
      requiresExplicitOperandGroup({
        sheet,
        node: argNode,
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
          node: argNode,
          numerical,
          literalsAsDrafts,
        }));
    return grouped ? (
      <SymbolValueGroupMathmlView key={argNode.key} cursor={undefined}>
        {[rendered]}
      </SymbolValueGroupMathmlView>
    ) : (
      rendered
    );
  });

  const specialFunction = renderSpecialValueFunction({
    functionId: node.functionId,
    argReactNodes,
  });
  if (specialFunction) {
    return specialFunction;
  }

  const operator = getFunctionBinaryOperatorById(node.functionId);
  if (
    operator &&
    argNodes.length >= 2 &&
    (node.functionId === 'fg.and' || node.functionId === 'fg.or')
  ) {
    return (
      <mtable columnalign="left" data-logical-lines="true">
        {argReactNodes.map((argument, index) => {
          const child = argNodes[index];
          const childOperator =
            child.kind === 'function'
              ? getFunctionBinaryOperatorById(child.functionId)
              : undefined;
          const grouped =
            childOperator !== undefined &&
            (childOperator.priority < operator.priority ||
              (index > 0 && childOperator.priority === operator.priority));
          return (
            <mtr key={child.key}>
              <mtd style={{ textAlign: 'left' }}>
                {index > 0 && (
                  <mo form="infix" lspace="0.3em" rspace="0.3em">
                    {operator.glyph}
                  </mo>
                )}
                {grouped ? (
                  <SymbolValueGroupMathmlView cursor={undefined}>
                    {[argument]}
                  </SymbolValueGroupMathmlView>
                ) : (
                  argument
                )}
              </mtd>
            </mtr>
          );
        })}
      </mtable>
    );
  }
  if (operator && argNodes.length === 2) {
    const [argOperatorLeft, argOperatorRight] = argNodes.map((argNode) =>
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
          />
        ))}
    </SymbolValueGroupMathmlView>
  );
};
