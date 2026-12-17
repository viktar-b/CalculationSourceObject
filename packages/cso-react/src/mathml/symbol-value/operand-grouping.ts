import {
  getSymbolById,
  type SheetDocument,
  type SheetLiteral,
  type SheetValueNode,
} from '@cs-object/core';
import { parseScientific } from '../scientific.tsx';
import { displayedLiteralDraft } from './literal-display.ts';

interface OperandDisplayInput {
  readonly sheet: SheetDocument;
  readonly node: SheetValueNode;
  readonly numerical: boolean;
  readonly literalsAsDrafts: boolean;
}

interface ExplicitOperandGroupInput extends OperandDisplayInput {
  readonly parentFunctionId: Extract<
    SheetValueNode,
    { kind: 'function' }
  >['functionId'];
  readonly argumentIndex: number;
}

const resolveDisplayedOperand = ({
  sheet,
  node,
  numerical,
  literalsAsDrafts,
}: OperandDisplayInput): {
  readonly literal: SheetLiteral | undefined;
  readonly draft: string | undefined;
} => {
  switch (node.kind) {
    case 'literal':
      return {
        draft: displayedLiteralDraft({ node, literalsAsDrafts }),
        literal: node.value,
      };
    case 'symbol':
      return {
        draft: undefined,
        literal: numerical
          ? getSymbolById(sheet, node.symbolId)?.valueTree.result
          : undefined,
      };
    case 'function':
      return { draft: undefined, literal: undefined };
    default: {
      const exhaustive: never = node;
      return exhaustive;
    }
  }
};

const isNegativeDraft = (draft: string): boolean => {
  const trimmed = draft.trim();
  return (
    /^[\u2212-]/u.test(trimmed) && !/^[\u2212-]0+(?:\.0+)?$/u.test(trimmed)
  );
};

export const isNegativeOperand = (input: OperandDisplayInput): boolean => {
  if (input.node.kind === 'function') {
    return input.node.functionId === 'fg.uminus';
  }
  const { literal, draft } = resolveDisplayedOperand(input);
  return draft !== undefined
    ? isNegativeDraft(draft)
    : literal?.kind === 'number' && literal.value < 0;
};

export const requiresExplicitOperandGroup = ({
  sheet,
  node,
  numerical,
  literalsAsDrafts,
  parentFunctionId,
  argumentIndex,
}: ExplicitOperandGroupInput): boolean => {
  const operand = { sheet, node, numerical, literalsAsDrafts };
  const { literal, draft } = resolveDisplayedOperand(operand);
  const negative = isNegativeOperand(operand);
  const abs =
    draft === undefined &&
    literal?.kind === 'number' &&
    literal.numericKind !== 'int'
      ? Math.abs(literal.value)
      : undefined;
  const scientific =
    (draft !== undefined && parseScientific(draft.trim()) !== null) ||
    (abs !== undefined && (abs >= 1_000_000 || (abs > 0 && abs < 0.0001)));
  const isZeroArgPi =
    node.kind === 'function' &&
    node.functionId === 'fg.pi' &&
    node.argKeys.length === 0;

  return (
    ((parentFunctionId === 'fg.and' || parentFunctionId === 'fg.or') &&
      node.kind === 'function' &&
      node.functionId === 'fg.xor') ||
    (argumentIndex === 0 &&
      !isZeroArgPi &&
      ((parentFunctionId === 'fg.pow' &&
        (node.kind === 'function' || negative || scientific)) ||
        (parentFunctionId === 'fg.uminus' && node.kind === 'function'))) ||
    (argumentIndex >= 1 &&
      (parentFunctionId === 'fg.add' ||
        parentFunctionId === 'fg.multiply' ||
        parentFunctionId === 'fg.subtract') &&
      negative)
  );
};
