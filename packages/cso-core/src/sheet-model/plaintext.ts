import type {
  CalculationSourceLiteral,
  CalculationSourceValueNode,
  CalculationSourceValueTree,
} from '../calculation-source/object-schema.ts';
import type { NumericKind } from '../contracts/numbers.ts';
import { assertNever } from '../shared/assertNever.ts';
import {
  type SheetFunctionSpec,
  SheetOperatorPriority,
  sheetFunctionSpecsById,
} from './functions.ts';

export const PlaintextPrecedence = {
  Conditional: 1,
  LogicalOr: 2,
  LogicalAnd: 3,
  LogicalNot: 4,
  Compare: 5,
  LogicalXor: 6,
  AddSubtract: 7,
  MultiplyDivide: 8,
  Unary: 9,
  Exponentiation: 10,
  Call: 11,
  Atom: 12,
} as const;

export type PlaintextPrecedence =
  (typeof PlaintextPrecedence)[keyof typeof PlaintextPrecedence];

export interface PrecedencedText {
  readonly text: string;
  readonly precedence: number;
}

export const plaintextPrecedenceForOperator = (
  priority: SheetOperatorPriority,
): PlaintextPrecedence => {
  switch (priority) {
    case SheetOperatorPriority.LogicalOr:
      return PlaintextPrecedence.LogicalOr;
    case SheetOperatorPriority.LogicalAnd:
      return PlaintextPrecedence.LogicalAnd;
    case SheetOperatorPriority.Compare:
    case SheetOperatorPriority.Equality:
      return PlaintextPrecedence.Compare;
    case SheetOperatorPriority.AddSubtract:
      return PlaintextPrecedence.AddSubtract;
    case SheetOperatorPriority.MultiplyDivide:
      return PlaintextPrecedence.MultiplyDivide;
    case SheetOperatorPriority.Exponentiation:
      return PlaintextPrecedence.Exponentiation;
    default:
      return assertNever(priority);
  }
};

export const parenthesizeExpression = (
  expression: PrecedencedText,
  requiredPrecedence: number,
): string =>
  expression.precedence < requiredPrecedence
    ? `(${expression.text})`
    : expression.text;

export const parenthesizeBinaryOperand = ({
  expression,
  parentPrecedence,
  parenthesizeEqualPrecedence,
  parenthesizeLeadingMinus = false,
}: {
  readonly expression: PrecedencedText;
  readonly parentPrecedence: number;
  readonly parenthesizeEqualPrecedence: boolean;
  readonly parenthesizeLeadingMinus?: boolean;
}): string =>
  expression.precedence < parentPrecedence ||
  (parenthesizeEqualPrecedence && expression.precedence === parentPrecedence) ||
  (parenthesizeLeadingMinus && expression.text.startsWith('-'))
    ? `(${expression.text})`
    : expression.text;

export const formatPlaintextNumber = (
  value: number,
  numericKind?: NumericKind,
): string => {
  if (Object.is(value, -0)) {
    return numericKind === 'int' ? '0' : '-0.0';
  }
  return String(value);
};

export interface PlaintextFormatOptions {
  readonly mode: 'symbolic' | 'substituted';
  readonly resolveSymbol: (symbolId: string) => string;
  readonly branchMap?: ReadonlyMap<string, boolean>;
  readonly formatLiteral?: (
    literal: CalculationSourceLiteral,
    draft?: string,
  ) => string;
  readonly maxExpansions?: number;
}

const formatDefaultLiteral = (
  literal: CalculationSourceLiteral,
  mode: 'symbolic' | 'substituted',
  draft?: string,
): PrecedencedText => {
  switch (literal.kind) {
    case 'boolean':
      return {
        text: literal.value ? 'true' : 'false',
        precedence: PlaintextPrecedence.Atom,
      };
    case 'empty':
      return { text: 'None', precedence: PlaintextPrecedence.Atom };
    case 'string':
      return {
        text: JSON.stringify(literal.value),
        precedence: PlaintextPrecedence.Atom,
      };
    case 'number': {
      const text =
        mode === 'symbolic' && draft !== undefined && draft.length > 0
          ? draft
          : formatPlaintextNumber(literal.value, literal.numericKind);
      return {
        text,
        precedence: text.startsWith('-')
          ? PlaintextPrecedence.Unary
          : PlaintextPrecedence.Atom,
      };
    }
    default:
      return assertNever(literal);
  }
};

const requireArgCount = (
  functionId: string,
  args: readonly PrecedencedText[],
  expected: number,
): void => {
  if (args.length !== expected) {
    throw new Error(
      `Cannot format function '${functionId}' with ${args.length} args`,
    );
  }
};

const formatFunctionFromSpec = (
  spec: SheetFunctionSpec,
  args: readonly PrecedencedText[],
): PrecedencedText => {
  if (spec.operator) {
    const precedence = plaintextPrecedenceForOperator(spec.operator.priority);
    if (spec.operator.nary) {
      if (args.length === 0) {
        throw new Error(`Cannot format function '${spec.id}' with 0 args`);
      }
      if (args.length === 1) {
        return args[0];
      }
      return {
        text: args
          .map((arg) =>
            parenthesizeBinaryOperand({
              expression: arg,
              parentPrecedence: precedence,
              parenthesizeEqualPrecedence: false,
            }),
          )
          .join(` ${spec.operator.glyphPlaintext} `),
        precedence,
      };
    }
    requireArgCount(spec.id, args, 2);
    const [left, right] = args;
    const isArithmetic = precedence >= PlaintextPrecedence.AddSubtract;
    return {
      text: `${parenthesizeBinaryOperand({
        expression: left,
        parentPrecedence: precedence,
        parenthesizeEqualPrecedence:
          spec.operator.parenthesizeEqualLeft ?? false,
      })} ${spec.operator.glyphPlaintext} ${parenthesizeBinaryOperand({
        expression: right,
        parentPrecedence: precedence,
        parenthesizeEqualPrecedence:
          spec.operator.parenthesizeEqualRight ?? false,
        parenthesizeLeadingMinus: isArithmetic,
      })}`,
      precedence,
    };
  }

  switch (spec.plaintextKind) {
    case 'conditional': {
      requireArgCount(spec.id, args, 3);
      return {
        text: `${parenthesizeExpression(args[1], PlaintextPrecedence.Conditional + 1)} if ${parenthesizeExpression(args[0], PlaintextPrecedence.Conditional + 1)} else ${args[2].text}`,
        precedence: PlaintextPrecedence.Conditional,
      };
    }
    case 'unary-minus': {
      requireArgCount(spec.id, args, 1);
      const operand = args[0];
      const wrapped =
        operand.precedence < PlaintextPrecedence.Unary ||
        operand.text.startsWith('-')
          ? `(${operand.text})`
          : operand.text;
      return {
        text: `-${wrapped}`,
        precedence: PlaintextPrecedence.Unary,
      };
    }
    case 'logical-not': {
      requireArgCount(spec.id, args, 1);
      return {
        text: `not (${args[0].text})`,
        precedence: PlaintextPrecedence.LogicalNot,
      };
    }
    case 'logical-xor': {
      requireArgCount(spec.id, args, 2);
      return {
        text: `(${args[0].text}) xor (${args[1].text})`,
        precedence: PlaintextPrecedence.LogicalXor,
      };
    }
    case 'constant': {
      requireArgCount(spec.id, args, 0);
      return {
        text: spec.glyph,
        precedence: PlaintextPrecedence.Atom,
      };
    }
    case 'passthrough': {
      if (args.length === 0) {
        return { text: '', precedence: PlaintextPrecedence.Atom };
      }
      if (args.length === 1) {
        return args[0];
      }
      return {
        text: `(${args.map((arg) => arg.text).join(', ')})`,
        precedence: PlaintextPrecedence.Atom,
      };
    }
    case undefined:
      return {
        text: `${spec.glyph}(${args.map((arg) => arg.text).join(', ')})`,
        precedence: PlaintextPrecedence.Call,
      };
    default:
      return assertNever(spec.plaintextKind);
  }
};

export function formatValueTreePlaintext(
  valueTree: CalculationSourceValueTree,
  options: PlaintextFormatOptions,
): string {
  const nodeLookup = new Map<string, CalculationSourceValueNode>(
    valueTree.nodes.map((node) => [node.key, node]),
  );
  const rootNode = nodeLookup.get(valueTree.rootKey);
  if (!rootNode) {
    throw new Error(
      `Root node '${valueTree.rootKey}' does not resolve for plaintext formatting`,
    );
  }
  const maxExpansions =
    options.maxExpansions ?? Math.max(256, nodeLookup.size * 8);
  if (!Number.isFinite(maxExpansions) || maxExpansions < 0) {
    throw new Error(
      'maxExpansions must be a finite non-negative number for plaintext formatting',
    );
  }
  const active = new Set<string>();
  const budget = { remaining: maxExpansions };

  const formatLiteralNode = (
    literal: NonNullable<CalculationSourceValueNode['literal']>,
    draft?: string,
  ): PrecedencedText => {
    if (options.formatLiteral) {
      const text = options.formatLiteral(literal, draft);
      return {
        text,
        precedence: text.startsWith('-')
          ? PlaintextPrecedence.Unary
          : PlaintextPrecedence.Atom,
      };
    }
    return formatDefaultLiteral(literal, options.mode, draft);
  };

  const renderNode = (node: CalculationSourceValueNode): PrecedencedText => {
    if (active.has(node.key)) {
      throw new Error(
        `Cycle inside value tree at node '${node.key}' while formatting plaintext`,
      );
    }
    budget.remaining -= 1;
    if (!(budget.remaining >= 0)) {
      throw new Error(
        'Value tree exceeds maximum plaintext expansion limit due to shared nodes',
      );
    }

    switch (node.mode) {
      case 'LITERAL': {
        if (!node.literal) {
          return { text: 'None', precedence: PlaintextPrecedence.Atom };
        }
        return formatLiteralNode(node.literal, node.draft);
      }
      case 'SYMBOL': {
        const symbolId = node.symbol?.id;
        if (!symbolId) {
          throw new Error(
            `Symbol node '${node.key}' is missing a symbol reference`,
          );
        }
        const text = options.resolveSymbol(symbolId);
        return {
          text,
          precedence:
            options.mode === 'substituted' && text.startsWith('-')
              ? PlaintextPrecedence.Unary
              : PlaintextPrecedence.Atom,
        };
      }
      case 'FUNCTION': {
        const functionId = node.funcSpec?.id;
        if (!functionId) {
          throw new Error(
            `Function node '${node.key}' is missing a function spec`,
          );
        }
        const spec = sheetFunctionSpecsById.get(functionId);
        if (!spec) {
          throw new Error(`Cannot format unsupported function '${functionId}'`);
        }
        const argKeys = (node.funcArgs ?? []).map((arg) => arg.key);

        if (
          spec.plaintextKind === 'passthrough' &&
          argKeys.length === 0 &&
          node.result
        ) {
          return formatLiteralNode(node.result);
        }

        active.add(node.key);
        try {
          if (
            spec.plaintextKind === 'conditional' &&
            options.mode === 'substituted' &&
            options.branchMap !== undefined &&
            argKeys.length === 3
          ) {
            const taken = options.branchMap.get(node.key);
            if (taken !== undefined) {
              const chosenKey = argKeys[taken ? 1 : 2];
              const chosenNode = nodeLookup.get(chosenKey);
              if (!chosenNode) {
                throw new Error(
                  `Function argument '${chosenKey}' does not resolve for plaintext formatting`,
                );
              }
              return renderNode(chosenNode);
            }
          }

          const renderedArgs = argKeys.map((argKey) => {
            const argNode = nodeLookup.get(argKey);
            if (!argNode) {
              throw new Error(
                `Function argument '${argKey}' does not resolve for plaintext formatting`,
              );
            }
            return renderNode(argNode);
          });
          return formatFunctionFromSpec(spec, renderedArgs);
        } finally {
          active.delete(node.key);
        }
      }
      default:
        return assertNever(node.mode);
    }
  };

  return renderNode(rootNode).text;
}
