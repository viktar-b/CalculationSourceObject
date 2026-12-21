import type { z } from 'zod';
import {
  type CalculationSourceLiteral,
  type CalculationSourceSymbol,
  type CalculationSourceValueNode,
  collectCsoSymbols,
} from '../calculation-source/object-schema.ts';
import type { AuthoringEvidence } from '../contracts/authoring.ts';
import type { BatchRowDelta, PackedBatchRowDelta } from '../contracts/batch.ts';
import {
  compareUtf8,
  exactCaptureHash,
  hasCompleteResolvedInputKinds,
  resolvedInputKind,
  type SourceSpan,
} from '../contracts/common.ts';
import type { EngineeringCheck } from '../contracts/execution-schema.ts';
import {
  equalInputs,
  type ExecutionPayload,
  type InputBinding,
  type Invocation,
  type MethodHelperRecord,
  type OperationObservation,
  precedes,
  sameSpan,
  type SymbolDefinition,
  type SymbolObservation,
} from '../contracts/execution.ts';
import type { ExternalCall } from '../contracts/external.ts';
import type { InputBounds } from '../contracts/input-parameter.ts';
import {
  contractNumericValueIssue,
  isMatchingNumericDraft,
  type NumericKind,
} from '../contracts/numbers.ts';
import {
  type ExternalReferenceBinding,
  ExternalReferenceBindingSchema,
  type ReferenceCase,
  ReferenceCasesSchema,
  referenceBindingKey,
} from '../contracts/reference.ts';
import {
  branchLabel,
  legacyBranchLabel,
  reproduceBranches,
  reproducePredicate,
} from '../semantics/branches.ts';
import {
  methodExternalCalls,
  methodInvocationBindings,
  validateMethodBindings,
} from '../semantics/method-bindings.ts';
import {
  type NumericKindCode,
  NUMERIC_KIND_FLOAT,
  NUMERIC_KIND_INT,
  NUMERIC_KIND_NONE,
  numericKindToCode,
  validateNumber,
} from '../semantics/numeric.ts';
import { isPlainObject } from '../shared/plain-json.ts';
import {
  createFormulaEvaluator,
  type EvaluationFailure,
  type ExternalOutputAuthority,
  type FormulaEvaluator,
  type FormulaGraph,
  type FormulaRowOverlay,
} from './evaluate.ts';

type Path = (string | number)[];
type AuthoringParameter = AuthoringEvidence['parameters'][number];
type AuthoringOutput = AuthoringEvidence['outputs'][number];
type AuthoringOutputDeclaration =
  AuthoringEvidence['outputDeclarations'][number];

export interface ParameterBound {
  readonly bounds: InputBounds;
  readonly unit: string;
  readonly parameterName: string;
  readonly symbolId: string;
}

export interface StaticInvocationInfo {
  readonly index: number;
  readonly invocation: Invocation;
  readonly bindingsByName: ReadonlyMap<string, InputBinding>;
  readonly parameterInputDefinitions: readonly {
    readonly symbolIndex: number;
    readonly symbolId: string;
    readonly parameterName: string;
  }[];
  readonly literalParameterSymbols: readonly {
    readonly symbolId: string;
    readonly parameterName: string;
  }[];
  readonly isTableInvocation: boolean;
}

export interface StaticDefinitionInfo {
  readonly definition: SymbolDefinition;
  readonly invocation: Invocation;
  readonly graph: FormulaGraph;
  readonly symbol: CalculationSourceSymbol;
  readonly rootNode: CalculationSourceValueNode | undefined;
  readonly hasSymbolResult: boolean;
  readonly cachedNodes: readonly CalculationSourceValueNode[];
}

export interface StaticExternalCallInfo {
  readonly index: number;
  readonly call: ExternalCall;
  readonly invocation: Invocation;
  readonly defaultsByName: ReadonlyMap<
    string,
    { readonly value: number; readonly numericKind?: NumericKind }
  >;
  readonly declaredInputSymbols: readonly {
    readonly name: string;
    readonly symbolId: string;
    readonly numericType: NumericKind;
  }[];
  readonly declaredOutputSymbols: readonly {
    readonly name: string;
    readonly symbolId: string;
    readonly numericType: NumericKind;
  }[];
}

export interface ExternalReferenceSlot {
  readonly externalCallId: string;
  readonly outputName: string;
  readonly symbolId: string;
}

interface TableBranchSpec {
  readonly invocationId: string;
  readonly symbolId: string;
  readonly symbol: CalculationSourceSymbol;
  readonly glyphs: ReadonlyMap<string, string>;
  readonly quantityNodes: NonNullable<
    ExecutionPayload['methods']
  >[number]['quantities'][number]['nodes'];
}

interface PlanOutcomeSpec {
  readonly methodId?: string;
  readonly booleans?: MethodHelperRecord['booleans'];
  readonly checks?: readonly EngineeringCheck[];
  readonly applicability?: readonly EngineeringCheck[];
  readonly matchingInvocationIds: readonly string[];
}

export type PreparedReferenceIndex =
  | { readonly kind: 'none' }
  | {
      readonly kind: 'invalid';
      readonly raw: unknown;
      readonly issues: readonly z.core.$ZodIssue[];
    }
  | {
      readonly kind: 'indexed';
      readonly byKey: ReadonlyMap<
        string,
        readonly { readonly index: number; readonly reference: ReferenceCase }[]
      >;
      readonly hasLegacyCases: boolean;
      readonly hasExternalCases: boolean;
      readonly boundIssuesCache: Map<
        ReferenceCase,
        readonly z.core.$ZodIssue[]
      >;
    };

export interface DenseRootBindingPlan {
  readonly paramPos: number;
  readonly paramSlot: number;
  readonly isBaseEntrySupplied: boolean;
  readonly baseValue: number;
  readonly baseKind: NumericKindCode;
  readonly bounds: InputBounds | undefined;
}

export interface DenseChildBindingPlan {
  readonly invIdx: number;
  readonly paramPos: number;
  readonly paramSlot: number;
  readonly isCallerSymbol: boolean;
  readonly sourceSymIdx: number;
  readonly staticValue: number;
  readonly staticKind: NumericKindCode;
  readonly bounds: InputBounds | undefined;
}

export interface DenseCacheCheck {
  readonly nodeIdx: number;
  /** 0 = symbol obs, 1 = referenced symbol obs, 2 = root param literal, 3 = static literal */
  readonly source: 0 | 1 | 2 | 3;
  readonly index: number;
  readonly staticValue: number;
  readonly staticKind: NumericKindCode;
}

export interface DenseDefinitionCheck {
  /** 0 = input, 1 = constant, 2 = formula */
  readonly category: 0 | 1 | 2;
  readonly rootNodeIdx: number;
  readonly obsIdx: number;
  /** 0 = static literal/constant, 1 = root param binding, 2 = child binding */
  readonly sourceKind: 0 | 1 | 2;
  readonly sourceIndex: number;
  readonly staticValue: number;
  readonly staticKind: NumericKindCode;
  readonly caches: readonly DenseCacheCheck[];
}

export interface DenseIntParamCheck {
  readonly paramIndex: number;
  readonly paramSlot: number;
  readonly obsIdx: number;
}

export interface DenseVerificationPlan {
  readonly canRunFastProtocol2: boolean;
  readonly hasAuthoring: boolean;
  readonly invParamNames: readonly (readonly string[])[];
  readonly invParamSlotOffsets: Int32Array;
  readonly rootInvIndex: number;
  readonly rootModuleId: string;
  readonly rootParamIndexByName: ReadonlyMap<string, number>;
  readonly rootExpectedParamLocations: readonly (SourceSpan | undefined)[];
  readonly rootBaseBindings: readonly (InputBinding | undefined)[];
  readonly rootBindings: readonly DenseRootBindingPlan[];
  readonly childBindings: readonly DenseChildBindingPlan[];
  readonly obsSymbolIds: readonly string[];
  readonly obsIndexBySymbolId: ReadonlyMap<string, number>;
  readonly outputCount: number;
  readonly outputSymIndices: Int32Array;
  readonly extInputCounts: Int32Array;
  readonly extOutputCounts: Int32Array;
  readonly intParamChecks: readonly DenseIntParamCheck[];
  readonly defChecks: readonly DenseDefinitionCheck[];
  readonly inputCount: number;
  readonly inputCacheCount: number;
  readonly constantCount: number;
  readonly constantCacheCount: number;
  readonly formulaCount: number;
  readonly formulaCacheCount: number;
  readonly sortedEntryParamIndices: Int32Array;
  readonly seenRootBindingScratch: Uint8Array;
  readonly paramValuesScratch: Float64Array;
  readonly paramKindsScratch: Uint8Array;
  readonly rootValuesScratch: Float64Array;
  readonly rootBindingValuesScratch: Float64Array;
  readonly rootBindingKindsScratch: Uint8Array;
  readonly obsValuesScratch: Float64Array;
  readonly obsKindsScratch: Uint8Array;
  readonly outValuesScratch: Float64Array;
  readonly outKindsScratch: Uint8Array;
}

export interface PreparedExecutionContext {
  readonly execution: ExecutionPayload;
  readonly evaluator: FormulaEvaluator;
  readonly modules: ReadonlyMap<string, string>;
  readonly invocationsById: ReadonlyMap<string, StaticInvocationInfo>;
  readonly invocationsList: readonly StaticInvocationInfo[];
  readonly definitionsBySymbolId: ReadonlyMap<string, StaticDefinitionInfo>;
  readonly csoSymbolsById: ReadonlyMap<string, CalculationSourceSymbol>;
  readonly parameterBoundsByInvocation: ReadonlyMap<
    string,
    ReadonlyMap<string, ParameterBound>
  >;
  readonly authoringParametersByInvocation: ReadonlyMap<
    string,
    ReadonlyMap<
      string,
      { readonly index: number; readonly parameter: AuthoringParameter }
    >
  >;
  readonly intParameters: readonly {
    readonly index: number;
    readonly invocationId: string;
    readonly parameterName: string;
    readonly symbolId: string;
  }[];
  readonly outputDeclarationsByInvocation: ReadonlyMap<
    string,
    ReadonlyMap<string, AuthoringOutputDeclaration>
  >;
  readonly outputDeclarationCount: number;
  readonly outputOrder: readonly AuthoringOutputDeclaration[];
  readonly hasExternal: boolean;
  readonly externalCallsById: ReadonlyMap<string, StaticExternalCallInfo>;
  readonly externalCallsList: readonly StaticExternalCallInfo[];
  readonly externalOutputSlotMap: ReadonlyMap<
    string,
    ReadonlyMap<string, ExternalReferenceSlot>
  >;
  readonly externalReferenceSlots: readonly ExternalReferenceSlot[];
  readonly hasStructuredOutcomes: boolean;
  readonly tableBranchSpecs: readonly TableBranchSpec[];
  readonly planOutcomeSpecs: readonly PlanOutcomeSpec[];
  readonly childInvocationsByParent: ReadonlyMap<string, readonly Invocation[]>;
  readonly calculatedSymbolIds: ReadonlySet<string>;
  readonly symbolUnitsById: ReadonlyMap<string, string | undefined>;
  readonly sortedEntryParameterNames: readonly string[];
  readonly referenceIndex: PreparedReferenceIndex;
  readonly densePlan: DenseVerificationPlan;
}

export interface RowInvocationState {
  readonly id: string;
  readonly staticInfo: StaticInvocationInfo;
  readonly resolvedInputs: Record<string, number>;
  readonly resolvedInputKinds?: Record<string, NumericKind>;
  readonly inputBindings: readonly InputBinding[];
  readonly bindingsByName: ReadonlyMap<string, InputBinding>;
  readonly bindingsOverridden: boolean;
}

export interface RowExternalCallState {
  readonly staticInfo: StaticExternalCallInfo;
  readonly inputs: ExternalCall['inputs'];
  readonly outputs: ExternalCall['outputs'];
  readonly outputsByName: ReadonlyMap<string, ExternalCall['outputs'][number]>;
  readonly warnings: readonly string[];
}

export interface PreparedRowState {
  readonly isBase: boolean;
  readonly entry: ExecutionPayload['entry'];
  readonly invocations: readonly RowInvocationState[];
  readonly invocationsById: ReadonlyMap<string, RowInvocationState>;
  readonly observationsBySymbolId: ReadonlyMap<string, SymbolObservation>;
  readonly operationObservationsBySymbolId:
    | ReadonlyMap<string, readonly OperationObservation[]>
    | undefined;
  readonly outputs: readonly AuthoringOutput[];
  readonly externalCalls?: readonly RowExternalCallState[];
  readonly externalCallsById?: ReadonlyMap<string, RowExternalCallState>;
  readonly runId?: string;
  readonly symbolResultsOverride?: ReadonlyMap<
    string,
    CalculationSourceLiteral | null
  >;
  readonly nodeResultsOverride?: ReadonlyMap<
    string,
    ReadonlyMap<string, CalculationSourceLiteral | null>
  >;
  readonly rootLiteralOverrides?: ReadonlyMap<
    string,
    CalculationSourceLiteral | null
  >;
  readonly hasExplicitSymbolLiterals?: boolean;
  readonly overlay: FormulaRowOverlay;
  readonly branchOutcomes?: ExecutionPayload['branchOutcomes'];
  readonly booleanOutcomes?: ExecutionPayload['booleanOutcomes'];
  readonly checkOutcomes?: ExecutionPayload['checkOutcomes'];
  readonly applicabilityOutcomes?: ExecutionPayload['applicabilityOutcomes'];
  readonly operationObservations?: readonly OperationObservation[];
}

const formatNumericDraft = (
  value: number,
  numericKind?: NumericKind,
): string => {
  if (Object.is(value, -0)) {
    return numericKind === 'int' ? '0' : '-0.0';
  }
  const text = String(value);
  return numericKind === 'float' && !/[.eE]/.test(text) ? `${text}.0` : text;
};

const equalInputBinding = (
  left: InputBinding,
  right: InputBinding,
): boolean => {
  if (
    left.kind !== right.kind ||
    left.parameterName !== right.parameterName ||
    !sameSpan(left.parameterLocation, right.parameterLocation)
  ) {
    return false;
  }
  if (left.kind === 'entrySupplied' && right.kind === 'entrySupplied') {
    return (
      Object.is(left.value, right.value) &&
      left.numericKind === right.numericKind
    );
  }
  if (left.kind === 'parsedDefault' && right.kind === 'parsedDefault') {
    return (
      Object.is(left.value, right.value) &&
      left.numericKind === right.numericKind &&
      sameSpan(left.defaultLocation, right.defaultLocation)
    );
  }
  if (left.kind === 'callerLiteral' && right.kind === 'callerLiteral') {
    return (
      Object.is(left.value, right.value) &&
      left.numericKind === right.numericKind &&
      sameSpan(left.callerLocation, right.callerLocation)
    );
  }
  if (left.kind === 'callerSymbol' && right.kind === 'callerSymbol') {
    return (
      left.source.symbolId === right.source.symbolId &&
      left.source.nodeKey === right.source.nodeKey &&
      sameSpan(left.callerLocation, right.callerLocation)
    );
  }
  return false;
};

const customIssue = (
  diagnosticCode: string,
  path: Path,
  message: string,
  identity?: {
    readonly symbolId?: string;
    readonly parameterName?: string;
  },
): z.core.$ZodIssue => ({
  code: 'custom',
  path,
  message,
  params: {
    diagnosticCode,
    ...identity,
  },
});

export const buildPreparedExecutionContext = (
  execution: ExecutionPayload,
  referenceCases: unknown,
): PreparedExecutionContext => {
  const evaluator = createFormulaEvaluator(execution);
  const modules = new Map<string, string>(
    execution.sourceManifest.map((item) => [item.moduleId, item.sha256]),
  );
  const csoSymbolsById = new Map<string, CalculationSourceSymbol>(
    collectCsoSymbols(execution.cso).map((symbol) => [symbol.id, symbol]),
  );

  const tableInvocationIds = new Set<string>();
  const methodRecords = new Map(
    (execution.methods ?? []).map((method) => [method.id, method]),
  );
  const tableBranchSpecs: TableBranchSpec[] = [];
  for (const table of execution.tables ?? []) {
    const method = methodRecords.get(table.methodId);
    if (!method) continue;
    for (const caseItem of table.cases) {
      for (const { plan, invocation } of methodInvocationBindings(
        execution,
        method,
        caseItem.invocationId,
      )) {
        tableInvocationIds.add(invocation.id);
        for (const extCall of methodExternalCalls(plan.content)) {
          const child = execution.invocations.find(
            (item) =>
              'parentInvocationId' in item &&
              item.parentInvocationId === invocation.id &&
              item.callBindingName === extCall.binding,
          );
          if (child) {
            tableInvocationIds.add(child.id);
          }
        }
        const glyphs = new Map<string, string>();
        for (const quantity of plan.quantities) {
          glyphs.set(quantity.variableName, quantity.glyph);
          glyphs.set(quantity.selectionName, quantity.glyph);
        }
        for (const quantity of plan.quantities) {
          if (quantity.role === 'input') continue;
          const definition = invocation.symbols.find(
            (item) => item.variableName === quantity.variableName,
          );
          const symbol = definition
            ? csoSymbolsById.get(definition.symbolId)
            : undefined;
          if (!definition || !symbol) continue;
          tableBranchSpecs.push({
            invocationId: invocation.id,
            symbolId: definition.symbolId,
            symbol,
            glyphs,
            quantityNodes: quantity.nodes,
          });
        }
      }
    }
  }

  const planOutcomeSpecs: PlanOutcomeSpec[] = [];
  const collectPlanSpecs = (plan: MethodHelperRecord): void => {
    const matchingInvocationIds: string[] = [];
    for (const invocation of execution.invocations) {
      if (
        invocation.function === plan.function &&
        invocation.moduleId === plan.moduleId
      ) {
        matchingInvocationIds.push(invocation.id);
      }
    }
    planOutcomeSpecs.push({
      methodId: plan.id,
      booleans: plan.booleans,
      checks: plan.checks,
      applicability: plan.applicability,
      matchingInvocationIds,
    });
    for (const helper of plan.helpers) {
      collectPlanSpecs(helper);
    }
  };
  for (const method of execution.methods ?? []) {
    collectPlanSpecs(method);
  }
  for (const invocation of execution.invocations) {
    if (
      (invocation.checks?.length ?? 0) > 0 ||
      (invocation.applicability?.length ?? 0) > 0
    ) {
      planOutcomeSpecs.push({
        checks: invocation.checks,
        applicability: invocation.applicability,
        matchingInvocationIds: [invocation.id],
      });
    }
  }

  const childInvocationsByParent = new Map<string, Invocation[]>();
  const invocationsById = new Map<string, StaticInvocationInfo>();
  const invocationsList: StaticInvocationInfo[] = [];
  const definitionsBySymbolId = new Map<string, StaticDefinitionInfo>();
  const calculatedSymbolIds = new Set<string>();

  for (const [index, invocation] of execution.invocations.entries()) {
    if ('parentInvocationId' in invocation) {
      const existing = childInvocationsByParent.get(
        invocation.parentInvocationId,
      );
      if (existing) {
        existing.push(invocation);
      } else {
        childInvocationsByParent.set(invocation.parentInvocationId, [
          invocation,
        ]);
      }
    }
    const bindingsByName = new Map<string, InputBinding>();
    for (const binding of invocation.inputBindings) {
      if (!bindingsByName.has(binding.parameterName)) {
        bindingsByName.set(binding.parameterName, binding);
      }
    }
    const parameterInputDefinitions: {
      readonly symbolIndex: number;
      readonly symbolId: string;
      readonly parameterName: string;
    }[] = [];
    const literalParameterSymbols: {
      readonly symbolId: string;
      readonly parameterName: string;
    }[] = [];
    for (const [symbolIndex, definition] of invocation.symbols.entries()) {
      if (definition.kind === 'formula' || definition.kind === 'unsupported') {
        calculatedSymbolIds.add(definition.symbolId);
      }
      const graph = evaluator.graphs.get(definition.symbolId);
      const symbol = csoSymbolsById.get(definition.symbolId);
      if (graph && symbol) {
        const rootNode = graph.nodes.get(symbol.valueTree.rootKey);
        const cachedNodes: CalculationSourceValueNode[] = [];
        for (const node of symbol.valueTree.nodes) {
          if (Object.hasOwn(node, 'result')) {
            cachedNodes.push(node);
          }
        }
        definitionsBySymbolId.set(definition.symbolId, {
          definition,
          invocation,
          graph,
          symbol,
          rootNode,
          hasSymbolResult: Object.hasOwn(symbol.valueTree, 'result'),
          cachedNodes,
        });
        if (
          definition.kind === 'input' &&
          definition.givenSource.kind === 'parameter'
        ) {
          parameterInputDefinitions.push({
            symbolIndex,
            symbolId: definition.symbolId,
            parameterName: definition.givenSource.parameterName,
          });
          if (rootNode?.mode === 'LITERAL') {
            literalParameterSymbols.push({
              symbolId: definition.symbolId,
              parameterName: definition.givenSource.parameterName,
            });
          }
        }
      }
    }
    const info: StaticInvocationInfo = {
      index,
      invocation,
      bindingsByName,
      parameterInputDefinitions,
      literalParameterSymbols,
      isTableInvocation: tableInvocationIds.has(invocation.id),
    };
    invocationsById.set(invocation.id, info);
    invocationsList.push(info);
  }

  const parameterBoundsByInvocation = new Map<
    string,
    Map<string, ParameterBound>
  >();
  const authoringParametersByInvocation = new Map<
    string,
    Map<
      string,
      { readonly index: number; readonly parameter: AuthoringParameter }
    >
  >();
  const intParameters: {
    readonly index: number;
    readonly invocationId: string;
    readonly parameterName: string;
    readonly symbolId: string;
  }[] = [];
  for (const [index, parameter] of (
    execution.authoring?.parameters ?? []
  ).entries()) {
    let paramsForInv = authoringParametersByInvocation.get(
      parameter.invocationId,
    );
    if (!paramsForInv) {
      paramsForInv = new Map();
      authoringParametersByInvocation.set(parameter.invocationId, paramsForInv);
    }
    paramsForInv.set(parameter.parameterName, { index, parameter });
    if (parameter.bounds !== undefined) {
      let boundsForInv = parameterBoundsByInvocation.get(
        parameter.invocationId,
      );
      if (!boundsForInv) {
        boundsForInv = new Map();
        parameterBoundsByInvocation.set(parameter.invocationId, boundsForInv);
      }
      boundsForInv.set(parameter.parameterName, {
        bounds: parameter.bounds,
        unit: parameter.unit,
        parameterName: parameter.parameterName,
        symbolId: parameter.symbolId,
      });
    }
    if (parameter.numericType === 'int') {
      intParameters.push({
        index,
        invocationId: parameter.invocationId,
        parameterName: parameter.parameterName,
        symbolId: parameter.symbolId,
      });
    }
  }

  const outputDeclarationsByInvocation = new Map<
    string,
    Map<string, AuthoringOutputDeclaration>
  >();
  const outputOrder: AuthoringOutputDeclaration[] = [];
  if (execution.authoring !== undefined) {
    for (const declaration of execution.authoring.outputDeclarations) {
      let forInv = outputDeclarationsByInvocation.get(declaration.invocationId);
      if (!forInv) {
        forInv = new Map();
        outputDeclarationsByInvocation.set(declaration.invocationId, forInv);
      }
      forInv.set(declaration.name, declaration);
    }
    // Preserve exact output iteration order from baseExecution.authoring.outputs.
    for (const output of execution.authoring.outputs) {
      const declaration = outputDeclarationsByInvocation
        .get(output.invocationId)
        ?.get(output.name);
      if (declaration) {
        outputOrder.push(declaration);
      }
    }
  }

  const hasExternal = execution.externalCalls !== undefined;
  const externalCallsById = new Map<string, StaticExternalCallInfo>();
  const externalCallsList: StaticExternalCallInfo[] = [];
  const externalOutputSlotMap = new Map<
    string,
    Map<string, ExternalReferenceSlot>
  >();
  const externalReferenceSlots: ExternalReferenceSlot[] = [];

  for (const [index, call] of (execution.externalCalls ?? []).entries()) {
    const invInfo = invocationsById.get(call.id);
    if (!invInfo) continue;
    const defaultsByName = new Map(
      call.declaration.interface.defaults.map((item) => [
        item.name,
        {
          value: item.value,
          ...(item.numericKind === undefined
            ? {}
            : { numericKind: item.numericKind }),
        },
      ]),
    );
    const declaredInputSymbols = call.inputs.map((item) => ({
      name: item.name,
      symbolId: item.symbolId,
      numericType: item.numericType,
    }));
    const declaredOutputSymbols = call.outputs.map((item) => ({
      name: item.name,
      symbolId: item.symbolId,
      numericType: item.numericType,
    }));
    const info: StaticExternalCallInfo = {
      index,
      call,
      invocation: invInfo.invocation,
      defaultsByName,
      declaredInputSymbols,
      declaredOutputSymbols,
    };
    externalCallsById.set(call.id, info);
    externalCallsList.push(info);
    const slotForCall = new Map<string, ExternalReferenceSlot>();
    for (const output of call.outputs) {
      const slot: ExternalReferenceSlot = {
        externalCallId: call.id,
        outputName: output.name,
        symbolId: output.symbolId,
      };
      slotForCall.set(output.name, slot);
      externalReferenceSlots.push(slot);
    }
    externalOutputSlotMap.set(call.id, slotForCall);
  }

  const symbolUnitsById = new Map<string, string | undefined>();
  for (const symbol of csoSymbolsById.values()) {
    symbolUnitsById.set(symbol.id, symbol.unit);
  }

  const sortedEntryParameterNames = Object.keys(
    execution.entry.resolvedInputs,
  ).sort(compareUtf8);

  const referenceIndex = buildReferenceIndex(referenceCases);

  const hasStructuredOutcomes =
    (execution.methods?.length ?? 0) > 0 ||
    (execution.tables?.length ?? 0) > 0 ||
    planOutcomeSpecs.length > 0;

  const densePlan = buildDenseVerificationPlan({
    execution,
    evaluator,
    invocationsList,
    definitionsBySymbolId,
    parameterBoundsByInvocation,
    authoringParametersByInvocation,
    intParameters,
    outputOrder,
    externalCallsList,
    sortedEntryParameterNames,
    hasExternal,
    hasStructuredOutcomes,
    referenceIndex,
  });

  return {
    execution,
    evaluator,
    modules,
    invocationsById,
    invocationsList,
    definitionsBySymbolId,
    csoSymbolsById,
    parameterBoundsByInvocation,
    authoringParametersByInvocation,
    intParameters,
    outputDeclarationsByInvocation,
    outputDeclarationCount: execution.authoring?.outputDeclarations.length ?? 0,
    outputOrder,
    hasExternal,
    externalCallsById,
    externalCallsList,
    externalOutputSlotMap,
    externalReferenceSlots,
    hasStructuredOutcomes,
    tableBranchSpecs,
    planOutcomeSpecs,
    childInvocationsByParent,
    calculatedSymbolIds,
    symbolUnitsById,
    sortedEntryParameterNames,
    referenceIndex,
    densePlan,
  };
};

const buildDenseVerificationPlan = ({
  execution,
  evaluator,
  invocationsList,
  definitionsBySymbolId,
  parameterBoundsByInvocation,
  authoringParametersByInvocation,
  intParameters,
  outputOrder,
  externalCallsList,
  sortedEntryParameterNames,
  hasExternal,
  hasStructuredOutcomes,
  referenceIndex,
}: {
  readonly execution: ExecutionPayload;
  readonly evaluator: FormulaEvaluator;
  readonly invocationsList: readonly StaticInvocationInfo[];
  readonly definitionsBySymbolId: ReadonlyMap<string, StaticDefinitionInfo>;
  readonly parameterBoundsByInvocation: ReadonlyMap<
    string,
    ReadonlyMap<string, ParameterBound>
  >;
  readonly authoringParametersByInvocation: ReadonlyMap<
    string,
    ReadonlyMap<
      string,
      { readonly index: number; readonly parameter: AuthoringParameter }
    >
  >;
  readonly intParameters: PreparedExecutionContext['intParameters'];
  readonly outputOrder: readonly AuthoringOutputDeclaration[];
  readonly externalCallsList: readonly StaticExternalCallInfo[];
  readonly sortedEntryParameterNames: readonly string[];
  readonly hasExternal: boolean;
  readonly hasStructuredOutcomes: boolean;
  readonly referenceIndex: PreparedReferenceIndex;
}): DenseVerificationPlan => {
  const hasAuthoring = execution.authoring !== undefined;
  const invParamNames: (readonly string[])[] = new Array(
    invocationsList.length,
  );
  const invParamSlotOffsets = new Int32Array(invocationsList.length);
  const invIndexById = new Map<string, number>();
  const paramPosByInvAndName = new Map<string, Map<string, number>>();

  let rootInvIndex = -1;
  let rootModuleId = execution.entry.moduleId;
  const rootParamIndexByName = new Map<string, number>();

  for (let k = 0; k < invocationsList.length; k += 1) {
    const inv = invocationsList[k].invocation;
    invIndexById.set(inv.id, k);
    const names = Object.keys(inv.resolvedInputs);
    invParamNames[k] = names;
    invParamSlotOffsets[k] = evaluator.paramSlotOffset(k);
    const posMap = new Map<string, number>();
    for (let p = 0; p < names.length; p += 1) {
      posMap.set(names[p], p);
    }
    paramPosByInvAndName.set(inv.id, posMap);
    if (inv.id === 'root') {
      rootInvIndex = k;
      rootModuleId = inv.moduleId;
      for (let p = 0; p < names.length; p += 1) {
        rootParamIndexByName.set(names[p], p);
      }
    }
  }

  const rootParamCount =
    rootInvIndex >= 0 ? invParamNames[rootInvIndex].length : 0;
  const rootExpectedParamLocations: (SourceSpan | undefined)[] = new Array(
    rootParamCount,
  ).fill(undefined);
  const rootBaseBindings: (InputBinding | undefined)[] = new Array(
    rootParamCount,
  ).fill(undefined);
  const rootBindings: DenseRootBindingPlan[] = [];
  const childBindings: DenseChildBindingPlan[] = [];
  const childBindingIdxByInvAndName = new Map<string, Map<string, number>>();

  let fastEligible =
    !hasExternal &&
    !hasStructuredOutcomes &&
    !evaluator.hasBaseStructuralFailures &&
    referenceIndex.kind !== 'invalid' &&
    rootInvIndex >= 0;

  if (rootInvIndex >= 0) {
    const rootInfo = invocationsList[rootInvIndex];
    const rootParams = authoringParametersByInvocation.get('root');
    const rootBounds = parameterBoundsByInvocation.get('root');
    const rootSlotOffset = invParamSlotOffsets[rootInvIndex];
    const rootNames = invParamNames[rootInvIndex];
    for (let p = 0; p < rootNames.length; p += 1) {
      const name = rootNames[p];
      rootExpectedParamLocations[p] = rootParams?.get(name)?.parameter.location;
      const binding = rootInfo.bindingsByName.get(name);
      rootBaseBindings[p] = binding;
      if (
        !binding ||
        (binding.kind !== 'entrySupplied' && binding.kind !== 'parsedDefault')
      ) {
        fastEligible = false;
        rootBindings.push({
          paramPos: p,
          paramSlot: rootSlotOffset + p,
          isBaseEntrySupplied: false,
          baseValue: 0,
          baseKind: NUMERIC_KIND_NONE,
          bounds: rootBounds?.get(name)?.bounds,
        });
      } else {
        const validated = validateNumber(binding.value, binding.numericKind);
        if (!validated.ok) fastEligible = false;
        rootBindings.push({
          paramPos: p,
          paramSlot: rootSlotOffset + p,
          isBaseEntrySupplied: binding.kind === 'entrySupplied',
          baseValue: validated.ok ? validated.value : 0,
          baseKind: validated.ok
            ? numericKindToCode(validated.numericKind)
            : NUMERIC_KIND_NONE,
          bounds: rootBounds?.get(name)?.bounds,
        });
      }
    }
    if (rootInfo.invocation.inputBindings.length !== rootNames.length) {
      fastEligible = false;
    }
  }

  for (let k = 0; k < invocationsList.length; k += 1) {
    if (k === rootInvIndex) continue;
    const invInfo = invocationsList[k];
    const inv = invInfo.invocation;
    const posMap = paramPosByInvAndName.get(inv.id);
    const boundsMap = parameterBoundsByInvocation.get(inv.id);
    const slotOffset = invParamSlotOffsets[k];
    const idxMap = new Map<string, number>();
    childBindingIdxByInvAndName.set(inv.id, idxMap);
    for (const binding of inv.inputBindings) {
      const paramPos = posMap?.get(binding.parameterName);
      if (paramPos === undefined) {
        fastEligible = false;
        continue;
      }
      const planIdx = childBindings.length;
      idxMap.set(binding.parameterName, planIdx);
      if (binding.kind === 'callerSymbol') {
        const sourceSymIdx = evaluator.symbolIndexOf(binding.source.symbolId);
        if (sourceSymIdx < 0) fastEligible = false;
        childBindings.push({
          invIdx: k,
          paramPos,
          paramSlot: slotOffset + paramPos,
          isCallerSymbol: true,
          sourceSymIdx,
          staticValue: 0,
          staticKind: NUMERIC_KIND_NONE,
          bounds: boundsMap?.get(binding.parameterName)?.bounds,
        });
      } else {
        const validated = validateNumber(binding.value, binding.numericKind);
        if (!validated.ok) fastEligible = false;
        childBindings.push({
          invIdx: k,
          paramPos,
          paramSlot: slotOffset + paramPos,
          isCallerSymbol: false,
          sourceSymIdx: -1,
          staticValue: validated.ok ? validated.value : 0,
          staticKind: validated.ok
            ? numericKindToCode(validated.numericKind)
            : NUMERIC_KIND_NONE,
          bounds: boundsMap?.get(binding.parameterName)?.bounds,
        });
      }
    }
  }

  const obsSymbolIds = execution.observations.map((obs) => obs.symbolId);
  const obsIndexBySymbolId = new Map<string, number>();
  for (let o = 0; o < obsSymbolIds.length; o += 1) {
    if (!obsIndexBySymbolId.has(obsSymbolIds[o])) {
      obsIndexBySymbolId.set(obsSymbolIds[o], o);
    }
  }

  const outputCount = execution.authoring?.outputs.length ?? 0;
  const outputSymIndices = new Int32Array(outputCount);
  if (execution.authoring !== undefined) {
    if (outputOrder.length !== outputCount) {
      fastEligible = false;
    }
    for (let u = 0; u < outputCount; u += 1) {
      const symIdx = evaluator.symbolIndexOf(
        execution.authoring.outputs[u].symbolId,
      );
      outputSymIndices[u] = symIdx;
      if (symIdx < 0) fastEligible = false;
    }
  }

  const extInputCounts = new Int32Array(externalCallsList.length);
  const extOutputCounts = new Int32Array(externalCallsList.length);
  for (let e = 0; e < externalCallsList.length; e += 1) {
    const iface = externalCallsList[e].call.declaration.interface;
    extInputCounts[e] = iface.inputs.length;
    extOutputCounts[e] = iface.outputs.length;
  }

  const intParamChecks: DenseIntParamCheck[] = [];
  for (const param of intParameters) {
    const invIdx = invIndexById.get(param.invocationId);
    const paramPos = paramPosByInvAndName
      .get(param.invocationId)
      ?.get(param.parameterName);
    const obsIdx = obsIndexBySymbolId.get(param.symbolId);
    if (invIdx === undefined || paramPos === undefined || obsIdx === undefined) {
      fastEligible = false;
    } else {
      intParamChecks.push({
        paramIndex: param.index,
        paramSlot: invParamSlotOffsets[invIdx] + paramPos,
        obsIdx,
      });
    }
  }

  const literalParamSlotBySymbolId = new Map<string, number>();
  for (let k = 0; k < invocationsList.length; k += 1) {
    const invInfo = invocationsList[k];
    const posMap = paramPosByInvAndName.get(invInfo.invocation.id);
    const slotOffset = invParamSlotOffsets[k];
    for (const entry of invInfo.literalParameterSymbols) {
      const paramPos = posMap?.get(entry.parameterName);
      if (paramPos !== undefined) {
        literalParamSlotBySymbolId.set(entry.symbolId, slotOffset + paramPos);
      }
    }
  }

  const defChecks: DenseDefinitionCheck[] = [];
  let inputCount = 0;
  let inputCacheCount = 0;
  let constantCount = 0;
  let constantCacheCount = 0;
  let formulaCount = 0;
  let formulaCacheCount = 0;

  for (const graph of evaluator.graphs.values()) {
    const definition = graph.definition;
    const invocation = graph.invocation;
    const defInfo = definitionsBySymbolId.get(definition.symbolId);
    const rootNodeIdx = evaluator.nodeIndexOf(
      graph.symbol.id,
      graph.symbol.valueTree.rootKey,
    );
    const obsIdx = obsIndexBySymbolId.get(definition.symbolId);
    if (
      !defInfo ||
      rootNodeIdx < 0 ||
      obsIdx === undefined ||
      definition.kind === 'unsupported' ||
      definition.kind === 'externalResult'
    ) {
      fastEligible = false;
      continue;
    }

    let category: 0 | 1 | 2;
    let sourceKind: 0 | 1 | 2 = 0;
    let sourceIndex = -1;
    let staticValue = 0;
    let staticKind: NumericKindCode = NUMERIC_KIND_NONE;

    if (definition.kind === 'formula') {
      category = 2;
      if (defInfo.rootNode?.mode === 'LITERAL') {
        fastEligible = false;
      }
      formulaCount += 1;
    } else {
      category = definition.kind === 'input' ? 0 : 1;
      if (category === 0) inputCount += 1;
      else constantCount += 1;

      const root = defInfo.rootNode;
      const source =
        definition.kind === 'input' ? definition.givenSource : undefined;
      const invInfo = invocationsList[invIndexById.get(invocation.id) ?? 0];
      const sourceBinding =
        source?.kind === 'parameter'
          ? invInfo?.bindingsByName.get(source.parameterName)
          : undefined;
      const matchesCallerReference =
        root?.mode === 'SYMBOL' &&
        sourceBinding?.kind === 'callerSymbol' &&
        root.symbol?.id === sourceBinding.source.symbolId;
      const requiresCallerReference =
        hasAuthoring && sourceBinding?.kind === 'callerSymbol';
      if (
        requiresCallerReference
          ? !matchesCallerReference
          : root?.mode !== 'LITERAL' && !matchesCallerReference
      ) {
        fastEligible = false;
      }

      if (definition.kind === 'constant') {
        const validated = validateNumber(
          definition.literal.value,
          definition.literal.numericKind,
        );
        if (!validated.ok) fastEligible = false;
        sourceKind = 0;
        staticValue = validated.ok ? validated.value : 0;
        staticKind = validated.ok
          ? numericKindToCode(validated.numericKind)
          : NUMERIC_KIND_NONE;
      } else if (definition.givenSource.kind === 'literal') {
        const validated = validateNumber(
          definition.givenSource.value,
          definition.givenSource.numericKind,
        );
        if (!validated.ok) fastEligible = false;
        sourceKind = 0;
        staticValue = validated.ok ? validated.value : 0;
        staticKind = validated.ok
          ? numericKindToCode(validated.numericKind)
          : NUMERIC_KIND_NONE;
      } else {
        const paramName = definition.givenSource.parameterName;
        if (invocation.id === 'root') {
          const rIdx = rootParamIndexByName.get(paramName);
          if (rIdx === undefined) {
            fastEligible = false;
          } else {
            sourceKind = 1;
            sourceIndex = rIdx;
          }
        } else {
          const cIdx = childBindingIdxByInvAndName
            .get(invocation.id)
            ?.get(paramName);
          if (cIdx === undefined) {
            fastEligible = false;
          } else {
            sourceKind = 2;
            sourceIndex = cIdx;
          }
        }
      }
    }

    const caches: DenseCacheCheck[] = [];
    const rootKey = graph.symbol.valueTree.rootKey;
    const paramSlotForSymbol = literalParamSlotBySymbolId.get(
      definition.symbolId,
    );
    for (const node of defInfo.cachedNodes) {
      const nodeIdx = evaluator.nodeIndexOf(graph.symbol.id, node.key);
      if (nodeIdx < 0) {
        fastEligible = false;
        continue;
      }
      if (node.mode === 'LITERAL') {
        if (node.key === rootKey && paramSlotForSymbol !== undefined) {
          caches.push({
            nodeIdx,
            source: 2,
            index: paramSlotForSymbol,
            staticValue: 0,
            staticKind: NUMERIC_KIND_NONE,
          });
        } else {
          const lit = node.result;
          if (lit?.kind !== 'number') {
            fastEligible = false;
          } else {
            const validated = validateNumber(lit.value, lit.numericKind);
            if (!validated.ok) {
              fastEligible = false;
            } else {
              caches.push({
                nodeIdx,
                source: 3,
                index: -1,
                staticValue: validated.value,
                staticKind: numericKindToCode(validated.numericKind),
              });
            }
          }
        }
      } else if (node.mode === 'SYMBOL' && node.symbol?.id) {
        const refObsIdx = obsIndexBySymbolId.get(node.symbol.id);
        if (refObsIdx !== undefined) {
          caches.push({
            nodeIdx,
            source: 1,
            index: refObsIdx,
            staticValue: 0,
            staticKind: NUMERIC_KIND_NONE,
          });
        }
      } else if (node.mode === 'FUNCTION' && node.key === rootKey) {
        caches.push({
          nodeIdx,
          source: 0,
          index: obsIdx,
          staticValue: 0,
          staticKind: NUMERIC_KIND_NONE,
        });
      }
    }
    if (defInfo.hasSymbolResult) {
      caches.push({
        nodeIdx: rootNodeIdx,
        source: 0,
        index: obsIdx,
        staticValue: 0,
        staticKind: NUMERIC_KIND_NONE,
      });
    }
    if (category === 0) inputCacheCount += caches.length;
    else if (category === 1) constantCacheCount += caches.length;
    else formulaCacheCount += caches.length;

    defChecks.push({
      category,
      rootNodeIdx,
      obsIdx,
      sourceKind,
      sourceIndex,
      staticValue,
      staticKind,
      caches,
    });
  }

  const sortedEntryParamIndices = new Int32Array(
    sortedEntryParameterNames.length,
  );
  for (let i = 0; i < sortedEntryParameterNames.length; i += 1) {
    const idx = rootParamIndexByName.get(sortedEntryParameterNames[i]);
    sortedEntryParamIndices[i] = idx ?? -1;
    if (idx === undefined) fastEligible = false;
  }

  const paramValuesScratch = new Float64Array(evaluator.paramValues.length);
  const paramKindsScratch = new Uint8Array(evaluator.paramValues.length);
  const rootValuesScratch =
    rootInvIndex >= 0
      ? paramValuesScratch.subarray(
          invParamSlotOffsets[rootInvIndex],
          invParamSlotOffsets[rootInvIndex] + rootParamCount,
        )
      : new Float64Array(0);

  return {
    canRunFastProtocol2: fastEligible,
    hasAuthoring,
    invParamNames,
    invParamSlotOffsets,
    rootInvIndex,
    rootModuleId,
    rootParamIndexByName,
    rootExpectedParamLocations,
    rootBaseBindings,
    rootBindings,
    childBindings,
    obsSymbolIds,
    obsIndexBySymbolId,
    outputCount,
    outputSymIndices,
    extInputCounts,
    extOutputCounts,
    intParamChecks,
    defChecks,
    inputCount,
    inputCacheCount,
    constantCount,
    constantCacheCount,
    formulaCount,
    formulaCacheCount,
    sortedEntryParamIndices,
    seenRootBindingScratch: new Uint8Array(rootParamCount),
    paramValuesScratch,
    paramKindsScratch,
    rootValuesScratch,
    rootBindingValuesScratch: new Float64Array(rootParamCount),
    rootBindingKindsScratch: new Uint8Array(rootParamCount),
    obsValuesScratch: new Float64Array(obsSymbolIds.length),
    obsKindsScratch: new Uint8Array(obsSymbolIds.length),
    outValuesScratch: new Float64Array(outputCount),
    outKindsScratch: new Uint8Array(outputCount),
  };
};

const buildReferenceIndex = (
  referenceCases: unknown,
): PreparedReferenceIndex => {
  if (referenceCases === undefined) {
    return { kind: 'none' };
  }
  const parsed = ReferenceCasesSchema.safeParse(referenceCases);
  if (!parsed.success) {
    return {
      kind: 'invalid',
      raw: referenceCases,
      issues: parsed.error.issues,
    };
  }
  const byKey = new Map<
    string,
    { readonly index: number; readonly reference: ReferenceCase }[]
  >();
  let hasLegacyCases = false;
  let hasExternalCases = false;
  for (const [index, reference] of parsed.data.entries()) {
    const key = referenceBindingKey(reference.binding);
    const bucket = byKey.get(key);
    const entry = { index, reference };
    if (bucket) {
      bucket.push(entry);
    } else {
      byKey.set(key, [entry]);
    }
    if ('kind' in reference && reference.kind === 'externalOutputs') {
      hasExternalCases = true;
    } else {
      hasLegacyCases = true;
    }
  }
  return {
    kind: 'indexed',
    byKey,
    hasLegacyCases,
    hasExternalCases,
    boundIssuesCache: new Map(),
  };
};

const indexOperationObservationsList = (
  items: readonly OperationObservation[] | undefined,
): ReadonlyMap<string, OperationObservation[]> | undefined => {
  if (!items || items.length === 0) {
    return undefined;
  }
  const bySymbolId = new Map<string, OperationObservation[]>();
  for (const observation of items) {
    const existing = bySymbolId.get(observation.address.symbolId);
    if (existing) {
      existing.push(observation);
    } else {
      bySymbolId.set(observation.address.symbolId, [observation]);
    }
  }
  return bySymbolId;
};

export const buildBaseRowState = (
  ctx: PreparedExecutionContext,
): PreparedRowState => {
  const { execution } = ctx;
  const invocations: RowInvocationState[] = [];
  const invocationsById = new Map<string, RowInvocationState>();
  const inputBindingsByInvocation = new Map<
    string,
    ReadonlyMap<string, InputBinding>
  >();

  for (const staticInfo of ctx.invocationsList) {
    const inv = staticInfo.invocation;
    const state: RowInvocationState =
      inv.resolvedInputKinds === undefined
        ? {
            id: inv.id,
            staticInfo,
            resolvedInputs: inv.resolvedInputs,
            inputBindings: inv.inputBindings,
            bindingsByName: staticInfo.bindingsByName,
            bindingsOverridden: false,
          }
        : {
            id: inv.id,
            staticInfo,
            resolvedInputs: inv.resolvedInputs,
            resolvedInputKinds: inv.resolvedInputKinds,
            inputBindings: inv.inputBindings,
            bindingsByName: staticInfo.bindingsByName,
            bindingsOverridden: false,
          };
    invocations.push(state);
    invocationsById.set(inv.id, state);
    inputBindingsByInvocation.set(inv.id, staticInfo.bindingsByName);
  }

  const observationsBySymbolId = new Map<string, SymbolObservation>();
  for (const observation of execution.observations) {
    if (!observationsBySymbolId.has(observation.symbolId)) {
      observationsBySymbolId.set(observation.symbolId, observation);
    }
  }

  let externalCalls: RowExternalCallState[] | undefined;
  let externalCallsById: Map<string, RowExternalCallState> | undefined;
  let externalOutputValues: Map<string, ExternalOutputAuthority> | undefined;
  if (ctx.hasExternal) {
    externalCalls = [];
    externalCallsById = new Map();
    externalOutputValues = new Map();
    for (const staticInfo of ctx.externalCallsList) {
      const call = staticInfo.call;
      const outputsByName = new Map(
        call.outputs.map((output) => [output.name, output]),
      );
      for (const output of call.outputs) {
        externalOutputValues.set(output.symbolId, {
          value: output.value,
          ...(output.numericKind === undefined
            ? {}
            : { numericKind: output.numericKind }),
        });
      }
      const callState: RowExternalCallState = {
        staticInfo,
        inputs: call.inputs,
        outputs: call.outputs,
        outputsByName,
        warnings: call.warnings,
      };
      externalCalls.push(callState);
      externalCallsById.set(call.id, callState);
    }
  }

  const baseRowState: {
    isBase: boolean;
    entry: ExecutionPayload['entry'];
    invocations: readonly RowInvocationState[];
    invocationsById: ReadonlyMap<string, RowInvocationState>;
    observationsBySymbolId: ReadonlyMap<string, SymbolObservation>;
    operationObservationsBySymbolId:
      | ReadonlyMap<string, readonly OperationObservation[]>
      | undefined;
    outputs: readonly AuthoringOutput[];
    externalCalls?: readonly RowExternalCallState[];
    externalCallsById?: ReadonlyMap<string, RowExternalCallState>;
    runId?: string;
    overlay: FormulaRowOverlay;
    branchOutcomes?: ExecutionPayload['branchOutcomes'];
    booleanOutcomes?: ExecutionPayload['booleanOutcomes'];
    checkOutcomes?: ExecutionPayload['checkOutcomes'];
    applicabilityOutcomes?: ExecutionPayload['applicabilityOutcomes'];
    operationObservations?: readonly OperationObservation[];
  } = {
    isBase: true,
    entry: execution.entry,
    invocations,
    invocationsById,
    observationsBySymbolId,
    operationObservationsBySymbolId: indexOperationObservationsList(
      execution.operationObservations,
    ),
    outputs: execution.authoring?.outputs ?? [],
    overlay:
      externalOutputValues === undefined
        ? { inputBindingsByInvocation }
        : { inputBindingsByInvocation, externalOutputValues },
  };
  if (externalCalls !== undefined) {
    baseRowState.externalCalls = externalCalls;
    baseRowState.externalCallsById = externalCallsById;
  }
  if (execution.runId !== undefined) baseRowState.runId = execution.runId;
  if (execution.branchOutcomes !== undefined) {
    baseRowState.branchOutcomes = execution.branchOutcomes;
  }
  if (execution.booleanOutcomes !== undefined) {
    baseRowState.booleanOutcomes = execution.booleanOutcomes;
  }
  if (execution.checkOutcomes !== undefined) {
    baseRowState.checkOutcomes = execution.checkOutcomes;
  }
  if (execution.applicabilityOutcomes !== undefined) {
    baseRowState.applicabilityOutcomes = execution.applicabilityOutcomes;
  }
  if (execution.operationObservations !== undefined) {
    baseRowState.operationObservations = execution.operationObservations;
  }
  return baseRowState;
};

const deriveDefaultRootBindings = (
  baseRoot: StaticInvocationInfo,
  resolvedInputs: Record<string, number>,
  resolvedInputKinds: Record<string, NumericKind> | undefined,
): InputBinding[] =>
  baseRoot.invocation.inputBindings.map((binding) => {
    if (
      binding.kind === 'entrySupplied' &&
      Object.hasOwn(resolvedInputs, binding.parameterName)
    ) {
      const kind =
        resolvedInputKinds &&
        Object.hasOwn(resolvedInputKinds, binding.parameterName)
          ? resolvedInputKinds[binding.parameterName]
          : undefined;
      if (kind === undefined) {
        return {
          kind: 'entrySupplied',
          parameterName: binding.parameterName,
          parameterLocation: binding.parameterLocation,
          value: resolvedInputs[binding.parameterName],
        };
      }
      return {
        kind: 'entrySupplied',
        parameterName: binding.parameterName,
        parameterLocation: binding.parameterLocation,
        value: resolvedInputs[binding.parameterName],
        numericKind: kind,
      };
    }
    return binding;
  });

const checkLocation = (
  modules: ReadonlyMap<string, string>,
  issues: z.core.$ZodIssue[],
  span: SourceSpan,
  path: Path,
  expectedModule?: string,
): void => {
  if (!modules.has(span.moduleId)) {
    issues.push(
      customIssue(
        'UNKNOWN_MODULE',
        [...path, 'moduleId'],
        'Source location module does not resolve in the source manifest',
      ),
    );
  }
  if (expectedModule !== undefined && span.moduleId !== expectedModule) {
    issues.push(
      customIssue(
        'LOCATION_MODULE_MISMATCH',
        [...path, 'moduleId'],
        'Source location belongs to a different invocation module',
      ),
    );
  }
};

const checkNodeAddress = (
  ctx: PreparedExecutionContext,
  issues: z.core.$ZodIssue[],
  nodeAddress: { readonly symbolId: string; readonly nodeKey: string },
  path: Path,
  invocationId?: string,
  rootOnly = false,
): boolean => {
  const owner = ctx.definitionsBySymbolId.get(nodeAddress.symbolId);
  const symbol = ctx.csoSymbolsById.get(nodeAddress.symbolId);
  if (!(owner && symbol)) {
    issues.push(
      customIssue(
        'UNKNOWN_NODE_SYMBOL',
        [...path, 'symbolId'],
        'Node address symbol does not resolve to a documented symbol',
      ),
    );
    return false;
  }
  if (invocationId !== undefined && owner.invocation.id !== invocationId) {
    issues.push(
      customIssue(
        'NODE_INVOCATION_MISMATCH',
        path,
        'Node address belongs to a different invocation',
      ),
    );
  }
  if (!owner.graph.nodes.has(nodeAddress.nodeKey)) {
    issues.push(
      customIssue(
        'UNKNOWN_NODE_ADDRESS',
        [...path, 'nodeKey'],
        'Node key does not resolve inside the addressed symbol value tree',
      ),
    );
    return false;
  }
  if (rootOnly && symbol.valueTree.rootKey !== nodeAddress.nodeKey) {
    issues.push(
      customIssue(
        'NON_ROOT_NODE_BINDING',
        [...path, 'nodeKey'],
        'This binding must reference the symbol value-tree root',
      ),
    );
  }
  return true;
};

export const materializeRowExecution = (
  ctx: PreparedExecutionContext,
  rowState: PreparedRowState,
): ExecutionPayload => {
  if (rowState.isBase) {
    return ctx.execution;
  }
  const base = ctx.execution;
  const updateSymbol = (
    symbol: CalculationSourceSymbol,
  ): CalculationSourceSymbol => {
    const defInfo = ctx.definitionsBySymbolId.get(symbol.id);
    if (!defInfo) return symbol;
    const obs = rowState.observationsBySymbolId.get(symbol.id);
    const hasResultOverride = rowState.symbolResultsOverride?.has(symbol.id);
    const effectiveResult = hasResultOverride
      ? rowState.symbolResultsOverride?.get(symbol.id)
      : defInfo.hasSymbolResult && obs
        ? {
            kind: 'number' as const,
            value: obs.value,
            ...(obs.numericKind === undefined
              ? {}
              : { numericKind: obs.numericKind }),
          }
        : undefined;
    const hasLiteralOverride = rowState.rootLiteralOverrides?.has(symbol.id);
    const nodeOverrides = rowState.nodeResultsOverride?.get(symbol.id);
    const needsNodeUpdate =
      hasLiteralOverride ||
      nodeOverrides !== undefined ||
      defInfo.cachedNodes.length > 0;
    if (!needsNodeUpdate && !defInfo.hasSymbolResult && !hasResultOverride) {
      return symbol;
    }
    const nextNodes = needsNodeUpdate
      ? symbol.valueTree.nodes.map((node) => {
          let updated = node;
          if (
            hasLiteralOverride &&
            node.mode === 'LITERAL' &&
            node.key === symbol.valueTree.rootKey
          ) {
            const literal = rowState.rootLiteralOverrides?.get(symbol.id);
            updated = { ...updated, literal };
            if (updated.draft !== undefined) {
              if (literal?.kind === 'number') {
                if (!isMatchingNumericDraft(updated.draft, literal.value)) {
                  updated = {
                    ...updated,
                    draft: formatNumericDraft(
                      literal.value,
                      literal.numericKind,
                    ),
                  };
                }
              } else {
                const { draft: _droppedDraft, ...withoutDraft } = updated;
                updated = withoutDraft;
              }
            }
            if (
              Object.hasOwn(updated, 'result') &&
              !nodeOverrides?.has(node.key)
            ) {
              updated = { ...updated, result: literal };
            }
          }
          if (nodeOverrides?.has(node.key)) {
            const result = nodeOverrides.get(node.key);
            updated = { ...updated, result };
          } else if (
            node.mode === 'SYMBOL' &&
            node.symbol?.id &&
            Object.hasOwn(updated, 'result')
          ) {
            const refObs = rowState.observationsBySymbolId.get(node.symbol.id);
            if (refObs !== undefined) {
              updated = {
                ...updated,
                result:
                  refObs.numericKind === undefined
                    ? { kind: 'number', value: refObs.value }
                    : {
                        kind: 'number',
                        value: refObs.value,
                        numericKind: refObs.numericKind,
                      },
              };
            }
          } else if (
            node.mode === 'FUNCTION' &&
            Object.hasOwn(updated, 'result')
          ) {
            if (node.key === symbol.valueTree.rootKey && obs !== undefined) {
              updated = {
                ...updated,
                result:
                  obs.numericKind === undefined
                    ? { kind: 'number', value: obs.value }
                    : {
                        kind: 'number',
                        value: obs.value,
                        numericKind: obs.numericKind,
                      },
              };
            } else {
              const { result: _droppedResult, ...withoutResult } = updated;
              updated = withoutResult;
            }
          }
          return updated;
        })
      : symbol.valueTree.nodes;
    return {
      ...symbol,
      valueTree: {
        ...symbol.valueTree,
        nodes: nextNodes,
        ...(hasResultOverride || defInfo.hasSymbolResult
          ? { result: effectiveResult }
          : {}),
      },
    };
  };

  const nextSections = base.cso.sections.map((section) => ({
    ...section,
    items: section.items.map((item) =>
      item.kind === 'symbol'
        ? { ...item, symbol: updateSymbol(item.symbol) }
        : item,
    ),
  }));
  const nextDetached = base.cso.detachedItems?.map((item) =>
    item.kind === 'symbol'
      ? { ...item, symbol: updateSymbol(item.symbol) }
      : item,
  );

  const nextInvocations = rowState.invocations.map((invState): Invocation => {
    const baseInv = invState.staticInfo.invocation;
    const { resolvedInputKinds: _ignored, ...rest } = baseInv;
    return {
      ...rest,
      resolvedInputs: invState.resolvedInputs,
      ...(invState.resolvedInputKinds === undefined
        ? {}
        : { resolvedInputKinds: invState.resolvedInputKinds }),
      inputBindings: [...invState.inputBindings],
    } as Invocation;
  });

  const nextObservations: SymbolObservation[] = [];
  for (const baseObs of base.observations) {
    const obs = rowState.observationsBySymbolId.get(baseObs.symbolId);
    if (obs) nextObservations.push(obs);
  }

  const nextExternalCalls =
    rowState.externalCalls === undefined
      ? undefined
      : rowState.externalCalls.map(
          (callState): ExternalCall => ({
            ...callState.staticInfo.call,
            inputs: callState.inputs,
            outputs: callState.outputs,
            warnings: [...callState.warnings],
          }),
        );

  const {
    operationObservations: _baseOpObs,
    branchOutcomes: _baseBranches,
    booleanOutcomes: _baseBooleans,
    checkOutcomes: _baseChecks,
    applicabilityOutcomes: _baseApplicability,
    externalCalls: _baseExt,
    runId: _baseRunId,
    ...restBase
  } = base;

  return {
    ...restBase,
    cso: {
      ...base.cso,
      sections: nextSections,
      ...(nextDetached === undefined ? {} : { detachedItems: nextDetached }),
    },
    ...(base.authoring === undefined
      ? {}
      : {
          authoring: {
            ...base.authoring,
            outputs: [...rowState.outputs],
          },
        }),
    entry: rowState.entry,
    invocations: nextInvocations,
    observations: nextObservations,
    ...(rowState.operationObservations === undefined
      ? {}
      : { operationObservations: [...rowState.operationObservations] }),
    ...(nextExternalCalls === undefined
      ? {}
      : { externalCalls: nextExternalCalls }),
    ...(rowState.runId === undefined ? {} : { runId: rowState.runId }),
    ...(rowState.branchOutcomes === undefined
      ? {}
      : { branchOutcomes: rowState.branchOutcomes }),
    ...(rowState.booleanOutcomes === undefined
      ? {}
      : { booleanOutcomes: rowState.booleanOutcomes }),
    ...(rowState.checkOutcomes === undefined
      ? {}
      : { checkOutcomes: rowState.checkOutcomes }),
    ...(rowState.applicabilityOutcomes === undefined
      ? {}
      : { applicabilityOutcomes: rowState.applicabilityOutcomes }),
  };
};

export const bindAndValidateRowDelta = (
  ctx: PreparedExecutionContext,
  delta: BatchRowDelta,
):
  | { readonly ok: true; readonly rowState: PreparedRowState }
  | { readonly ok: false; readonly issues: readonly z.core.$ZodIssue[] } => {
  const issues: z.core.$ZodIssue[] = [];
  const { execution } = ctx;

  // 1. Validate invocations coverage, bindings, and parameter presence.
  const seenInvocations = new Set<string>();
  const deltaInvocationsById = new Map<
    string,
    {
      readonly index: number;
      readonly item: BatchRowDelta['invocations'][number];
    }
  >();
  for (const [index, invDelta] of delta.invocations.entries()) {
    if (seenInvocations.has(invDelta.id)) {
      issues.push(
        customIssue(
          'DUPLICATE_INVOCATION',
          ['invocations', index, 'id'],
          'Invocation IDs must be unique',
        ),
      );
      continue;
    }
    seenInvocations.add(invDelta.id);
    if (!ctx.invocationsById.has(invDelta.id)) {
      issues.push(
        customIssue(
          'UNKNOWN_INVOCATION',
          ['invocations', index, 'id'],
          'Row delta invocation does not resolve in the base execution',
        ),
      );
      continue;
    }
    deltaInvocationsById.set(invDelta.id, { index, item: invDelta });
  }
  if (!deltaInvocationsById.has('root')) {
    issues.push(
      customIssue(
        'MISSING_ROOT_INVOCATION',
        ['invocations'],
        'Execution must include the root invocation',
      ),
    );
  }
  for (const staticInfo of ctx.invocationsList) {
    if (
      staticInfo.invocation.id !== 'root' &&
      !deltaInvocationsById.has(staticInfo.invocation.id)
    ) {
      issues.push(
        customIssue(
          'MISSING_INVOCATION',
          ['invocations'],
          `Row delta is missing invocation '${staticInfo.invocation.id}'`,
        ),
      );
    }
  }

  const rowInvocations: RowInvocationState[] = [];
  const rowInvocationsById = new Map<string, RowInvocationState>();
  const inputBindingsByInvocation = new Map<
    string,
    ReadonlyMap<string, InputBinding>
  >();
  let tableInvocationInputChanged = false;

  for (const staticInfo of ctx.invocationsList) {
    const matched = deltaInvocationsById.get(staticInfo.invocation.id);
    if (!matched) continue;
    const { index: deltaIndex, item: invDelta } = matched;
    const invPath: Path = ['invocations', deltaIndex];
    const baseInv = staticInfo.invocation;
    const isRoot = baseInv.id === 'root';

    for (const def of staticInfo.parameterInputDefinitions) {
      if (!Object.hasOwn(invDelta.resolvedInputs, def.parameterName)) {
        issues.push(
          customIssue(
            'UNKNOWN_INPUT_PARAMETER',
            [
              ...invPath,
              'symbols',
              def.symbolIndex,
              'givenSource',
              'parameterName',
            ],
            'Given parameter does not resolve to an invocation input',
          ),
        );
      }
    }

    const bindingsOverridden = invDelta.inputBindings !== undefined;
    if (bindingsOverridden && staticInfo.isTableInvocation) {
      tableInvocationInputChanged = true;
    }
    if (!isRoot && invDelta.inputBindings !== undefined) {
      const seenChildBindingNames = new Set<string>();
      const matchesBase =
        invDelta.inputBindings.length === baseInv.inputBindings.length &&
        invDelta.inputBindings.every((binding) => {
          if (seenChildBindingNames.has(binding.parameterName)) return false;
          seenChildBindingNames.add(binding.parameterName);
          const baseBinding = staticInfo.bindingsByName.get(
            binding.parameterName,
          );
          return (
            baseBinding !== undefined && equalInputBinding(binding, baseBinding)
          );
        });
      if (!matchesBase) {
        issues.push(
          customIssue(
            'INVALID_INPUT_BINDING',
            [...invPath, 'inputBindings'],
            'Child invocation inputBindings are static and cannot change across batch rows',
          ),
        );
      }
    }
    const effectiveBindings: readonly InputBinding[] =
      invDelta.inputBindings !== undefined
        ? invDelta.inputBindings
        : isRoot
          ? deriveDefaultRootBindings(
              staticInfo,
              invDelta.resolvedInputs,
              invDelta.resolvedInputKinds,
            )
          : baseInv.inputBindings;

    const bindingsByName = new Map<string, InputBinding>();
    const boundParameters = new Set<string>();
    const parentModuleId =
      'parentInvocationId' in baseInv
        ? ctx.invocationsById.get(baseInv.parentInvocationId)?.invocation
            .moduleId
        : undefined;

    for (const [bindingIndex, binding] of effectiveBindings.entries()) {
      const bindingPath = [...invPath, 'inputBindings', bindingIndex];
      if (bindingsOverridden) {
        if (
          isRoot &&
          binding.kind !== 'entrySupplied' &&
          binding.kind !== 'parsedDefault'
        ) {
          issues.push(
            customIssue(
              'INVALID_INPUT_BINDING',
              [...bindingPath, 'kind'],
              'Root invocation bindings must be entrySupplied or parsedDefault',
            ),
          );
        }
        if (!isRoot && binding.kind === 'entrySupplied') {
          issues.push(
            customIssue(
              'INVALID_INPUT_BINDING',
              [...bindingPath, 'kind'],
              'Child invocation bindings cannot be entrySupplied',
            ),
          );
        }
      }
      if (boundParameters.has(binding.parameterName)) {
        issues.push(
          customIssue(
            'DUPLICATE_INPUT_BINDING',
            [...bindingPath, 'parameterName'],
            'Each resolved parameter must have exactly one binding',
          ),
        );
      } else {
        bindingsByName.set(binding.parameterName, binding);
      }
      boundParameters.add(binding.parameterName);
      if (!Object.hasOwn(invDelta.resolvedInputs, binding.parameterName)) {
        issues.push(
          customIssue(
            'UNKNOWN_INPUT_BINDING',
            [...bindingPath, 'parameterName'],
            'Binding parameter is absent from resolved inputs',
          ),
        );
      }
      if (bindingsOverridden) {
        checkLocation(
          ctx.modules,
          issues,
          binding.parameterLocation,
          [...bindingPath, 'parameterLocation'],
          baseInv.moduleId,
        );
        if (binding.kind === 'parsedDefault') {
          checkLocation(
            ctx.modules,
            issues,
            binding.defaultLocation,
            [...bindingPath, 'defaultLocation'],
            baseInv.moduleId,
          );
          if (isRoot) {
            const baseBinding = staticInfo.bindingsByName.get(
              binding.parameterName,
            );
            if (
              baseBinding?.kind === 'parsedDefault' &&
              !equalInputBinding(binding, baseBinding)
            ) {
              issues.push(
                customIssue(
                  'INVALID_INPUT_BINDING',
                  bindingPath,
                  'Root parsedDefault binding must match the base default value and location',
                ),
              );
            }
          }
        }
        if (
          binding.kind === 'callerLiteral' ||
          binding.kind === 'callerSymbol'
        ) {
          checkLocation(
            ctx.modules,
            issues,
            binding.callerLocation,
            [...bindingPath, 'callerLocation'],
            parentModuleId,
          );
        }
        if (
          !isRoot &&
          binding.kind === 'callerSymbol' &&
          'parentInvocationId' in baseInv
        ) {
          const sourcePath = [...bindingPath, 'source'];
          checkNodeAddress(
            ctx,
            issues,
            binding.source,
            sourcePath,
            undefined,
            true,
          );
          const source = ctx.definitionsBySymbolId.get(binding.source.symbolId);
          if (source) {
            const earlierParentSymbol =
              source.invocation.id === baseInv.parentInvocationId &&
              precedes(source.definition.definitionLocation, baseInv.callSite);
            const earlierChild =
              'parentInvocationId' in source.invocation &&
              source.invocation.parentInvocationId ===
                baseInv.parentInvocationId &&
              source.invocation.id !== baseInv.id &&
              precedes(source.invocation.callSite, baseInv.callSite);
            const paramEntry = ctx.authoringParametersByInvocation
              .get(baseInv.id)
              ?.get(binding.parameterName)?.parameter;
            const inheritedParameter =
              paramEntry !== undefined &&
              paramEntry.origin.kind !== 'local' &&
              paramEntry.symbolId === binding.source.symbolId;
            const parentBaseInv = ctx.invocationsById.get(
              baseInv.parentInvocationId,
            )?.invocation;
            const parentConstantBinding = parentBaseInv?.constantBindings?.find(
              (item) => item.symbolId === binding.source.symbolId,
            );
            const callerBoundConstant =
              parentConstantBinding !== undefined &&
              precedes(parentConstantBinding.bindingLocation, baseInv.callSite);
            if (
              earlierChild &&
              execution.authoring !== undefined &&
              !execution.authoring.outputDeclarations.some(
                (output) =>
                  output.invocationId === source.invocation.id &&
                  output.symbolId === binding.source.symbolId,
              )
            ) {
              issues.push(
                customIssue(
                  'PRIVATE_OUTPUT_REFERENCE',
                  sourcePath,
                  'Caller bindings can only use public child outputs',
                ),
              );
            }
            if (
              !(
                earlierParentSymbol ||
                earlierChild ||
                inheritedParameter ||
                callerBoundConstant
              )
            ) {
              issues.push(
                customIssue(
                  'INVALID_CALLER_SYMBOL_SOURCE',
                  sourcePath,
                  'Caller input must reference an earlier caller symbol or earlier child output',
                ),
              );
            }
          }
        }
        if (execution.authoring !== undefined) {
          const paramEntry = ctx.authoringParametersByInvocation
            .get(baseInv.id)
            ?.get(binding.parameterName);
          if (!paramEntry) {
            issues.push(
              customIssue(
                'MISSING_PARAMETER_DECLARATION',
                ['authoring', 'parameters'],
                'Every input binding requires a parameter declaration',
              ),
            );
          } else {
            const { parameter, index: paramIndex } = paramEntry;
            if (!sameSpan(parameter.location, binding.parameterLocation)) {
              issues.push(
                customIssue(
                  'INVALID_PARAMETER_DECLARATION',
                  ['authoring', 'parameters', paramIndex],
                  'Parameter must match an invocation input and documented symbol',
                ),
              );
            }
            if (
              parameter.origin.kind !== 'local' &&
              (binding.kind !== 'callerSymbol' ||
                binding.source.symbolId !== parameter.symbolId)
            ) {
              issues.push(
                customIssue(
                  'INVALID_PARAMETER_SOURCE',
                  ['authoring', 'parameters', paramIndex],
                  'Inherited parameters must follow their immediate caller binding',
                ),
              );
            }
          }
        }
        if (ctx.hasExternal && !isRoot && binding.kind === 'parsedDefault') {
          const extInfo = ctx.externalCallsById.get(baseInv.id);
          if (extInfo) {
            const expectedDefault = extInfo.defaultsByName.get(
              binding.parameterName,
            );
            if (
              !expectedDefault ||
              !Object.is(binding.value, expectedDefault.value) ||
              binding.numericKind !== expectedDefault.numericKind
            ) {
              issues.push(
                customIssue(
                  'EXTERNAL_BOUNDARY_MISMATCH',
                  ['externalCalls', extInfo.index],
                  'Resolved external defaults must match their declaration values and kinds',
                ),
              );
            }
          }
        }
      }
    }

    for (const parameter of Object.keys(invDelta.resolvedInputs)) {
      if (!boundParameters.has(parameter)) {
        issues.push(
          customIssue(
            'MISSING_INPUT_BINDING',
            [...invPath, 'inputBindings'],
            `Resolved parameter '${parameter}' has no binding`,
            { parameterName: parameter },
          ),
        );
      }
    }

    // Ensure every authoring parameter for this invocation still has a binding if bindings were overridden.
    if (bindingsOverridden && execution.authoring !== undefined) {
      const invParams = ctx.authoringParametersByInvocation.get(baseInv.id);
      if (invParams) {
        for (const [paramName, { index: paramIndex }] of invParams) {
          if (!bindingsByName.has(paramName)) {
            issues.push(
              customIssue(
                'INVALID_PARAMETER_DECLARATION',
                ['authoring', 'parameters', paramIndex],
                'Parameter must match an invocation input and documented symbol',
              ),
            );
          }
        }
      }
    }

    const rowInvState: RowInvocationState =
      invDelta.resolvedInputKinds === undefined
        ? {
            id: baseInv.id,
            staticInfo,
            resolvedInputs: invDelta.resolvedInputs,
            inputBindings: effectiveBindings,
            bindingsByName,
            bindingsOverridden,
          }
        : {
            id: baseInv.id,
            staticInfo,
            resolvedInputs: invDelta.resolvedInputs,
            resolvedInputKinds: invDelta.resolvedInputKinds,
            inputBindings: effectiveBindings,
            bindingsByName,
            bindingsOverridden,
          };
    rowInvocations.push(rowInvState);
    rowInvocationsById.set(baseInv.id, rowInvState);
    inputBindingsByInvocation.set(baseInv.id, bindingsByName);
  }

  // 2. Entry consistency.
  const rootRow = rowInvocationsById.get('root');
  const buildEntry = (
    resolvedInputs: Record<string, number>,
    resolvedInputKinds: Record<string, NumericKind> | undefined,
  ): ExecutionPayload['entry'] =>
    resolvedInputKinds === undefined
      ? {
          moduleId: execution.entry.moduleId,
          function: execution.entry.function,
          sourceHash: execution.entry.sourceHash,
          invocationId: 'root',
          resolvedInputs,
        }
      : {
          moduleId: execution.entry.moduleId,
          function: execution.entry.function,
          sourceHash: execution.entry.sourceHash,
          invocationId: 'root',
          resolvedInputs,
          resolvedInputKinds,
        };
  const effectiveEntry: ExecutionPayload['entry'] =
    delta.entry !== undefined
      ? buildEntry(delta.entry.resolvedInputs, delta.entry.resolvedInputKinds)
      : rootRow !== undefined
        ? buildEntry(rootRow.resolvedInputs, rootRow.resolvedInputKinds)
        : execution.entry;

  if (delta.entry !== undefined && rootRow !== undefined) {
    if (!equalInputs(rootRow.resolvedInputs, delta.entry.resolvedInputs)) {
      issues.push(
        customIssue(
          'ENTRY_INVOCATION_MISMATCH',
          ['entry'],
          'Entry module, function and resolved inputs must match the root invocation',
        ),
      );
    }
    for (const name of Object.keys(delta.entry.resolvedInputs)) {
      const entryKind = resolvedInputKind(delta.entry, name);
      const rootKind = resolvedInputKind(rootRow, name);
      if (
        entryKind !== undefined &&
        rootKind !== undefined &&
        entryKind !== rootKind
      ) {
        issues.push(
          customIssue(
            'INPUT_NUMERIC_KIND_MISMATCH',
            ['entry', 'resolvedInputKinds', name],
            'Entry numeric kind differs from the root invocation',
          ),
        );
      }
    }
  }

  // 3. Observations coverage and indexing.
  const observationsBySymbolId = new Map<string, SymbolObservation>();
  for (const [index, obsDelta] of delta.observations.entries()) {
    const path: Path = ['observations', index];
    if (observationsBySymbolId.has(obsDelta.symbolId)) {
      issues.push(
        customIssue(
          'DUPLICATE_OBSERVATION',
          [...path, 'symbolId'],
          'A documented symbol must have exactly one runtime observation',
        ),
      );
      continue;
    }
    const defInfo = ctx.definitionsBySymbolId.get(obsDelta.symbolId);
    if (!defInfo) {
      issues.push(
        customIssue(
          'ORPHAN_OBSERVATION',
          [...path, 'symbolId'],
          'Runtime observation has no symbol definition',
        ),
      );
      continue;
    }
    const obsRecord: SymbolObservation =
      obsDelta.numericKind === undefined
        ? {
            symbolId: obsDelta.symbolId,
            invocationId: defInfo.invocation.id,
            kind: defInfo.definition.kind,
            definitionLocation: defInfo.definition.definitionLocation,
            value: obsDelta.value,
          }
        : {
            symbolId: obsDelta.symbolId,
            invocationId: defInfo.invocation.id,
            kind: defInfo.definition.kind,
            definitionLocation: defInfo.definition.definitionLocation,
            value: obsDelta.value,
            numericKind: obsDelta.numericKind,
          };
    observationsBySymbolId.set(obsDelta.symbolId, obsRecord);
  }
  for (const symbolId of ctx.definitionsBySymbolId.keys()) {
    if (!observationsBySymbolId.has(symbolId)) {
      issues.push(
        customIssue(
          'MISSING_OBSERVATION',
          ['observations'],
          `Documented symbol '${symbolId}' has no runtime observation`,
          { symbolId },
        ),
      );
    }
  }

  // 4. Authoring int-parameter enforcement (per-row values & kinds).
  for (const param of ctx.intParameters) {
    const owner = rowInvocationsById.get(param.invocationId);
    if (!owner) continue;
    const obs = observationsBySymbolId.get(param.symbolId);
    if (
      !Number.isInteger(owner.resolvedInputs[param.parameterName]) ||
      resolvedInputKind(owner, param.parameterName) === 'float' ||
      obs?.numericKind === 'float'
    ) {
      issues.push(
        customIssue(
          'INPUT_TYPE_MISMATCH',
          ['authoring', 'parameters', param.index],
          'Integer parameter received a non-integer value',
        ),
      );
    }
  }

  // 5. Authoring outputs coverage.
  const rowOutputs: AuthoringOutput[] = [];
  const rowOutputsByInvocation = new Map<
    string,
    Map<string, AuthoringOutput>
  >();
  if (execution.authoring !== undefined) {
    if (delta.outputs === undefined) {
      issues.push(
        customIssue(
          'OUTPUT_OBSERVATION_COVERAGE',
          ['authoring', 'outputs'],
          'Every declared output requires exactly one matching runtime observation',
        ),
      );
    } else {
      let duplicateOutput = false;
      let mismatchOutput = false;
      for (const outDelta of delta.outputs) {
        const declaration = ctx.outputDeclarationsByInvocation
          .get(outDelta.invocationId)
          ?.get(outDelta.name);
        if (!declaration) {
          mismatchOutput = true;
          continue;
        }
        let forInv = rowOutputsByInvocation.get(outDelta.invocationId);
        if (!forInv) {
          forInv = new Map();
          rowOutputsByInvocation.set(outDelta.invocationId, forInv);
        }
        if (forInv.has(outDelta.name)) {
          duplicateOutput = true;
          continue;
        }
        const outRecord: AuthoringOutput =
          outDelta.numericKind === undefined
            ? {
                invocationId: declaration.invocationId,
                name: declaration.name,
                symbolId: declaration.symbolId,
                source: declaration.source,
                location: declaration.location,
                value: outDelta.value,
              }
            : {
                invocationId: declaration.invocationId,
                name: declaration.name,
                symbolId: declaration.symbolId,
                source: declaration.source,
                location: declaration.location,
                value: outDelta.value,
                numericKind: outDelta.numericKind,
              };
        forInv.set(outDelta.name, outRecord);
      }
      if (duplicateOutput) {
        issues.push(
          customIssue(
            'DUPLICATE_AUTHORING_IDENTITY',
            ['authoring'],
            'Parameter and output identities must be unique',
          ),
        );
      }
      let matchedCount = 0;
      for (const declaration of ctx.outputOrder) {
        const matched = rowOutputsByInvocation
          .get(declaration.invocationId)
          ?.get(declaration.name);
        if (matched) {
          rowOutputs.push(matched);
          matchedCount += 1;
        } else {
          mismatchOutput = true;
        }
      }
      if (
        mismatchOutput ||
        duplicateOutput ||
        matchedCount !== ctx.outputDeclarationCount ||
        delta.outputs.length !== ctx.outputDeclarationCount
      ) {
        issues.push(
          customIssue(
            'OUTPUT_OBSERVATION_COVERAGE',
            ['authoring', 'outputs'],
            'Every declared output requires exactly one matching runtime observation',
          ),
        );
      }
    }
  } else if (delta.outputs !== undefined) {
    issues.push(
      customIssue(
        'INCOMPATIBLE_CONTRACT',
        ['outputs'],
        'Outputs require authoring evidence in the base execution',
      ),
    );
  }

  // 6. Operation observations (when present).
  if (delta.operationObservations !== undefined) {
    const observedOperations = new Set<string>();
    for (const [index, observation] of delta.operationObservations.entries()) {
      const path: Path = ['operationObservations', index];
      const key = JSON.stringify([
        observation.address.symbolId,
        observation.address.nodeKey,
      ]);
      if (observedOperations.has(key)) {
        issues.push(
          customIssue(
            'DUPLICATE_OPERATION_OBSERVATION',
            [...path, 'address'],
            'An operation address must have at most one runtime observation',
          ),
        );
      }
      observedOperations.add(key);
      checkNodeAddress(
        ctx,
        issues,
        observation.address,
        [...path, 'address'],
        observation.invocationId,
      );
      const owner = ctx.invocationsById.get(
        observation.invocationId,
      )?.invocation;
      if (!owner) {
        issues.push(
          customIssue(
            'UNKNOWN_INVOCATION',
            [...path, 'invocationId'],
            'Operation observation invocation does not resolve',
          ),
        );
      }
      checkLocation(
        ctx.modules,
        issues,
        observation.location,
        [...path, 'location'],
        owner?.moduleId,
      );
    }
  }

  // 7. Optional CSO result/literal overrides.
  let symbolResultsOverride:
    | Map<string, CalculationSourceLiteral | null>
    | undefined;
  if (delta.symbolResults !== undefined) {
    symbolResultsOverride = new Map();
    for (const [index, item] of delta.symbolResults.entries()) {
      if (symbolResultsOverride.has(item.symbolId)) {
        issues.push(
          customIssue(
            'DUPLICATE_SYMBOL_DEFINITION',
            ['symbolResults', index, 'symbolId'],
            'Duplicate symbol result override',
            { symbolId: item.symbolId },
          ),
        );
        continue;
      }
      if (!ctx.csoSymbolsById.has(item.symbolId)) {
        issues.push(
          customIssue(
            'UNKNOWN_NODE_SYMBOL',
            ['symbolResults', index, 'symbolId'],
            'Symbol result override does not resolve to a documented symbol',
            { symbolId: item.symbolId },
          ),
        );
        continue;
      }
      symbolResultsOverride.set(item.symbolId, item.result);
    }
  }

  let nodeResultsOverride:
    | Map<string, Map<string, CalculationSourceLiteral | null>>
    | undefined;
  if (delta.nodeResults !== undefined) {
    nodeResultsOverride = new Map();
    for (const [index, item] of delta.nodeResults.entries()) {
      const defInfo = ctx.definitionsBySymbolId.get(item.symbolId);
      if (!defInfo) {
        issues.push(
          customIssue(
            'UNKNOWN_NODE_SYMBOL',
            ['nodeResults', index, 'symbolId'],
            'Node result override symbol does not resolve',
            { symbolId: item.symbolId },
          ),
        );
        continue;
      }
      if (!defInfo.graph.nodes.has(item.nodeKey)) {
        issues.push(
          customIssue(
            'UNKNOWN_NODE_ADDRESS',
            ['nodeResults', index, 'nodeKey'],
            'Node result override key does not resolve inside the symbol value tree',
            { symbolId: item.symbolId },
          ),
        );
        continue;
      }
      let forSymbol = nodeResultsOverride.get(item.symbolId);
      if (!forSymbol) {
        forSymbol = new Map();
        nodeResultsOverride.set(item.symbolId, forSymbol);
      }
      if (forSymbol.has(item.nodeKey)) {
        issues.push(
          customIssue(
            'DUPLICATE_OPERATION_OBSERVATION',
            ['nodeResults', index, 'nodeKey'],
            'Duplicate node result override',
            { symbolId: item.symbolId },
          ),
        );
        continue;
      }
      forSymbol.set(item.nodeKey, item.result);
    }
  }

  const rootLiteralOverrides = new Map<
    string,
    CalculationSourceLiteral | null
  >();
  // Populate dynamic parameter literal nodes from each invocation's resolved inputs.
  for (const invState of rowInvocations) {
    for (const entry of invState.staticInfo.literalParameterSymbols) {
      if (Object.hasOwn(invState.resolvedInputs, entry.parameterName)) {
        const value = invState.resolvedInputs[entry.parameterName];
        const kind = resolvedInputKind(invState, entry.parameterName);
        if (invState.staticInfo.isTableInvocation) {
          const baseLit = ctx.definitionsBySymbolId.get(entry.symbolId)
            ?.rootNode?.literal;
          if (
            baseLit?.kind !== 'number' ||
            !Object.is(baseLit.value, value) ||
            baseLit.numericKind !== kind
          ) {
            tableInvocationInputChanged = true;
          }
        }
        rootLiteralOverrides.set(
          entry.symbolId,
          kind === undefined
            ? { kind: 'number', value }
            : { kind: 'number', value, numericKind: kind },
        );
      }
    }
  }

  let explicitSymbolLiterals:
    | Map<string, CalculationSourceLiteral | null>
    | undefined;
  let needsDynamicStructureCheck = false;
  if (delta.symbolLiterals !== undefined) {
    explicitSymbolLiterals = new Map();
    for (const [index, item] of delta.symbolLiterals.entries()) {
      if (explicitSymbolLiterals.has(item.symbolId)) {
        issues.push(
          customIssue(
            'DUPLICATE_SYMBOL_DEFINITION',
            ['symbolLiterals', index, 'symbolId'],
            'Duplicate symbol literal override',
            { symbolId: item.symbolId },
          ),
        );
        continue;
      }
      const defInfo = ctx.definitionsBySymbolId.get(item.symbolId);
      if (!defInfo) {
        issues.push(
          customIssue(
            'UNKNOWN_NODE_SYMBOL',
            ['symbolLiterals', index, 'symbolId'],
            'Symbol literal override does not resolve to a documented symbol',
            { symbolId: item.symbolId },
          ),
        );
        continue;
      }
      if (defInfo.rootNode?.mode !== 'LITERAL') {
        issues.push(
          customIssue(
            'INVALID_NODE_PAYLOAD',
            ['symbolLiterals', index, 'symbolId'],
            'Symbol literal override requires a LITERAL root node',
            { symbolId: item.symbolId },
          ),
        );
        continue;
      }
      if (
        defInfo.rootNode.draft !== undefined &&
        item.literal?.kind === 'number' &&
        !isMatchingNumericDraft(defInfo.rootNode.draft, item.literal.value)
      ) {
        issues.push(
          customIssue(
            'LITERAL_DRAFT_MISMATCH',
            ['symbolLiterals', index, 'literal'],
            'Literal display text must represent the stored value',
            { symbolId: item.symbolId },
          ),
        );
      }
      if (item.literal?.kind !== 'number') {
        needsDynamicStructureCheck = true;
      }
      if (ctx.invocationsById.get(defInfo.invocation.id)?.isTableInvocation) {
        tableInvocationInputChanged = true;
      }
      explicitSymbolLiterals.set(item.symbolId, item.literal);
      rootLiteralOverrides.set(item.symbolId, item.literal);
    }
  }

  // 8. External calls validation (parity with validateExternalCalls).
  let rowExternalCalls: RowExternalCallState[] | undefined;
  let rowExternalCallsById: Map<string, RowExternalCallState> | undefined;
  let externalOutputValues: Map<string, ExternalOutputAuthority> | undefined;

  if (
    ctx.hasExternal !== (delta.externalCalls !== undefined) ||
    ctx.hasExternal !== (delta.runId !== undefined)
  ) {
    issues.push(
      customIssue(
        'INCOMPATIBLE_CONTRACT',
        ['externalCalls'],
        'External evidence requires calculation schema 1.2.0, run identity and environment',
      ),
    );
  }
  if (ctx.hasExternal && !hasCompleteResolvedInputKinds(effectiveEntry)) {
    issues.push(
      customIssue(
        'REFERENCE_INPUT_KINDS_REQUIRED',
        ['entry', 'resolvedInputKinds'],
        'External entry inputs require captured numeric kinds',
      ),
    );
  }
  if (ctx.hasExternal && delta.externalCalls !== undefined) {
    rowExternalCalls = [];
    rowExternalCallsById = new Map();
    externalOutputValues = new Map();
    const seenExternalIds = new Set<string>();
    const extIssue = (index: number, message: string): void => {
      issues.push(
        customIssue(
          'EXTERNAL_BOUNDARY_MISMATCH',
          ['externalCalls', index],
          message,
        ),
      );
    };

    for (const [index, callDelta] of delta.externalCalls.entries()) {
      const staticInfo = ctx.externalCallsById.get(callDelta.id);
      if (seenExternalIds.has(callDelta.id) || !staticInfo) {
        extIssue(
          index,
          'External call identity must match its captured invocation, declaration and call site',
        );
        continue;
      }
      seenExternalIds.add(callDelta.id);
      const declared = staticInfo.call.declaration.interface;
      if (
        declared.inputs.length !== callDelta.inputs.length ||
        declared.outputs.length !== callDelta.outputs.length
      ) {
        extIssue(
          index,
          'Captured adapter, method and quantities must match the declared interface',
        );
      }
      const invState = rowInvocationsById.get(callDelta.id);
      const fullInputs: ExternalCall['inputs'] = [];
      const fullOutputs: ExternalCall['outputs'] = [];
      const outputsByName = new Map<string, ExternalCall['outputs'][number]>();

      for (const [role, quantities, staticSymbols] of [
        ['input', callDelta.inputs, staticInfo.declaredInputSymbols],
        ['output', callDelta.outputs, staticInfo.declaredOutputSymbols],
      ] as const) {
        const names = new Set<string>();
        for (const quantity of quantities) {
          const pos = names.size;
          const expected = (
            role === 'input' ? declared.inputs : declared.outputs
          )[pos];
          const staticSymbol = staticSymbols[pos];
          const symbolId = quantity.symbolId ?? staticSymbol?.symbolId;
          const numericType =
            quantity.numericType ?? staticSymbol?.numericType ?? expected?.[1];
          const observed = symbolId
            ? observationsBySymbolId.get(symbolId)
            : undefined;
          if (
            names.has(quantity.name) ||
            !symbolId ||
            !staticSymbol ||
            symbolId !== staticSymbol.symbolId ||
            !observed ||
            !Object.is(observed.value, quantity.value) ||
            observed.numericKind !== quantity.numericKind ||
            quantity.numericKind === undefined ||
            (numericType === 'int' && quantity.numericKind !== 'int')
          ) {
            extIssue(
              index,
              'External quantities require unique names and matching native numeric evidence',
            );
          }
          names.add(quantity.name);
          if (
            !expected ||
            expected[0] !== quantity.name ||
            expected[1] !== numericType
          ) {
            extIssue(
              index,
              'External quantities must retain declaration order, type and units',
            );
          }
          if (role === 'input') {
            if (
              !invState ||
              !Object.hasOwn(invState.resolvedInputs, quantity.name) ||
              !Object.is(
                invState.resolvedInputs[quantity.name],
                quantity.value,
              ) ||
              resolvedInputKind(invState, quantity.name) !==
                quantity.numericKind
            ) {
              extIssue(
                index,
                'External arguments must match the captured parameter bindings',
              );
            }
            if (symbolId && numericType) {
              fullInputs.push({
                name: quantity.name,
                symbolId,
                numericType,
                value: quantity.value,
                ...(quantity.numericKind === undefined
                  ? {}
                  : { numericKind: quantity.numericKind }),
              });
            }
          } else {
            const authoringOut = rowOutputsByInvocation
              .get(callDelta.id)
              ?.get(quantity.name);
            const explicitLit = symbolId
              ? explicitSymbolLiterals?.get(symbolId)
              : undefined;
            const explicitRes = symbolId
              ? symbolResultsOverride?.get(symbolId)
              : undefined;
            const literalMismatch =
              explicitSymbolLiterals !== undefined &&
              symbolId !== undefined &&
              explicitSymbolLiterals.has(symbolId) &&
              (explicitLit?.kind !== 'number' ||
                !Object.is(explicitLit.value, quantity.value) ||
                explicitLit.numericKind !== quantity.numericKind);
            const resultMismatch =
              symbolResultsOverride !== undefined &&
              symbolId !== undefined &&
              symbolResultsOverride.has(symbolId) &&
              (explicitRes?.kind !== 'number' ||
                !Object.is(explicitRes.value, quantity.value) ||
                explicitRes.numericKind !== quantity.numericKind);
            if (
              !authoringOut ||
              authoringOut.symbolId !== symbolId ||
              !Object.is(authoringOut.value, quantity.value) ||
              authoringOut.numericKind !== quantity.numericKind ||
              literalMismatch ||
              resultMismatch
            ) {
              extIssue(
                index,
                'External output must resolve to its own named result, observation and displayed quantity',
              );
            }
            if (symbolId && numericType) {
              const fullOutput = {
                name: quantity.name,
                symbolId,
                numericType,
                value: quantity.value,
                ...(quantity.numericKind === undefined
                  ? {}
                  : { numericKind: quantity.numericKind }),
              };
              fullOutputs.push(fullOutput);
              outputsByName.set(quantity.name, fullOutput);
              externalOutputValues.set(symbolId, {
                value: quantity.value,
                ...(quantity.numericKind === undefined
                  ? {}
                  : { numericKind: quantity.numericKind }),
              });
              if (!explicitSymbolLiterals?.has(symbolId)) {
                rootLiteralOverrides.set(symbolId, {
                  kind: 'number',
                  value: quantity.value,
                  ...(quantity.numericKind === undefined
                    ? {}
                    : { numericKind: quantity.numericKind }),
                });
              }
            }
          }
        }
      }

      const callState: RowExternalCallState = {
        staticInfo,
        inputs: fullInputs,
        outputs: fullOutputs,
        outputsByName,
        warnings: callDelta.warnings,
      };
      rowExternalCalls.push(callState);
      rowExternalCallsById.set(callDelta.id, callState);
    }

    for (const staticInfo of ctx.externalCallsList) {
      if (!seenExternalIds.has(staticInfo.call.id)) {
        issues.push(
          customIssue(
            'UNKNOWN_EXTERNAL_RESULT',
            ['externalCalls'],
            'Every external result must belong to exactly one captured call and output',
          ),
        );
      }
    }
  }

  // 9. Protocol 3/5 outcomes validation.
  validateRowOutcomes(
    ctx,
    delta,
    rowInvocationsById,
    observationsBySymbolId,
    rowOutputsByInvocation,
    symbolResultsOverride,
    issues,
  );

  const baseOverlay: {
    inputBindingsByInvocation: ReadonlyMap<
      string,
      ReadonlyMap<string, InputBinding>
    >;
    rootLiteralOverrides?: ReadonlyMap<string, CalculationSourceLiteral | null>;
    externalOutputValues?: ReadonlyMap<string, ExternalOutputAuthority>;
    structuralFailuresOverride?: ReadonlyMap<string, EvaluationFailure>;
  } = {
    inputBindingsByInvocation,
  };
  if (rootLiteralOverrides.size > 0) {
    baseOverlay.rootLiteralOverrides = rootLiteralOverrides;
  }
  if (externalOutputValues !== undefined) {
    baseOverlay.externalOutputValues = externalOutputValues;
  }

  if (
    (needsDynamicStructureCheck ||
      (rootLiteralOverrides.size > 0 &&
        ctx.evaluator.hasBaseStructuralFailures)) &&
    issues.length === 0
  ) {
    ctx.evaluator.bindRow(baseOverlay);
    try {
      baseOverlay.structuralFailuresOverride =
        ctx.evaluator.computeStructuralFailuresForCurrentRow();
    } finally {
      ctx.evaluator.resetRow();
    }
  }

  const rowState: {
    isBase: boolean;
    entry: ExecutionPayload['entry'];
    invocations: readonly RowInvocationState[];
    invocationsById: ReadonlyMap<string, RowInvocationState>;
    observationsBySymbolId: ReadonlyMap<string, SymbolObservation>;
    operationObservationsBySymbolId:
      | ReadonlyMap<string, readonly OperationObservation[]>
      | undefined;
    outputs: readonly AuthoringOutput[];
    externalCalls?: readonly RowExternalCallState[];
    externalCallsById?: ReadonlyMap<string, RowExternalCallState>;
    runId?: string;
    symbolResultsOverride?: ReadonlyMap<
      string,
      CalculationSourceLiteral | null
    >;
    nodeResultsOverride?: ReadonlyMap<
      string,
      ReadonlyMap<string, CalculationSourceLiteral | null>
    >;
    rootLiteralOverrides?: ReadonlyMap<string, CalculationSourceLiteral | null>;
    hasExplicitSymbolLiterals?: boolean;
    overlay: FormulaRowOverlay;
    branchOutcomes?: ExecutionPayload['branchOutcomes'];
    booleanOutcomes?: ExecutionPayload['booleanOutcomes'];
    checkOutcomes?: ExecutionPayload['checkOutcomes'];
    applicabilityOutcomes?: ExecutionPayload['applicabilityOutcomes'];
    operationObservations?: readonly OperationObservation[];
  } = {
    isBase: false,
    entry: effectiveEntry,
    invocations: rowInvocations,
    invocationsById: rowInvocationsById,
    observationsBySymbolId,
    operationObservationsBySymbolId: indexOperationObservationsList(
      delta.operationObservations,
    ),
    outputs: rowOutputs,
    overlay: baseOverlay,
  };
  if (rowExternalCalls !== undefined) {
    rowState.externalCalls = rowExternalCalls;
    rowState.externalCallsById = rowExternalCallsById;
  }
  if (delta.runId !== undefined) rowState.runId = delta.runId;
  if (symbolResultsOverride !== undefined) {
    rowState.symbolResultsOverride = symbolResultsOverride;
  }
  if (nodeResultsOverride !== undefined) {
    rowState.nodeResultsOverride = nodeResultsOverride;
  }
  if (rootLiteralOverrides.size > 0) {
    rowState.rootLiteralOverrides = rootLiteralOverrides;
  }
  if (explicitSymbolLiterals !== undefined) {
    rowState.hasExplicitSymbolLiterals = true;
  }
  if (delta.branchOutcomes !== undefined) {
    rowState.branchOutcomes = delta.branchOutcomes;
  }
  if (delta.booleanOutcomes !== undefined) {
    rowState.booleanOutcomes = delta.booleanOutcomes;
  }
  if (delta.checkOutcomes !== undefined) {
    rowState.checkOutcomes = delta.checkOutcomes;
  }
  if (delta.applicabilityOutcomes !== undefined) {
    rowState.applicabilityOutcomes = delta.applicabilityOutcomes;
  }
  if (delta.operationObservations !== undefined) {
    rowState.operationObservations = delta.operationObservations;
  }

  // Re-validate method bindings if table invocation bindings/literals changed.
  if (tableInvocationInputChanged && issues.length === 0) {
    const materialized = materializeRowExecution(ctx, rowState);
    validateMethodBindings(materialized, (code, path, message) => {
      issues.push(customIssue(code, path, message));
    });
  }

  if (issues.length > 0) {
    return { ok: false, issues };
  }
  return { ok: true, rowState };
};

const validateRowOutcomes = (
  ctx: PreparedExecutionContext,
  delta: BatchRowDelta,
  rowInvocationsById: ReadonlyMap<string, RowInvocationState>,
  observationsBySymbolId: ReadonlyMap<string, SymbolObservation>,
  rowOutputsByInvocation: ReadonlyMap<
    string,
    ReadonlyMap<string, AuthoringOutput>
  >,
  symbolResultsOverride:
    | ReadonlyMap<string, CalculationSourceLiteral | null>
    | undefined,
  issues: z.core.$ZodIssue[],
): void => {
  if (!ctx.hasStructuredOutcomes) {
    if ((delta.branchOutcomes?.length ?? 0) > 0) {
      issues.push(
        customIssue(
          'BRANCH_OUTCOME_MISMATCH',
          ['branchOutcomes'],
          'Branch outcomes must reproduce the captured predicate exactly',
        ),
      );
    }
    if ((delta.booleanOutcomes?.length ?? 0) > 0) {
      issues.push(
        customIssue(
          'BOOLEAN_OUTCOME_MISMATCH',
          ['booleanOutcomes'],
          'Boolean values must reproduce the captured predicate exactly',
        ),
      );
    }
    if ((delta.checkOutcomes?.length ?? 0) > 0) {
      issues.push(
        customIssue(
          'CHECK_OUTCOME_MISMATCH',
          ['checkOutcomes'],
          'Engineering checks must reproduce the captured predicate exactly',
        ),
      );
    }
    if ((delta.applicabilityOutcomes?.length ?? 0) > 0) {
      issues.push(
        customIssue(
          'APPLICABILITY_OUTCOME_MISMATCH',
          ['applicabilityOutcomes'],
          'Applicability conditions must reproduce the captured predicate exactly',
        ),
      );
    }
    return;
  }

  // Build effective symbol results/kinds for branch & predicate reproduction.
  const symbolResults = new Map<string, number>();
  const symbolKinds = new Map<string, NumericKind>();
  for (const [symbolId, defInfo] of ctx.definitionsBySymbolId) {
    let result: CalculationSourceLiteral | null | undefined;
    if (symbolResultsOverride?.has(symbolId)) {
      result = symbolResultsOverride.get(symbolId);
    } else if (defInfo.hasSymbolResult) {
      const obs = observationsBySymbolId.get(symbolId);
      if (obs) {
        result = {
          kind: 'number',
          value: obs.value,
          ...(obs.numericKind === undefined
            ? {}
            : { numericKind: obs.numericKind }),
        };
      }
    }
    if (result && result.kind === 'number') {
      symbolResults.set(symbolId, result.value);
      if (result.numericKind !== undefined) {
        symbolKinds.set(symbolId, result.numericKind);
      }
    }
  }

  // 1. Branch outcomes.
  const expectedBranches: {
    readonly invocationId: string;
    readonly symbolId: string;
    readonly nodeKey: string;
    readonly value: boolean;
    readonly usedKeys: readonly string[];
    readonly label: string;
    readonly legacyLabel: string;
  }[] = [];
  let branchesReproduced = true;
  const branchKey = (item: {
    readonly invocationId: string;
    readonly symbolId: string;
    readonly nodeKey: string;
    readonly value: boolean;
    readonly usedKeys: readonly string[];
  }) =>
    JSON.stringify([
      item.invocationId,
      item.symbolId,
      item.nodeKey,
      item.value,
      item.usedKeys,
    ]);

  for (const spec of ctx.tableBranchSpecs) {
    const reproduced = reproduceBranches(
      spec.symbol.valueTree.nodes,
      spec.symbol.valueTree.rootKey,
      symbolResults,
      symbolKinds,
    );
    if (!reproduced) {
      branchesReproduced = false;
      continue;
    }
    for (const branch of reproduced) {
      const label = branchLabel(
        spec.quantityNodes,
        spec.glyphs,
        branch.selectedKey,
      );
      const legacyLabel = legacyBranchLabel(
        spec.quantityNodes,
        spec.glyphs,
        branch.selectedKey,
      );
      if (!label || !legacyLabel) {
        branchesReproduced = false;
        continue;
      }
      expectedBranches.push({
        invocationId: spec.invocationId,
        symbolId: spec.symbolId,
        nodeKey: branch.nodeKey,
        value: branch.value,
        usedKeys: branch.usedKeys,
        label,
        legacyLabel,
      });
    }
  }
  const recordedBranches = delta.branchOutcomes ?? [];
  const remainingBranches = new Map<
    string,
    { label: string; legacyLabel: string; count: number }[]
  >();
  for (const item of expectedBranches) {
    const key = branchKey(item);
    const bucket = remainingBranches.get(key) ?? [];
    const existing = bucket.find(
      (entry) =>
        entry.label === item.label && entry.legacyLabel === item.legacyLabel,
    );
    if (existing) {
      existing.count += 1;
    } else {
      bucket.push({
        label: item.label,
        legacyLabel: item.legacyLabel,
        count: 1,
      });
    }
    remainingBranches.set(key, bucket);
  }
  let branchesMatched =
    branchesReproduced && recordedBranches.length === expectedBranches.length;
  if (branchesMatched) {
    for (const recorded of recordedBranches) {
      const bucket = remainingBranches.get(branchKey(recorded));
      const match = bucket?.find(
        (entry) =>
          entry.count > 0 &&
          (recorded.label === entry.label ||
            recorded.label === entry.legacyLabel),
      );
      if (!match) {
        branchesMatched = false;
        break;
      }
      match.count -= 1;
    }
  }
  if (!branchesMatched) {
    issues.push(
      customIssue(
        'BRANCH_OUTCOME_MISMATCH',
        ['branchOutcomes'],
        'Branch outcomes must reproduce the captured predicate exactly',
      ),
    );
  }

  // 2. Boolean, check, and applicability outcomes.
  const namedValuesCache = new Map<
    string,
    {
      readonly values: Map<string, number>;
      readonly kinds: Map<string, NumericKind>;
    }
  >();
  const namedValuesFor = (invocationId: string) => {
    const cached = namedValuesCache.get(invocationId);
    if (cached) return cached;
    const values = new Map<string, number>();
    const kinds = new Map<string, NumericKind>();
    const invState = rowInvocationsById.get(invocationId);
    if (invState) {
      for (const [name, value] of Object.entries(invState.resolvedInputs)) {
        if (typeof value === 'number') {
          values.set(name, value);
          const kind = resolvedInputKind(invState, name);
          if (kind !== undefined) kinds.set(name, kind);
        }
      }
      for (const definition of invState.staticInfo.invocation.symbols) {
        const value = symbolResults.get(definition.symbolId);
        if (value !== undefined) {
          values.set(definition.variableName, value);
          const kind = symbolKinds.get(definition.symbolId);
          if (kind !== undefined) {
            kinds.set(definition.variableName, kind);
          }
        }
      }
      for (const child of ctx.childInvocationsByParent.get(invocationId) ??
        []) {
        if (!('callBindingName' in child)) continue;
        const childOutputs = rowOutputsByInvocation.get(child.id);
        if (!childOutputs) continue;
        for (const output of childOutputs.values()) {
          const key = JSON.stringify([child.callBindingName, output.name]);
          values.set(key, output.value);
          if (output.numericKind !== undefined) {
            kinds.set(key, output.numericKind);
          }
        }
      }
    }
    const result = { values, kinds };
    namedValuesCache.set(invocationId, result);
    return result;
  };

  const expectedBooleans: string[] = [];
  const expectedChecks: string[] = [];
  const expectedApplicability: string[] = [];
  let booleansReproduced = true;
  let checksReproduced = true;
  let applicabilityReproduced = true;

  for (const spec of ctx.planOutcomeSpecs) {
    const { matchingInvocationIds } = spec;
    for (const condition of spec.booleans ?? []) {
      for (const invocationId of matchingInvocationIds) {
        let reproduced:
          | { readonly value: boolean; readonly usedKeys: readonly string[] }
          | undefined;
        if (condition.expression.kind === 'literal') {
          reproduced = { value: condition.expression.value, usedKeys: [] };
        } else {
          const { values, kinds } = namedValuesFor(invocationId);
          reproduced = reproducePredicate(
            condition.expression.nodes,
            condition.expression.nodes[0]?.key ?? '',
            values,
            kinds,
          );
        }
        if (!reproduced) {
          booleansReproduced = false;
          continue;
        }
        expectedBooleans.push(
          JSON.stringify([
            spec.methodId,
            invocationId,
            condition.id,
            reproduced.value,
            reproduced.usedKeys,
          ]),
        );
      }
    }
    for (const check of spec.checks ?? []) {
      for (const invocationId of matchingInvocationIds) {
        const { values, kinds } = namedValuesFor(invocationId);
        const reproduced = reproducePredicate(
          check.nodes,
          check.nodes[0]?.key ?? '',
          values,
          kinds,
        );
        if (!reproduced) {
          checksReproduced = false;
          continue;
        }
        expectedChecks.push(
          JSON.stringify([
            spec.methodId ?? null,
            invocationId,
            check.id,
            reproduced.value,
            reproduced.usedKeys,
          ]),
        );
      }
    }
    for (const condition of spec.applicability ?? []) {
      for (const invocationId of matchingInvocationIds) {
        const { values, kinds } = namedValuesFor(invocationId);
        const reproduced = reproducePredicate(
          condition.nodes,
          condition.nodes[0]?.key ?? '',
          values,
          kinds,
        );
        if (!reproduced) {
          applicabilityReproduced = false;
          continue;
        }
        expectedApplicability.push(
          JSON.stringify([
            spec.methodId ?? null,
            invocationId,
            condition.id,
            reproduced.value,
            reproduced.usedKeys,
          ]),
        );
      }
    }
  }

  const recordedBooleans = (delta.booleanOutcomes ?? [])
    .map((item) =>
      JSON.stringify([
        item.methodId,
        item.invocationId,
        item.booleanId,
        item.value,
        item.usedKeys,
      ]),
    )
    .sort();
  expectedBooleans.sort();
  if (
    !booleansReproduced ||
    recordedBooleans.length !== expectedBooleans.length ||
    recordedBooleans.some((item, index) => item !== expectedBooleans[index])
  ) {
    issues.push(
      customIssue(
        'BOOLEAN_OUTCOME_MISMATCH',
        ['booleanOutcomes'],
        'Boolean values must reproduce the captured predicate exactly',
      ),
    );
  }

  const recordedChecks = (delta.checkOutcomes ?? [])
    .map((item) =>
      JSON.stringify([
        item.methodId ?? null,
        item.invocationId,
        item.checkId,
        item.value,
        item.usedKeys,
      ]),
    )
    .sort();
  expectedChecks.sort();
  if (
    !checksReproduced ||
    recordedChecks.length !== expectedChecks.length ||
    recordedChecks.some((item, index) => item !== expectedChecks[index])
  ) {
    issues.push(
      customIssue(
        'CHECK_OUTCOME_MISMATCH',
        ['checkOutcomes'],
        'Engineering checks must reproduce the captured predicate exactly',
      ),
    );
  }

  const recordedApplicability = (delta.applicabilityOutcomes ?? [])
    .map((item) =>
      JSON.stringify([
        item.methodId ?? null,
        item.invocationId,
        item.applicabilityId,
        item.value,
        item.usedKeys,
      ]),
    )
    .sort();
  expectedApplicability.sort();
  if (
    !applicabilityReproduced ||
    recordedApplicability.length !== expectedApplicability.length ||
    recordedApplicability.some(
      (item, index) => item !== expectedApplicability[index],
    )
  ) {
    issues.push(
      customIssue(
        'APPLICABILITY_OUTCOME_MISMATCH',
        ['applicabilityOutcomes'],
        'Applicability conditions must reproduce the captured predicate exactly',
      ),
    );
  }
};

export const buildRowExternalReferenceBinding = (
  ctx: PreparedExecutionContext,
  rowState: PreparedRowState,
): ExternalReferenceBinding | undefined => {
  if (
    !ctx.hasExternal ||
    ctx.execution.environment === undefined ||
    rowState.externalCalls === undefined
  ) {
    return undefined;
  }
  const calls = [];
  for (const callState of rowState.externalCalls) {
    const invState = rowState.invocationsById.get(callState.staticInfo.call.id);
    if (!invState) return undefined;
    const baseCall = callState.staticInfo.call;
    calls.push({
      externalCallId: baseCall.id,
      declarationModuleId: baseCall.declaration.moduleId,
      declarationName: baseCall.declaration.name,
      declarationFingerprint: baseCall.declaration.fingerprint,
      adapter: baseCall.adapter,
      inputBindings: [...invState.inputBindings],
    });
  }
  const parsed = ExternalReferenceBindingSchema.safeParse({
    entryModuleId: rowState.entry.moduleId,
    entrySourceHash: rowState.entry.sourceHash,
    sourceClosureHash: ctx.execution.sourceClosureHash,
    function: rowState.entry.function,
    resolvedInputs: rowState.entry.resolvedInputs,
    ...(rowState.entry.resolvedInputKinds === undefined
      ? {}
      : { resolvedInputKinds: rowState.entry.resolvedInputKinds }),
    pythonInterpreter: ctx.execution.versions.pythonInterpreter,
    environment: ctx.execution.environment,
    calls,
  });
  return parsed.success ? parsed.data : undefined;
};

export const legacyReferenceKeyForRow = (
  ctx: PreparedExecutionContext,
  entry: ExecutionPayload['entry'],
): string => {
  const inputs = entry.resolvedInputs;
  const baseKeys = ctx.sortedEntryParameterNames;
  const inputKeys = Object.keys(inputs);
  const keys =
    inputKeys.length === baseKeys.length &&
    baseKeys.every((name) => Object.hasOwn(inputs, name))
      ? baseKeys
      : inputKeys.sort(compareUtf8);
  const pairs: [string, number | '-0'][] = new Array(keys.length);
  for (let index = 0; index < keys.length; index++) {
    const name = keys[index];
    const value = inputs[name];
    pairs[index] = [name, Object.is(value, -0) ? '-0' : value];
  }
  return JSON.stringify([
    entry.moduleId,
    entry.sourceHash,
    ctx.execution.sourceClosureHash,
    entry.function,
    pairs,
  ]);
};

export const legacyReferenceKeyForPackedRow = (
  ctx: PreparedExecutionContext,
  rootValues: ArrayLike<number>,
): string => {
  const names = ctx.sortedEntryParameterNames;
  const indices = ctx.densePlan.sortedEntryParamIndices;
  const len = names.length;
  const pairs: [string, number | '-0'][] = new Array(len);
  for (let i = 0; i < len; i += 1) {
    const value = rootValues[indices[i]];
    pairs[i] = [names[i], Object.is(value, -0) ? '-0' : value];
  }
  const entry = ctx.execution.entry;
  return JSON.stringify([
    entry.moduleId,
    entry.sourceHash,
    ctx.execution.sourceClosureHash,
    entry.function,
    pairs,
  ]);
};

const PACKED_UUID_REGEX =
  /^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/;

/**
 * Validates a packed numeric vector and snapshots every element ONCE into
 * reusable typed-array buffers so downstream checks and fallback unpacking
 * never re-read caller-owned arrays or getters.
 */
const snapshotPackedVector = (
  values: unknown,
  kinds: unknown,
  expectedLength: number,
  destValues: Float64Array,
  destOffset: number,
  destKinds: Uint8Array,
): boolean => {
  if (
    !Array.isArray(values) ||
    typeof kinds !== 'string' ||
    values.length !== expectedLength ||
    kinds.length !== expectedLength
  ) {
    return false;
  }
  for (let i = 0; i < expectedLength; i += 1) {
    const v: unknown = values[i];
    if (typeof v !== 'number') return false;
    const kc = kinds.charCodeAt(i);
    if (kc === 0x69) {
      // 'i': safe integer, no -0
      if (!Number.isSafeInteger(v) || (v === 0 && 1 / v < 0)) return false;
      destValues[destOffset + i] = v;
      destKinds[destOffset + i] = NUMERIC_KIND_INT;
    } else if (kc === 0x66) {
      // 'f': finite binary64
      if (!Number.isFinite(v)) return false;
      destValues[destOffset + i] = v;
      destKinds[destOffset + i] = NUMERIC_KIND_FLOAT;
    } else {
      return false;
    }
  }
  return true;
};

const snapshotPackedVectorToArray = (
  values: unknown,
  kinds: unknown,
  expectedLength: number,
): number[] | undefined => {
  if (
    !Array.isArray(values) ||
    typeof kinds !== 'string' ||
    values.length !== expectedLength ||
    kinds.length !== expectedLength
  ) {
    return undefined;
  }
  const out = new Array<number>(expectedLength);
  for (let i = 0; i < expectedLength; i += 1) {
    const v: unknown = values[i];
    if (typeof v !== 'number') return undefined;
    const kc = kinds.charCodeAt(i);
    if (kc === 0x69) {
      if (!Number.isSafeInteger(v) || (v === 0 && 1 / v < 0)) return undefined;
    } else if (kc === 0x66) {
      if (!Number.isFinite(v)) return undefined;
    } else {
      return undefined;
    }
    out[i] = v;
  }
  return out;
};

const snapshotPositionFast = (
  pos: unknown,
): SourceSpan['start'] | undefined => {
  if (!isPlainObject(pos)) return undefined;
  const keys = Object.getOwnPropertyNames(pos);
  if (keys.length !== 2) return undefined;
  let line: unknown;
  let column: unknown;
  let mask = 0;
  for (let i = 0; i < 2; i += 1) {
    const key = keys[i];
    if (key === 'line') {
      mask |= 1;
      line = pos.line;
    } else if (key === 'column') {
      mask |= 2;
      column = pos.column;
    } else {
      return undefined;
    }
  }
  if (mask !== 3) return undefined;
  if (
    typeof line !== 'number' ||
    !Number.isSafeInteger(line) ||
    line < 1 ||
    typeof column !== 'number' ||
    !Number.isSafeInteger(column) ||
    column < 0
  ) {
    return undefined;
  }
  return { line, column };
};

const snapshotSourceSpanFast = (
  value: unknown,
  expectedModuleId: string,
): SourceSpan | undefined => {
  if (!isPlainObject(value)) return undefined;
  const keys = Object.getOwnPropertyNames(value);
  if (keys.length !== 3) return undefined;
  let moduleId: unknown;
  let rawStart: unknown;
  let rawEnd: unknown;
  let mask = 0;
  for (let i = 0; i < 3; i += 1) {
    const key = keys[i];
    if (key === 'moduleId') {
      mask |= 1;
      moduleId = value.moduleId;
    } else if (key === 'start') {
      mask |= 2;
      rawStart = value.start;
    } else if (key === 'end') {
      mask |= 4;
      rawEnd = value.end;
    } else {
      return undefined;
    }
  }
  if (mask !== 7 || moduleId !== expectedModuleId) return undefined;
  const start = snapshotPositionFast(rawStart);
  const end = snapshotPositionFast(rawEnd);
  if (start === undefined || end === undefined) return undefined;
  if (
    end.line < start.line ||
    (end.line === start.line && end.column < start.column)
  ) {
    return undefined;
  }
  return { moduleId: expectedModuleId, start, end };
};

export interface PackedValidationFailure {
  readonly ok: false;
  readonly code: string;
  readonly message: string;
  readonly path: Path;
}

export type SnapshottedExternalCallTuple = readonly [
  readonly number[],
  string,
  readonly number[],
  string,
  readonly string[],
];

/**
 * Single-read immutable snapshot of a validated `PackedBatchRowDelta`.
 * Numeric vectors live in `ctx.densePlan.{param,obs,out,rootBinding}*Scratch`
 * typed arrays populated during validation; optional sections are cloned or
 * passed through untouched for Zod fallback parsing when fast Protocol 2 is
 * not active.
 */
export interface SnapshottedPackedRowDelta {
  readonly hasAuthoringOutputs: boolean;
  readonly hasSnapshottedRootBindings: boolean;
  readonly rb?: readonly InputBinding[];
  readonly ex?: readonly SnapshottedExternalCallTuple[];
  readonly rid?: string;
  readonly br?: PackedBatchRowDelta['br'];
  readonly bl?: PackedBatchRowDelta['bl'];
  readonly ck?: PackedBatchRowDelta['ck'];
  readonly ap?: PackedBatchRowDelta['ap'];
}

const EMPTY_AUTHORING_SNAPSHOT: SnapshottedPackedRowDelta = {
  hasAuthoringOutputs: true,
  hasSnapshottedRootBindings: false,
};

const EMPTY_PLAIN_SNAPSHOT: SnapshottedPackedRowDelta = {
  hasAuthoringOutputs: false,
  hasSnapshottedRootBindings: false,
};

export type PackedValidationResult =
  | { readonly ok: true; readonly snapshot: SnapshottedPackedRowDelta }
  | PackedValidationFailure;

const snapshotRootBindingsFast = (
  ctx: PreparedExecutionContext,
  rb: unknown,
):
  | { readonly ok: true; readonly bindings: readonly InputBinding[] }
  | PackedValidationFailure => {
  const plan = ctx.densePlan;
  const rootCount = plan.rootBindings.length;
  if (!Array.isArray(rb) || rb.length !== rootCount) {
    return {
      ok: false,
      code: 'INVALID_PACKED_DELTA',
      message: 'Packed root inputBindings length must match root parameters',
      path: ['rb'],
    };
  }
  const seen = plan.seenRootBindingScratch;
  seen.fill(0);
  const rootVals = plan.rootBindingValuesScratch;
  const rootKinds = plan.rootBindingKindsScratch;
  const expectedModuleId = plan.rootModuleId;
  const bindings: InputBinding[] = new Array(rootCount);

  for (let i = 0; i < rootCount; i += 1) {
    const raw: unknown = rb[i];
    if (!isPlainObject(raw)) {
      return {
        ok: false,
        code: 'INVALID_PACKED_DELTA',
        message: 'Root input binding must be a plain object',
        path: ['rb', i],
      };
    }
    const keys = Object.getOwnPropertyNames(raw);
    let kind: unknown;
    let paramName: unknown;
    let rawVal: unknown;
    let rawParamLoc: unknown;
    let rawDefaultLoc: unknown;
    let rawNumericKind: unknown;
    let mask = 0;
    for (let k = 0; k < keys.length; k += 1) {
      const key = keys[k];
      switch (key) {
        case 'kind':
          mask |= 1;
          kind = raw.kind;
          break;
        case 'parameterName':
          mask |= 2;
          paramName = raw.parameterName;
          break;
        case 'value':
          mask |= 4;
          rawVal = raw.value;
          break;
        case 'parameterLocation':
          mask |= 8;
          rawParamLoc = raw.parameterLocation;
          break;
        case 'defaultLocation':
          mask |= 16;
          rawDefaultLoc = raw.defaultLocation;
          break;
        case 'numericKind':
          mask |= 32;
          rawNumericKind = raw.numericKind;
          break;
        default:
          return {
            ok: false,
            code: 'SCHEMA_UNRECOGNIZED_KEYS',
            message: `Unrecognized key '${key}' in root input binding`,
            path: ['rb', i, key],
          };
      }
    }
    if (kind !== 'entrySupplied' && kind !== 'parsedDefault') {
      return {
        ok: false,
        code: 'INVALID_INPUT_BINDING',
        message: 'Root invocation bindings must be entrySupplied or parsedDefault',
        path: ['rb', i, 'kind'],
      };
    }
    const expectedRequiredMask = kind === 'entrySupplied' ? 15 : 31;
    if ((mask & 31) !== expectedRequiredMask) {
      return {
        ok: false,
        code: 'SCHEMA_UNRECOGNIZED_KEYS',
        message: 'Root input binding contains missing or unrecognized keys',
        path: ['rb', i],
      };
    }
    if (typeof paramName !== 'string') {
      return {
        ok: false,
        code: 'INVALID_PACKED_DELTA',
        message: 'Root input binding parameterName must be a string',
        path: ['rb', i, 'parameterName'],
      };
    }
    const paramPos = plan.rootParamIndexByName.get(paramName);
    if (paramPos === undefined) {
      return {
        ok: false,
        code: 'UNKNOWN_INPUT_BINDING',
        message: 'Binding parameter is absent from resolved inputs',
        path: ['rb', i, 'parameterName'],
      };
    }
    if (seen[paramPos] !== 0) {
      return {
        ok: false,
        code: 'DUPLICATE_INPUT_BINDING',
        message: 'Each resolved parameter must have exactly one binding',
        path: ['rb', i, 'parameterName'],
      };
    }
    seen[paramPos] = 1;

    if (
      rawNumericKind !== undefined &&
      rawNumericKind !== 'int' &&
      rawNumericKind !== 'float'
    ) {
      return {
        ok: false,
        code: 'INVALID_PACKED_DELTA',
        message: 'Invalid numericKind on root input binding',
        path: ['rb', i, 'numericKind'],
      };
    }
    if (typeof rawVal !== 'number') {
      return {
        ok: false,
        code: 'INVALID_PACKED_DELTA',
        message: 'Root input binding value must be a number',
        path: ['rb', i, 'value'],
      };
    }
    const numIssue = contractNumericValueIssue({
      value: rawVal,
      numericKind: rawNumericKind,
    });
    if (numIssue) {
      return {
        ok: false,
        code: numIssue.code,
        message: numIssue.message,
        path: ['rb', i, 'value'],
      };
    }
    const paramLoc = snapshotSourceSpanFast(rawParamLoc, expectedModuleId);
    if (paramLoc === undefined) {
      return {
        ok: false,
        code: 'INVALID_PACKED_DELTA',
        message: 'Root input binding parameterLocation is invalid',
        path: ['rb', i, 'parameterLocation'],
      };
    }
    if (plan.hasAuthoring) {
      const expectedLoc = plan.rootExpectedParamLocations[paramPos];
      if (!expectedLoc || !sameSpan(paramLoc, expectedLoc)) {
        return {
          ok: false,
          code: 'INVALID_PARAMETER_DECLARATION',
          message: 'Parameter must match an invocation input and documented symbol',
          path: ['rb', i, 'parameterLocation'],
        };
      }
    }
    let snappedBinding: InputBinding;
    if (kind === 'parsedDefault') {
      const defaultLoc = snapshotSourceSpanFast(
        rawDefaultLoc,
        expectedModuleId,
      );
      if (defaultLoc === undefined) {
        return {
          ok: false,
          code: 'INVALID_PACKED_DELTA',
          message: 'Root parsedDefault defaultLocation is invalid',
          path: ['rb', i, 'defaultLocation'],
        };
      }
      snappedBinding =
        rawNumericKind === undefined
          ? {
              kind: 'parsedDefault',
              parameterName: paramName,
              value: rawVal,
              parameterLocation: paramLoc,
              defaultLocation: defaultLoc,
            }
          : {
              kind: 'parsedDefault',
              parameterName: paramName,
              value: rawVal,
              numericKind: rawNumericKind,
              parameterLocation: paramLoc,
              defaultLocation: defaultLoc,
            };
      const baseBinding = plan.rootBaseBindings[paramPos];
      if (
        baseBinding?.kind === 'parsedDefault' &&
        !equalInputBinding(snappedBinding, baseBinding)
      ) {
        return {
          ok: false,
          code: 'INVALID_INPUT_BINDING',
          message:
            'Root parsedDefault binding must match the base default value and location',
          path: ['rb', i],
        };
      }
    } else {
      snappedBinding =
        rawNumericKind === undefined
          ? {
              kind: 'entrySupplied',
              parameterName: paramName,
              value: rawVal,
              parameterLocation: paramLoc,
            }
          : {
              kind: 'entrySupplied',
              parameterName: paramName,
              value: rawVal,
              numericKind: rawNumericKind,
              parameterLocation: paramLoc,
            };
    }
    bindings[i] = snappedBinding;
    rootVals[paramPos] = rawVal;
    rootKinds[paramPos] = numericKindToCode(rawNumericKind);
  }
  return { ok: true, bindings };
};

/**
 * Zero-Zod strict fail-closed single-read validator and snapshotter for
 * `PackedBatchRowDelta`. Reads every own property and numeric vector element at
 * most once into pre-allocated typed arrays / cloned plain objects so
 * downstream verification and fallback unpacking are immune to non-enumerable
 * key spoofing and getter TOCTOU mutations.
 */
export const validatePackedRowDeltaFast = (
  ctx: PreparedExecutionContext,
  raw: unknown,
): PackedValidationResult => {
  if (!isPlainObject(raw)) {
    return {
      ok: false,
      code: 'INVALID_PACKED_DELTA',
      message: 'Packed row delta must be a plain object',
      path: [],
    };
  }
  const keys = Object.getOwnPropertyNames(raw);
  let iv: unknown;
  let ik: unknown;
  let ov: unknown;
  let ok: unknown;
  let uv: unknown;
  let uk: unknown;
  let rb: unknown;
  let ex: unknown;
  let rid: unknown;
  let br: unknown;
  let bl: unknown;
  let ck: unknown;
  let ap: unknown;
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    switch (key) {
      case 'iv':
        iv = raw.iv;
        break;
      case 'ik':
        ik = raw.ik;
        break;
      case 'ov':
        ov = raw.ov;
        break;
      case 'ok':
        ok = raw.ok;
        break;
      case 'uv':
        uv = raw.uv;
        break;
      case 'uk':
        uk = raw.uk;
        break;
      case 'rb':
        rb = raw.rb;
        break;
      case 'ex':
        ex = raw.ex;
        break;
      case 'rid':
        rid = raw.rid;
        break;
      case 'br':
        br = raw.br;
        break;
      case 'bl':
        bl = raw.bl;
        break;
      case 'ck':
        ck = raw.ck;
        break;
      case 'ap':
        ap = raw.ap;
        break;
      default:
        return {
          ok: false,
          code: 'SCHEMA_UNRECOGNIZED_KEYS',
          message: `Unrecognized key '${key}' in packed row delta`,
          path: [key],
        };
    }
  }

  const plan = ctx.densePlan;
  const invCount = plan.invParamNames.length;
  if (
    !Array.isArray(iv) ||
    !Array.isArray(ik) ||
    iv.length !== invCount ||
    ik.length !== invCount
  ) {
    return {
      ok: false,
      code: 'INVALID_PACKED_DELTA',
      message: 'Packed invocation input arrays must match base execution invocations',
      path: ['iv'],
    };
  }
  const paramValuesScratch = plan.paramValuesScratch;
  const paramKindsScratch = plan.paramKindsScratch;
  const offsets = plan.invParamSlotOffsets;
  for (let k = 0; k < invCount; k += 1) {
    const invVals: unknown = iv[k];
    const invKinds: unknown = ik[k];
    if (
      !snapshotPackedVector(
        invVals,
        invKinds,
        plan.invParamNames[k].length,
        paramValuesScratch,
        offsets[k],
        paramKindsScratch,
      )
    ) {
      return {
        ok: false,
        code: 'INVALID_PACKED_DELTA',
        message: `Packed invocation inputs at index ${k} are invalid`,
        path: ['iv', k],
      };
    }
  }

  if (
    !snapshotPackedVector(
      ov,
      ok,
      plan.obsSymbolIds.length,
      plan.obsValuesScratch,
      0,
      plan.obsKindsScratch,
    )
  ) {
    return {
      ok: false,
      code: 'INVALID_PACKED_DELTA',
      message: 'Packed observation values or kinds are invalid',
      path: ['ov'],
    };
  }

  if (plan.hasAuthoring) {
    if (
      !snapshotPackedVector(
        uv,
        uk,
        plan.outputCount,
        plan.outValuesScratch,
        0,
        plan.outKindsScratch,
      )
    ) {
      return {
        ok: false,
        code: 'OUTPUT_OBSERVATION_COVERAGE',
        message:
          'Every declared output requires exactly one matching packed runtime observation',
        path: ['uv'],
      };
    }
  } else if (uv !== undefined || uk !== undefined) {
    return {
      ok: false,
      code: 'INCOMPATIBLE_CONTRACT',
      message: 'Outputs require authoring evidence in the base execution',
      path: ['uv'],
    };
  }

  let snappedEx: SnapshottedExternalCallTuple[] | undefined;
  let snappedRid: string | undefined;
  if (ctx.hasExternal) {
    if (typeof rid !== 'string' || !PACKED_UUID_REGEX.test(rid)) {
      return {
        ok: false,
        code: 'INVALID_PACKED_DELTA',
        message: 'External packed row delta requires a valid UUID runId',
        path: ['rid'],
      };
    }
    snappedRid = rid;
    const extCount = ctx.externalCallsList.length;
    if (!Array.isArray(ex) || ex.length !== extCount) {
      return {
        ok: false,
        code: 'EXTERNAL_BOUNDARY_MISMATCH',
        message: 'Packed external calls must match base external calls',
        path: ['ex'],
      };
    }
    snappedEx = new Array(extCount);
    for (let e = 0; e < extCount; e += 1) {
      const entry: unknown = ex[e];
      if (!Array.isArray(entry) || entry.length !== 5) {
        return {
          ok: false,
          code: 'INVALID_PACKED_DELTA',
          message: `Packed external call entry ${e} must be a 5-element tuple`,
          path: ['ex', e],
        };
      }
      const rawInVals: unknown = entry[0];
      const rawInKinds: unknown = entry[1];
      const rawOutVals: unknown = entry[2];
      const rawOutKinds: unknown = entry[3];
      const rawWarnings: unknown = entry[4];
      const snappedInVals = snapshotPackedVectorToArray(
        rawInVals,
        rawInKinds,
        plan.extInputCounts[e],
      );
      const snappedOutVals =
        plan.extOutputCounts[e] >= 1
          ? snapshotPackedVectorToArray(
              rawOutVals,
              rawOutKinds,
              plan.extOutputCounts[e],
            )
          : undefined;
      if (
        snappedInVals === undefined ||
        snappedOutVals === undefined ||
        !Array.isArray(rawWarnings)
      ) {
        return {
          ok: false,
          code: 'EXTERNAL_BOUNDARY_MISMATCH',
          message: `Packed external call entry ${e} quantities are invalid`,
          path: ['ex', e],
        };
      }
      const snappedWarnings = new Array<string>(rawWarnings.length);
      for (let w = 0; w < rawWarnings.length; w += 1) {
        const warning: unknown = rawWarnings[w];
        if (typeof warning !== 'string') {
          return {
            ok: false,
            code: 'INVALID_PACKED_DELTA',
            message: `Packed external call entry ${e} warnings must be strings`,
            path: ['ex', e, 4, w],
          };
        }
        snappedWarnings[w] = warning;
      }
      snappedEx[e] = [
        snappedInVals,
        rawInKinds as string,
        snappedOutVals,
        rawOutKinds as string,
        snappedWarnings,
      ];
    }
  } else if (ex !== undefined || rid !== undefined) {
    return {
      ok: false,
      code: 'INCOMPATIBLE_CONTRACT',
      message:
        'External evidence requires calculation schema 1.2.0, run identity and environment',
      path: ['ex'],
    };
  }

  if (!ctx.hasStructuredOutcomes) {
    if (
      br !== undefined ||
      bl !== undefined ||
      ck !== undefined ||
      ap !== undefined
    ) {
      return {
        ok: false,
        code: 'INVALID_PACKED_DELTA',
        message:
          'Structured outcomes require methods, tables, checks, or applicability in base execution',
        path: ['br'],
      };
    }
  } else {
    if (br !== undefined && (!Array.isArray(br) || br.length === 0)) {
      return {
        ok: false,
        code: 'INVALID_PACKED_DELTA',
        message: "Packed outcome field 'br' must be a non-empty array when present",
        path: ['br'],
      };
    }
    if (bl !== undefined && (!Array.isArray(bl) || bl.length === 0)) {
      return {
        ok: false,
        code: 'INVALID_PACKED_DELTA',
        message: "Packed outcome field 'bl' must be a non-empty array when present",
        path: ['bl'],
      };
    }
    if (ck !== undefined && (!Array.isArray(ck) || ck.length === 0)) {
      return {
        ok: false,
        code: 'INVALID_PACKED_DELTA',
        message: "Packed outcome field 'ck' must be a non-empty array when present",
        path: ['ck'],
      };
    }
    if (ap !== undefined && (!Array.isArray(ap) || ap.length === 0)) {
      return {
        ok: false,
        code: 'INVALID_PACKED_DELTA',
        message: "Packed outcome field 'ap' must be a non-empty array when present",
        path: ['ap'],
      };
    }
  }

  let snappedRb: readonly InputBinding[] | undefined;
  let hasSnapshottedRootBindings = false;
  if (rb !== undefined && plan.rootInvIndex >= 0) {
    const rbResult = snapshotRootBindingsFast(ctx, rb);
    if (!rbResult.ok) return rbResult;
    snappedRb = rbResult.bindings;
    hasSnapshottedRootBindings = true;
  } else if (rb !== undefined) {
    if (!Array.isArray(rb)) {
      return {
        ok: false,
        code: 'INVALID_PACKED_DELTA',
        message: 'Packed root inputBindings must be an array',
        path: ['rb'],
      };
    }
    snappedRb = rb as readonly InputBinding[];
  }

  // Authoring int-parameter enforcement against snapshotted buffers only.
  const obsKindsScratch = plan.obsKindsScratch;
  const intChecks = plan.intParamChecks;
  for (let i = 0; i < intChecks.length; i += 1) {
    const check = intChecks[i];
    if (
      !Number.isInteger(paramValuesScratch[check.paramSlot]) ||
      paramKindsScratch[check.paramSlot] === NUMERIC_KIND_FLOAT ||
      obsKindsScratch[check.obsIdx] === NUMERIC_KIND_FLOAT
    ) {
      return {
        ok: false,
        code: 'INPUT_TYPE_MISMATCH',
        message: 'Integer parameter received a non-integer value',
        path: ['authoring', 'parameters', check.paramIndex],
      };
    }
  }

  if (
    snappedRb === undefined &&
    snappedEx === undefined &&
    snappedRid === undefined &&
    br === undefined &&
    bl === undefined &&
    ck === undefined &&
    ap === undefined
  ) {
    return {
      ok: true,
      snapshot: plan.hasAuthoring
        ? EMPTY_AUTHORING_SNAPSHOT
        : EMPTY_PLAIN_SNAPSHOT,
    };
  }

  return {
    ok: true,
    snapshot: {
      hasAuthoringOutputs: plan.hasAuthoring,
      hasSnapshottedRootBindings,
      ...(snappedRb === undefined ? {} : { rb: snappedRb }),
      ...(snappedEx === undefined ? {} : { ex: snappedEx }),
      ...(snappedRid === undefined ? {} : { rid: snappedRid }),
      ...(br === undefined ? {} : { br: br as PackedBatchRowDelta['br'] }),
      ...(bl === undefined ? {} : { bl: bl as PackedBatchRowDelta['bl'] }),
      ...(ck === undefined ? {} : { ck: ck as PackedBatchRowDelta['ck'] }),
      ...(ap === undefined ? {} : { ap: ap as PackedBatchRowDelta['ap'] }),
    },
  };
};

const unpackKindChar = (kinds: string, index: number): NumericKind =>
  kinds.charCodeAt(index) === 0x69 ? 'int' : 'float';

const unpackKindCode = (kind: number): NumericKind =>
  kind === NUMERIC_KIND_INT ? 'int' : 'float';

/**
 * Expands a single-read validated snapshot into an equivalent `BatchRowDelta`
 * for Protocol 3/4/5 verification or full diagnostic reporting on failure,
 * reading exclusively from the snapshotted buffers and never re-reading raw
 * caller-owned objects or arrays.
 */
export const unpackPackedRowDelta = (
  ctx: PreparedExecutionContext,
  snapshot: SnapshottedPackedRowDelta,
): BatchRowDelta => {
  const plan = ctx.densePlan;
  const paramValues = plan.paramValuesScratch;
  const paramKinds = plan.paramKindsScratch;
  const offsets = plan.invParamSlotOffsets;
  const invocations: BatchRowDelta['invocations'] = new Array(
    ctx.invocationsList.length,
  );
  let rootResolvedInputs: Record<string, number> = {};
  let rootResolvedInputKinds: Record<string, NumericKind> = {};

  for (let k = 0; k < ctx.invocationsList.length; k += 1) {
    const inv = ctx.invocationsList[k].invocation;
    const names = plan.invParamNames[k];
    const offset = offsets[k];
    const resolvedInputs: Record<string, number> = {};
    const resolvedInputKinds: Record<string, NumericKind> = {};
    for (let p = 0; p < names.length; p += 1) {
      const name = names[p];
      resolvedInputs[name] = paramValues[offset + p];
      resolvedInputKinds[name] = unpackKindCode(paramKinds[offset + p]);
    }
    if (k === plan.rootInvIndex) {
      rootResolvedInputs = resolvedInputs;
      rootResolvedInputKinds = resolvedInputKinds;
    }
    invocations[k] =
      k === plan.rootInvIndex && snapshot.rb !== undefined
        ? {
            id: inv.id,
            resolvedInputs,
            resolvedInputKinds,
            inputBindings: snapshot.rb as InputBinding[],
          }
        : {
            id: inv.id,
            resolvedInputs,
            resolvedInputKinds,
          };
  }

  const obsCount = plan.obsSymbolIds.length;
  const obsValues = plan.obsValuesScratch;
  const obsKinds = plan.obsKindsScratch;
  const observations: BatchRowDelta['observations'] = new Array(obsCount);
  for (let o = 0; o < obsCount; o += 1) {
    observations[o] = {
      symbolId: plan.obsSymbolIds[o],
      value: obsValues[o],
      numericKind: unpackKindCode(obsKinds[o]),
    };
  }

  let outputs: BatchRowDelta['outputs'];
  if (snapshot.hasAuthoringOutputs) {
    const baseOutputs = ctx.execution.authoring?.outputs ?? [];
    const outValues = plan.outValuesScratch;
    const outKinds = plan.outKindsScratch;
    outputs = new Array(baseOutputs.length);
    for (let u = 0; u < baseOutputs.length; u += 1) {
      const baseOut = baseOutputs[u];
      outputs[u] = {
        invocationId: baseOut.invocationId,
        name: baseOut.name,
        value: outValues[u],
        numericKind: unpackKindCode(outKinds[u]),
      };
    }
  }

  let externalCalls: BatchRowDelta['externalCalls'];
  if (ctx.hasExternal && snapshot.ex !== undefined) {
    externalCalls = new Array(ctx.externalCallsList.length);
    for (let e = 0; e < ctx.externalCallsList.length; e += 1) {
      const staticInfo = ctx.externalCallsList[e];
      const [inVals, inKinds, outVals, outKinds, warnings] = snapshot.ex[e];
      const inputs = staticInfo.declaredInputSymbols.map((sym, idx) => ({
        name: sym.name,
        symbolId: sym.symbolId,
        numericType: sym.numericType,
        value: inVals[idx],
        numericKind: unpackKindChar(inKinds, idx),
      }));
      const extOutputs = staticInfo.declaredOutputSymbols.map((sym, idx) => ({
        name: sym.name,
        symbolId: sym.symbolId,
        numericType: sym.numericType,
        value: outVals[idx],
        numericKind: unpackKindChar(outKinds, idx),
      }));
      externalCalls[e] = {
        id: staticInfo.call.id,
        inputs,
        outputs: extOutputs,
        warnings: [...warnings],
      };
    }
  }

  return {
    entry: {
      resolvedInputs: rootResolvedInputs,
      resolvedInputKinds: rootResolvedInputKinds,
    },
    invocations,
    observations,
    ...(outputs === undefined ? {} : { outputs }),
    ...(externalCalls === undefined ? {} : { externalCalls }),
    ...(snapshot.rid === undefined ? {} : { runId: snapshot.rid }),
    ...(snapshot.br === undefined ? {} : { branchOutcomes: snapshot.br }),
    ...(snapshot.bl === undefined ? {} : { booleanOutcomes: snapshot.bl }),
    ...(snapshot.ck === undefined ? {} : { checkOutcomes: snapshot.ck }),
    ...(snapshot.ap === undefined ? {} : { applicabilityOutcomes: snapshot.ap }),
  };
};

export const rowExecutionBinding = (
  ctx: PreparedExecutionContext,
  rowState: PreparedRowState,
) => ({
  entryModuleId: rowState.entry.moduleId,
  entrySourceHash: rowState.entry.sourceHash,
  sourceClosureHash: ctx.execution.sourceClosureHash,
  function: rowState.entry.function,
  resolvedInputs: rowState.entry.resolvedInputs,
  ...(ctx.hasExternal
    ? {
        captureHash: exactCaptureHash(
          rowState.isBase
            ? ctx.execution
            : materializeRowExecution(ctx, rowState),
        ),
        runId: rowState.runId,
      }
    : {}),
  ...(rowState.entry.resolvedInputKinds === undefined
    ? {}
    : { resolvedInputKinds: rowState.entry.resolvedInputKinds }),
});
