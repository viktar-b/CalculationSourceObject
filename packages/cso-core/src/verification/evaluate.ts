import {
  type CalculationSourceLiteral,
  type CalculationSourceSymbol,
  type CalculationSourceValueNode,
  collectCsoSymbols,
} from '../calculation-source/object-schema.ts';
import {
  DEFAULT_RELATIVE_TOLERANCE,
  type Diagnostic,
  type NodeAddress,
  SourceSpanSchema,
} from '../contracts/common.ts';
import type {
  ExecutionPayload,
  InputBinding,
  Invocation,
  SymbolDefinition,
} from '../contracts/execution.ts';
import type { NumericKind } from '../contracts/numbers.ts';
import {
  type NumericResult,
  type ResolvedOperation,
  evaluateResolvedOperation,
  resolveOperation,
  validateNumber,
  type ValueRole,
} from '../semantics/numeric.ts';

export type EvaluationResult =
  | {
      readonly ok: true;
      readonly value: number;
      readonly numericKind?: NumericKind;
      readonly exact?: boolean;
      readonly deterministic?: boolean;
      readonly additiveScale?: number;
    }
  | { readonly ok: false; readonly diagnostics: readonly Diagnostic[] };

export type EvaluationFailure = Extract<
  EvaluationResult,
  { readonly ok: false }
>;

export interface FormulaGraph {
  readonly symbol: CalculationSourceSymbol;
  readonly definition: SymbolDefinition;
  readonly invocation: Invocation;
  readonly nodes: ReadonlyMap<string, CalculationSourceValueNode>;
}

export interface ExternalOutputAuthority {
  readonly value: number;
  readonly numericKind?: NumericKind;
}

export interface FormulaRowOverlay {
  readonly inputBindingsByInvocation: ReadonlyMap<
    string,
    ReadonlyMap<string, InputBinding>
  >;
  readonly rootLiteralOverrides?: ReadonlyMap<
    string,
    CalculationSourceLiteral | null
  >;
  readonly externalOutputValues?: ReadonlyMap<string, ExternalOutputAuthority>;
  readonly structuralFailuresOverride?: ReadonlyMap<string, EvaluationFailure>;
}

export interface FormulaEvaluator {
  readonly graphs: ReadonlyMap<string, FormulaGraph>;
  evaluate(address: NodeAddress): EvaluationResult;
  evaluateSymbol(symbolId: string): EvaluationResult;
  location(address: NodeAddress): Diagnostic['location'];
  callChain(
    invocationId: string,
  ): readonly NonNullable<Diagnostic['location']>[];
  bindRow(overlay: FormulaRowOverlay): void;
  resetRow(): void;
  readonly hasBaseStructuralFailures: boolean;
  computeStructuralFailuresForCurrentRow(): ReadonlyMap<
    string,
    EvaluationFailure
  >;
}

const VISITING = Symbol('visiting');
type EvaluationSlot = EvaluationResult | typeof VISITING;

type StructureState =
  | { readonly kind: 'visiting' }
  | { readonly kind: 'resolved'; readonly role: ValueRole }
  | { readonly kind: 'failed'; readonly diagnostics: readonly Diagnostic[] };

interface CompiledNode {
  readonly node: CalculationSourceValueNode;
  readonly index: number;
  readonly isRoot: boolean;
  readonly location: NonNullable<Diagnostic['location']>;
  readonly resolvedOp: ResolvedOperation | undefined;
  readonly isDeterministicOp: boolean;
  readonly scratchOperands: number[] | undefined;
  readonly scratchScales: (number | undefined)[] | undefined;
  readonly scratchDeterministic: boolean[] | undefined;
  readonly scratchKinds: (NumericKind | undefined)[] | undefined;
  argNodes: readonly (CompiledNode | undefined)[] | undefined;
  targetGraph: CompiledGraph | undefined;
}

interface CompiledGraph extends FormulaGraph {
  readonly symbolIndex: number;
  readonly rootCompiledNode: CompiledNode | undefined;
  readonly compiledNodes: ReadonlyMap<string, CompiledNode>;
  formulaRootCompiledNode: CompiledNode | undefined;
}

const addressKey = ({ symbolId, nodeKey }: NodeAddress): string =>
  JSON.stringify([symbolId, nodeKey]);

const failure = (...diagnostics: Diagnostic[]): EvaluationFailure => ({
  ok: false,
  diagnostics,
});

const invocationCallChain = (
  invocationId: string,
  invocations: ReadonlyMap<string, Invocation>,
): readonly NonNullable<Diagnostic['location']>[] => {
  const reversed: NonNullable<Diagnostic['location']>[] = [];
  const visited = new Set<string>();
  let invocation = invocations.get(invocationId);

  while (
    invocation !== undefined &&
    'parentInvocationId' in invocation &&
    !visited.has(invocation.id)
  ) {
    visited.add(invocation.id);
    reversed.push(invocation.callSite);
    invocation = invocations.get(invocation.parentInvocationId);
  }

  return reversed.reverse();
};

const graphNodeLocation = (
  graph: FormulaGraph,
  nodeKey: string,
): NonNullable<Diagnostic['location']> => {
  const metadataLocation = graph.nodes.get(nodeKey)?.metadata?.location;
  const parsed = SourceSpanSchema.safeParse(metadataLocation);
  return parsed.success ? parsed.data : graph.definition.definitionLocation;
};

// Operations that are bit-for-bit identical between CPython and ECMAScript on
// finite IEEE-754 operands (exact or mandated round-to-nearest-even).
const deterministicOperations = new Set([
  'fg.add',
  'fg.subtract',
  'fg.multiply',
  'fg.divide',
  'fg.sqrt',
  'fg.uminus',
  'fg.abs',
  'fg.min',
  'fg.max',
  'fg.floor',
  'fg.ceil',
  'fg.round',
  'fg.pi',
]);

export const computeAdditiveScale = (
  functionId: string,
  operands: readonly number[],
  operandScales: readonly (number | undefined)[],
  operandExact: readonly boolean[],
  resultValue: number,
  resultKind?: NumericKind,
): number | undefined => {
  if (resultKind === 'int' || !Number.isFinite(resultValue)) return undefined;
  const magnitude = Math.abs(resultValue);
  let candidate: number | undefined;
  switch (functionId) {
    case 'fg.add':
    case 'fg.subtract':
      if (!operandExact[0] || !operandExact[1]) {
        candidate = Math.max(
          Math.abs(operands[0]),
          Math.abs(operands[1]),
          operandScales[0] ?? 0,
          operandScales[1] ?? 0,
        );
      }
      break;
    case 'fg.uminus':
    case 'fg.abs':
      candidate = operandScales[0];
      break;
    case 'fg.multiply': {
      const [leftScale, rightScale] = operandScales;
      if (leftScale !== undefined || rightScale !== undefined) {
        const left = Math.abs(operands[0]);
        const right = Math.abs(operands[1]);
        const leftLinear = (leftScale ?? left) * right;
        const rightLinear = left * (rightScale ?? right);
        if (Number.isFinite(leftLinear) && Number.isFinite(rightLinear)) {
          candidate = Math.max(leftLinear, rightLinear);
          if (
            leftScale !== undefined &&
            rightScale !== undefined &&
            leftScale > 0 &&
            rightScale > 0
          ) {
            const cross =
              DEFAULT_RELATIVE_TOLERANCE *
              Math.max(leftScale, rightScale) *
              Math.min(leftScale, rightScale);
            if (Number.isFinite(cross)) {
              candidate = Math.max(candidate, cross);
            }
          }
        }
      }
      break;
    }
    case 'fg.divide': {
      const numeratorScale = operandScales[0];
      if (numeratorScale !== undefined) {
        candidate = numeratorScale / Math.abs(operands[1]);
      }
      break;
    }
    case 'fg.min':
    case 'fg.max': {
      let widest: number | undefined;
      for (let index = 0; index < operands.length; index++) {
        const scale = operandScales[index];
        if (scale === undefined) continue;
        if (
          Math.abs(operands[index] - resultValue) <=
          DEFAULT_RELATIVE_TOLERANCE * scale
        ) {
          widest = widest === undefined ? scale : Math.max(widest, scale);
        }
      }
      candidate = widest;
      break;
    }
    default:
      return undefined;
  }
  if (
    candidate === undefined ||
    !Number.isFinite(candidate) ||
    candidate <= magnitude
  ) {
    return undefined;
  }
  return candidate;
};

export const createFormulaEvaluator = (
  execution: ExecutionPayload,
): FormulaEvaluator => {
  const invocations = new Map<string, Invocation>();
  const staticBindingsByInvocation = new Map<
    string,
    Map<string, InputBinding>
  >();
  const definitions = new Map<
    string,
    {
      readonly definition: SymbolDefinition;
      readonly invocation: Invocation;
    }
  >();

  for (const invocation of execution.invocations) {
    invocations.set(invocation.id, invocation);
    const bindings = new Map<string, InputBinding>();
    for (const binding of invocation.inputBindings) {
      if (!bindings.has(binding.parameterName)) {
        bindings.set(binding.parameterName, binding);
      }
    }
    staticBindingsByInvocation.set(invocation.id, bindings);
    for (const definition of invocation.symbols) {
      definitions.set(definition.symbolId, { definition, invocation });
    }
  }

  const callChainsByInvocation = new Map<
    string,
    readonly NonNullable<Diagnostic['location']>[]
  >();
  for (const invocation of execution.invocations) {
    callChainsByInvocation.set(
      invocation.id,
      invocationCallChain(invocation.id, invocations),
    );
  }

  const staticExternalOutputsBySymbolId = new Map<
    string,
    ExternalOutputAuthority
  >();
  if (execution.externalCalls !== undefined) {
    for (const call of execution.externalCalls) {
      for (const output of call.outputs) {
        const owner = definitions.get(output.symbolId);
        if (
          owner?.definition.kind === 'externalResult' &&
          owner.definition.externalCallId === call.id &&
          owner.definition.outputName === output.name
        ) {
          staticExternalOutputsBySymbolId.set(
            output.symbolId,
            output.numericKind === undefined
              ? { value: output.value }
              : { value: output.value, numericKind: output.numericKind },
          );
        }
      }
    }
  }

  const compiledGraphs = new Map<string, CompiledGraph>();
  const graphs = new Map<string, FormulaGraph>();
  let symbolCount = 0;
  let totalNodeCount = 0;

  for (const symbol of collectCsoSymbols(execution.cso)) {
    const owner = definitions.get(symbol.id);
    if (owner === undefined) {
      continue;
    }
    const nodes = new Map<string, CalculationSourceValueNode>();
    const compiledNodes = new Map<string, CompiledNode>();
    const symbolIndex = symbolCount;
    symbolCount += 1;
    let rootCompiledNode: CompiledNode | undefined;
    for (const node of symbol.valueTree.nodes) {
      nodes.set(node.key, node);
      const nodeIndex = totalNodeCount;
      totalNodeCount += 1;
      const isRoot = node.key === symbol.valueTree.rootKey;
      const metadataLocation = node.metadata?.location;
      const parsedLocation = SourceSpanSchema.safeParse(metadataLocation);
      const location = parsedLocation.success
        ? parsedLocation.data
        : owner.definition.definitionLocation;
      const resolvedOp =
        node.mode === 'FUNCTION' &&
        node.funcSpec != null &&
        node.funcArgs !== undefined
          ? resolveOperation(node.funcSpec.id, node.funcArgs.length)
          : undefined;
      const argCount =
        node.mode === 'FUNCTION' && node.funcArgs !== undefined
          ? node.funcArgs.length
          : -1;
      const compiledNode: CompiledNode = {
        node,
        index: nodeIndex,
        isRoot,
        location,
        resolvedOp,
        isDeterministicOp:
          node.funcSpec != null &&
          deterministicOperations.has(node.funcSpec.id),
        scratchOperands: argCount >= 0 ? new Array<number>(argCount) : undefined,
        scratchScales:
          argCount >= 0 ? new Array<number | undefined>(argCount) : undefined,
        scratchDeterministic:
          argCount >= 0 ? new Array<boolean>(argCount) : undefined,
        scratchKinds:
          argCount >= 0
            ? new Array<NumericKind | undefined>(argCount)
            : undefined,
        argNodes: undefined,
        targetGraph: undefined,
      };
      if (isRoot) {
        rootCompiledNode = compiledNode;
      }
      compiledNodes.set(node.key, compiledNode);
    }
    const graph: CompiledGraph = {
      symbol,
      definition: owner.definition,
      invocation: owner.invocation,
      nodes,
      symbolIndex,
      rootCompiledNode,
      compiledNodes,
      formulaRootCompiledNode: undefined,
    };
    compiledGraphs.set(symbol.id, graph);
    graphs.set(symbol.id, graph);
  }

  // Link direct references between compiled nodes and target symbol graphs once.
  for (const graph of compiledGraphs.values()) {
    if (graph.definition.kind === 'formula') {
      const targetGraph = compiledGraphs.get(graph.definition.address.symbolId);
      if (targetGraph === graph) {
        graph.formulaRootCompiledNode = graph.compiledNodes.get(
          graph.definition.address.nodeKey,
        );
      }
    }
    for (const compiledNode of graph.compiledNodes.values()) {
      const node = compiledNode.node;
      if (node.mode === 'SYMBOL' && node.symbol != null) {
        compiledNode.targetGraph = compiledGraphs.get(node.symbol.id);
      } else if (node.mode === 'FUNCTION' && node.funcArgs !== undefined) {
        compiledNode.argNodes = node.funcArgs.map((arg) =>
          graph.compiledNodes.get(arg.key),
        );
      }
    }
  }

  const nodeStates: (EvaluationSlot | undefined)[] = new Array(
    totalNodeCount,
  ).fill(undefined);
  const symbolStates: (EvaluationSlot | undefined)[] = new Array(
    symbolCount,
  ).fill(undefined);
  const unknownNodeStates = new Map<string, EvaluationSlot>();
  const unknownSymbolStates = new Map<string, EvaluationSlot>();
  const activeStack: NodeAddress[] = [];
  let activeRow: FormulaRowOverlay | undefined;

  const nodeLocation = (
    graph: CompiledGraph,
    nodeKey: string,
  ): NonNullable<Diagnostic['location']> =>
    graph.compiledNodes.get(nodeKey)?.location ??
    graphNodeLocation(graph, nodeKey);

  const diagnostic = ({
    address,
    code,
    message,
    relatedLocations,
    valueDisplay,
  }: {
    readonly address: NodeAddress;
    readonly code: string;
    readonly message: string;
    readonly relatedLocations?: readonly NonNullable<Diagnostic['location']>[];
    readonly valueDisplay?: Diagnostic['valueDisplay'];
  }): Diagnostic => {
    const graph = compiledGraphs.get(address.symbolId);
    const chain = graph
      ? (callChainsByInvocation.get(graph.invocation.id) ?? [])
      : [];
    const diag: Diagnostic = {
      code,
      message,
      stage: 'verification',
      symbolId: address.symbolId,
      nodeKey: address.nodeKey,
    };
    if (graph) {
      diag.invocationId = graph.invocation.id;
      diag.location = nodeLocation(graph, address.nodeKey);
    }
    if (relatedLocations !== undefined && relatedLocations.length > 0) {
      diag.relatedLocations = [...relatedLocations];
    }
    if (chain.length > 0) {
      diag.callChain = [...chain];
    }
    if (valueDisplay !== undefined) {
      diag.valueDisplay = valueDisplay;
    }
    return diag;
  };

  const cycleFailure = (
    address: NodeAddress,
    stack: readonly NodeAddress[],
  ): EvaluationFailure => {
    const key = addressKey(address);
    const cycleStart = stack.findIndex(
      (candidate) => addressKey(candidate) === key,
    );
    const cycle = cycleStart < 0 ? stack : stack.slice(cycleStart);
    return failure(
      diagnostic({
        address,
        code: 'FORMULA_CYCLE',
        message: `Formula evaluation revisited node '${address.nodeKey}' before resolving it.`,
        relatedLocations: cycle.flatMap((candidate) => {
          const graph = compiledGraphs.get(candidate.symbolId);
          return graph ? [nodeLocation(graph, candidate.nodeKey)] : [];
        }),
      }),
    );
  };

  const numericEvaluation = (
    address: NodeAddress,
    result: NumericResult,
    exact?: boolean,
    additiveScale?: number,
    deterministic: boolean | undefined = exact,
  ): EvaluationResult => {
    if (!result.ok) {
      return failure(
        diagnostic({
          address,
          code: result.code,
          message: result.message,
          valueDisplay: result.valueDisplay,
        }),
      );
    }
    const out: {
      ok: true;
      value: number;
      numericKind?: NumericKind;
      exact?: boolean;
      deterministic?: boolean;
      additiveScale?: number;
    } = { ok: true, value: result.value };
    if (result.numericKind !== undefined) out.numericKind = result.numericKind;
    if (exact !== undefined) out.exact = exact;
    if (deterministic !== undefined) out.deterministic = deterministic;
    if (additiveScale !== undefined) out.additiveScale = additiveScale;
    return out;
  };

  function evaluateLiteral(
    graph: CompiledGraph,
    compiledNode: CompiledNode,
  ): EvaluationResult {
    const node = compiledNode.node;
    const literal =
      compiledNode.isRoot &&
      activeRow?.rootLiteralOverrides?.has(graph.symbol.id)
        ? activeRow.rootLiteralOverrides.get(graph.symbol.id)
        : node.literal;
    if (literal === undefined || literal === null) {
      return failure(
        diagnostic({
          address: { symbolId: graph.symbol.id, nodeKey: node.key },
          code: 'MISSING_LITERAL_PAYLOAD',
          message: 'Literal formula node has no literal payload.',
        }),
      );
    }
    if (literal.kind !== 'number') {
      return failure(
        diagnostic({
          address: { symbolId: graph.symbol.id, nodeKey: node.key },
          code: 'NONNUMERIC_LITERAL',
          message: `Literal kind '${literal.kind}' is outside the verified numeric subset.`,
          valueDisplay: { kind: 'unsupported', text: literal.kind },
        }),
      );
    }
    const validated = validateNumber(literal.value, literal.numericKind);
    if (validated.ok) {
      return validated.numericKind === undefined
        ? { ok: true, value: validated.value, exact: true, deterministic: true }
        : {
            ok: true,
            value: validated.value,
            numericKind: validated.numericKind,
            exact: true,
            deterministic: true,
          };
    }
    return numericEvaluation(
      { symbolId: graph.symbol.id, nodeKey: node.key },
      validated,
      true,
    );
  }

  function roleFailure(
    address: NodeAddress,
    role: ValueRole,
  ): EvaluationFailure {
    return failure(
      diagnostic({
        address,
        code:
          role === 'predicate' ? 'INVALID_CONDITIONAL' : 'NONNUMERIC_FORMULA',
        message:
          role === 'predicate'
            ? 'A conditional test requires a Boolean predicate.'
            : 'A numeric operand cannot contain a Boolean predicate.',
      }),
    );
  }

  function computeStructuralFailures(): Map<string, EvaluationFailure> {
    const structureStates = new Map<string, StructureState>();

    function validateStructure(
      address: NodeAddress,
      stack: readonly NodeAddress[] = [],
    ): { readonly ok: true; readonly role: ValueRole } | EvaluationFailure {
      const key = addressKey(address);
      const known = structureStates.get(key);
      if (known?.kind === 'resolved') return { ok: true, role: known.role };
      if (known?.kind === 'failed') return failure(...known.diagnostics);
      if (known?.kind === 'visiting') return cycleFailure(address, stack);
      structureStates.set(key, { kind: 'visiting' });
      const result = checkNodeStructure(address, [...stack, address]);
      structureStates.set(
        key,
        result.ok
          ? { kind: 'resolved', role: result.role }
          : { kind: 'failed', diagnostics: result.diagnostics },
      );
      return result;
    }

    function checkNodeStructure(
      address: NodeAddress,
      stack: readonly NodeAddress[],
    ): { readonly ok: true; readonly role: ValueRole } | EvaluationFailure {
      const graph = compiledGraphs.get(address.symbolId);
      const compiledNode = graph?.compiledNodes.get(address.nodeKey);
      if (!graph || !compiledNode)
        return failure(
          diagnostic({
            address,
            code: 'MISSING_FORMULA_OPERAND',
            message: 'Formula structure contains an unresolved operand.',
          }),
        );
      const node = compiledNode.node;
      switch (node.mode) {
        case 'LITERAL': {
          const literal = evaluateLiteral(graph, compiledNode);
          return literal.ok ? { ok: true, role: 'number' } : literal;
        }
        case 'SYMBOL': {
          const referenced =
            node.symbol == null
              ? undefined
              : compiledGraphs.get(node.symbol.id);
          if (!referenced)
            return failure(
              diagnostic({
                address,
                code: 'UNRESOLVED_SYMBOL_REFERENCE',
                message: 'Formula structure contains an unresolved symbol.',
              }),
            );
          const target = {
            symbolId: referenced.symbol.id,
            nodeKey: referenced.symbol.valueTree.rootKey,
          };
          const child = validateStructure(target, stack);
          if (!child.ok) return child;
          return child.role === 'number'
            ? child
            : roleFailure(target, 'number');
        }
        case 'FUNCTION': {
          if (node.funcSpec == null || node.funcArgs === undefined)
            return failure(
              diagnostic({
                address,
                code: 'MISSING_FUNCTION_PAYLOAD',
                message: 'Formula structure has an incomplete function.',
              }),
            );
          const resolved =
            compiledNode.resolvedOp ??
            resolveOperation(node.funcSpec.id, node.funcArgs.length);
          if (!resolved.ok)
            return failure(
              diagnostic({
                address,
                code: resolved.code,
                message: resolved.message,
              }),
            );
          for (const [index, argument] of node.funcArgs.entries()) {
            const target = {
              symbolId: address.symbolId,
              nodeKey: argument.key,
            };
            const child = validateStructure(target, stack);
            if (!child.ok) return child;
            const declared = resolved.operation.operands[index];
            const expected = declared === 'integer' ? 'number' : declared;
            if (child.role !== expected) return roleFailure(target, expected);
          }
          return {
            ok: true,
            role:
              resolved.operation.kind === 'comparison' ||
              resolved.operation.kind === 'logical'
                ? 'predicate'
                : 'number',
          };
        }
        default: {
          const exhaustive: never = node.mode;
          return exhaustive;
        }
      }
    }

    const failures = new Map<string, EvaluationFailure>();
    for (const graph of compiledGraphs.values()) {
      for (const node of graph.nodes.values()) {
        const address = { symbolId: graph.symbol.id, nodeKey: node.key };
        const checked = validateStructure(address);
        const invalid = !checked.ok
          ? checked
          : node.key === graph.symbol.valueTree.rootKey &&
              checked.role !== 'number'
            ? roleFailure(address, 'number')
            : undefined;
        if (invalid) {
          failures.set(graph.symbol.id, invalid);
          break;
        }
      }
    }
    return failures;
  }

  function evaluateSymbolReference(
    graph: CompiledGraph,
    compiledNode: CompiledNode,
  ): EvaluationResult {
    const node = compiledNode.node;
    if (node.symbol === undefined || node.symbol === null) {
      return failure(
        diagnostic({
          address: { symbolId: graph.symbol.id, nodeKey: node.key },
          code: 'MISSING_SYMBOL_REFERENCE',
          message: 'Symbol formula node has no symbol reference.',
        }),
      );
    }
    if (compiledNode.targetGraph !== undefined) {
      return evaluateSemanticGraph(compiledNode.targetGraph);
    }
    return evaluateSemanticSymbol(node.symbol.id);
  }

  function evaluateFunction(
    graph: CompiledGraph,
    compiledNode: CompiledNode,
  ): EvaluationResult {
    const node = compiledNode.node;
    if (node.funcSpec === undefined || node.funcSpec === null) {
      return failure(
        diagnostic({
          address: { symbolId: graph.symbol.id, nodeKey: node.key },
          code: 'MISSING_FUNCTION_PAYLOAD',
          message: 'Function formula node has no function specification.',
        }),
      );
    }
    if (node.funcArgs === undefined) {
      return failure(
        diagnostic({
          address: { symbolId: graph.symbol.id, nodeKey: node.key },
          code: 'MISSING_FUNCTION_ARGUMENTS',
          message: 'Function formula node has no argument list.',
        }),
      );
    }
    const resolved =
      compiledNode.resolvedOp ??
      resolveOperation(node.funcSpec.id, node.funcArgs.length);
    if (!resolved.ok) {
      return numericEvaluation(
        { symbolId: graph.symbol.id, nodeKey: node.key },
        resolved,
      );
    }
    const op = resolved.operation;
    if (op.kind === 'conditional') {
      return evaluateConditional(graph, compiledNode);
    }
    const argCount = node.funcArgs.length;
    const argNodes = compiledNode.argNodes;
    const operands = compiledNode.scratchOperands ?? new Array<number>(argCount);
    const operandScales =
      compiledNode.scratchScales ?? new Array<number | undefined>(argCount);
    const operandDeterministic =
      compiledNode.scratchDeterministic ?? new Array<boolean>(argCount);
    const operandKinds =
      compiledNode.scratchKinds ?? new Array<NumericKind | undefined>(argCount);
    let diagnostics: Diagnostic[] | undefined;
    let allDeterministic = true;
    for (let index = 0; index < argCount; index++) {
      const argCompiled = argNodes?.[index];
      const result =
        argCompiled !== undefined
          ? evaluateCompiledNode(graph, argCompiled)
          : evaluateNode({
              symbolId: graph.symbol.id,
              nodeKey: node.funcArgs[index].key,
            });
      if (!result.ok) {
        if (diagnostics === undefined) {
          diagnostics = [...result.diagnostics];
        } else {
          diagnostics.push(...result.diagnostics);
        }
        continue;
      }
      operands[index] = result.value;
      operandScales[index] = result.additiveScale;
      const det = result.deterministic === true;
      operandDeterministic[index] = det;
      if (!det) allDeterministic = false;
      operandKinds[index] = result.numericKind;
    }
    if (diagnostics !== undefined) {
      return { ok: false, diagnostics };
    }
    const evaluated = evaluateResolvedOperation(
      node.funcSpec.id,
      op,
      operands,
      operandKinds,
    );
    if (!evaluated.ok) {
      return numericEvaluation(
        { symbolId: graph.symbol.id, nodeKey: node.key },
        evaluated,
      );
    }
    const deterministic =
      (evaluated.numericKind === 'int' || compiledNode.isDeterministicOp) &&
      allDeterministic;
    const additiveScale = computeAdditiveScale(
      node.funcSpec.id,
      operands,
      operandScales,
      operandDeterministic,
      evaluated.value,
      evaluated.numericKind,
    );
    const out: {
      ok: true;
      value: number;
      numericKind?: NumericKind;
      exact: false;
      deterministic: boolean;
      additiveScale?: number;
    } = {
      ok: true,
      value: evaluated.value,
      exact: false,
      deterministic,
    };
    if (evaluated.numericKind !== undefined) {
      out.numericKind = evaluated.numericKind;
    }
    if (additiveScale !== undefined) {
      out.additiveScale = additiveScale;
    }
    return out;
  }

  function evaluatePredicate(
    graph: CompiledGraph,
    key: string,
    compiledHint?: CompiledNode,
  ): boolean | EvaluationFailure {
    const compiledTest = compiledHint ?? graph.compiledNodes.get(key);
    const test = compiledTest?.node;
    if (
      !compiledTest ||
      test?.mode !== 'FUNCTION' ||
      test.funcSpec == null ||
      test.funcArgs === undefined
    )
      return failure(
        diagnostic({
          address: { symbolId: graph.symbol.id, nodeKey: key },
          code: 'INVALID_CONDITIONAL',
          message: 'A conditional test requires a Boolean predicate.',
        }),
      );
    const shape =
      compiledTest.resolvedOp ??
      resolveOperation(test.funcSpec.id, test.funcArgs.length);
    if (!shape.ok)
      return failure(
        diagnostic({
          address: { symbolId: graph.symbol.id, nodeKey: key },
          code: shape.code,
          message: shape.message,
        }),
      );
    const op = shape.operation;
    const argNodes = compiledTest.argNodes;
    if (op.kind === 'logical') {
      const operator = op.operator;
      const left = evaluatePredicate(
        graph,
        test.funcArgs[0].key,
        argNodes?.[0],
      );
      if (typeof left !== 'boolean') return left;
      switch (operator) {
        case 'not':
          return !left;
        case 'xor': {
          const right = evaluatePredicate(
            graph,
            test.funcArgs[1].key,
            argNodes?.[1],
          );
          return typeof right === 'boolean' ? left !== right : right;
        }
        case 'and':
        case 'or': {
          const isAnd = operator === 'and';
          if (left !== isAnd) return left;
          for (let index = 1; index < test.funcArgs.length; index++) {
            const selected = evaluatePredicate(
              graph,
              test.funcArgs[index].key,
              argNodes?.[index],
            );
            if (typeof selected !== 'boolean') return selected;
            if (selected !== isAnd) return selected;
          }
          return isAnd;
        }
        default: {
          const exhaustive: never = operator;
          return exhaustive;
        }
      }
    }
    if (op.kind !== 'comparison')
      return failure(
        diagnostic({
          address: { symbolId: graph.symbol.id, nodeKey: key },
          code: 'INVALID_CONDITIONAL',
          message: 'A conditional test requires a Boolean predicate.',
        }),
      );
    const leftCompiled = argNodes?.[0];
    const left =
      leftCompiled !== undefined
        ? evaluateCompiledNode(graph, leftCompiled)
        : evaluateNode({
            symbolId: graph.symbol.id,
            nodeKey: test.funcArgs[0].key,
          });
    if (!left.ok) return left;
    const rightCompiled = argNodes?.[1];
    const right =
      rightCompiled !== undefined
        ? evaluateCompiledNode(graph, rightCompiled)
        : evaluateNode({
            symbolId: graph.symbol.id,
            nodeKey: test.funcArgs[1].key,
          });
    if (!right.ok) return right;
    return op.compare(left.value, right.value);
  }

  function evaluateConditional(
    graph: CompiledGraph,
    compiledNode: CompiledNode,
  ): EvaluationResult {
    const args = compiledNode.node.funcArgs ?? [];
    const argNodes = compiledNode.argNodes;
    const selected = evaluatePredicate(graph, args[0].key, argNodes?.[0]);
    if (typeof selected !== 'boolean') return selected;
    const branchIdx = selected ? 1 : 2;
    const branchCompiled = argNodes?.[branchIdx];
    if (branchCompiled !== undefined) {
      return evaluateCompiledNode(graph, branchCompiled);
    }
    return evaluateNode({
      symbolId: graph.symbol.id,
      nodeKey: args[branchIdx].key,
    });
  }

  function evaluateCompiledNode(
    graph: CompiledGraph,
    compiledNode: CompiledNode,
  ): EvaluationResult {
    const nodeIndex = compiledNode.index;
    const existing = nodeStates[nodeIndex];
    if (existing !== undefined) {
      if (existing === VISITING) {
        return cycleFailure(
          { symbolId: graph.symbol.id, nodeKey: compiledNode.node.key },
          activeStack,
        );
      }
      return existing;
    }

    nodeStates[nodeIndex] = VISITING;
    activeStack.push({
      symbolId: graph.symbol.id,
      nodeKey: compiledNode.node.key,
    });
    let result: EvaluationResult;
    const node = compiledNode.node;
    switch (node.mode) {
      case 'LITERAL':
        result = evaluateLiteral(graph, compiledNode);
        break;
      case 'SYMBOL':
        result = evaluateSymbolReference(graph, compiledNode);
        break;
      case 'FUNCTION':
        result = evaluateFunction(graph, compiledNode);
        break;
      default: {
        const exhaustive: never = node.mode;
        result = exhaustive;
      }
    }
    activeStack.pop();
    nodeStates[nodeIndex] = result;
    return result;
  }

  function evaluateNode(address: NodeAddress): EvaluationResult {
    const graph = compiledGraphs.get(address.symbolId);
    const compiledNode = graph?.compiledNodes.get(address.nodeKey);
    if (graph !== undefined && compiledNode !== undefined) {
      return evaluateCompiledNode(graph, compiledNode);
    }
    const key = addressKey(address);
    const existing = unknownNodeStates.get(key);
    if (existing !== undefined) {
      if (existing === VISITING) {
        return cycleFailure(address, activeStack);
      }
      return existing;
    }
    const result =
      graph === undefined
        ? failure(
            diagnostic({
              address,
              code: 'UNRESOLVED_SYMBOL_REFERENCE',
              message: `Symbol '${address.symbolId}' is absent from the formula registry.`,
            }),
          )
        : failure(
            diagnostic({
              address,
              code: 'MISSING_FORMULA_OPERAND',
              message: `Node '${address.nodeKey}' is absent from symbol '${address.symbolId}'.`,
            }),
          );
    unknownNodeStates.set(key, result);
    return result;
  }

  function evaluateInputAuthority(graph: CompiledGraph): EvaluationResult {
    const definition = graph.definition;
    if (definition.kind !== 'input') {
      return failure(
        diagnostic({
          address: {
            symbolId: graph.symbol.id,
            nodeKey: graph.symbol.valueTree.rootKey,
          },
          code: 'INVALID_INPUT_AUTHORITY',
          message: 'Only an input definition can use input authority.',
        }),
      );
    }
    if (definition.givenSource.kind === 'literal') {
      return numericEvaluation(
        {
          symbolId: graph.symbol.id,
          nodeKey: graph.symbol.valueTree.rootKey,
        },
        validateNumber(
          definition.givenSource.value,
          definition.givenSource.numericKind,
        ),
        true,
      );
    }
    const parameterName = definition.givenSource.parameterName;
    const bindingsByInvocation =
      activeRow?.inputBindingsByInvocation ?? staticBindingsByInvocation;
    const binding = bindingsByInvocation
      .get(graph.invocation.id)
      ?.get(parameterName);
    if (binding === undefined) {
      return failure(
        diagnostic({
          address: {
            symbolId: graph.symbol.id,
            nodeKey: graph.symbol.valueTree.rootKey,
          },
          code: 'MISSING_INPUT_BINDING',
          message: `Input parameter '${parameterName}' has no binding.`,
        }),
      );
    }
    if (binding.kind === 'callerSymbol') {
      return evaluateSemanticSymbol(binding.source.symbolId);
    }
    const validated = validateNumber(binding.value, binding.numericKind);
    if (validated.ok) {
      return validated.numericKind === undefined
        ? { ok: true, value: validated.value, exact: true, deterministic: true }
        : {
            ok: true,
            value: validated.value,
            numericKind: validated.numericKind,
            exact: true,
            deterministic: true,
          };
    }
    return numericEvaluation(
      {
        symbolId: graph.symbol.id,
        nodeKey: graph.symbol.valueTree.rootKey,
      },
      validated,
      true,
    );
  }

  function evaluateSemanticGraph(graph: CompiledGraph): EvaluationResult {
    const symbolIndex = graph.symbolIndex;
    const existing = symbolStates[symbolIndex];
    if (existing !== undefined) {
      if (existing === VISITING) {
        return cycleFailure(
          {
            symbolId: graph.symbol.id,
            nodeKey: graph.symbol.valueTree.rootKey,
          },
          activeStack,
        );
      }
      return existing;
    }

    symbolStates[symbolIndex] = VISITING;
    activeStack.push({
      symbolId: graph.symbol.id,
      nodeKey: graph.symbol.valueTree.rootKey,
    });
    const definition = graph.definition;
    let result: EvaluationResult;
    switch (definition.kind) {
      case 'externalResult': {
        const externalOutputs =
          activeRow?.externalOutputValues ?? staticExternalOutputsBySymbolId;
        const output = externalOutputs.get(definition.symbolId);
        result = output
          ? numericEvaluation(
              {
                symbolId: graph.symbol.id,
                nodeKey: graph.symbol.valueTree.rootKey,
              },
              validateNumber(output.value, output.numericKind),
              true,
            )
          : failure(
              diagnostic({
                address: {
                  symbolId: graph.symbol.id,
                  nodeKey: graph.symbol.valueTree.rootKey,
                },
                code: 'UNKNOWN_EXTERNAL_RESULT',
                message: 'External result has no captured numeric authority',
              }),
            );
        break;
      }
      case 'input':
        result = evaluateInputAuthority(graph);
        break;
      case 'constant':
        result = numericEvaluation(
          {
            symbolId: graph.symbol.id,
            nodeKey: graph.symbol.valueTree.rootKey,
          },
          validateNumber(
            definition.literal.value,
            definition.literal.numericKind,
          ),
          true,
        );
        break;
      case 'formula': {
        const rootNode = graph.rootCompiledNode?.node;
        result =
          rootNode?.mode === 'LITERAL'
            ? failure(
                diagnostic({
                  address: {
                    symbolId: graph.symbol.id,
                    nodeKey: graph.symbol.valueTree.rootKey,
                  },
                  code: 'OMITTED_FORMULA',
                  message:
                    'A formula definition cannot use a bare literal as its documented formula.',
                }),
              )
            : graph.formulaRootCompiledNode !== undefined
              ? evaluateCompiledNode(graph, graph.formulaRootCompiledNode)
              : evaluateNode(definition.address);
        break;
      }
      case 'unsupported':
        result = failure(
          diagnostic({
            address: {
              symbolId: graph.symbol.id,
              nodeKey: graph.symbol.valueTree.rootKey,
            },
            code: 'UNSUPPORTED_RESULT',
            message: definition.reason,
          }),
        );
        break;
      default: {
        const exhaustive: never = definition;
        result = exhaustive;
      }
    }
    activeStack.pop();
    symbolStates[symbolIndex] = result;
    return result;
  }

  function evaluateSemanticSymbol(symbolId: string): EvaluationResult {
    const graph = compiledGraphs.get(symbolId);
    if (graph !== undefined) {
      return evaluateSemanticGraph(graph);
    }
    const existing = unknownSymbolStates.get(symbolId);
    if (existing !== undefined) {
      if (existing === VISITING) {
        return cycleFailure({ symbolId, nodeKey: '<root>' }, activeStack);
      }
      return existing;
    }
    const result = failure(
      diagnostic({
        address: { symbolId, nodeKey: '<root>' },
        code: 'UNRESOLVED_SYMBOL_REFERENCE',
        message: `Symbol '${symbolId}' is absent from the formula registry.`,
      }),
    );
    unknownSymbolStates.set(symbolId, result);
    return result;
  }

  const structuralFailures = computeStructuralFailures();

  const resetRow = (): void => {
    nodeStates.fill(undefined);
    symbolStates.fill(undefined);
    activeStack.length = 0;
    if (unknownNodeStates.size > 0) unknownNodeStates.clear();
    if (unknownSymbolStates.size > 0) unknownSymbolStates.clear();
    activeRow = undefined;
  };

  const bindRow = (overlay: FormulaRowOverlay): void => {
    resetRow();
    activeRow = overlay;
  };

  const activeStructuralFailures = (): ReadonlyMap<string, EvaluationFailure> =>
    activeRow?.structuralFailuresOverride ?? structuralFailures;

  return {
    graphs,
    evaluate: (address) =>
      activeStructuralFailures().get(address.symbolId) ?? evaluateNode(address),
    evaluateSymbol: (symbolId) =>
      activeStructuralFailures().get(symbolId) ??
      evaluateSemanticSymbol(symbolId),
    location: (address) => {
      const graph = compiledGraphs.get(address.symbolId);
      return graph ? nodeLocation(graph, address.nodeKey) : undefined;
    },
    callChain: (invocationId) =>
      callChainsByInvocation.get(invocationId) ??
      invocationCallChain(invocationId, invocations),
    bindRow,
    resetRow,
    hasBaseStructuralFailures: structuralFailures.size > 0,
    computeStructuralFailuresForCurrentRow: computeStructuralFailures,
  };
};
