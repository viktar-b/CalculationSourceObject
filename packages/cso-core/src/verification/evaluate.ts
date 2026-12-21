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
  type NumericKindCode,
  NUMERIC_KIND_FLOAT,
  NUMERIC_KIND_INT,
  NUMERIC_KIND_NONE,
  type NumericResult,
  type ResolvedOperation,
  codeToNumericKind,
  evaluateLogical,
  evaluateResolvedOperation,
  numericKindToCode,
  resolveOperation,
  type ValueRole,
  validateNumber,
} from '../semantics/numeric.ts';
import { assertNever } from '../shared/assertNever.ts';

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

export const DENSE_FLAG_UNVISITED = 0 as const;
export const DENSE_FLAG_VISITING = 1 as const;
export const DENSE_FLAG_OK = 2 as const;
export const DENSE_FLAG_FAILED = 4 as const;
export const DENSE_FLAG_EXACT = 8 as const;
export const DENSE_FLAG_DETERMINISTIC = 16 as const;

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
  readonly symbolCount: number;
  readonly totalNodeCount: number;
  readonly nodeValues: Float64Array;
  readonly nodeKinds: Uint8Array;
  readonly nodeFlags: Uint8Array;
  readonly nodeScales: Float64Array;
  readonly symValues: Float64Array;
  readonly symKinds: Uint8Array;
  readonly symFlags: Uint8Array;
  readonly symScales: Float64Array;
  readonly paramValues: Float64Array;
  readonly paramKinds: Uint8Array;
  readonly rootBindingValues: Float64Array;
  readonly rootBindingKinds: Uint8Array;
  readonly extOutValues: Float64Array;
  readonly extOutKinds: Uint8Array;
  symbolIndexOf(symbolId: string): number;
  nodeIndexOf(symbolId: string, nodeKey: string): number;
  paramSlotOffset(invocationIndex: number): number;
  paramSlotCount(invocationIndex: number): number;
  beginDenseRow(): void;
  evalNodeFast(nodeIndex: number): boolean;
  evalSymbolFast(symbolIndex: number): boolean;
}

const VISITING = Symbol('visiting');
type EvaluationSlot = EvaluationResult | typeof VISITING;

type StructureState =
  | { readonly kind: 'visiting' }
  | { readonly kind: 'resolved'; readonly role: ValueRole }
  | { readonly kind: 'failed'; readonly diagnostics: readonly Diagnostic[] };

const MODE_LITERAL = 0 as const;
const MODE_SYMBOL = 1 as const;
const MODE_FUNCTION = 2 as const;

const OP_INVALID = 0 as const;
const OP_ADD = 1 as const;
const OP_SUB = 2 as const;
const OP_MUL = 3 as const;
const OP_DIV = 4 as const;
const OP_POW = 5 as const;
const OP_SQRT = 6 as const;
const OP_UMINUS = 7 as const;
const OP_ABS = 8 as const;
const OP_PI = 9 as const;
const OP_FLOOR = 10 as const;
const OP_CEIL = 11 as const;
const OP_MIN = 12 as const;
const OP_MAX = 13 as const;
const OP_CND = 14 as const;
const OP_SIN = 15 as const;
const OP_COS = 16 as const;
const OP_TAN = 17 as const;
const OP_ASIN = 18 as const;
const OP_ACOS = 19 as const;
const OP_ATAN = 20 as const;
const OP_ATAN2 = 21 as const;
const OP_SINH = 22 as const;
const OP_COSH = 23 as const;
const OP_TANH = 24 as const;
const OP_EXP = 25 as const;
const OP_LOG = 26 as const;
const OP_RAD = 27 as const;
const OP_DEG = 28 as const;
const OP_FALLBACK_NUMERIC = 29 as const;
const OP_EQ = 30 as const;
const OP_NE = 31 as const;
const OP_LT = 32 as const;
const OP_LE = 33 as const;
const OP_GT = 34 as const;
const OP_GE = 35 as const;
const OP_AND = 36 as const;
const OP_OR = 37 as const;
const OP_NOT = 38 as const;
const OP_XOR = 39 as const;

const opCodeByFunctionId: Readonly<Record<string, number>> = {
  'fg.add': OP_ADD,
  'fg.subtract': OP_SUB,
  'fg.multiply': OP_MUL,
  'fg.divide': OP_DIV,
  'fg.pow': OP_POW,
  'fg.sqrt': OP_SQRT,
  'fg.uminus': OP_UMINUS,
  'fg.abs': OP_ABS,
  'fg.pi': OP_PI,
  'fg.floor': OP_FLOOR,
  'fg.ceil': OP_CEIL,
  'fg.min': OP_MIN,
  'fg.max': OP_MAX,
  'fg.cnd': OP_CND,
  'fg.sin': OP_SIN,
  'fg.cos': OP_COS,
  'fg.tan': OP_TAN,
  'fg.asin': OP_ASIN,
  'fg.acos': OP_ACOS,
  'fg.atan': OP_ATAN,
  'fg.atan2': OP_ATAN2,
  'fg.sinh': OP_SINH,
  'fg.cosh': OP_COSH,
  'fg.tanh': OP_TANH,
  'fg.exp': OP_EXP,
  'fg.log': OP_LOG,
  'fg.rad': OP_RAD,
  'fg.deg': OP_DEG,
  'fg.round': OP_FALLBACK_NUMERIC,
  'fg.hypot': OP_FALLBACK_NUMERIC,
  'fg.eq': OP_EQ,
  'fg.ne': OP_NE,
  'fg.lt': OP_LT,
  'fg.le': OP_LE,
  'fg.gt': OP_GT,
  'fg.ge': OP_GE,
  'fg.and': OP_AND,
  'fg.or': OP_OR,
  'fg.not': OP_NOT,
  'fg.xor': OP_XOR,
};

const DEF_KIND_INPUT = 0 as const;
const DEF_KIND_CONSTANT = 1 as const;
const DEF_KIND_FORMULA = 2 as const;
const DEF_KIND_EXTERNAL = 3 as const;
const DEF_KIND_UNSUPPORTED = 4 as const;

const INPUT_SOURCE_LITERAL = 0 as const;
const INPUT_SOURCE_ROOT_PARAM = 1 as const;
const INPUT_SOURCE_CHILD_SYMBOL = 2 as const;
const INPUT_SOURCE_CHILD_STATIC = 3 as const;
const INPUT_SOURCE_MISSING = 4 as const;

interface CompiledNode {
  readonly node: CalculationSourceValueNode;
  readonly index: number;
  readonly isRoot: boolean;
  readonly modeCode: 0 | 1 | 2;
  readonly opCode: number;
  readonly location: NonNullable<Diagnostic['location']>;
  readonly resolvedOp: ResolvedOperation | undefined;
  readonly isDeterministicOp: boolean;
  readonly scratchOperands: number[] | undefined;
  readonly scratchScales: (number | undefined)[] | undefined;
  readonly scratchDeterministic: boolean[] | undefined;
  readonly scratchKinds: (NumericKind | undefined)[] | undefined;
  readonly argKeys: readonly string[] | undefined;
  readonly staticLitOk: boolean;
  readonly staticLitValue: number;
  readonly staticLitKind: NumericKindCode;
  literalParamSlot: number;
  literalExtSlot: number;
  argCount: number;
  arg0: number;
  arg1: number;
  arg2: number;
  argIndices: Int32Array | undefined;
  targetSymIndex: number;
  argNodes: readonly (CompiledNode | undefined)[] | undefined;
  targetGraph: CompiledGraph | undefined;
}

interface CompiledGraph extends FormulaGraph {
  readonly symbolIndex: number;
  readonly defKindCode: 0 | 1 | 2 | 3 | 4;
  readonly rootCompiledNode: CompiledNode | undefined;
  readonly rootNodeIndex: number;
  readonly rootIsLiteral: boolean;
  readonly compiledNodes: ReadonlyMap<string, CompiledNode>;
  formulaRootCompiledNode: CompiledNode | undefined;
  formulaRootNodeIndex: number;
  inputSourceKind: 0 | 1 | 2 | 3 | 4;
  rootParamIndex: number;
  callerSymIndex: number;
  extSlotIndex: number;
  constOk: boolean;
  constValue: number;
  constKind: NumericKindCode;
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

  const invocationParamOffsets: number[] = new Array(
    execution.invocations.length,
  );
  const invocationParamCounts: number[] = new Array(
    execution.invocations.length,
  );
  const paramSlotByInvAndName = new Map<string, Map<string, number>>();
  const rootParamIndexByName = new Map<string, number>();
  let totalParamSlots = 0;
  let rootParamCount = 0;

  for (const [invIndex, invocation] of execution.invocations.entries()) {
    invocations.set(invocation.id, invocation);
    const paramNames = Object.keys(invocation.resolvedInputs);
    invocationParamOffsets[invIndex] = totalParamSlots;
    invocationParamCounts[invIndex] = paramNames.length;
    const slotMap = new Map<string, number>();
    for (let p = 0; p < paramNames.length; p += 1) {
      slotMap.set(paramNames[p], totalParamSlots + p);
      if (invocation.id === 'root') {
        rootParamIndexByName.set(paramNames[p], p);
      }
    }
    if (invocation.id === 'root') {
      rootParamCount = paramNames.length;
    }
    totalParamSlots += paramNames.length;
    paramSlotByInvAndName.set(invocation.id, slotMap);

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
  const extSlotBySymbolId = new Map<string, number>();
  let totalExtSlots = 0;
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
          if (!extSlotBySymbolId.has(output.symbolId)) {
            extSlotBySymbolId.set(output.symbolId, totalExtSlots);
            totalExtSlots += 1;
          }
        }
      }
    }
  }

  const compiledGraphs = new Map<string, CompiledGraph>();
  const graphs = new Map<string, FormulaGraph>();
  const allNodes: CompiledNode[] = [];
  const allGraphs: CompiledGraph[] = [];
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
          : 0;
      const modeCode: 0 | 1 | 2 =
        node.mode === 'LITERAL'
          ? MODE_LITERAL
          : node.mode === 'SYMBOL'
            ? MODE_SYMBOL
            : MODE_FUNCTION;
      const opCode =
        node.mode === 'FUNCTION' &&
        resolvedOp?.ok === true &&
        node.funcSpec != null
          ? (opCodeByFunctionId[node.funcSpec.id] ?? OP_INVALID)
          : OP_INVALID;
      let staticLitOk = false;
      let staticLitValue = 0;
      let staticLitKind: NumericKindCode = NUMERIC_KIND_NONE;
      if (node.mode === 'LITERAL' && node.literal?.kind === 'number') {
        const validated = validateNumber(
          node.literal.value,
          node.literal.numericKind,
        );
        if (validated.ok) {
          staticLitOk = true;
          staticLitValue = validated.value;
          staticLitKind = numericKindToCode(validated.numericKind);
        }
      }
      let literalParamSlot = -1;
      let literalExtSlot = -1;
      if (isRoot && node.mode === 'LITERAL') {
        if (
          owner.definition.kind === 'input' &&
          owner.definition.givenSource.kind === 'parameter'
        ) {
          literalParamSlot =
            paramSlotByInvAndName
              .get(owner.invocation.id)
              ?.get(owner.definition.givenSource.parameterName) ?? -1;
        } else if (owner.definition.kind === 'externalResult') {
          literalExtSlot = extSlotBySymbolId.get(symbol.id) ?? -1;
        }
      }
      const hasFnArgs = node.mode === 'FUNCTION' && node.funcArgs !== undefined;
      const compiledNode: CompiledNode = {
        node,
        index: nodeIndex,
        isRoot,
        modeCode,
        opCode,
        location,
        resolvedOp,
        isDeterministicOp:
          node.funcSpec != null &&
          deterministicOperations.has(node.funcSpec.id),
        scratchOperands: hasFnArgs ? new Array<number>(argCount) : undefined,
        scratchScales: hasFnArgs
          ? new Array<number | undefined>(argCount)
          : undefined,
        scratchDeterministic: hasFnArgs
          ? new Array<boolean>(argCount)
          : undefined,
        scratchKinds: hasFnArgs
          ? new Array<NumericKind | undefined>(argCount)
          : undefined,
        argKeys: hasFnArgs ? node.funcArgs?.map((arg) => arg.key) : undefined,
        staticLitOk,
        staticLitValue,
        staticLitKind,
        literalParamSlot,
        literalExtSlot,
        argCount,
        arg0: -1,
        arg1: -1,
        arg2: -1,
        argIndices: undefined,
        targetSymIndex: -1,
        argNodes: undefined,
        targetGraph: undefined,
      };
      if (isRoot) {
        rootCompiledNode = compiledNode;
      }
      compiledNodes.set(node.key, compiledNode);
      allNodes.push(compiledNode);
    }
    const defKindCode: 0 | 1 | 2 | 3 | 4 =
      owner.definition.kind === 'input'
        ? DEF_KIND_INPUT
        : owner.definition.kind === 'constant'
          ? DEF_KIND_CONSTANT
          : owner.definition.kind === 'formula'
            ? DEF_KIND_FORMULA
            : owner.definition.kind === 'externalResult'
              ? DEF_KIND_EXTERNAL
              : DEF_KIND_UNSUPPORTED;
    let constOk = false;
    let constValue = 0;
    let constKind: NumericKindCode = NUMERIC_KIND_NONE;
    if (owner.definition.kind === 'constant') {
      const validated = validateNumber(
        owner.definition.literal.value,
        owner.definition.literal.numericKind,
      );
      if (validated.ok) {
        constOk = true;
        constValue = validated.value;
        constKind = numericKindToCode(validated.numericKind);
      }
    } else if (
      owner.definition.kind === 'input' &&
      owner.definition.givenSource.kind === 'literal'
    ) {
      const validated = validateNumber(
        owner.definition.givenSource.value,
        owner.definition.givenSource.numericKind,
      );
      if (validated.ok) {
        constOk = true;
        constValue = validated.value;
        constKind = numericKindToCode(validated.numericKind);
      }
    }
    const graph: CompiledGraph = {
      symbol,
      definition: owner.definition,
      invocation: owner.invocation,
      nodes,
      symbolIndex,
      defKindCode,
      rootCompiledNode,
      rootNodeIndex: rootCompiledNode?.index ?? -1,
      rootIsLiteral: rootCompiledNode?.node.mode === 'LITERAL',
      compiledNodes,
      formulaRootCompiledNode: undefined,
      formulaRootNodeIndex: -1,
      inputSourceKind:
        owner.definition.kind === 'input' &&
        owner.definition.givenSource.kind === 'literal'
          ? INPUT_SOURCE_LITERAL
          : INPUT_SOURCE_MISSING,
      rootParamIndex: -1,
      callerSymIndex: -1,
      extSlotIndex:
        owner.definition.kind === 'externalResult'
          ? (extSlotBySymbolId.get(symbol.id) ?? -1)
          : -1,
      constOk,
      constValue,
      constKind,
    };
    compiledGraphs.set(symbol.id, graph);
    graphs.set(symbol.id, graph);
    allGraphs.push(graph);
  }

  // Link direct references between compiled nodes and target symbol graphs once.
  for (const graph of allGraphs) {
    if (graph.definition.kind === 'formula') {
      const targetGraph = compiledGraphs.get(graph.definition.address.symbolId);
      if (targetGraph === graph) {
        graph.formulaRootCompiledNode = graph.compiledNodes.get(
          graph.definition.address.nodeKey,
        );
        graph.formulaRootNodeIndex = graph.formulaRootCompiledNode?.index ?? -1;
      }
    } else if (
      graph.definition.kind === 'input' &&
      graph.definition.givenSource.kind === 'parameter'
    ) {
      const paramName = graph.definition.givenSource.parameterName;
      if (graph.invocation.id === 'root') {
        const rootIdx = rootParamIndexByName.get(paramName);
        if (rootIdx !== undefined) {
          graph.inputSourceKind = INPUT_SOURCE_ROOT_PARAM;
          graph.rootParamIndex = rootIdx;
        }
      } else {
        const binding = staticBindingsByInvocation
          .get(graph.invocation.id)
          ?.get(paramName);
        if (binding !== undefined) {
          if (binding.kind === 'callerSymbol') {
            const target = compiledGraphs.get(binding.source.symbolId);
            if (target !== undefined) {
              graph.inputSourceKind = INPUT_SOURCE_CHILD_SYMBOL;
              graph.callerSymIndex = target.symbolIndex;
            }
          } else {
            const validated = validateNumber(binding.value, binding.numericKind);
            if (validated.ok) {
              graph.inputSourceKind = INPUT_SOURCE_CHILD_STATIC;
              graph.constOk = true;
              graph.constValue = validated.value;
              graph.constKind = numericKindToCode(validated.numericKind);
            }
          }
        }
      }
    }
    for (const compiledNode of graph.compiledNodes.values()) {
      const node = compiledNode.node;
      if (node.mode === 'SYMBOL' && node.symbol != null) {
        compiledNode.targetGraph = compiledGraphs.get(node.symbol.id);
        compiledNode.targetSymIndex =
          compiledNode.targetGraph?.symbolIndex ?? -1;
      } else if (node.mode === 'FUNCTION' && node.funcArgs !== undefined) {
        const argNodes = node.funcArgs.map((arg) =>
          graph.compiledNodes.get(arg.key),
        );
        compiledNode.argNodes = argNodes;
        const len = argNodes.length;
        const indices = new Int32Array(len);
        for (let i = 0; i < len; i += 1) {
          indices[i] = argNodes[i]?.index ?? -1;
        }
        compiledNode.argIndices = indices;
        if (len > 0) compiledNode.arg0 = indices[0];
        if (len > 1) compiledNode.arg1 = indices[1];
        if (len > 2) compiledNode.arg2 = indices[2];
      }
    }
  }

  const nodeValues = new Float64Array(totalNodeCount);
  const nodeKinds = new Uint8Array(totalNodeCount);
  const nodeFlags = new Uint8Array(totalNodeCount);
  const nodeScales = new Float64Array(totalNodeCount);
  const symValues = new Float64Array(symbolCount);
  const symKinds = new Uint8Array(symbolCount);
  const symFlags = new Uint8Array(symbolCount);
  const symScales = new Float64Array(symbolCount);
  const paramValues = new Float64Array(totalParamSlots);
  const paramKinds = new Uint8Array(totalParamSlots);
  const rootBindingValues = new Float64Array(rootParamCount);
  const rootBindingKinds = new Uint8Array(rootParamCount);
  const extOutValues = new Float64Array(totalExtSlots);
  const extOutKinds = new Uint8Array(totalExtSlots);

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
        default:
          return assertNever(node.mode);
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
      const argKeys =
        compiledTest.argKeys ?? test.funcArgs.map((argument) => argument.key);
      return evaluateLogical(op.operator, argKeys, (argumentKey) =>
        evaluatePredicate(graph, argumentKey),
      );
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
      default:
        result = assertNever(node.mode);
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
      default:
        result = assertNever(definition);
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

  function evalFallbackNumericFast(compiledNode: CompiledNode): boolean {
    const resolvedOp = compiledNode.resolvedOp;
    const funcSpec = compiledNode.node.funcSpec;
    const indices = compiledNode.argIndices;
    if (
      resolvedOp === undefined ||
      !resolvedOp.ok ||
      funcSpec == null ||
      indices === undefined
    ) {
      return false;
    }
    const argCount = compiledNode.argCount;
    const operands = compiledNode.scratchOperands ?? new Array<number>(argCount);
    const operandScales =
      compiledNode.scratchScales ?? new Array<number | undefined>(argCount);
    const operandDeterministic =
      compiledNode.scratchDeterministic ?? new Array<boolean>(argCount);
    const operandKinds =
      compiledNode.scratchKinds ?? new Array<NumericKind | undefined>(argCount);
    let allDeterministic = true;
    for (let i = 0; i < argCount; i += 1) {
      const argIdx = indices[i];
      if (argIdx < 0 || !evalNodeFast(argIdx)) {
        return false;
      }
      operands[i] = nodeValues[argIdx];
      const scale = nodeScales[argIdx];
      operandScales[i] = !Number.isNaN(scale) ? scale : undefined;
      const det = (nodeFlags[argIdx] & DENSE_FLAG_DETERMINISTIC) !== 0;
      operandDeterministic[i] = det;
      if (!det) allDeterministic = false;
      operandKinds[i] = codeToNumericKind(nodeKinds[argIdx]);
    }
    const evaluated = evaluateResolvedOperation(
      funcSpec.id,
      resolvedOp.operation,
      operands,
      operandKinds,
    );
    if (!evaluated.ok) {
      return false;
    }
    const nodeIdx = compiledNode.index;
    const resKind = numericKindToCode(evaluated.numericKind);
    const deterministic =
      (resKind === NUMERIC_KIND_INT || compiledNode.isDeterministicOp) &&
      allDeterministic;
    const additiveScale = computeAdditiveScale(
      funcSpec.id,
      operands,
      operandScales,
      operandDeterministic,
      evaluated.value,
      evaluated.numericKind,
    );
    nodeValues[nodeIdx] = evaluated.value;
    nodeKinds[nodeIdx] = resKind;
    nodeScales[nodeIdx] = additiveScale === undefined ? Number.NaN : additiveScale;
    nodeFlags[nodeIdx] = deterministic
      ? DENSE_FLAG_OK | DENSE_FLAG_DETERMINISTIC
      : DENSE_FLAG_OK;
    return true;
  }

  function evalPredFast(nodeIndex: number): -1 | 0 | 1 {
    if (nodeIndex < 0) return -1;
    const compiledNode = allNodes[nodeIndex];
    if (compiledNode.modeCode !== MODE_FUNCTION) return -1;
    const op = compiledNode.opCode;
    switch (op) {
      case OP_EQ:
      case OP_NE:
      case OP_LT:
      case OP_LE:
      case OP_GT:
      case OP_GE: {
        const a0 = compiledNode.arg0;
        const a1 = compiledNode.arg1;
        if (a0 < 0 || a1 < 0 || !evalNodeFast(a0) || !evalNodeFast(a1)) {
          return -1;
        }
        const left = nodeValues[a0];
        const right = nodeValues[a1];
        if (op === OP_EQ) return left === right ? 1 : 0;
        if (op === OP_NE) return left !== right ? 1 : 0;
        if (op === OP_LT) return left < right ? 1 : 0;
        if (op === OP_LE) return left <= right ? 1 : 0;
        if (op === OP_GT) return left > right ? 1 : 0;
        return left >= right ? 1 : 0;
      }
      case OP_NOT: {
        const first = evalPredFast(compiledNode.arg0);
        return first < 0 ? -1 : first === 0 ? 1 : 0;
      }
      case OP_XOR: {
        const first = evalPredFast(compiledNode.arg0);
        if (first < 0) return -1;
        const second = evalPredFast(compiledNode.arg1);
        if (second < 0) return -1;
        return first !== second ? 1 : 0;
      }
      case OP_AND: {
        const indices = compiledNode.argIndices;
        if (indices === undefined || indices.length === 0) return -1;
        for (let i = 0; i < indices.length; i += 1) {
          const next = evalPredFast(indices[i]);
          if (next <= 0) return next;
        }
        return 1;
      }
      case OP_OR: {
        const indices = compiledNode.argIndices;
        if (indices === undefined || indices.length === 0) return -1;
        for (let i = 0; i < indices.length; i += 1) {
          const next = evalPredFast(indices[i]);
          if (next < 0) return -1;
          if (next === 1) return 1;
        }
        return 0;
      }
      default:
        return -1;
    }
  }

  function evalFunctionFast(compiledNode: CompiledNode): boolean {
    const nodeIdx = compiledNode.index;
    const op = compiledNode.opCode;
    switch (op) {
      case OP_ADD:
      case OP_SUB:
      case OP_MUL: {
        const a0 = compiledNode.arg0;
        const a1 = compiledNode.arg1;
        if (a0 < 0 || a1 < 0 || !evalNodeFast(a0) || !evalNodeFast(a1)) {
          return false;
        }
        const k0 = nodeKinds[a0];
        const k1 = nodeKinds[a1];
        if (k0 === NUMERIC_KIND_NONE || k1 === NUMERIC_KIND_NONE) {
          return evalFallbackNumericFast(compiledNode);
        }
        const left = nodeValues[a0];
        const right = nodeValues[a1];
        const f0 = nodeFlags[a0];
        const f1 = nodeFlags[a1];
        const det0 = (f0 & DENSE_FLAG_DETERMINISTIC) !== 0;
        const det1 = (f1 & DENSE_FLAG_DETERMINISTIC) !== 0;
        const det = det0 && det1;
        if (k0 === NUMERIC_KIND_INT && k1 === NUMERIC_KIND_INT) {
          const raw =
            op === OP_ADD
              ? left + right
              : op === OP_SUB
                ? left - right
                : left * right;
          if (!Number.isSafeInteger(raw)) return false;
          nodeValues[nodeIdx] = raw === 0 ? 0 : raw;
          nodeKinds[nodeIdx] = NUMERIC_KIND_INT;
          nodeScales[nodeIdx] = Number.NaN;
          nodeFlags[nodeIdx] = det
            ? DENSE_FLAG_OK | DENSE_FLAG_DETERMINISTIC
            : DENSE_FLAG_OK;
          return true;
        }
        const res =
          op === OP_ADD
            ? left + right
            : op === OP_SUB
              ? left - right
              : left * right;
        if (!Number.isFinite(res)) return false;
        const s0 = nodeScales[a0];
        const s1 = nodeScales[a1];
        let scale = Number.NaN;
        if (op === OP_MUL) {
          const hasS0 = !Number.isNaN(s0);
          const hasS1 = !Number.isNaN(s1);
          if (hasS0 || hasS1) {
            const absL = Math.abs(left);
            const absR = Math.abs(right);
            const leftLinear = (hasS0 ? s0 : absL) * absR;
            const rightLinear = absL * (hasS1 ? s1 : absR);
            if (Number.isFinite(leftLinear) && Number.isFinite(rightLinear)) {
              let candidate = Math.max(leftLinear, rightLinear);
              if (hasS0 && hasS1 && s0 > 0 && s1 > 0) {
                const hi = Math.max(s0, s1);
                const lo = Math.min(s0, s1);
                const cross = DEFAULT_RELATIVE_TOLERANCE * hi * lo;
                if (Number.isFinite(cross) && cross > candidate) {
                  candidate = cross;
                }
              }
              if (candidate > Math.abs(res)) {
                scale = candidate;
              }
            }
          }
        } else if (!det) {
          const absL = Math.abs(left);
          const absR = Math.abs(right);
          const c0 = !Number.isNaN(s0) ? s0 : 0;
          const c1 = !Number.isNaN(s1) ? s1 : 0;
          let candidate = Math.max(absL, absR);
          if (c0 > candidate) candidate = c0;
          if (c1 > candidate) candidate = c1;
          if (Number.isFinite(candidate) && candidate > Math.abs(res)) {
            scale = candidate;
          }
        }
        nodeValues[nodeIdx] = res;
        nodeKinds[nodeIdx] = NUMERIC_KIND_FLOAT;
        nodeScales[nodeIdx] = scale;
        nodeFlags[nodeIdx] = det
          ? DENSE_FLAG_OK | DENSE_FLAG_DETERMINISTIC
          : DENSE_FLAG_OK;
        return true;
      }

      case OP_DIV: {
        const a0 = compiledNode.arg0;
        const a1 = compiledNode.arg1;
        if (a0 < 0 || a1 < 0 || !evalNodeFast(a0) || !evalNodeFast(a1)) {
          return false;
        }
        const k0 = nodeKinds[a0];
        const k1 = nodeKinds[a1];
        if (k0 === NUMERIC_KIND_NONE || k1 === NUMERIC_KIND_NONE) {
          return evalFallbackNumericFast(compiledNode);
        }
        const right = nodeValues[a1];
        if (right === 0) return false;
        const res = nodeValues[a0] / right;
        if (!Number.isFinite(res)) return false;
        const s0 = nodeScales[a0];
        let scale = Number.NaN;
        if (!Number.isNaN(s0)) {
          const cand = s0 / Math.abs(right);
          if (Number.isFinite(cand) && cand > Math.abs(res)) {
            scale = cand;
          }
        }
        const det =
          (nodeFlags[a0] & nodeFlags[a1] & DENSE_FLAG_DETERMINISTIC) !== 0;
        nodeValues[nodeIdx] = res;
        nodeKinds[nodeIdx] = NUMERIC_KIND_FLOAT;
        nodeScales[nodeIdx] = scale;
        nodeFlags[nodeIdx] = det
          ? DENSE_FLAG_OK | DENSE_FLAG_DETERMINISTIC
          : DENSE_FLAG_OK;
        return true;
      }

      case OP_CND: {
        const selected = evalPredFast(compiledNode.arg0);
        if (selected < 0) return false;
        const branchIdx =
          selected === 1 ? compiledNode.arg1 : compiledNode.arg2;
        if (branchIdx < 0 || !evalNodeFast(branchIdx)) return false;
        nodeValues[nodeIdx] = nodeValues[branchIdx];
        nodeKinds[nodeIdx] = nodeKinds[branchIdx];
        nodeScales[nodeIdx] = nodeScales[branchIdx];
        nodeFlags[nodeIdx] = nodeFlags[branchIdx];
        return true;
      }

      case OP_POW: {
        const a0 = compiledNode.arg0;
        const a1 = compiledNode.arg1;
        if (a0 < 0 || a1 < 0 || !evalNodeFast(a0) || !evalNodeFast(a1)) {
          return false;
        }
        const k0 = nodeKinds[a0];
        const k1 = nodeKinds[a1];
        if (k0 === NUMERIC_KIND_NONE || k1 === NUMERIC_KIND_NONE) {
          return evalFallbackNumericFast(compiledNode);
        }
        const base = nodeValues[a0];
        const exp = nodeValues[a1];
        if ((base === 0 && exp < 0) || (base < 0 && !Number.isInteger(exp))) {
          return false;
        }
        if (k0 === NUMERIC_KIND_INT && k1 === NUMERIC_KIND_INT && exp >= 0) {
          let res: number;
          if (exp === 0) {
            res = 1;
          } else if (exp === 1) {
            res = base === 0 ? 0 : base;
          } else if (exp === 2) {
            res = base * base;
            if (!Number.isSafeInteger(res)) return false;
            if (res === 0) res = 0;
          } else if (base === 0) {
            res = 0;
          } else if (base === 1) {
            res = 1;
          } else if (base === -1) {
            res = exp % 2 === 0 ? 1 : -1;
          } else {
            return evalFallbackNumericFast(compiledNode);
          }
          const det =
            (nodeFlags[a0] & nodeFlags[a1] & DENSE_FLAG_DETERMINISTIC) !== 0;
          nodeValues[nodeIdx] = res;
          nodeKinds[nodeIdx] = NUMERIC_KIND_INT;
          nodeScales[nodeIdx] = Number.NaN;
          nodeFlags[nodeIdx] = det
            ? DENSE_FLAG_OK | DENSE_FLAG_DETERMINISTIC
            : DENSE_FLAG_OK;
          return true;
        }
        const res = base ** exp;
        if (!Number.isFinite(res)) return false;
        nodeValues[nodeIdx] = res;
        nodeKinds[nodeIdx] = NUMERIC_KIND_FLOAT;
        nodeScales[nodeIdx] = Number.NaN;
        nodeFlags[nodeIdx] = DENSE_FLAG_OK;
        return true;
      }

      case OP_SQRT: {
        const a0 = compiledNode.arg0;
        if (a0 < 0 || !evalNodeFast(a0)) return false;
        if (nodeKinds[a0] === NUMERIC_KIND_NONE) {
          return evalFallbackNumericFast(compiledNode);
        }
        const value = nodeValues[a0];
        if (value < 0) return false;
        nodeValues[nodeIdx] = Math.sqrt(value);
        nodeKinds[nodeIdx] = NUMERIC_KIND_FLOAT;
        nodeScales[nodeIdx] = Number.NaN;
        nodeFlags[nodeIdx] =
          (nodeFlags[a0] & DENSE_FLAG_DETERMINISTIC) !== 0
            ? DENSE_FLAG_OK | DENSE_FLAG_DETERMINISTIC
            : DENSE_FLAG_OK;
        return true;
      }

      case OP_UMINUS: {
        const a0 = compiledNode.arg0;
        if (a0 < 0 || !evalNodeFast(a0)) return false;
        const k0 = nodeKinds[a0];
        if (k0 === NUMERIC_KIND_NONE) {
          return evalFallbackNumericFast(compiledNode);
        }
        const val = nodeValues[a0];
        const res = k0 === NUMERIC_KIND_INT && val === 0 ? 0 : -val;
        const s0 = nodeScales[a0];
        nodeValues[nodeIdx] = res;
        nodeKinds[nodeIdx] = k0;
        nodeScales[nodeIdx] =
          k0 === NUMERIC_KIND_INT || !(s0 > Math.abs(res)) ? Number.NaN : s0;
        nodeFlags[nodeIdx] =
          (nodeFlags[a0] & DENSE_FLAG_DETERMINISTIC) !== 0
            ? DENSE_FLAG_OK | DENSE_FLAG_DETERMINISTIC
            : DENSE_FLAG_OK;
        return true;
      }

      case OP_ABS: {
        const a0 = compiledNode.arg0;
        if (a0 < 0 || !evalNodeFast(a0)) return false;
        const k0 = nodeKinds[a0];
        if (k0 === NUMERIC_KIND_NONE) {
          return evalFallbackNumericFast(compiledNode);
        }
        const res = Math.abs(nodeValues[a0]);
        const s0 = nodeScales[a0];
        nodeValues[nodeIdx] = res;
        nodeKinds[nodeIdx] = k0;
        nodeScales[nodeIdx] =
          k0 === NUMERIC_KIND_INT || !(s0 > res) ? Number.NaN : s0;
        nodeFlags[nodeIdx] =
          (nodeFlags[a0] & DENSE_FLAG_DETERMINISTIC) !== 0
            ? DENSE_FLAG_OK | DENSE_FLAG_DETERMINISTIC
            : DENSE_FLAG_OK;
        return true;
      }

      case OP_PI: {
        nodeValues[nodeIdx] = Math.PI;
        nodeKinds[nodeIdx] = NUMERIC_KIND_FLOAT;
        nodeScales[nodeIdx] = Number.NaN;
        nodeFlags[nodeIdx] = DENSE_FLAG_OK | DENSE_FLAG_DETERMINISTIC;
        return true;
      }

      case OP_FLOOR:
      case OP_CEIL: {
        const a0 = compiledNode.arg0;
        if (a0 < 0 || !evalNodeFast(a0)) return false;
        if (nodeKinds[a0] === NUMERIC_KIND_NONE) {
          return evalFallbackNumericFast(compiledNode);
        }
        const raw =
          (op === OP_FLOOR
            ? Math.floor(nodeValues[a0])
            : Math.ceil(nodeValues[a0])) || 0;
        if (!Number.isSafeInteger(raw)) return false;
        nodeValues[nodeIdx] = raw;
        nodeKinds[nodeIdx] = NUMERIC_KIND_INT;
        nodeScales[nodeIdx] = Number.NaN;
        nodeFlags[nodeIdx] =
          (nodeFlags[a0] & DENSE_FLAG_DETERMINISTIC) !== 0
            ? DENSE_FLAG_OK | DENSE_FLAG_DETERMINISTIC
            : DENSE_FLAG_OK;
        return true;
      }

      case OP_MIN:
      case OP_MAX: {
        const indices = compiledNode.argIndices;
        if (indices === undefined || indices.length < 2) return false;
        const len = indices.length;
        const firstIdx = indices[0];
        if (firstIdx < 0 || !evalNodeFast(firstIdx)) return false;
        let allTyped = nodeKinds[firstIdx] !== NUMERIC_KIND_NONE;
        let allDet = (nodeFlags[firstIdx] & DENSE_FLAG_DETERMINISTIC) !== 0;
        let selectedIdx = firstIdx;
        let bestVal = nodeValues[firstIdx];
        let hasScale = !Number.isNaN(nodeScales[firstIdx]);
        const isMin = op === OP_MIN;
        for (let i = 1; i < len; i += 1) {
          const argIdx = indices[i];
          if (argIdx < 0 || !evalNodeFast(argIdx)) return false;
          if (nodeKinds[argIdx] === NUMERIC_KIND_NONE) allTyped = false;
          if ((nodeFlags[argIdx] & DENSE_FLAG_DETERMINISTIC) === 0) {
            allDet = false;
          }
          const v = nodeValues[argIdx];
          if (isMin ? v < bestVal : v > bestVal) {
            bestVal = v;
            selectedIdx = argIdx;
          }
          if (!Number.isNaN(nodeScales[argIdx])) hasScale = true;
        }
        if (!allTyped) {
          return evalFallbackNumericFast(compiledNode);
        }
        const resKind = nodeKinds[selectedIdx];
        const res =
          resKind === NUMERIC_KIND_INT && bestVal === 0 ? 0 : bestVal;
        let scale = Number.NaN;
        if (resKind !== NUMERIC_KIND_INT && hasScale) {
          let widest = Number.NaN;
          for (let i = 0; i < len; i += 1) {
            const argIdx = indices[i];
            const s = nodeScales[argIdx];
            if (
              !Number.isNaN(s) &&
              Math.abs(nodeValues[argIdx] - res) <=
                DEFAULT_RELATIVE_TOLERANCE * s
            ) {
              if (!(widest >= s)) widest = s;
            }
          }
          if (widest > Math.abs(res)) {
            scale = widest;
          }
        }
        nodeValues[nodeIdx] = res;
        nodeKinds[nodeIdx] = resKind;
        nodeScales[nodeIdx] = scale;
        nodeFlags[nodeIdx] = allDet
          ? DENSE_FLAG_OK | DENSE_FLAG_DETERMINISTIC
          : DENSE_FLAG_OK;
        return true;
      }

      case OP_SIN:
      case OP_COS:
      case OP_TAN:
      case OP_ASIN:
      case OP_ACOS:
      case OP_ATAN:
      case OP_SINH:
      case OP_COSH:
      case OP_TANH:
      case OP_EXP:
      case OP_RAD:
      case OP_DEG: {
        const a0 = compiledNode.arg0;
        if (a0 < 0 || !evalNodeFast(a0)) return false;
        if (nodeKinds[a0] === NUMERIC_KIND_NONE) {
          return evalFallbackNumericFast(compiledNode);
        }
        const x = nodeValues[a0];
        let res: number;
        switch (op) {
          case OP_SIN:
            res = Math.sin(x);
            break;
          case OP_COS:
            res = Math.cos(x);
            break;
          case OP_TAN:
            res = Math.tan(x);
            break;
          case OP_ASIN:
            if (x < -1 || x > 1) return false;
            res = Math.asin(x);
            break;
          case OP_ACOS:
            if (x < -1 || x > 1) return false;
            res = Math.acos(x);
            break;
          case OP_ATAN:
            res = Math.atan(x);
            break;
          case OP_SINH:
            res = Math.sinh(x);
            break;
          case OP_COSH:
            res = Math.cosh(x);
            break;
          case OP_TANH:
            res = Math.tanh(x);
            break;
          case OP_EXP:
            res = Math.exp(x);
            break;
          case OP_RAD:
            res = x * (Math.PI / 180);
            break;
          default:
            res = x * (180 / Math.PI);
            break;
        }
        if (!Number.isFinite(res)) return false;
        nodeValues[nodeIdx] = res;
        nodeKinds[nodeIdx] = NUMERIC_KIND_FLOAT;
        nodeScales[nodeIdx] = Number.NaN;
        nodeFlags[nodeIdx] = DENSE_FLAG_OK;
        return true;
      }

      case OP_ATAN2: {
        const a0 = compiledNode.arg0;
        const a1 = compiledNode.arg1;
        if (a0 < 0 || a1 < 0 || !evalNodeFast(a0) || !evalNodeFast(a1)) {
          return false;
        }
        if (
          nodeKinds[a0] === NUMERIC_KIND_NONE ||
          nodeKinds[a1] === NUMERIC_KIND_NONE
        ) {
          return evalFallbackNumericFast(compiledNode);
        }
        const res = Math.atan2(nodeValues[a0], nodeValues[a1]);
        if (!Number.isFinite(res)) return false;
        nodeValues[nodeIdx] = res;
        nodeKinds[nodeIdx] = NUMERIC_KIND_FLOAT;
        nodeScales[nodeIdx] = Number.NaN;
        nodeFlags[nodeIdx] = DENSE_FLAG_OK;
        return true;
      }

      case OP_LOG: {
        const a0 = compiledNode.arg0;
        if (a0 < 0 || !evalNodeFast(a0)) return false;
        if (nodeKinds[a0] === NUMERIC_KIND_NONE) {
          return evalFallbackNumericFast(compiledNode);
        }
        const x = nodeValues[a0];
        if (x <= 0) return false;
        let res: number;
        if (compiledNode.argCount === 2) {
          const a1 = compiledNode.arg1;
          if (a1 < 0 || !evalNodeFast(a1)) return false;
          if (nodeKinds[a1] === NUMERIC_KIND_NONE) {
            return evalFallbackNumericFast(compiledNode);
          }
          const base = nodeValues[a1];
          if (base <= 0 || base === 1) return false;
          res = Math.log(x) / Math.log(base);
        } else {
          res = Math.log(x);
        }
        if (!Number.isFinite(res)) return false;
        nodeValues[nodeIdx] = res;
        nodeKinds[nodeIdx] = NUMERIC_KIND_FLOAT;
        nodeScales[nodeIdx] = Number.NaN;
        nodeFlags[nodeIdx] = DENSE_FLAG_OK;
        return true;
      }

      case OP_FALLBACK_NUMERIC:
        return evalFallbackNumericFast(compiledNode);

      default:
        return false;
    }
  }

  function evalNodeFast(nodeIndex: number): boolean {
    const flags = nodeFlags[nodeIndex];
    if ((flags & DENSE_FLAG_OK) !== 0) return true;
    if (flags !== DENSE_FLAG_UNVISITED) return false;
    nodeFlags[nodeIndex] = DENSE_FLAG_VISITING;
    const compiledNode = allNodes[nodeIndex];
    switch (compiledNode.modeCode) {
      case MODE_LITERAL: {
        if (compiledNode.literalParamSlot >= 0) {
          const slot = compiledNode.literalParamSlot;
          const val = paramValues[slot];
          if (!Number.isFinite(val)) {
            nodeFlags[nodeIndex] = DENSE_FLAG_FAILED;
            return false;
          }
          nodeValues[nodeIndex] = val;
          nodeKinds[nodeIndex] = paramKinds[slot];
          nodeScales[nodeIndex] = Number.NaN;
          nodeFlags[nodeIndex] =
            DENSE_FLAG_OK | DENSE_FLAG_EXACT | DENSE_FLAG_DETERMINISTIC;
          return true;
        }
        if (compiledNode.literalExtSlot >= 0) {
          const slot = compiledNode.literalExtSlot;
          const val = extOutValues[slot];
          if (!Number.isFinite(val)) {
            nodeFlags[nodeIndex] = DENSE_FLAG_FAILED;
            return false;
          }
          nodeValues[nodeIndex] = val;
          nodeKinds[nodeIndex] = extOutKinds[slot];
          nodeScales[nodeIndex] = Number.NaN;
          nodeFlags[nodeIndex] =
            DENSE_FLAG_OK | DENSE_FLAG_EXACT | DENSE_FLAG_DETERMINISTIC;
          return true;
        }
        if (!compiledNode.staticLitOk) {
          nodeFlags[nodeIndex] = DENSE_FLAG_FAILED;
          return false;
        }
        nodeValues[nodeIndex] = compiledNode.staticLitValue;
        nodeKinds[nodeIndex] = compiledNode.staticLitKind;
        nodeScales[nodeIndex] = Number.NaN;
        nodeFlags[nodeIndex] =
          DENSE_FLAG_OK | DENSE_FLAG_EXACT | DENSE_FLAG_DETERMINISTIC;
        return true;
      }

      case MODE_SYMBOL: {
        const targetIdx = compiledNode.targetSymIndex;
        if (targetIdx < 0 || !evalSymbolFast(targetIdx)) {
          nodeFlags[nodeIndex] = DENSE_FLAG_FAILED;
          return false;
        }
        nodeValues[nodeIndex] = symValues[targetIdx];
        nodeKinds[nodeIndex] = symKinds[targetIdx];
        nodeScales[nodeIndex] = symScales[targetIdx];
        nodeFlags[nodeIndex] = symFlags[targetIdx];
        return true;
      }

      case MODE_FUNCTION: {
        if (!evalFunctionFast(compiledNode)) {
          nodeFlags[nodeIndex] = DENSE_FLAG_FAILED;
          return false;
        }
        return true;
      }

      default:
        nodeFlags[nodeIndex] = DENSE_FLAG_FAILED;
        return false;
    }
  }

  function evalSymbolFast(symbolIndex: number): boolean {
    const flags = symFlags[symbolIndex];
    if ((flags & DENSE_FLAG_OK) !== 0) return true;
    if (flags !== DENSE_FLAG_UNVISITED) return false;
    symFlags[symbolIndex] = DENSE_FLAG_VISITING;
    const graph = allGraphs[symbolIndex];
    switch (graph.defKindCode) {
      case DEF_KIND_FORMULA: {
        if (graph.rootIsLiteral || graph.formulaRootNodeIndex < 0) {
          symFlags[symbolIndex] = DENSE_FLAG_FAILED;
          return false;
        }
        const rootIdx = graph.formulaRootNodeIndex;
        if (!evalNodeFast(rootIdx)) {
          symFlags[symbolIndex] = DENSE_FLAG_FAILED;
          return false;
        }
        symValues[symbolIndex] = nodeValues[rootIdx];
        symKinds[symbolIndex] = nodeKinds[rootIdx];
        symScales[symbolIndex] = nodeScales[rootIdx];
        symFlags[symbolIndex] = nodeFlags[rootIdx];
        return true;
      }

      case DEF_KIND_INPUT: {
        switch (graph.inputSourceKind) {
          case INPUT_SOURCE_ROOT_PARAM: {
            const pIdx = graph.rootParamIndex;
            symValues[symbolIndex] = rootBindingValues[pIdx];
            symKinds[symbolIndex] = rootBindingKinds[pIdx];
            symScales[symbolIndex] = Number.NaN;
            symFlags[symbolIndex] =
              DENSE_FLAG_OK | DENSE_FLAG_EXACT | DENSE_FLAG_DETERMINISTIC;
            return true;
          }
          case INPUT_SOURCE_CHILD_SYMBOL: {
            const targetIdx = graph.callerSymIndex;
            if (!evalSymbolFast(targetIdx)) {
              symFlags[symbolIndex] = DENSE_FLAG_FAILED;
              return false;
            }
            symValues[symbolIndex] = symValues[targetIdx];
            symKinds[symbolIndex] = symKinds[targetIdx];
            symScales[symbolIndex] = symScales[targetIdx];
            symFlags[symbolIndex] = symFlags[targetIdx];
            return true;
          }
          case INPUT_SOURCE_LITERAL:
          case INPUT_SOURCE_CHILD_STATIC: {
            if (!graph.constOk) {
              symFlags[symbolIndex] = DENSE_FLAG_FAILED;
              return false;
            }
            symValues[symbolIndex] = graph.constValue;
            symKinds[symbolIndex] = graph.constKind;
            symScales[symbolIndex] = Number.NaN;
            symFlags[symbolIndex] =
              DENSE_FLAG_OK | DENSE_FLAG_EXACT | DENSE_FLAG_DETERMINISTIC;
            return true;
          }
          default:
            symFlags[symbolIndex] = DENSE_FLAG_FAILED;
            return false;
        }
      }

      case DEF_KIND_CONSTANT: {
        if (!graph.constOk) {
          symFlags[symbolIndex] = DENSE_FLAG_FAILED;
          return false;
        }
        symValues[symbolIndex] = graph.constValue;
        symKinds[symbolIndex] = graph.constKind;
        symScales[symbolIndex] = Number.NaN;
        symFlags[symbolIndex] =
          DENSE_FLAG_OK | DENSE_FLAG_EXACT | DENSE_FLAG_DETERMINISTIC;
        return true;
      }

      case DEF_KIND_EXTERNAL: {
        const extIdx = graph.extSlotIndex;
        if (extIdx < 0) {
          symFlags[symbolIndex] = DENSE_FLAG_FAILED;
          return false;
        }
        symValues[symbolIndex] = extOutValues[extIdx];
        symKinds[symbolIndex] = extOutKinds[extIdx];
        symScales[symbolIndex] = Number.NaN;
        symFlags[symbolIndex] =
          DENSE_FLAG_OK | DENSE_FLAG_EXACT | DENSE_FLAG_DETERMINISTIC;
        return true;
      }

      default:
        symFlags[symbolIndex] = DENSE_FLAG_FAILED;
        return false;
    }
  }

  const beginDenseRow = (): void => {
    nodeFlags.fill(DENSE_FLAG_UNVISITED);
    symFlags.fill(DENSE_FLAG_UNVISITED);
  };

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
    symbolCount,
    totalNodeCount,
    nodeValues,
    nodeKinds,
    nodeFlags,
    nodeScales,
    symValues,
    symKinds,
    symFlags,
    symScales,
    paramValues,
    paramKinds,
    rootBindingValues,
    rootBindingKinds,
    extOutValues,
    extOutKinds,
    symbolIndexOf: (symbolId) => compiledGraphs.get(symbolId)?.symbolIndex ?? -1,
    nodeIndexOf: (symbolId, nodeKey) =>
      compiledGraphs.get(symbolId)?.compiledNodes.get(nodeKey)?.index ?? -1,
    paramSlotOffset: (invocationIndex) =>
      invocationParamOffsets[invocationIndex] ?? 0,
    paramSlotCount: (invocationIndex) =>
      invocationParamCounts[invocationIndex] ?? 0,
    beginDenseRow,
    evalNodeFast,
    evalSymbolFast,
  };
};
