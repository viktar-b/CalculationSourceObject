import type { NumericKind } from '../contracts/numbers.ts';
import {
  getFunctionSpec,
  getValueFunctionGlyph,
  SheetOperatorPriority,
} from '../sheet-model/functions.ts';
import type { SheetSymbol, SheetValueNode } from '../sheet-model/schema.ts';
import {
  evaluateComparison,
  evaluateLogical,
  evaluateOperation,
  isPredicateOperation,
  resolveOperation,
  validateNumber,
} from './numeric.ts';

export type FormulaNode = {
  readonly key: string;
  readonly mode?: string;
  readonly draft?: unknown;
  readonly parameter?: unknown;
  readonly literal?: unknown;
  readonly symbol?: unknown;
  readonly ref?: unknown;
  readonly funcSpec?: unknown;
  readonly funcArgs?: unknown;
};

const argumentKeys = (node: FormulaNode): string[] | undefined => {
  if (!Array.isArray(node.funcArgs)) return undefined;
  const keys: string[] = [];
  for (const argument of node.funcArgs) {
    if (
      !argument ||
      typeof argument !== 'object' ||
      !('key' in argument) ||
      typeof argument.key !== 'string'
    ) {
      return undefined;
    }
    keys.push(argument.key);
  }
  return keys;
};

const functionId = (node: FormulaNode): string | undefined => {
  const spec = node.funcSpec;
  if (
    spec &&
    typeof spec === 'object' &&
    'id' in spec &&
    typeof spec.id === 'string'
  ) {
    return spec.id;
  }
  return undefined;
};

const symbolId = (node: FormulaNode): string | undefined => {
  const symbol = node.symbol;
  if (
    symbol &&
    typeof symbol === 'object' &&
    'id' in symbol &&
    typeof symbol.id === 'string'
  ) {
    return symbol.id;
  }
  return undefined;
};

const parameterName = (node: FormulaNode): string | undefined =>
  typeof node.parameter === 'string' && node.parameter.length > 0
    ? node.parameter
    : undefined;

const reference = (
  node: FormulaNode,
): { kind?: string; name?: string; call?: string; output?: string } => {
  const ref = node.ref;
  if (!ref || typeof ref !== 'object') return {};
  const record = ref as Record<string, unknown>;
  return {
    ...(typeof record.kind === 'string' ? { kind: record.kind } : {}),
    ...(typeof record.name === 'string' ? { name: record.name } : {}),
    ...(typeof record.call === 'string' ? { call: record.call } : {}),
    ...(typeof record.output === 'string' ? { output: record.output } : {}),
  };
};

/** Keep names distinct from call bindings and their public output names. */
const referenceKey = (node: FormulaNode): string | undefined => {
  if (node.mode === 'GIVEN_PARAMETER') {
    return parameterName(node);
  }
  const ref = reference(node);
  return ref.kind === 'output' && ref.call && ref.output
    ? JSON.stringify([ref.call, ref.output])
    : ref.kind === 'name'
      ? ref.name
      : undefined;
};

type TypedNumber = {
  readonly value: number;
  readonly numericKind?: NumericKind;
};

const literalValue = (node: FormulaNode): TypedNumber | undefined => {
  const literal = node.literal;
  if (
    literal &&
    typeof literal === 'object' &&
    'value' in literal &&
    typeof literal.value === 'number'
  ) {
    const numericKind =
      'numericKind' in literal &&
      (literal.numericKind === 'int' || literal.numericKind === 'float')
        ? literal.numericKind
        : undefined;
    return {
      value: literal.value,
      ...(numericKind === undefined ? {} : { numericKind }),
    };
  }
  return undefined;
};

const validatedNumber = (
  value: number | undefined,
  numericKind?: NumericKind,
): TypedNumber | undefined => {
  if (value === undefined) return undefined;
  const validated = validateNumber(value, numericKind);
  return validated.ok
    ? {
        value: validated.value,
        ...(validated.numericKind === undefined
          ? {}
          : { numericKind: validated.numericKind }),
      }
    : undefined;
};

const lookupNumber = (
  key: string | undefined,
  values: ReadonlyMap<string, number>,
  numericKinds?: ReadonlyMap<string, NumericKind>,
): TypedNumber | undefined => {
  if (key === undefined) return undefined;
  const value = values.get(key);
  if (value === undefined) return undefined;
  const numericKind = numericKinds?.get(key);
  return { value, ...(numericKind === undefined ? {} : { numericKind }) };
};

const withVisiting = <T>(
  visiting: Set<string>,
  key: string,
  onCycle: T,
  run: () => T,
): T => {
  if (visiting.has(key)) return onCycle;
  visiting.add(key);
  try {
    return run();
  } finally {
    visiting.delete(key);
  }
};

export type ReproducedBranch = {
  readonly nodeKey: string;
  readonly value: boolean;
  readonly usedKeys: readonly string[];
  readonly selectedKey: string;
};

const createPredicateEvaluator = (
  byKey: ReadonlyMap<string, FormulaNode>,
  visiting: Set<string>,
  resolveSymbol: (node: FormulaNode) => TypedNumber | undefined,
) => {
  const predicate = (key: string, used?: Set<string>): boolean | undefined =>
    withVisiting(visiting, key, undefined, () => {
      const node = byKey.get(key);
      if (node?.mode !== 'FUNCTION') return undefined;
      const operation = functionId(node);
      const keys = argumentKeys(node);
      if (!operation || !keys) return undefined;
      const resolved = resolveOperation(operation, keys.length);
      if (!resolved.ok) return undefined;
      used?.add(key);
      if (resolved.operation.kind === 'logical') {
        return evaluateLogical(resolved.operation.operator, keys, (argument) =>
          predicate(argument, used),
        );
      }
      if (resolved.operation.kind !== 'comparison') return undefined;
      const left = numberValue(keys[0], used);
      if (left === undefined) return undefined;
      const right = numberValue(keys[1], used);
      if (right === undefined) return undefined;
      const compared = evaluateComparison(operation, left.value, right.value);
      return typeof compared === 'boolean' ? compared : undefined;
    });

  const numberValue = (
    key: string,
    used?: Set<string>,
  ): TypedNumber | undefined =>
    withVisiting(visiting, key, undefined, () => {
      const node = byKey.get(key);
      if (!node?.mode) return undefined;
      used?.add(key);
      if (node.mode === 'LITERAL') {
        const literal = literalValue(node);
        return literal
          ? validatedNumber(literal.value, literal.numericKind)
          : undefined;
      }
      if (node.mode === 'SYMBOL' || node.mode === 'GIVEN_PARAMETER') {
        const resolved = resolveSymbol(node);
        return resolved
          ? validatedNumber(resolved.value, resolved.numericKind)
          : undefined;
      }
      if (node.mode !== 'FUNCTION') return undefined;
      const operation = functionId(node);
      const keys = argumentKeys(node);
      if (!operation || !keys) return undefined;
      const resolved = resolveOperation(operation, keys.length);
      if (!resolved.ok) return undefined;
      if (resolved.operation.kind === 'conditional') {
        const selected = predicate(keys[0], used);
        if (selected === undefined) return undefined;
        return numberValue(keys[selected ? 1 : 2], used);
      }
      if (resolved.operation.kind !== 'numeric') return undefined;
      const values: number[] = [];
      const kinds: (NumericKind | undefined)[] = [];
      for (const argument of keys) {
        const operand = numberValue(argument, used);
        if (operand === undefined) return undefined;
        values.push(operand.value);
        kinds.push(operand.numericKind);
      }
      const result = evaluateOperation(operation, values, kinds);
      return result.ok
        ? {
            value: result.value,
            ...(result.numericKind === undefined
              ? {}
              : { numericKind: result.numericKind }),
          }
        : undefined;
    });

  return { predicate };
};

export function reproduceBranches(
  nodes: readonly FormulaNode[],
  rootKey: string,
  values: ReadonlyMap<string, number>,
  numericKinds?: ReadonlyMap<string, NumericKind>,
): ReproducedBranch[] | undefined {
  const byKey = new Map(nodes.map((node) => [node.key, node]));
  const visiting = new Set<string>();
  const branches: ReproducedBranch[] = [];
  const { predicate } = createPredicateEvaluator(byKey, visiting, (node) =>
    lookupNumber(symbolId(node), values, numericKinds),
  );
  const visit = (key: string): boolean =>
    withVisiting(visiting, key, false, () => {
      const node = byKey.get(key);
      if (!node?.mode) return false;
      if (node.mode === 'LITERAL' || node.mode === 'SYMBOL') return true;
      if (node.mode !== 'FUNCTION') return false;
      const operation = functionId(node);
      const keys = argumentKeys(node);
      if (!keys) return false;
      if (operation === 'fg.cnd') {
        if (!resolveOperation(operation, keys.length).ok) return false;
        const used = new Set<string>();
        const selected = predicate(keys[0], used);
        if (selected === undefined) return false;
        const chosen = keys[selected ? 1 : 2];
        if (!markEvaluated(chosen, used)) return false;
        used.add(key);
        branches.push({
          nodeKey: key,
          value: selected,
          usedKeys: [...used].sort(),
          selectedKey: chosen,
        });
        return true;
      }
      return keys.every((argument) => visit(argument));
    });
  const markEvaluated = (key: string, used: Set<string>): boolean =>
    withVisiting(visiting, key, false, () => {
      const node = byKey.get(key);
      if (!node?.mode) return false;
      if (node.mode === 'LITERAL' || node.mode === 'SYMBOL') {
        used.add(key);
        return true;
      }
      if (node.mode !== 'FUNCTION') return false;
      const keys = argumentKeys(node);
      if (!keys) return false;
      if (functionId(node) === 'fg.cnd') {
        if (!resolveOperation('fg.cnd', keys.length).ok) return false;
        const nested = new Set<string>();
        const selected = predicate(keys[0], nested);
        if (selected === undefined) return false;
        const chosen = keys[selected ? 1 : 2];
        if (!markEvaluated(chosen, nested)) return false;
        nested.add(key);
        branches.push({
          nodeKey: key,
          value: selected,
          usedKeys: [...nested].sort(),
          selectedKey: chosen,
        });
        for (const item of nested) used.add(item);
        return true;
      }
      used.add(key);
      return keys.every((argument) => markEvaluated(argument, used));
    });
  return visit(rootKey) ? branches : undefined;
}

const sheetNodesToFormulaNodes = (
  nodes: readonly SheetValueNode[],
): FormulaNode[] =>
  nodes.map((node): FormulaNode => {
    if (node.kind === 'literal') {
      return {
        key: node.key,
        mode: 'LITERAL',
        ...(node.value.kind === 'number'
          ? {
              literal: {
                value: node.value.value,
                ...(node.value.numericKind === undefined
                  ? {}
                  : { numericKind: node.value.numericKind }),
              },
            }
          : {}),
      };
    }
    if (node.kind === 'symbol') {
      return {
        key: node.key,
        mode: 'SYMBOL',
        symbol: { id: node.symbolId },
      };
    }
    return {
      key: node.key,
      mode: 'FUNCTION',
      funcSpec: { id: node.functionId },
      funcArgs: node.argKeys.map((key) => ({ key })),
    };
  });

const sheetSymbolValues = (
  symbols: readonly SheetSymbol[],
): {
  readonly values: Map<string, number>;
  readonly numericKinds: Map<string, NumericKind>;
} => {
  const values = new Map<string, number>();
  const numericKinds = new Map<string, NumericKind>();
  for (const symbol of symbols) {
    if (symbol.valueTree.result.kind !== 'number') continue;
    values.set(symbol.id, symbol.valueTree.result.value);
    if (symbol.valueTree.result.numericKind !== undefined) {
      numericKinds.set(symbol.id, symbol.valueTree.result.numericKind);
    }
  }
  return { values, numericKinds };
};

export function reproduceSheetBranches(
  nodes: readonly SheetValueNode[],
  rootKey: string,
  symbols: readonly SheetSymbol[],
): ReproducedBranch[] | undefined {
  const { values, numericKinds } = sheetSymbolValues(symbols);
  return reproduceBranches(
    sheetNodesToFormulaNodes(nodes),
    rootKey,
    values,
    numericKinds,
  );
}

export type SheetSymbolDependencies = {
  readonly referenced: readonly string[];
  readonly used: readonly string[] | undefined;
};

export function collectSheetSymbolDependencies(
  nodes: readonly SheetValueNode[],
  rootKey: string,
  symbols: readonly SheetSymbol[],
): SheetSymbolDependencies {
  const formulaNodes = sheetNodesToFormulaNodes(nodes);
  const { values, numericKinds } = sheetSymbolValues(symbols);
  return {
    referenced: referencedSymbolIds(formulaNodes, rootKey),
    used: usedSymbolIds(formulaNodes, rootKey, values, numericKinds),
  };
}

export function reproducePredicate(
  nodes: readonly FormulaNode[],
  rootKey: string,
  values: ReadonlyMap<string, number>,
  numericKinds?: ReadonlyMap<string, NumericKind>,
): { value: boolean; usedKeys: readonly string[] } | undefined {
  const byKey = new Map(nodes.map((node) => [node.key, node]));
  const used = new Set<string>();
  const { predicate } = createPredicateEvaluator(
    byKey,
    new Set<string>(),
    (node) => lookupNumber(referenceKey(node), values, numericKinds),
  );
  const value = predicate(rootKey, used);
  return value === undefined
    ? undefined
    : { value, usedKeys: [...used].sort() };
}

const usedDependencies = (
  nodes: readonly FormulaNode[],
  rootKey: string,
  identify: (node: FormulaNode) => string | undefined,
  measure: (node: FormulaNode) => TypedNumber | undefined,
): readonly string[] | undefined => {
  const byKey = new Map(nodes.map((node) => [node.key, node]));
  const visiting = new Set<string>();
  const dependencies = new Set<string>();
  const { predicate } = createPredicateEvaluator(byKey, visiting, (node) => {
    const identity = identify(node);
    if (identity === undefined) return undefined;
    dependencies.add(identity);
    return measure(node);
  });
  const visit = (key: string): boolean => {
    if (visiting.has(key)) return false;
    const node = byKey.get(key);
    if (!node?.mode) return false;
    if (node.mode === 'LITERAL') return true;
    if (node.mode === 'SYMBOL' || node.mode === 'GIVEN_PARAMETER') {
      const identity = identify(node);
      if (identity === undefined) return false;
      dependencies.add(identity);
      return true;
    }
    if (node.mode !== 'FUNCTION') return false;
    const operation = functionId(node);
    const keys = argumentKeys(node);
    if (!keys) return false;
    if (operation && isPredicateOperation(operation)) {
      return predicate(key) !== undefined;
    }
    return withVisiting(visiting, key, false, () => {
      if (operation === 'fg.cnd') {
        if (!resolveOperation(operation, keys.length).ok) return false;
        const selected = predicate(keys[0]);
        if (selected === undefined) return false;
        return visit(keys[selected ? 1 : 2]);
      }
      return keys.every((argument) => visit(argument));
    });
  };
  return visit(rootKey) ? [...dependencies] : undefined;
};

const referencedDependencies = (
  nodes: readonly FormulaNode[],
  rootKey: string,
  identify: (node: FormulaNode) => string | undefined,
): string[] => {
  const byKey = new Map(nodes.map((node) => [node.key, node]));
  const seen = new Set<string>();
  const dependencies = new Set<string>();
  const stack = [rootKey];
  while (stack.length > 0) {
    const key = stack.pop();
    if (key === undefined || seen.has(key)) continue;
    seen.add(key);
    const node = byKey.get(key);
    if (!node) continue;
    if (node.mode === 'SYMBOL' || node.mode === 'GIVEN_PARAMETER') {
      const identity = identify(node);
      if (identity !== undefined) dependencies.add(identity);
      continue;
    }
    if (node.mode === 'FUNCTION') {
      for (const argument of argumentKeys(node) ?? []) stack.push(argument);
    }
  }
  return [...dependencies];
};

export function usedSymbolIds(
  nodes: readonly FormulaNode[],
  rootKey: string,
  values: ReadonlyMap<string, number>,
  numericKinds?: ReadonlyMap<string, NumericKind>,
): readonly string[] | undefined {
  return usedDependencies(nodes, rootKey, symbolId, (node) =>
    lookupNumber(symbolId(node), values, numericKinds),
  );
}

export function referencedSymbolIds(
  nodes: readonly FormulaNode[],
  rootKey: string,
): readonly string[] {
  return referencedDependencies(nodes, rootKey, symbolId);
}

export function usedReferenceNames(
  nodes: readonly FormulaNode[],
  rootKey: string,
  values: ReadonlyMap<string, number>,
  numericKinds?: ReadonlyMap<string, NumericKind>,
): readonly string[] | undefined {
  return usedDependencies(nodes, rootKey, referenceKey, (node) =>
    lookupNumber(referenceKey(node), values, numericKinds),
  );
}

export function referencedReferenceNames(
  nodes: readonly FormulaNode[],
  rootKey: string,
): readonly string[] {
  return referencedDependencies(nodes, rootKey, referenceKey);
}

const formatBranchLabel = (
  nodes: readonly FormulaNode[],
  glyphs: ReadonlyMap<string, string>,
  key: string,
  preserveRawFunctionIds: boolean,
): string | undefined => {
  const byKey = new Map(nodes.map((node) => [node.key, node]));
  const visiting = new Set<string>();
  const walk = (nodeKey: string): string | undefined =>
    withVisiting(visiting, nodeKey, undefined, () => {
      const node = byKey.get(nodeKey);
      if (!node?.mode) return undefined;
      if (node.mode === 'LITERAL') {
        const draft = node.draft;
        return String(draft ?? literalValue(node)?.value ?? '');
      }
      if (node.mode === 'SYMBOL') {
        const ref = reference(node);
        if (ref.kind === 'output' && ref.call && ref.output) {
          return `${ref.call}.${ref.output}`;
        }
        const name = ref.name ?? ref.output;
        return name ? (glyphs.get(name) ?? name) : undefined;
      }
      if (node.mode === 'GIVEN_PARAMETER') {
        const name = parameterName(node);
        return name ? (glyphs.get(name) ?? name) : undefined;
      }
      if (node.mode !== 'FUNCTION') return undefined;
      const operation = functionId(node);
      const keys = argumentKeys(node);
      if (!operation || !keys) return undefined;
      const rendered = keys.map((argument) => walk(argument));
      if (rendered.some((item) => item === undefined)) return undefined;
      const text = rendered as string[];
      if (operation === 'fg.cnd') {
        return text.length === 3
          ? `(${text[1]} if ${text[0]} else ${text[2]})`
          : undefined;
      }
      if (operation === 'fg.and' || operation === 'fg.or') {
        return text.length >= 2
          ? `(${text.join(operation === 'fg.and' ? ' and ' : ' or ')})`
          : undefined;
      }
      if (operation === 'fg.not') {
        return text.length === 1 ? `not (${text[0]})` : undefined;
      }
      if (operation === 'fg.xor') {
        return text.length === 2
          ? `((${text[0]}) xor (${text[1]}))`
          : undefined;
      }
      if (operation === 'fg.uminus') {
        return text.length === 1 ? `-${text[0]}` : undefined;
      }
      const spec = getFunctionSpec(operation);
      if (spec?.operator && !spec.operator.nary) {
        if (text.length !== 2) return undefined;
        if (
          spec.operator.priority === SheetOperatorPriority.Compare ||
          spec.operator.priority === SheetOperatorPriority.Equality
        ) {
          return `${text[0]} ${spec.operator.glyphPlaintext} ${text[1]}`;
        }
        const operatorGlyph =
          operation === 'fg.pow' ? '^' : spec.operator.glyphPlaintext;
        return `(${text[0]} ${operatorGlyph} ${text[1]})`;
      }
      if (preserveRawFunctionIds) {
        return `${operation}(${text.join(', ')})`;
      }
      if (spec?.plaintextKind === 'constant' && text.length === 0) {
        return spec.glyph;
      }
      if (spec?.plaintextKind === 'passthrough') {
        if (text.length === 0) return '';
        if (text.length === 1) return text[0];
        return `(${text.join(', ')})`;
      }
      return `${getValueFunctionGlyph(operation)}(${text.join(', ')})`;
    });
  return walk(key);
};

export function branchLabel(
  nodes: readonly FormulaNode[],
  glyphs: ReadonlyMap<string, string>,
  key: string,
): string | undefined {
  return formatBranchLabel(nodes, glyphs, key, false);
}

/**
 * Legacy branch-label format matching Python `_formula_text`, retained solely
 * so `ExecutionPayloadSchema` accepts captures written with raw `fg.*(...)`
 * function IDs alongside clean `branchLabel` strings.
 */
export function legacyBranchLabel(
  nodes: readonly FormulaNode[],
  glyphs: ReadonlyMap<string, string>,
  key: string,
): string | undefined {
  return formatBranchLabel(nodes, glyphs, key, true);
}
