import type { z } from 'zod';
import {
  type CalculationSourceLiteral,
  type CalculationSourceSymbol,
  type CalculationSourceValueNode,
  collectCsoSymbols,
} from '../calculation-source/object-schema.ts';
import type { AuthoringEvidence } from '../contracts/authoring.ts';
import type { BatchRowDelta } from '../contracts/batch.ts';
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
    hasStructuredOutcomes:
      (execution.methods?.length ?? 0) > 0 ||
      (execution.tables?.length ?? 0) > 0 ||
      planOutcomeSpecs.length > 0,
    tableBranchSpecs,
    planOutcomeSpecs,
    childInvocationsByParent,
    calculatedSymbolIds,
    symbolUnitsById,
    sortedEntryParameterNames,
    referenceIndex,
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
            if (!(earlierParentSymbol || earlierChild || inheritedParameter)) {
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
