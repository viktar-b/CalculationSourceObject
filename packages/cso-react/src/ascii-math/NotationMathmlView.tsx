import type { NotationExpression, NotationNode } from '@cs-object/core';
import { assertNever } from '@cs-object/core';
import type { ReactElement } from 'react';
import type { MathMathMLAttributes } from '../mathml/attributes.ts';

interface NotationRenderOptions {
  readonly identifierMathVariant?: 'normal';
  readonly fractionStyle?: 'stacked' | 'inline';
}

interface NotationMathmlViewProps
  extends MathMathMLAttributes,
    NotationRenderOptions {
  readonly expression: NotationExpression;
}

interface NotationNodeMathmlViewProps extends NotationRenderOptions {
  readonly node: NotationNode;
}

type NotationGroup = Extract<NotationNode, { readonly kind: 'group' }>;

const fenceCharacters = {
  round: ['(', ')'],
  square: ['[', ']'],
} as const;

export const flattenTransparentGroups = (
  expression: NotationExpression,
): readonly NotationNode[] =>
  expression.flatMap((node) =>
    node.kind === 'group' && node.fence === 'none'
      ? flattenTransparentGroups(node.body)
      : [node],
  );

const needsInlineDenominatorParens = (node: NotationNode): boolean => {
  if (node.kind === 'fraction') {
    return true;
  }
  if (node.kind === 'group') {
    if (node.fence !== 'none') {
      return false;
    }
    const flat = flattenTransparentGroups(node.body);
    if (flat.length === 1 && flat[0] !== undefined) {
      return needsInlineDenominatorParens(flat[0]);
    }
    return flat.length > 1;
  }
  return false;
};

const isSingleGlyphBase = (node: NotationNode): boolean => {
  const flat = flattenTransparentGroups([node]);
  if (flat.length !== 1) return false;
  const sole = flat[0];
  return (
    sole !== undefined &&
    (sole.kind === 'identifier' || sole.kind === 'number') &&
    [...sole.value].length === 1
  );
};

export const NotationMathmlView = ({
  expression,
  identifierMathVariant,
  fractionStyle = 'stacked',
  ...mathProps
}: NotationMathmlViewProps): ReactElement => (
  <mrow {...mathProps}>
    {flattenTransparentGroups(expression).map((node, index) => (
      <NotationNodeMathmlView
        key={`${node.kind}-${index}`}
        node={node}
        identifierMathVariant={identifierMathVariant}
        fractionStyle={fractionStyle}
      />
    ))}
  </mrow>
);

const NotationGroupMathmlView = ({
  group,
  identifierMathVariant,
  fractionStyle,
}: NotationRenderOptions & { readonly group: NotationGroup }): ReactElement => {
  if (group.fence === 'none') {
    const nodes = flattenTransparentGroups(group.body);
    const onlyNode = nodes[0];
    if (nodes.length === 1 && onlyNode !== undefined) {
      return (
        <NotationNodeMathmlView
          node={onlyNode}
          identifierMathVariant={identifierMathVariant}
          fractionStyle={fractionStyle}
        />
      );
    }
    return (
      <NotationMathmlView
        expression={group.body}
        identifierMathVariant={identifierMathVariant}
        fractionStyle={fractionStyle}
      />
    );
  }

  const [opening, closing] = fenceCharacters[group.fence];
  return (
    <mrow>
      <mo fence="true">{opening}</mo>
      <NotationMathmlView
        expression={group.body}
        identifierMathVariant={identifierMathVariant}
        fractionStyle={fractionStyle}
      />
      <mo fence="true">{closing}</mo>
    </mrow>
  );
};

export const NotationNodeMathmlView = ({
  node,
  identifierMathVariant,
  fractionStyle = 'stacked',
}: NotationNodeMathmlViewProps): ReactElement => {
  const renderNode = (child: NotationNode): ReactElement => (
    <NotationNodeMathmlView
      node={child}
      identifierMathVariant={identifierMathVariant}
      fractionStyle={fractionStyle}
    />
  );

  switch (node.kind) {
    case 'identifier':
      return <mi mathvariant={identifierMathVariant}>{node.value}</mi>;
    case 'number':
      return <mn>{node.value}</mn>;
    case 'operator':
      return <mo>{node.value}</mo>;
    case 'text':
      return <mtext>{node.value}</mtext>;
    case 'group':
      return (
        <NotationGroupMathmlView
          group={node}
          identifierMathVariant={identifierMathVariant}
          fractionStyle={fractionStyle}
        />
      );
    case 'fraction':
      if (fractionStyle === 'inline') {
        const denominator = renderNode(node.denominator);
        return (
          <mrow>
            {renderNode(node.numerator)}
            <mo lspace="0.06em" rspace="0.06em">
              /
            </mo>
            {needsInlineDenominatorParens(node.denominator) ? (
              <mrow>
                <mo fence="true">(</mo>
                {denominator}
                <mo fence="true">)</mo>
              </mrow>
            ) : (
              denominator
            )}
          </mrow>
        );
      }
      return (
        <mfrac>
          <mrow>{renderNode(node.numerator)}</mrow>
          <mrow>{renderNode(node.denominator)}</mrow>
        </mfrac>
      );
    case 'subscript':
      return (
        <msub>
          {renderNode(node.base)}
          {renderNode(node.subscript)}
        </msub>
      );
    case 'superscript':
      return (
        <msup>
          {renderNode(node.base)}
          {renderNode(node.superscript)}
        </msup>
      );
    case 'subsup':
      return (
        <msubsup>
          {renderNode(node.base)}
          {renderNode(node.subscript)}
          {renderNode(node.superscript)}
        </msubsup>
      );
    case 'overbar':
      return (
        <mover accent="true">
          {renderNode(node.base)}
          <mo
            className="cso-overbar-rule"
            form="postfix"
            lspace="0"
            rspace="0"
            stretchy={isSingleGlyphBase(node.base) ? 'false' : 'true'}
          >
            {'‾'}
          </mo>
        </mover>
      );
    default:
      return assertNever(node);
  }
};
