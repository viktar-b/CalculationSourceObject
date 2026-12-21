import { z } from 'zod';
import {
  type CalculationSourceLiteral,
  CalculationSourceObjectSchema,
  type CalculationSourceValueNode,
  collectCsoSymbols,
} from '../calculation-source/object-schema.ts';
import {
  type BatchRowDelta,
  BatchRowDeltaSchema,
  type PackedBatchRowDelta,
  PackedBatchRowDeltaSchema,
} from '../contracts/batch.ts';
import {
  type CheckName,
  type Comparison,
  type ComparisonPurpose,
  type Diagnostic,
  NodeAddressSchema,
  type ScaleAwareComparison,
  SourceSpanSchema,
  resolvedInputKind,
} from '../contracts/common.ts';
import {
  type ExecutionPayload,
  ExecutionPayloadSchema,
  ExecutionResponseSchema,
  type InputBinding,
  type Invocation,
  type OperationObservation,
  type SymbolDefinition,
  type SymbolObservation,
} from '../contracts/execution.ts';
import {
  formatInputBounds,
  matchesInputBounds,
} from '../contracts/input-parameter.ts';
import type { NumericKind } from '../contracts/numbers.ts';
import {
  type ExternalOutputReferenceCase,
  ExternalReferenceBindingSchema,
  type LegacyReferenceCase,
  ReferenceBindingSchema,
  type ReferenceCase,
  type VerifyExecution,
  referenceBindingKey,
  referenceSourceBindingFrom,
  safeExternalReferenceBindingFrom,
} from '../contracts/reference.ts';
import {
  type Check,
  type VerificationReport,
  VerificationReportSchema,
} from '../contracts/reports.ts';
import {
  DENSE_FLAG_EXACT,
  type EvaluationResult,
  type FormulaEvaluator,
  type FormulaGraph,
} from './evaluate.ts';
import {
  COMPARISON_PURPOSE_EXACT_COPY,
  COMPARISON_PURPOSE_FORMULA,
  COMPARISON_PURPOSE_REFERENCE,
  NUMERIC_KIND_INT,
  NUMERIC_KIND_NONE,
  compareNumbers,
  numericKindToCode,
  numericPolicy,
  numbersMatchFast,
  validateNumber,
} from '../semantics/numeric.ts';
import {
  type ParameterBound,
  type PreparedExecutionContext,
  type PreparedRowState,
  type RowInvocationState,
  type SnapshottedPackedRowDelta,
  bindAndValidateRowDelta,
  buildBaseRowState,
  buildPreparedExecutionContext,
  buildRowExternalReferenceBinding,
  legacyReferenceKeyForPackedRow,
  legacyReferenceKeyForRow,
  materializeRowExecution,
  rowExecutionBinding,
  unpackPackedRowDelta,
  validatePackedRowDeltaFast,
} from './row-delta.ts';

const VerificationBoundarySchema = z.strictObject({
  execution: z.unknown(),
  referenceCases: z.unknown().optional(),
});

export interface PrepareExecutionVerifierOptions {
  readonly referenceCases?: readonly ReferenceCase[];
}

export interface PreparedExecutionVerifier {
  readonly ok: boolean;
  readonly invalidReport?: VerificationReport;
  verifyBase(): VerificationReport;
  verifyRow(rowDelta: BatchRowDelta): VerificationReport;
  verifyPackedRow(packedDelta: PackedBatchRowDelta): VerificationReport;
}

type ConsistencyCheckName =
  | 'inputConsistency'
  | 'constantConsistency'
  | 'formulaConsistency'
  | 'externalResultConsistency';

interface Counts {
  checked: number;
  passed: number;
  failed: number;
}

interface CategoryState {
  readonly counts: Counts;
  readonly cacheCounts: Counts;
  readonly diagnostics: Diagnostic[];
}

interface BindingCheck {
  readonly expected: EvaluationResult;
  readonly passed: boolean;
  readonly diagnostics: readonly Diagnostic[];
}

const validatedEvaluation = (
  value: number,
  numericKind?: NumericKind,
): EvaluationResult => {
  const validated = validateNumber(value, numericKind);
  if (validated.ok) {
    return validated.numericKind === undefined
      ? { ok: true, value: validated.value, exact: true }
      : {
          ok: true,
          value: validated.value,
          numericKind: validated.numericKind,
          exact: true,
        };
  }
  const diag: Diagnostic = {
    code: validated.code,
    message: validated.message,
    stage: 'verification',
  };
  if (validated.valueDisplay !== undefined) {
    diag.valueDisplay = validated.valueDisplay;
  }
  return { ok: false, diagnostics: [diag] };
};

const emptyCounts = (): Counts => ({ checked: 0, passed: 0, failed: 0 });

const createCategoryState = (): CategoryState => ({
  counts: emptyCounts(),
  cacheCounts: emptyCounts(),
  diagnostics: [],
});

const record = (counts: Counts, passed: boolean): void => {
  counts.checked += 1;
  if (passed) {
    counts.passed += 1;
  } else {
    counts.failed += 1;
  }
};

const categoryCheck = (state: CategoryState): Check => {
  const failed = state.counts.failed > 0 || state.cacheCounts.failed > 0;
  if (state.counts.checked === 0 && !failed) {
    return {
      status: 'not_applicable',
      counts: emptyCounts(),
      ...(state.cacheCounts.checked > 0
        ? { cacheCounts: state.cacheCounts }
        : {}),
    };
  }

  return {
    status: failed ? 'failed' : 'passed',
    counts: state.counts,
    ...(state.cacheCounts.checked > 0
      ? { cacheCounts: state.cacheCounts }
      : {}),
  };
};

const reportForInvalidExecution = (
  diagnostics: readonly Diagnostic[],
): VerificationReport =>
  VerificationReportSchema.parse({
    ok: false,
    numericPolicy,
    checks: {
      executionValidity: { status: 'failed' },
      inputConsistency: {
        status: 'not_applicable',
        counts: emptyCounts(),
      },
      constantConsistency: {
        status: 'not_applicable',
        counts: emptyCounts(),
      },
      formulaConsistency: {
        status: 'not_applicable',
        counts: emptyCounts(),
      },
      outputConsistency: { status: 'not_applicable', counts: emptyCounts() },
      sourceToDocumentConsistency: { status: 'failed' },
      independentReferenceAgreement: {
        status: 'not_applicable',
        counts: emptyCounts(),
      },
    },
    diagnostics,
  });

const valueAtPath = (input: unknown, path: readonly PropertyKey[]): unknown => {
  let value = input;
  for (const key of path) {
    if (value === null || typeof value !== 'object') {
      return undefined;
    }
    value = Reflect.get(value, key);
  }
  return value;
};

const stringProperty = (
  value: unknown,
  key: PropertyKey,
): string | undefined => {
  if (value === null || typeof value !== 'object') {
    return undefined;
  }
  const property = Reflect.get(value, key);
  return typeof property === 'string' ? property : undefined;
};

const diagnosticSymbolId = (value: unknown): string | undefined => {
  const parsed = NodeAddressSchema.shape.symbolId.safeParse(value);
  return parsed.success ? parsed.data : undefined;
};

const diagnosticNodeKey = (value: unknown): string | undefined => {
  const parsed = NodeAddressSchema.shape.nodeKey.safeParse(value);
  return parsed.success ? parsed.data : undefined;
};

const displayForBoundaryValue = (
  value: unknown,
): Diagnostic['valueDisplay'] => {
  if (typeof value === 'number') {
    return {
      kind:
        Number.isFinite(value) && Number.isInteger(value)
          ? 'python-int'
          : 'python-float',
      text: Object.is(value, -0) ? '-0' : String(value),
    };
  }
  if (typeof value === 'string') {
    return { kind: 'unsupported', text: value || '<empty string>' };
  }
  if (value === undefined) {
    return { kind: 'unsupported', text: 'undefined' };
  }
  try {
    const text = String(value);
    if (text.length > 0) return { kind: 'unsupported', text };
  } catch {
    // Fall back for objects without primitive conversion or throwing toString.
  }
  try {
    return {
      kind: 'unsupported',
      text: Object.prototype.toString.call(value) || '<unrepresentable>',
    };
  } catch {
    return { kind: 'unsupported', text: '<unrepresentable>' };
  }
};

const definitionContext = (
  execution: unknown,
  symbolId: string,
): Partial<
  Pick<Diagnostic, 'symbolId' | 'nodeKey' | 'invocationId' | 'location'>
> => {
  const invocations = valueAtPath(execution, ['invocations']);
  if (Array.isArray(invocations)) {
    for (const invocation of invocations) {
      const symbols = valueAtPath(invocation, ['symbols']);
      const definition = Array.isArray(symbols)
        ? symbols.find(
            (symbol: unknown) =>
              stringProperty(symbol, 'symbolId') === symbolId,
          )
        : undefined;
      if (definition !== undefined) {
        const location = SourceSpanSchema.safeParse(
          valueAtPath(definition, ['definitionLocation']),
        );
        return {
          symbolId,
          invocationId: diagnosticSymbolId(stringProperty(invocation, 'id')),
          nodeKey: diagnosticNodeKey(
            stringProperty(valueAtPath(definition, ['address']), 'nodeKey'),
          ),
          ...(location.success ? { location: location.data } : {}),
        };
      }
    }
  }
  const cso = CalculationSourceObjectSchema.safeParse(
    valueAtPath(execution, ['cso']),
  );
  const symbol = cso.success
    ? collectCsoSymbols(cso.data).find((item) => item.id === symbolId)
    : undefined;
  if (symbol !== undefined) {
    const location = SourceSpanSchema.safeParse(
      valueAtPath(symbol.metadata, ['location']),
    );
    return {
      symbolId,
      invocationId: diagnosticSymbolId(
        stringProperty(symbol.metadata, 'invocationId'),
      ),
      nodeKey: diagnosticNodeKey(symbol.valueTree.rootKey),
      ...(location.success ? { location: location.data } : {}),
    };
  }
  return { symbolId };
};

type IssueDiagnosticContext = Partial<
  Pick<
    Diagnostic,
    'symbolId' | 'nodeKey' | 'invocationId' | 'location' | 'valueDisplay'
  >
>;

const applyReferenceIssueContext = (
  context: IssueDiagnosticContext,
  issue: z.core.$ZodIssue,
  input: unknown,
  referenceExecution?: ExecutionPayload,
): void => {
  const collection = issue.path[0];
  const index = issue.path[1];
  if (
    (collection === 'referenceCase' || typeof collection === 'number') &&
    index === 'expected'
  ) {
    const row =
      typeof issue.path[2] === 'number'
        ? valueAtPath(input, issue.path.slice(0, 3))
        : undefined;
    context.symbolId =
      diagnosticSymbolId(
        issue.code === 'custom' ? issue.params?.symbolId : undefined,
      ) ?? diagnosticSymbolId(stringProperty(row, 'symbolId'));
    let execution = valueAtPath(input, ['execution']);
    if (typeof collection === 'number' && referenceExecution !== undefined) {
      const rawBinding = valueAtPath(input, [collection, 'binding']);
      const binding = ReferenceBindingSchema.safeParse(rawBinding);
      const externalBinding =
        ExternalReferenceBindingSchema.safeParse(rawBinding);
      const executionExternalBinding = externalBinding.success
        ? safeExternalReferenceBindingFrom(referenceExecution)
        : undefined;
      if (
        (binding.success &&
          referenceBindingKey(binding.data) ===
            referenceBindingKey(
              referenceSourceBindingFrom(referenceExecution),
            )) ||
        (externalBinding.success &&
          executionExternalBinding !== undefined &&
          referenceBindingKey(externalBinding.data) ===
            referenceBindingKey(executionExternalBinding))
      ) {
        execution = referenceExecution;
      }
    }
    if (context.symbolId === undefined && row !== undefined) {
      const parsed = ExecutionPayloadSchema.safeParse(execution);
      if (parsed.success)
        context.symbolId = parsed.data.externalCalls
          ?.find((call) => call.id === stringProperty(row, 'externalCallId'))
          ?.outputs.find(
            (output) => output.name === stringProperty(row, 'outputName'),
          )?.symbolId;
    }
    if (context.symbolId !== undefined) {
      Object.assign(context, definitionContext(execution, context.symbolId));
    }
  }
};

const applyInvocationIssueContext = (
  context: IssueDiagnosticContext,
  issue: z.core.$ZodIssue,
  input: unknown,
): void => {
  const collection = issue.path[0];
  const index = issue.path[1];
  if (collection === 'invocations' && typeof index === 'number') {
    const invocation = valueAtPath(input, [collection, index]);
    context.invocationId = diagnosticSymbolId(stringProperty(invocation, 'id'));
    const memberCollection = issue.path[2];
    const memberIndex = issue.path[3];
    const member =
      (memberCollection === 'symbols' ||
        memberCollection === 'inputBindings') &&
      typeof memberIndex === 'number'
        ? valueAtPath(invocation, [memberCollection, memberIndex])
        : undefined;
    if (memberCollection === 'symbols') {
      context.symbolId = diagnosticSymbolId(stringProperty(member, 'symbolId'));
      context.nodeKey = diagnosticNodeKey(
        stringProperty(valueAtPath(member, ['address']), 'nodeKey'),
      );
    }
    const memberLocation = SourceSpanSchema.safeParse(
      valueAtPath(member, [
        memberCollection === 'symbols'
          ? 'definitionLocation'
          : 'parameterLocation',
      ]),
    );
    const callSite = SourceSpanSchema.safeParse(
      valueAtPath(invocation, ['callSite']),
    );
    if (memberLocation.success) {
      context.location = memberLocation.data;
    } else if (callSite.success) {
      context.location = callSite.data;
    }
  }
};

const applyObservationIssueContext = (
  context: IssueDiagnosticContext,
  issue: z.core.$ZodIssue,
  input: unknown,
): void => {
  const collection = issue.path[0];
  const index = issue.path[1];
  if (
    (collection === 'observations' || collection === 'operationObservations') &&
    typeof index === 'number'
  ) {
    const observation = valueAtPath(input, [collection, index]);
    const address = valueAtPath(observation, ['address']);
    context.symbolId =
      diagnosticSymbolId(stringProperty(observation, 'symbolId')) ??
      diagnosticSymbolId(stringProperty(address, 'symbolId'));
    context.nodeKey = diagnosticNodeKey(stringProperty(address, 'nodeKey'));
    context.invocationId = diagnosticSymbolId(
      stringProperty(observation, 'invocationId'),
    );
    const location = SourceSpanSchema.safeParse(
      valueAtPath(observation, [
        collection === 'observations' ? 'definitionLocation' : 'location',
      ]),
    );
    if (location.success) {
      context.location = location.data;
    }
  }
};

const applyValueTreeIssueContext = (
  context: IssueDiagnosticContext,
  issue: z.core.$ZodIssue,
  input: unknown,
): void => {
  const valueTreeIndex = issue.path.indexOf('valueTree');
  if (valueTreeIndex >= 0) {
    const symbol = valueAtPath(input, issue.path.slice(0, valueTreeIndex));
    context.symbolId =
      diagnosticSymbolId(stringProperty(symbol, 'id')) ?? context.symbolId;
    context.invocationId =
      diagnosticSymbolId(
        stringProperty(valueAtPath(symbol, ['metadata']), 'invocationId'),
      ) ?? context.invocationId;
    const nodeMarker = issue.path.indexOf('nodes', valueTreeIndex);
    const nodeIndex = nodeMarker < 0 ? undefined : issue.path[nodeMarker + 1];
    const node =
      typeof nodeIndex === 'number'
        ? valueAtPath(symbol, ['valueTree', 'nodes', nodeIndex])
        : undefined;
    context.nodeKey =
      diagnosticNodeKey(stringProperty(node, 'key')) ?? context.nodeKey;
    const nodeLocation = SourceSpanSchema.safeParse(
      valueAtPath(node, ['metadata', 'location']),
    );
    const symbolLocation = SourceSpanSchema.safeParse(
      valueAtPath(symbol, ['metadata', 'location']),
    );
    if (nodeLocation.success) {
      context.location = nodeLocation.data;
    } else if (symbolLocation.success) {
      context.location = symbolLocation.data;
    }
  }
};

const issueContext = (
  issue: z.core.$ZodIssue,
  input: unknown,
  referenceExecution?: ExecutionPayload,
  definitionSource?: ExecutionPayload,
): IssueDiagnosticContext => {
  const context: IssueDiagnosticContext = {};
  const issueSymbolId = diagnosticSymbolId(
    issue.code === 'custom' ? issue.params?.symbolId : undefined,
  );
  if (issueSymbolId !== undefined) {
    Object.assign(
      context,
      definitionContext(definitionSource ?? input, issueSymbolId),
    );
  }
  applyReferenceIssueContext(context, issue, input, referenceExecution);
  applyInvocationIssueContext(context, issue, input);
  applyObservationIssueContext(context, issue, input);
  applyValueTreeIssueContext(context, issue, input);

  if (issue.path.at(-1) === 'value') {
    context.valueDisplay = displayForBoundaryValue(
      valueAtPath(input, issue.path),
    );
  }
  if (context.symbolId === undefined) {
    context.nodeKey = undefined;
  }
  return context;
};

const issueCode = (issue: z.core.$ZodIssue, input: unknown): string => {
  if (
    issue.code === 'custom' &&
    typeof issue.params?.diagnosticCode === 'string'
  ) {
    return issue.params.diagnosticCode;
  }
  const last = issue.path.at(-1);
  const observationValue =
    last === 'value' &&
    (issue.path[0] === 'observations' ||
      issue.path[0] === 'operationObservations');
  if (observationValue) {
    const received = valueAtPath(input, issue.path);
    return typeof received === 'number' && !Number.isFinite(received)
      ? 'NON_FINITE_NUMBER'
      : 'NONNUMERIC_RESULT';
  }
  const literalValue = last === 'value' && issue.path.includes('literal');
  if (literalValue) {
    const received = valueAtPath(input, issue.path);
    return typeof received === 'number' && !Number.isFinite(received)
      ? 'NON_FINITE_NUMBER'
      : 'NONNUMERIC_LITERAL';
  }
  const cachedValue = last === 'value' && issue.path.includes('result');
  if (cachedValue) {
    const received = valueAtPath(input, issue.path);
    return typeof received === 'number' && !Number.isFinite(received)
      ? 'NON_FINITE_NUMBER'
      : 'NONNUMERIC_RESULT';
  }
  return `SCHEMA_${issue.code.toUpperCase()}`;
};

const expandMissingBindingContexts = (
  issue: z.core.$ZodIssue,
  input: unknown,
  referenceExecution?: ExecutionPayload,
  definitionSource?: ExecutionPayload,
): readonly ReturnType<typeof issueContext>[] => {
  const context = issueContext(
    issue,
    input,
    referenceExecution,
    definitionSource,
  );
  if (
    issue.code !== 'custom' ||
    issue.params?.diagnosticCode !== 'MISSING_INPUT_BINDING' ||
    typeof issue.params.parameterName !== 'string' ||
    issue.path[0] !== 'invocations' ||
    typeof issue.path[1] !== 'number'
  ) {
    return [context];
  }
  const lookupRoot = definitionSource ?? input;
  const invocationId =
    stringProperty(valueAtPath(input, ['invocations', issue.path[1]]), 'id') ??
    undefined;
  const lookupInvocations = valueAtPath(lookupRoot, ['invocations']);
  const matchedInvocation =
    invocationId !== undefined && Array.isArray(lookupInvocations)
      ? lookupInvocations.find(
          (inv: unknown) => stringProperty(inv, 'id') === invocationId,
        )
      : valueAtPath(lookupRoot, ['invocations', issue.path[1]]);
  const symbols = valueAtPath(matchedInvocation, ['symbols']);
  const consumers = Array.isArray(symbols)
    ? symbols.flatMap((definition: unknown) => {
        const source = valueAtPath(definition, ['givenSource']);
        const symbolId = diagnosticSymbolId(
          stringProperty(definition, 'symbolId'),
        );
        return symbolId !== undefined &&
          stringProperty(definition, 'kind') === 'input' &&
          stringProperty(source, 'kind') === 'parameter' &&
          stringProperty(source, 'parameterName') ===
            issue.params?.parameterName
          ? [symbolId]
          : [];
      })
    : [];
  return consumers.length === 0
    ? [context]
    : consumers.map((symbolId) => ({
        ...context,
        ...definitionContext(lookupRoot, symbolId),
      }));
};

const issuesToDiagnostics = ({
  check,
  definitionSource,
  input,
  issues,
  referenceExecution,
  stage,
}: {
  readonly check: CheckName;
  readonly definitionSource?: ExecutionPayload;
  readonly input: unknown;
  readonly issues: readonly z.core.$ZodIssue[];
  readonly referenceExecution?: ExecutionPayload;
  readonly stage: Diagnostic['stage'];
}): Diagnostic[] =>
  issues.flatMap((issue) =>
    expandMissingBindingContexts(
      issue,
      input,
      referenceExecution,
      definitionSource,
    ).map((context) => ({
      code: issueCode(issue, input),
      message: `${issue.path.map(String).join('.') || '$'}: ${issue.message}`,
      stage,
      check,
      ...context,
    })),
  );

const callChainFields = (
  evaluator: FormulaEvaluator,
  invocationId: string,
): Pick<Diagnostic, 'callChain'> => {
  const callChain = evaluator.callChain(invocationId);
  return callChain.length > 0 ? { callChain: [...callChain] } : {};
};

const definitionDiagnostic = ({
  check,
  code,
  comparison,
  definition,
  evaluator,
  invocation,
  message,
  relatedLocations,
  valueDisplay,
}: {
  readonly check: ConsistencyCheckName | 'independentReferenceAgreement';
  readonly code: string;
  readonly comparison?: Comparison;
  readonly definition: SymbolDefinition;
  readonly evaluator: FormulaEvaluator;
  readonly invocation: Invocation;
  readonly message: string;
  readonly relatedLocations?: readonly NonNullable<Diagnostic['location']>[];
  readonly valueDisplay?: Diagnostic['valueDisplay'];
}): Diagnostic => ({
  code,
  message,
  stage:
    check === 'independentReferenceAgreement' ? 'reference' : 'verification',
  check,
  symbolId: definition.symbolId,
  invocationId: invocation.id,
  location: definition.definitionLocation,
  ...callChainFields(evaluator, invocation.id),
  ...(comparison === undefined ? {} : { comparison }),
  ...(relatedLocations !== undefined && relatedLocations.length > 0
    ? { relatedLocations: [...relatedLocations] }
    : {}),
  ...(valueDisplay === undefined ? {} : { valueDisplay }),
});

const checkedDiagnostics = (
  diagnostics: readonly Diagnostic[],
  check: ConsistencyCheckName,
): Diagnostic[] => diagnostics.map((diagnostic) => ({ ...diagnostic, check }));

type ResolvedEvaluation = Extract<EvaluationResult, { readonly ok: true }>;

const captureComparisonPurpose = (
  expected: ResolvedEvaluation,
  actualKind?: NumericKind,
): ComparisonPurpose =>
  expected.exact ||
  (expected.numericKind === 'int' && actualKind === undefined) ||
  (actualKind === 'int' && expected.numericKind === undefined)
    ? 'exact-copy'
    : 'formula-evaluation';

const hasCapturedKindMismatch = (
  actualKind: NumericKind | undefined,
  expectedKind: NumericKind | undefined,
): boolean =>
  actualKind !== undefined &&
  expectedKind !== undefined &&
  actualKind !== expectedKind;

const compare = ({
  actual,
  actualKind,
  additiveScale,
  check,
  code,
  definition,
  evaluator,
  expected,
  expectedKind,
  invocation,
  message,
  purpose,
  relatedLocations,
}: {
  readonly actual: number;
  readonly actualKind?: NumericKind;
  readonly additiveScale?: number;
  readonly check: ConsistencyCheckName;
  readonly code: string;
  readonly definition: SymbolDefinition;
  readonly evaluator: FormulaEvaluator;
  readonly expected: number;
  readonly expectedKind?: NumericKind;
  readonly invocation: Invocation;
  readonly message: string;
  readonly purpose: ComparisonPurpose;
  readonly relatedLocations?: readonly NonNullable<Diagnostic['location']>[];
}): {
  readonly passed: boolean;
  readonly diagnostics: readonly Diagnostic[];
} => {
  if (hasCapturedKindMismatch(actualKind, expectedKind)) {
    return {
      passed: false,
      diagnostics: [
        definitionDiagnostic({
          check,
          code: 'NUMERIC_KIND_MISMATCH',
          message: `Captured numeric kind '${actualKind}' differs from authoritative '${expectedKind}'.`,
          definition,
          evaluator,
          invocation,
          relatedLocations,
        }),
      ],
    };
  }
  const result = compareNumbers(actual, expected, {
    purpose,
    actualKind,
    expectedKind,
    additiveScale,
  });
  return result.matches
    ? { passed: true, diagnostics: [] }
    : {
        passed: false,
        diagnostics: [
          definitionDiagnostic({
            check,
            code,
            message,
            definition,
            evaluator,
            invocation,
            comparison: result.comparison,
            relatedLocations,
          }),
        ],
      };
};

const bindingLocations = (
  binding: InputBinding,
): readonly NonNullable<Diagnostic['location']>[] => {
  if (binding.kind === 'parsedDefault') {
    return [binding.defaultLocation];
  }
  if (binding.kind === 'callerLiteral' || binding.kind === 'callerSymbol') {
    return [binding.callerLocation];
  }
  return [];
};

const checkBinding = ({
  binding,
  entry,
  evaluator,
  invocationState,
  parameterBound,
}: {
  readonly binding: InputBinding;
  readonly entry: ExecutionPayload['entry'];
  readonly evaluator: FormulaEvaluator;
  readonly invocationState: RowInvocationState;
  readonly parameterBound?: ParameterBound;
}): BindingCheck => {
  const invocationId = invocationState.id;
  const expected =
    binding.kind === 'callerSymbol'
      ? evaluator.evaluateSymbol(binding.source.symbolId)
      : validatedEvaluation(binding.value, binding.numericKind);
  if (!expected.ok) {
    const diagnostics = 'diagnostics' in expected ? expected.diagnostics : [];
    return {
      expected,
      passed: false,
      diagnostics: [
        ...checkedDiagnostics(diagnostics, 'inputConsistency'),
        {
          code: 'INPUT_SOURCE_EVALUATION_FAILED',
          message: `Could not evaluate the independent source for parameter '${binding.parameterName}'.`,
          stage: 'verification',
          check: 'inputConsistency',
          invocationId,
          location: binding.parameterLocation,
          ...callChainFields(evaluator, invocationId),
          ...(bindingLocations(binding).length > 0
            ? { relatedLocations: [...bindingLocations(binding)] }
            : {}),
        },
      ],
    };
  }

  const capturedKind = resolvedInputKind(
    invocationState,
    binding.parameterName,
  );
  const entryKind =
    invocationId === 'root'
      ? resolvedInputKind(entry, binding.parameterName)
      : undefined;
  if (
    expected.numericKind !== undefined &&
    [capturedKind, entryKind].some(
      (kind) => kind !== undefined && kind !== expected.numericKind,
    )
  ) {
    return {
      expected,
      passed: false,
      diagnostics: [
        {
          code: 'INPUT_NUMERIC_KIND_MISMATCH',
          message: `Resolved input '${binding.parameterName}' differs from its authoritative numeric kind.`,
          stage: 'verification',
          check: 'inputConsistency',
          invocationId,
          location: binding.parameterLocation,
          ...callChainFields(evaluator, invocationId),
          ...(bindingLocations(binding).length > 0
            ? { relatedLocations: [...bindingLocations(binding)] }
            : {}),
        },
      ],
    };
  }
  const resolved = invocationState.resolvedInputs[binding.parameterName];
  const actualKind = capturedKind ?? entryKind;
  const comparison = compareNumbers(resolved, expected.value, {
    purpose: captureComparisonPurpose(expected, actualKind),
    actualKind,
    expectedKind: expected.numericKind,
    additiveScale: expected.additiveScale,
  });
  const boundDiagnostics: Diagnostic[] = [];
  if (parameterBound) {
    const range = formatInputBounds(parameterBound.bounds, {
      unit: parameterBound.unit,
    });
    const reason = parameterBound.bounds.reason
      ? ` (${parameterBound.bounds.reason})`
      : '';
    const resolvedFails =
      Number.isFinite(resolved) &&
      !matchesInputBounds(resolved, parameterBound.bounds);
    const expectedFails =
      Number.isFinite(expected.value) &&
      !matchesInputBounds(expected.value, parameterBound.bounds);
    const base = {
      code: 'INPUT_OUT_OF_RANGE',
      stage: 'verification' as const,
      check: 'inputConsistency' as const,
      symbolId: parameterBound.symbolId,
      invocationId,
      location: binding.parameterLocation,
      ...callChainFields(evaluator, invocationId),
      ...(bindingLocations(binding).length > 0
        ? { relatedLocations: [...bindingLocations(binding)] }
        : {}),
    };
    if (resolvedFails) {
      boundDiagnostics.push({
        ...base,
        message: `Resolved input '${binding.parameterName}' must satisfy ${range}${reason}.`,
      });
    }
    if (expectedFails && (!resolvedFails || resolved !== expected.value)) {
      boundDiagnostics.push({
        ...base,
        message: `Independently evaluated input '${binding.parameterName}' must satisfy ${range}${reason}.`,
      });
    }
  }
  const matches = expected.exact
    ? Object.is(resolved, expected.value)
    : comparison.matches;
  if (matches && boundDiagnostics.length === 0) {
    return { expected, passed: true, diagnostics: [] };
  }
  return {
    expected,
    passed: false,
    diagnostics: [
      ...(matches
        ? []
        : [
            {
              code: 'INPUT_MISMATCH',
              message: `Resolved input '${binding.parameterName}' differs from its independent binding.`,
              stage: 'verification' as const,
              check: 'inputConsistency' as const,
              invocationId,
              location: binding.parameterLocation,
              comparison: comparison.comparison,
              ...callChainFields(evaluator, invocationId),
              ...(bindingLocations(binding).length > 0
                ? { relatedLocations: [...bindingLocations(binding)] }
                : {}),
            },
          ]),
      ...boundDiagnostics,
    ],
  };
};

const numericLiteral = (
  literal: CalculationSourceLiteral | null | undefined,
): EvaluationResult => {
  if (literal?.kind !== 'number') {
    return {
      ok: false,
      diagnostics: [
        {
          code: 'UNSUPPORTED_RESULT',
          message: 'A documented result must be a finite supported number.',
          stage: 'verification',
          valueDisplay: {
            kind: 'unsupported',
            text: literal?.kind ?? 'null',
          },
        },
      ],
    };
  }
  const validated = validateNumber(literal.value, literal.numericKind);
  return validated.ok
    ? validated
    : {
        ok: false,
        diagnostics: [
          {
            code: validated.code,
            message: validated.message,
            stage: 'verification',
            ...(validated.valueDisplay === undefined
              ? {}
              : { valueDisplay: validated.valueDisplay }),
          },
        ],
      };
};

const checkCachedNumber = (
  address: { readonly symbolId: string; readonly nodeKey: string },
  value: number,
  numericKind: NumericKind | undefined,
  check: ConsistencyCheckName,
  evaluator: FormulaEvaluator,
  graph: FormulaGraph,
  state: CategoryState,
): void => {
  const evaluated = evaluator.evaluate(address);
  if (!evaluated.ok) {
    record(state.cacheCounts, false);
    state.diagnostics.push(...checkedDiagnostics(evaluated.diagnostics, check));
    return;
  }
  if (hasCapturedKindMismatch(numericKind, evaluated.numericKind)) {
    record(state.cacheCounts, false);
    state.diagnostics.push({
      ...definitionDiagnostic({
        check,
        code: 'NUMERIC_KIND_MISMATCH',
        message: `Stored result at node '${address.nodeKey}' has numeric kind '${numericKind}' instead of '${evaluated.numericKind}'.`,
        definition: graph.definition,
        evaluator,
        invocation: graph.invocation,
      }),
      nodeKey: address.nodeKey,
      location: evaluator.location(address),
    });
    return;
  }
  const compared = compareNumbers(value, evaluated.value, {
    purpose: captureComparisonPurpose(evaluated, numericKind),
    actualKind: numericKind,
    expectedKind: evaluated.numericKind,
    additiveScale: evaluated.additiveScale,
  });
  record(state.cacheCounts, compared.matches);
  if (!compared.matches) {
    state.diagnostics.push({
      ...definitionDiagnostic({
        check,
        code: 'CACHE_MISMATCH',
        message: `Stored result at node '${address.nodeKey}' differs from formula evaluation.`,
        definition: graph.definition,
        evaluator,
        invocation: graph.invocation,
        comparison: compared.comparison,
      }),
      nodeKey: address.nodeKey,
      location: evaluator.location(address),
    });
  }
};

const checkCachedValue = ({
  address,
  cached,
  check,
  evaluator,
  graph,
  state,
}: {
  readonly address: { readonly symbolId: string; readonly nodeKey: string };
  readonly cached: CalculationSourceLiteral | null | undefined;
  readonly check: ConsistencyCheckName;
  readonly evaluator: FormulaEvaluator;
  readonly graph: FormulaGraph;
  readonly state: CategoryState;
}): void => {
  const cachedValue = numericLiteral(cached);
  if (!cachedValue.ok) {
    const evaluated = evaluator.evaluate(address);
    record(state.cacheCounts, false);
    state.diagnostics.push(
      ...checkedDiagnostics(cachedValue.diagnostics, check).map(
        (diagnostic) => ({
          ...diagnostic,
          symbolId: graph.symbol.id,
          nodeKey: address.nodeKey,
          invocationId: graph.invocation.id,
          location: evaluator.location(address),
          ...callChainFields(evaluator, graph.invocation.id),
        }),
      ),
      ...checkedDiagnostics(evaluated.ok ? [] : evaluated.diagnostics, check),
    );
    return;
  }
  checkCachedNumber(
    address,
    cachedValue.value,
    cachedValue.numericKind,
    check,
    evaluator,
    graph,
    state,
  );
};

const checkCaches = ({
  cachedNodes,
  check,
  evaluator,
  graph,
  hasSymbolResult,
  observation,
  rowState,
  state,
}: {
  readonly cachedNodes: readonly CalculationSourceValueNode[];
  readonly check: ConsistencyCheckName;
  readonly evaluator: FormulaEvaluator;
  readonly graph: FormulaGraph;
  readonly hasSymbolResult: boolean;
  readonly observation: SymbolObservation | undefined;
  readonly rowState: PreparedRowState;
  readonly state: CategoryState;
}): void => {
  const symbolId = graph.symbol.id;
  const nodeOverrides = rowState.nodeResultsOverride?.get(symbolId);
  if (cachedNodes.length > 0 || nodeOverrides !== undefined) {
    const trackChecked = !rowState.isBase && nodeOverrides !== undefined;
    const checkedKeys = trackChecked ? new Set<string>() : undefined;
    const rootKey = graph.symbol.valueTree.rootKey;
    for (let i = 0; i < cachedNodes.length; i++) {
      const node = cachedNodes[i];
      const nodeKey = node.key;
      if (checkedKeys !== undefined) checkedKeys.add(nodeKey);
      let cached: CalculationSourceLiteral | null | undefined;
      if (rowState.isBase) {
        cached = node.result;
      } else if (nodeOverrides?.has(nodeKey)) {
        cached = nodeOverrides.get(nodeKey);
      } else if (node.mode === 'LITERAL') {
        cached =
          nodeKey === rootKey && rowState.rootLiteralOverrides?.has(symbolId)
            ? rowState.rootLiteralOverrides.get(symbolId)
            : node.result;
      } else if (node.mode === 'SYMBOL' && node.symbol?.id) {
        const refObs = rowState.observationsBySymbolId.get(node.symbol.id);
        if (refObs === undefined) continue;
        checkCachedNumber(
          { symbolId, nodeKey },
          refObs.value,
          refObs.numericKind,
          check,
          evaluator,
          graph,
          state,
        );
        continue;
      } else if (
        node.mode === 'FUNCTION' &&
        nodeKey === rootKey &&
        observation !== undefined
      ) {
        checkCachedNumber(
          { symbolId, nodeKey },
          observation.value,
          observation.numericKind,
          check,
          evaluator,
          graph,
          state,
        );
        continue;
      } else {
        continue;
      }
      checkCachedValue({
        address: { symbolId, nodeKey },
        cached,
        check,
        evaluator,
        graph,
        state,
      });
    }
    if (trackChecked && nodeOverrides !== undefined) {
      for (const [nodeKey, cached] of nodeOverrides) {
        if (checkedKeys?.has(nodeKey)) continue;
        checkCachedValue({
          address: { symbolId, nodeKey },
          cached,
          check,
          evaluator,
          graph,
          state,
        });
      }
    }
  }
  const hasOverrideResult =
    !rowState.isBase && rowState.symbolResultsOverride?.has(symbolId) === true;
  if (hasSymbolResult || hasOverrideResult) {
    if (rowState.isBase) {
      checkCachedValue({
        address: {
          symbolId,
          nodeKey: graph.symbol.valueTree.rootKey,
        },
        cached: graph.symbol.valueTree.result,
        check,
        evaluator,
        graph,
        state,
      });
    } else if (hasOverrideResult) {
      checkCachedValue({
        address: {
          symbolId,
          nodeKey: graph.symbol.valueTree.rootKey,
        },
        cached: rowState.symbolResultsOverride?.get(symbolId),
        check,
        evaluator,
        graph,
        state,
      });
    } else if (observation !== undefined) {
      checkCachedNumber(
        {
          symbolId,
          nodeKey: graph.symbol.valueTree.rootKey,
        },
        observation.value,
        observation.numericKind,
        check,
        evaluator,
        graph,
        state,
      );
    } else {
      checkCachedValue({
        address: {
          symbolId,
          nodeKey: graph.symbol.valueTree.rootKey,
        },
        cached: undefined,
        check,
        evaluator,
        graph,
        state,
      });
    }
  }
};

const checkOperationObservations = ({
  check,
  evaluator,
  graph,
  operationObservations,
}: {
  readonly check: ConsistencyCheckName;
  readonly evaluator: FormulaEvaluator;
  readonly graph: FormulaGraph;
  readonly operationObservations: readonly OperationObservation[] | undefined;
}): {
  readonly passed: boolean;
  readonly diagnostics: readonly Diagnostic[];
} => {
  if (!operationObservations || operationObservations.length === 0) {
    return { passed: true, diagnostics: [] };
  }
  let passed = true;
  const diagnostics: Diagnostic[] = [];
  for (const observation of operationObservations) {
    const node = graph.nodes.get(observation.address.nodeKey);
    if (node?.mode !== 'FUNCTION') {
      passed = false;
      diagnostics.push({
        code: 'INVALID_OPERATION_OBSERVATION',
        message: 'An operation observation must identify a function node.',
        stage: 'verification',
        check,
        symbolId: graph.symbol.id,
        nodeKey: observation.address.nodeKey,
        invocationId: graph.invocation.id,
        location: observation.location,
        ...callChainFields(evaluator, graph.invocation.id),
      });
      continue;
    }
    const evaluated = evaluator.evaluate(observation.address);
    if (!evaluated.ok) {
      passed = false;
      diagnostics.push(...checkedDiagnostics(evaluated.diagnostics, check));
      continue;
    }
    if (
      hasCapturedKindMismatch(observation.numericKind, evaluated.numericKind)
    ) {
      passed = false;
      diagnostics.push({
        code: 'NUMERIC_KIND_MISMATCH',
        message: `Observed operation '${observation.address.nodeKey}' has numeric kind '${observation.numericKind}' instead of '${evaluated.numericKind}'.`,
        stage: 'verification',
        check,
        symbolId: graph.symbol.id,
        nodeKey: observation.address.nodeKey,
        invocationId: graph.invocation.id,
        location: observation.location,
        ...callChainFields(evaluator, graph.invocation.id),
      });
      continue;
    }
    const compared = compareNumbers(observation.value, evaluated.value, {
      purpose: captureComparisonPurpose(evaluated, observation.numericKind),
      actualKind: observation.numericKind,
      expectedKind: evaluated.numericKind,
      additiveScale: evaluated.additiveScale,
    });
    if (!compared.matches) {
      passed = false;
      diagnostics.push({
        code: 'OPERATION_MISMATCH',
        message: `Observed operation '${observation.address.nodeKey}' differs from formula evaluation.`,
        stage: 'verification',
        check,
        symbolId: graph.symbol.id,
        nodeKey: observation.address.nodeKey,
        invocationId: graph.invocation.id,
        location: observation.location,
        comparison: compared.comparison,
        ...callChainFields(evaluator, graph.invocation.id),
      });
    }
  }
  return { passed, diagnostics };
};

interface DefinitionCheckContext {
  readonly check: ConsistencyCheckName;
  readonly evaluator: FormulaEvaluator;
  readonly graph: FormulaGraph;
  readonly observation: SymbolObservation | undefined;
  readonly evaluated: EvaluationResult;
  readonly state: CategoryState;
}
type SourceValueDefinition = Extract<
  SymbolDefinition,
  { kind: 'input' | 'constant' }
>;

const resolveDefinitionSourceValue = ({
  definition,
  invocation,
  evaluator,
  check,
  state,
  bindingChecksByInvocation,
  usedBindingsByInvocation,
}: {
  readonly definition: SourceValueDefinition;
  readonly invocation: Invocation;
  readonly evaluator: FormulaEvaluator;
  readonly check: ConsistencyCheckName;
  readonly state: CategoryState;
  readonly bindingChecksByInvocation: ReadonlyMap<
    string,
    ReadonlyMap<string, BindingCheck>
  >;
  readonly usedBindingsByInvocation: Map<string, Set<string>>;
}): { expected: EvaluationResult; passed: boolean } => {
  let passed = true;
  let expected: EvaluationResult;
  if (definition.kind === 'constant') {
    expected = validatedEvaluation(
      definition.literal.value,
      definition.literal.numericKind,
    );
  } else if (definition.givenSource.kind === 'literal') {
    expected = validatedEvaluation(
      definition.givenSource.value,
      definition.givenSource.numericKind,
    );
  } else {
    const paramName = definition.givenSource.parameterName;
    let usedForInv = usedBindingsByInvocation.get(invocation.id);
    if (!usedForInv) {
      usedForInv = new Set();
      usedBindingsByInvocation.set(invocation.id, usedForInv);
    }
    usedForInv.add(paramName);
    const binding = bindingChecksByInvocation
      .get(invocation.id)
      ?.get(paramName);
    if (binding === undefined) {
      expected = {
        ok: false,
        diagnostics: [
          definitionDiagnostic({
            check,
            code: 'MISSING_INPUT_BINDING',
            message: `Input '${paramName}' has no binding.`,
            definition,
            evaluator,
            invocation,
          }),
        ],
      };
    } else {
      expected = binding.expected;
      passed &&= binding.passed;
      state.diagnostics.push(
        ...binding.diagnostics.map((diagnostic) => ({
          ...diagnostic,
          symbolId: diagnostic.symbolId ?? definition.symbolId,
        })),
      );
    }
  }

  return { expected, passed };
};

const verifyFormulaDefinition = ({
  definition,
  check,
  evaluator,
  graph,
  observation,
  evaluated,
  state,
}: DefinitionCheckContext & {
  readonly definition: Extract<SymbolDefinition, { kind: 'formula' }>;
}): boolean => {
  const invocation = graph.invocation;
  let passed = true;
  const root = graph.nodes.get(graph.symbol.valueTree.rootKey);
  if (root?.mode === 'LITERAL') {
    passed = false;
    state.diagnostics.push(
      definitionDiagnostic({
        check,
        code: 'OMITTED_FORMULA',
        message:
          'A formula definition cannot use a bare literal as its documented formula.',
        definition,
        evaluator,
        invocation,
      }),
    );
  }
  if (!evaluated.ok) {
    passed = false;
    state.diagnostics.push(...checkedDiagnostics(evaluated.diagnostics, check));
  } else if (observation !== undefined) {
    const compared = compare({
      actual: observation.value,
      actualKind: observation.numericKind,
      expected: evaluated.value,
      expectedKind: evaluated.numericKind,
      additiveScale: evaluated.additiveScale,
      purpose: captureComparisonPurpose(evaluated, observation.numericKind),
      check,
      code: 'FORMULA_MISMATCH',
      message:
        'Python runtime result differs from the documented formula evaluation.',
      definition,
      evaluator,
      invocation,
    });
    passed &&= compared.passed;
    state.diagnostics.push(...compared.diagnostics);
  }
  return passed;
};

const verifySourceValueDefinition = ({
  definition,
  check,
  evaluator,
  graph,
  observation,
  evaluated,
  state,
  bindingChecksByInvocation,
  usedBindingsByInvocation,
  invocationState,
  requireCallerSymbolReference,
}: DefinitionCheckContext & {
  readonly definition: SourceValueDefinition;
  readonly bindingChecksByInvocation: ReadonlyMap<
    string,
    ReadonlyMap<string, BindingCheck>
  >;
  readonly usedBindingsByInvocation: Map<string, Set<string>>;
  readonly invocationState: RowInvocationState | undefined;
  readonly requireCallerSymbolReference: boolean;
}): boolean => {
  const invocation = graph.invocation;
  let passed = true;
  const root = graph.nodes.get(graph.symbol.valueTree.rootKey);
  const source =
    definition.kind === 'input' ? definition.givenSource : undefined;
  const sourceBinding =
    source?.kind === 'parameter'
      ? invocationState?.bindingsByName.get(source.parameterName)
      : undefined;
  const matchesCallerReference =
    root?.mode === 'SYMBOL' &&
    sourceBinding?.kind === 'callerSymbol' &&
    root.symbol?.id === sourceBinding.source.symbolId;
  const requiresCallerReference =
    requireCallerSymbolReference && sourceBinding?.kind === 'callerSymbol';
  if (
    requiresCallerReference
      ? !matchesCallerReference
      : root?.mode !== 'LITERAL' && !matchesCallerReference
  ) {
    passed = false;
    state.diagnostics.push(
      definitionDiagnostic({
        check,
        code: 'SOURCE_VALUE_GRAPH_MISMATCH',
        message: requiresCallerReference
          ? 'A caller-symbol input must use the exact bound caller-symbol reference rather than a literal or another graph.'
          : 'An input or source literal must use a literal root or the exact bound caller-symbol reference; another graph adds steps absent from its source definition.',
        definition,
        evaluator,
        invocation,
      }),
    );
  }
  const sourceValue = resolveDefinitionSourceValue({
    definition,
    invocation,
    evaluator,
    check,
    state,
    bindingChecksByInvocation,
    usedBindingsByInvocation,
  });
  const expected = sourceValue.expected;
  passed &&= sourceValue.passed;

  if (!expected.ok) {
    passed = false;
    state.diagnostics.push(...checkedDiagnostics(expected.diagnostics, check));
  } else {
    if (!evaluated.ok) {
      passed = false;
      state.diagnostics.push(
        ...checkedDiagnostics(evaluated.diagnostics, check),
      );
    } else {
      const graphComparison = compare({
        actual: evaluated.value,
        actualKind: evaluated.numericKind,
        expected: expected.value,
        expectedKind: expected.numericKind,
        additiveScale: expected.additiveScale,
        purpose: captureComparisonPurpose(expected, evaluated.numericKind),
        check,
        code:
          definition.kind === 'input' ? 'INPUT_MISMATCH' : 'CONSTANT_MISMATCH',
        message:
          definition.kind === 'input'
            ? 'Documented input graph differs from its parsed source value.'
            : 'Documented constant graph differs from its parsed source literal.',
        definition,
        evaluator,
        invocation,
      });
      passed &&= graphComparison.passed;
      state.diagnostics.push(...graphComparison.diagnostics);
    }
    if (observation !== undefined) {
      const runtimeComparison = compare({
        actual: observation.value,
        actualKind: observation.numericKind,
        expected: expected.value,
        expectedKind: expected.numericKind,
        additiveScale: expected.additiveScale,
        purpose: captureComparisonPurpose(expected, observation.numericKind),
        check,
        code:
          definition.kind === 'input' ? 'INPUT_MISMATCH' : 'CONSTANT_MISMATCH',
        message:
          definition.kind === 'input'
            ? 'Python input result differs from its independent source value.'
            : 'Python constant result differs from its parsed source literal.',
        definition,
        evaluator,
        invocation,
      });
      passed &&= runtimeComparison.passed;
      state.diagnostics.push(...runtimeComparison.diagnostics);
    }
  }
  return passed;
};

const verifyDefinitions = (
  ctx: PreparedExecutionContext,
  rowState: PreparedRowState,
): {
  readonly checks: Record<ConsistencyCheckName, Check>;
  readonly diagnostics: readonly Diagnostic[];
} => {
  const { evaluator } = ctx;
  const categories = {
    inputConsistency: createCategoryState(),
    constantConsistency: createCategoryState(),
    formulaConsistency: createCategoryState(),
    externalResultConsistency: createCategoryState(),
  };
  const bindingChecksByInvocation = new Map<
    string,
    Map<string, BindingCheck>
  >();
  const usedBindingsByInvocation = new Map<string, Set<string>>();

  for (const invocationState of rowState.invocations) {
    const boundsForInv = ctx.parameterBoundsByInvocation.get(
      invocationState.id,
    );
    const checksForInv = new Map<string, BindingCheck>();
    for (const binding of invocationState.inputBindings) {
      checksForInv.set(
        binding.parameterName,
        checkBinding({
          binding,
          entry: rowState.entry,
          evaluator,
          invocationState,
          parameterBound: boundsForInv?.get(binding.parameterName),
        }),
      );
    }
    bindingChecksByInvocation.set(invocationState.id, checksForInv);
  }

  const requireCallerSymbolReference = ctx.execution.authoring !== undefined;
  for (const graph of evaluator.graphs.values()) {
    const definition = graph.definition;
    const invocation = graph.invocation;
    const defInfo = ctx.definitionsBySymbolId.get(definition.symbolId);
    const observation = rowState.observationsBySymbolId.get(
      definition.symbolId,
    );
    const address = {
      symbolId: graph.symbol.id,
      nodeKey: graph.symbol.valueTree.rootKey,
    };
    const evaluated = evaluator.evaluate(address);
    const check: ConsistencyCheckName =
      definition.kind === 'externalResult'
        ? 'externalResultConsistency'
        : definition.kind === 'input'
          ? 'inputConsistency'
          : definition.kind === 'constant'
            ? 'constantConsistency'
            : 'formulaConsistency';
    const state = categories[check];
    let passed = true;

    if (definition.kind === 'unsupported') {
      passed = false;
      state.diagnostics.push(
        definitionDiagnostic({
          check,
          code: 'UNSUPPORTED_RESULT',
          message: definition.reason,
          definition,
          evaluator,
          invocation,
        }),
      );
    } else if (definition.kind === 'externalResult') {
      // Membership, captured values, kinds and display caches are checked by the
      // boundary schema. This establishes consistency, not algorithm agreement.
      passed = evaluated.ok;
      if (!evaluated.ok)
        state.diagnostics.push(
          ...evaluated.diagnostics.map((item) => ({ ...item, check })),
        );
    } else if (definition.kind === 'formula') {
      passed = verifyFormulaDefinition({
        definition,
        check,
        evaluator,
        graph,
        observation,
        evaluated,
        state,
      });
    } else {
      passed = verifySourceValueDefinition({
        definition,
        check,
        evaluator,
        graph,
        observation,
        evaluated,
        state,
        bindingChecksByInvocation,
        usedBindingsByInvocation,
        invocationState: rowState.invocationsById.get(invocation.id),
        requireCallerSymbolReference,
      });
    }

    if (observation === undefined) {
      passed = false;
      state.diagnostics.push(
        definitionDiagnostic({
          check,
          code: 'MISSING_OBSERVATION',
          message: 'Documented symbol has no Python runtime observation.',
          definition,
          evaluator,
          invocation,
        }),
      );
    }

    const operationChecks = checkOperationObservations({
      check,
      evaluator,
      graph,
      operationObservations: rowState.operationObservationsBySymbolId?.get(
        graph.symbol.id,
      ),
    });
    passed &&= operationChecks.passed;
    state.diagnostics.push(...operationChecks.diagnostics);
    record(state.counts, passed);
    checkCaches({
      cachedNodes: defInfo?.cachedNodes ?? [],
      check,
      evaluator,
      graph,
      hasSymbolResult:
        defInfo?.hasSymbolResult ??
        Object.hasOwn(graph.symbol.valueTree, 'result'),
      observation,
      rowState,
      state,
    });
  }

  for (const [invocationId, checksForInv] of bindingChecksByInvocation) {
    const usedForInv = usedBindingsByInvocation.get(invocationId);
    for (const [paramName, binding] of checksForInv) {
      if (usedForInv?.has(paramName) || binding.passed) {
        continue;
      }
      record(categories.inputConsistency.counts, false);
      categories.inputConsistency.diagnostics.push(...binding.diagnostics);
    }
  }

  return {
    checks: {
      inputConsistency: categoryCheck(categories.inputConsistency),
      constantConsistency: categoryCheck(categories.constantConsistency),
      formulaConsistency: categoryCheck(categories.formulaConsistency),
      externalResultConsistency: categoryCheck(
        categories.externalResultConsistency,
      ),
    },
    diagnostics: Object.values(categories).flatMap(
      (category) => category.diagnostics,
    ),
  };
};

const referenceComparison = (
  comparison: ScaleAwareComparison,
  revision: string,
  extra?: {
    readonly formulaValue?: number;
    readonly observedValue?: number;
  },
): ScaleAwareComparison => ({
  ...comparison,
  ...(extra?.formulaValue === undefined
    ? {}
    : { formulaValue: extra.formulaValue }),
  ...(extra?.observedValue === undefined
    ? {}
    : { observedValue: extra.observedValue }),
  referenceRevision: revision,
});

const isExternalOutputReferenceCase = (
  reference: ReferenceCase,
): reference is ExternalOutputReferenceCase =>
  'kind' in reference && reference.kind === 'externalOutputs';

const staticBoundReferenceIssues = (
  ctx: PreparedExecutionContext,
  referenceCase: ReferenceCase,
): readonly z.core.$ZodIssue[] => {
  const issues: z.core.$ZodIssue[] = [];
  if (isExternalOutputReferenceCase(referenceCase)) {
    for (const [index, expected] of referenceCase.expected.entries()) {
      const slot = ctx.externalOutputSlotMap
        .get(expected.externalCallId)
        ?.get(expected.outputName);
      if (!slot) {
        issues.push({
          code: 'custom',
          message:
            'Expected external output must select a captured call and declared output',
          path: ['referenceCase', 'expected', index],
          params: { diagnosticCode: 'UNKNOWN_REFERENCE_SYMBOL' },
        });
      } else if (ctx.symbolUnitsById.get(slot.symbolId) !== expected.unit) {
        issues.push({
          code: 'custom',
          message: 'Reference unit differs from documented unit',
          path: ['referenceCase', 'expected', index, 'unit'],
          params: {
            diagnosticCode: 'REFERENCE_UNIT_MISMATCH',
            symbolId: slot.symbolId,
          },
        });
      }
    }
    return issues;
  }

  const expectedIds = new Set(
    referenceCase.expected.map((item) => item.symbolId),
  );
  for (const symbolId of ctx.calculatedSymbolIds) {
    if (!expectedIds.has(symbolId)) {
      issues.push({
        code: 'custom',
        message: `Missing calculated symbol ${symbolId}`,
        path: ['referenceCase', 'expected'],
        params: { diagnosticCode: 'MISSING_REFERENCE_SYMBOL', symbolId },
      });
    }
  }
  for (const [index, expected] of referenceCase.expected.entries()) {
    if (!ctx.calculatedSymbolIds.has(expected.symbolId)) {
      issues.push({
        code: 'custom',
        message: 'Expected symbol is not a calculated definition',
        path: ['referenceCase', 'expected', index, 'symbolId'],
        params: { diagnosticCode: 'UNKNOWN_REFERENCE_SYMBOL' },
      });
    } else if (
      (ctx.symbolUnitsById.get(expected.symbolId) ?? '') !== expected.unit
    ) {
      issues.push({
        code: 'custom',
        message: 'Reference unit differs from documented unit',
        path: ['referenceCase', 'expected', index, 'unit'],
        params: { diagnosticCode: 'REFERENCE_UNIT_MISMATCH' },
      });
    }
  }
  return issues;
};

const verifyMatchedLegacyReference = (
  ctx: PreparedExecutionContext,
  rowState: PreparedRowState,
  reference: LegacyReferenceCase,
): { readonly check: Check; readonly diagnostics: readonly Diagnostic[] } => {
  const { evaluator } = ctx;
  const counts = emptyCounts();
  const diagnostics: Diagnostic[] = [];
  for (const expected of reference.expected) {
    const graph = evaluator.graphs.get(expected.symbolId);
    if (graph === undefined) {
      record(counts, false);
      diagnostics.push({
        code: 'UNKNOWN_REFERENCE_SYMBOL',
        message: `Reference symbol '${expected.symbolId}' is absent from the formula registry.`,
        stage: 'reference',
        check: 'independentReferenceAgreement',
        symbolId: expected.symbolId,
      });
      continue;
    }
    const observation = rowState.observationsBySymbolId.get(expected.symbolId);
    const root = graph.nodes.get(graph.symbol.valueTree.rootKey);
    const formula = evaluator.evaluate({
      symbolId: graph.symbol.id,
      nodeKey: graph.symbol.valueTree.rootKey,
    });
    const formulaAvailable =
      graph.definition.kind === 'formula' &&
      root?.mode !== 'LITERAL' &&
      formula.ok;
    const tolerance = expected.tolerance ?? reference.tolerance;
    let passed = true;

    if (!formulaAvailable) {
      passed = false;
      diagnostics.push(
        definitionDiagnostic({
          check: 'independentReferenceAgreement',
          code: 'REFERENCE_FORMULA_UNAVAILABLE',
          message:
            'Independent reference comparison requires an evaluated documented formula.',
          definition: graph.definition,
          evaluator,
          invocation: graph.invocation,
        }),
      );
    } else {
      const compared = compareNumbers(formula.value, expected.value, {
        purpose: 'reference-agreement',
        actualKind: formula.numericKind,
        expectedKind: expected.numericKind,
        tolerance,
      });
      if (!compared.matches) {
        passed = false;
        diagnostics.push(
          definitionDiagnostic({
            check: 'independentReferenceAgreement',
            code: 'REFERENCE_FORMULA_MISMATCH',
            message:
              'Documented formula differs from the independent reference value.',
            definition: graph.definition,
            evaluator,
            invocation: graph.invocation,
            comparison: referenceComparison(
              compared.comparison,
              reference.revision,
              {
                formulaValue: formula.value,
                observedValue: observation?.value,
              },
            ),
          }),
        );
      }
    }

    if (observation === undefined) {
      passed = false;
      diagnostics.push(
        definitionDiagnostic({
          check: 'independentReferenceAgreement',
          code: 'REFERENCE_OBSERVATION_UNAVAILABLE',
          message:
            'Independent reference comparison requires a Python runtime observation.',
          definition: graph.definition,
          evaluator,
          invocation: graph.invocation,
        }),
      );
    } else if (
      formulaAvailable &&
      hasCapturedKindMismatch(observation.numericKind, formula.numericKind)
    ) {
      passed = false;
      diagnostics.push(
        definitionDiagnostic({
          check: 'independentReferenceAgreement',
          code: 'NUMERIC_KIND_MISMATCH',
          message: `Python runtime result has numeric kind '${observation.numericKind}' instead of '${formula.numericKind}'.`,
          definition: graph.definition,
          evaluator,
          invocation: graph.invocation,
        }),
      );
    } else {
      const requireExactInt =
        formulaAvailable &&
        formula.numericKind === 'int' &&
        observation.numericKind === undefined &&
        expected.numericKind === 'int';
      const compared = compareNumbers(observation.value, expected.value, {
        purpose: requireExactInt ? 'exact-copy' : 'reference-agreement',
        actualKind: observation.numericKind,
        expectedKind: expected.numericKind,
        tolerance,
      });
      if (!compared.matches) {
        passed = false;
        diagnostics.push(
          definitionDiagnostic({
            check: 'independentReferenceAgreement',
            code: 'REFERENCE_RUNTIME_MISMATCH',
            message:
              'Python runtime result differs from the independent reference value.',
            definition: graph.definition,
            evaluator,
            invocation: graph.invocation,
            comparison: referenceComparison(
              compared.comparison,
              reference.revision,
              { formulaValue: formulaAvailable ? formula.value : undefined },
            ),
          }),
        );
      }
    }
    record(counts, passed);
  }

  if (counts.checked === 0) {
    return {
      check: { status: 'not_applicable', counts },
      diagnostics,
    };
  }

  return {
    check: {
      status: counts.failed > 0 ? 'failed' : 'passed',
      counts,
    },
    diagnostics,
  };
};

type ExternalReferenceCoverage = NonNullable<
  VerificationReport['externalReferenceCoverage']
>;
type ReferenceVerification = {
  readonly check: Check;
  readonly diagnostics: readonly Diagnostic[];
  readonly externalReferenceCoverage?: ExternalReferenceCoverage;
};

const slotKey = (slot: {
  readonly externalCallId: string;
  readonly outputName: string;
}): string => JSON.stringify([slot.externalCallId, slot.outputName]);

const referenceCoverage = (
  ctx: PreparedExecutionContext,
  checked: ReadonlySet<string>,
): ExternalReferenceCoverage | undefined => {
  if (!ctx.hasExternal) return undefined;
  const slots = ctx.externalReferenceSlots;
  const selected = slots.filter((slot) => checked.has(slotKey(slot)));
  const uncovered = slots.filter((slot) => !checked.has(slotKey(slot)));
  return {
    status:
      slots.length === 0
        ? 'not_applicable'
        : selected.length === 0
          ? 'pending'
          : uncovered.length === 0
            ? 'complete'
            : 'partial',
    checked: selected,
    uncovered,
  };
};

const verifyMatchedExternalReference = (
  rowState: PreparedRowState,
  reference: ExternalOutputReferenceCase,
): { readonly check: Check; readonly diagnostics: Diagnostic[] } => {
  const counts = emptyCounts();
  const diagnostics: Diagnostic[] = [];
  for (const expected of reference.expected) {
    const callState = rowState.externalCallsById?.get(expected.externalCallId);
    const output = callState?.outputsByName.get(expected.outputName);
    if (!callState || !output) {
      record(counts, false);
      diagnostics.push({
        code: 'UNKNOWN_REFERENCE_SYMBOL',
        stage: 'reference',
        check: 'independentReferenceAgreement',
        message:
          'External independent reference must select a captured call and named output',
      });
      continue;
    }
    const compared = compareNumbers(output.value, expected.value, {
      purpose: 'reference-agreement',
      actualKind: output.numericKind,
      expectedKind: expected.numericKind,
      tolerance: expected.tolerance ?? reference.tolerance,
    });
    record(counts, compared.matches);
    if (!compared.matches)
      diagnostics.push({
        code: 'REFERENCE_EXTERNAL_MISMATCH',
        stage: 'reference',
        check: 'independentReferenceAgreement',
        message: `Captured external output '${expected.outputName}' differs from the independent reference value.`,
        invocationId: callState.staticInfo.call.id,
        symbolId: output.symbolId,
        location: callState.staticInfo.call.callSite,
        comparison: referenceComparison(
          compared.comparison,
          reference.revision,
        ),
      });
  }
  return {
    check: { status: counts.failed > 0 ? 'failed' : 'passed', counts },
    diagnostics,
  };
};

const verifyReferences = (
  ctx: PreparedExecutionContext,
  rowState: PreparedRowState,
): ReferenceVerification => {
  const refIndex = ctx.referenceIndex;
  const checked = new Set<string>();
  const coverage = () => referenceCoverage(ctx, checked);

  if (refIndex.kind === 'none') {
    return {
      check: { status: 'not_applicable', counts: emptyCounts() },
      diagnostics: [],
      externalReferenceCoverage: coverage(),
    };
  }
  if (refIndex.kind === 'invalid') {
    return {
      check: { status: 'failed' },
      diagnostics: issuesToDiagnostics({
        check: 'independentReferenceAgreement',
        input: refIndex.raw,
        issues: refIndex.issues,
        referenceExecution: rowState.isBase
          ? ctx.execution
          : materializeRowExecution(ctx, rowState),
        stage: 'reference',
      }),
      externalReferenceCoverage: coverage(),
    };
  }

  const matchedEntries: {
    readonly index: number;
    readonly reference: ReferenceCase;
  }[] = [];
  if (refIndex.hasLegacyCases) {
    const legacyKey = legacyReferenceKeyForRow(ctx, rowState.entry);
    const legacyMatches = refIndex.byKey.get(legacyKey);
    if (legacyMatches) {
      for (const entry of legacyMatches) {
        matchedEntries.push(entry);
      }
    }
  }
  if (refIndex.hasExternalCases && ctx.hasExternal) {
    const extBinding = buildRowExternalReferenceBinding(ctx, rowState);
    if (extBinding !== undefined) {
      const extKey = referenceBindingKey(extBinding);
      const extMatches = refIndex.byKey.get(extKey);
      if (extMatches) {
        for (const entry of extMatches) {
          matchedEntries.push(entry);
        }
      }
    }
  }
  if (matchedEntries.length > 1) {
    matchedEntries.sort((left, right) => left.index - right.index);
  }

  const counts = emptyCounts();
  const diagnostics: Diagnostic[] = [];
  let invalid = false;

  for (const { reference } of matchedEntries) {
    let boundIssues = refIndex.boundIssuesCache.get(reference);
    if (boundIssues === undefined) {
      boundIssues = staticBoundReferenceIssues(ctx, reference);
      refIndex.boundIssuesCache.set(reference, boundIssues);
    }
    if (boundIssues.length > 0) {
      invalid = true;
      diagnostics.push(
        ...issuesToDiagnostics({
          check: 'independentReferenceAgreement',
          input: { execution: ctx.execution, referenceCase: reference },
          issues: boundIssues,
          stage: 'reference',
        }),
      );
      continue;
    }
    const result =
      'kind' in reference
        ? verifyMatchedExternalReference(rowState, reference)
        : verifyMatchedLegacyReference(ctx, rowState, reference);
    if ('kind' in reference) {
      for (const expected of reference.expected) checked.add(slotKey(expected));
    }
    if (result.check.status === 'failed' && result.check.counts === undefined) {
      invalid = true;
    }
    if (result.check.counts) {
      counts.checked += result.check.counts.checked;
      counts.passed += result.check.counts.passed;
      counts.failed += result.check.counts.failed;
    }
    diagnostics.push(...result.diagnostics);
  }

  return {
    check: invalid
      ? { status: 'failed' }
      : {
          status:
            counts.failed > 0
              ? 'failed'
              : counts.checked > 0
                ? 'passed'
                : 'not_applicable',
          counts,
        },
    diagnostics,
    externalReferenceCoverage: coverage(),
  };
};

const comparePropertyKey = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0;

const uniqueDiagnostics = (
  diagnostics: readonly Diagnostic[],
): Diagnostic[] => {
  if (diagnostics.length <= 1) {
    return [...diagnostics];
  }
  const encoded = new WeakMap<object, string>();
  const intern = new Map<string, string>();
  const internObject = (item: object, body: string): string => {
    let token = intern.get(body);
    if (token === undefined) {
      token = `@${intern.size}`;
      intern.set(body, token);
    }
    encoded.set(item, token);
    return token;
  };
  const encode = (item: unknown): string => {
    if (typeof item === 'number') {
      return Object.is(item, -0) ? 'n:-0' : `n:${item}`;
    }
    if (item === null) return 'null';
    if (typeof item === 'string') return `s:${JSON.stringify(item)}`;
    if (typeof item !== 'object') return `${typeof item}:${String(item)}`;
    const cached = encoded.get(item);
    if (cached !== undefined) return cached;
    if (Array.isArray(item)) {
      return internObject(item, `[${item.map(encode).join(',')}]`);
    }
    const entries = Object.entries(item)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => comparePropertyKey(left, right))
      .map(([key, entry]) => `${JSON.stringify(key)}:${encode(entry)}`);
    return internObject(item, `{${entries.join(',')}}`);
  };
  const seen = new Set<string>();
  return diagnostics.filter((diagnostic) => {
    const key = encode(diagnostic);
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
};

const verifyOutputs = (
  rowState: PreparedRowState,
  evaluator: FormulaEvaluator,
): { check: Check; diagnostics: Diagnostic[] } => {
  const counts = emptyCounts();
  const diagnostics: Diagnostic[] = [];
  for (const output of rowState.outputs) {
    const expected = evaluator.evaluateSymbol(output.symbolId);
    if (
      expected.ok &&
      hasCapturedKindMismatch(output.numericKind, expected.numericKind)
    ) {
      record(counts, false);
      diagnostics.push({
        code: 'NUMERIC_KIND_MISMATCH',
        stage: 'verification',
        check: 'outputConsistency',
        message: `Returned output '${output.name}' has numeric kind '${output.numericKind}' instead of '${expected.numericKind}'.`,
        invocationId: output.invocationId,
        symbolId: output.symbolId,
        location: output.location,
      });
      continue;
    }
    const comparison = expected.ok
      ? compareNumbers(output.value, expected.value, {
          purpose: captureComparisonPurpose(expected, output.numericKind),
          actualKind: output.numericKind,
          expectedKind: expected.numericKind,
          additiveScale: expected.additiveScale,
        })
      : undefined;
    const passed = comparison?.matches === true;
    record(counts, passed);
    if (!passed)
      diagnostics.push({
        code: 'OUTPUT_MISMATCH',
        stage: 'verification',
        check: 'outputConsistency',
        message: `Returned output '${output.name}' differs from its documented source.`,
        invocationId: output.invocationId,
        symbolId: output.symbolId,
        location: output.location,
        ...(comparison ? { comparison: comparison.comparison } : {}),
      });
  }
  return {
    check: {
      status: counts.failed
        ? 'failed'
        : counts.checked
          ? 'passed'
          : 'not_applicable',
      counts,
    },
    diagnostics,
  };
};

const validatedFrozenExecutions = new WeakSet<ExecutionPayload>();

const isPlainObjectOrArray = (value: object): boolean => {
  if (Array.isArray(value)) {
    return Object.getPrototypeOf(value) === Array.prototype;
  }
  if (ArrayBuffer.isView(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};

const deepFreezePlainJson = (root: unknown): boolean => {
  if (typeof root !== 'object' || root === null) {
    return true;
  }
  const visited = new WeakSet<object>();
  const stack: object[] = [root];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current || visited.has(current)) continue;
    visited.add(current);
    if (!isPlainObjectOrArray(current)) {
      return false;
    }
    for (const key of Reflect.ownKeys(current)) {
      const descriptor = Object.getOwnPropertyDescriptor(current, key);
      if (!descriptor) continue;
      if ('get' in descriptor || 'set' in descriptor) {
        return false;
      }
      const child: unknown = descriptor.value;
      if (typeof child === 'object' && child !== null && !visited.has(child)) {
        stack.push(child);
      }
    }
    Object.freeze(current);
  }
  return true;
};

export const parseExecutionResponse = (raw: unknown) => {
  const parsed = ExecutionResponseSchema.safeParse(raw);
  if (
    parsed.success &&
    parsed.data.ok &&
    deepFreezePlainJson(parsed.data.execution)
  ) {
    validatedFrozenExecutions.add(parsed.data.execution);
  }
  return parsed;
};

const makePassingCheck = (checked: number, cacheChecked: number): Check =>
  cacheChecked > 0
    ? {
        status: checked > 0 ? 'passed' : 'not_applicable',
        counts: { checked, passed: checked, failed: 0 },
        cacheCounts: {
          checked: cacheChecked,
          passed: cacheChecked,
          failed: 0,
        },
      }
    : {
        status: checked > 0 ? 'passed' : 'not_applicable',
        counts: { checked, passed: checked, failed: 0 },
      };

const verifyDenseProtocol2Loaded = (
  ctx: PreparedExecutionContext,
  obsValues: ArrayLike<number>,
  obsKinds: Uint8Array,
  outValues: ArrayLike<number> | undefined,
  outKinds: Uint8Array | undefined,
  rootValues: ArrayLike<number>,
): VerificationReport | undefined => {
  const { evaluator, densePlan: plan } = ctx;
  const nodeValues = evaluator.nodeValues;
  const nodeKinds = evaluator.nodeKinds;
  const nodeFlags = evaluator.nodeFlags;
  const nodeScales = evaluator.nodeScales;
  const symValues = evaluator.symValues;
  const symKinds = evaluator.symKinds;
  const symFlags = evaluator.symFlags;
  const symScales = evaluator.symScales;
  const paramValues = evaluator.paramValues;
  const paramKinds = evaluator.paramKinds;
  const rootBindingValues = evaluator.rootBindingValues;
  const rootBindingKinds = evaluator.rootBindingKinds;

  // 1. Check all root bindings (exact Object.is + numericKind + bounds).
  const rootBindings = plan.rootBindings;
  for (let p = 0; p < rootBindings.length; p += 1) {
    const rp = rootBindings[p];
    const actVal = paramValues[rp.paramSlot];
    const actKind = paramKinds[rp.paramSlot];
    const expVal = rootBindingValues[p];
    const expKind = rootBindingKinds[p];
    if (
      expKind !== NUMERIC_KIND_NONE &&
      actKind !== NUMERIC_KIND_NONE &&
      actKind !== expKind
    ) {
      return undefined;
    }
    if (!Object.is(actVal, expVal)) {
      return undefined;
    }
    if (rp.bounds !== undefined && !matchesInputBounds(actVal, rp.bounds)) {
      return undefined;
    }
  }

  // 2. Check all child bindings (callerSymbol / static literal / default + bounds).
  const childBindings = plan.childBindings;
  for (let c = 0; c < childBindings.length; c += 1) {
    const cb = childBindings[c];
    const actVal = paramValues[cb.paramSlot];
    const actKind = paramKinds[cb.paramSlot];
    if (cb.isCallerSymbol) {
      if (!evaluator.evalSymbolFast(cb.sourceSymIdx)) return undefined;
      const expVal = symValues[cb.sourceSymIdx];
      const expKind = symKinds[cb.sourceSymIdx];
      const expFlags = symFlags[cb.sourceSymIdx];
      const expScale = symScales[cb.sourceSymIdx];
      if (
        expKind !== NUMERIC_KIND_NONE &&
        actKind !== NUMERIC_KIND_NONE &&
        actKind !== expKind
      ) {
        return undefined;
      }
      const expExact = (expFlags & DENSE_FLAG_EXACT) !== 0;
      if (expExact) {
        if (!Object.is(actVal, expVal)) return undefined;
      } else {
        const isExactCopy =
          (expKind === NUMERIC_KIND_INT && actKind === NUMERIC_KIND_NONE) ||
          (actKind === NUMERIC_KIND_INT && expKind === NUMERIC_KIND_NONE);
        if (
          !numbersMatchFast(
            actVal,
            expVal,
            isExactCopy
              ? COMPARISON_PURPOSE_EXACT_COPY
              : COMPARISON_PURPOSE_FORMULA,
            actKind,
            expKind,
            expScale,
          )
        ) {
          return undefined;
        }
      }
      if (
        cb.bounds !== undefined &&
        (!matchesInputBounds(actVal, cb.bounds) ||
          !matchesInputBounds(expVal, cb.bounds))
      ) {
        return undefined;
      }
    } else {
      const expVal = cb.staticValue;
      const expKind = cb.staticKind;
      if (
        expKind !== NUMERIC_KIND_NONE &&
        actKind !== NUMERIC_KIND_NONE &&
        actKind !== expKind
      ) {
        return undefined;
      }
      if (!Object.is(actVal, expVal)) return undefined;
      if (cb.bounds !== undefined && !matchesInputBounds(actVal, cb.bounds)) {
        return undefined;
      }
    }
  }

  // 3. Check all symbol definitions and delta-row caches.
  const defChecks = plan.defChecks;
  for (let i = 0; i < defChecks.length; i += 1) {
    const d = defChecks[i];
    if (!evaluator.evalNodeFast(d.rootNodeIdx)) return undefined;
    const evalVal = nodeValues[d.rootNodeIdx];
    const evalKind = nodeKinds[d.rootNodeIdx];
    const evalFlags = nodeFlags[d.rootNodeIdx];
    const evalScale = nodeScales[d.rootNodeIdx];
    const obsVal = obsValues[d.obsIdx];
    const obsKind = obsKinds[d.obsIdx];

    if (d.category === 2) {
      const isExact =
        (evalFlags & DENSE_FLAG_EXACT) !== 0 ||
        (evalKind === NUMERIC_KIND_INT && obsKind === NUMERIC_KIND_NONE) ||
        (obsKind === NUMERIC_KIND_INT && evalKind === NUMERIC_KIND_NONE);
      if (
        !numbersMatchFast(
          obsVal,
          evalVal,
          isExact ? COMPARISON_PURPOSE_EXACT_COPY : COMPARISON_PURPOSE_FORMULA,
          obsKind,
          evalKind,
          evalScale,
        )
      ) {
        return undefined;
      }
    } else {
      let expVal: number;
      let expKind: number;
      let expExact: boolean;
      let expScale: number;
      if (d.sourceKind === 0) {
        expVal = d.staticValue;
        expKind = d.staticKind;
        expExact = true;
        expScale = Number.NaN;
      } else if (d.sourceKind === 1) {
        expVal = rootBindingValues[d.sourceIndex];
        expKind = rootBindingKinds[d.sourceIndex];
        expExact = true;
        expScale = Number.NaN;
      } else {
        const cb = childBindings[d.sourceIndex];
        if (cb.isCallerSymbol) {
          expVal = symValues[cb.sourceSymIdx];
          expKind = symKinds[cb.sourceSymIdx];
          expExact = (symFlags[cb.sourceSymIdx] & DENSE_FLAG_EXACT) !== 0;
          expScale = symScales[cb.sourceSymIdx];
        } else {
          expVal = cb.staticValue;
          expKind = cb.staticKind;
          expExact = true;
          expScale = Number.NaN;
        }
      }
      const isExactGraph =
        expExact ||
        (expKind === NUMERIC_KIND_INT && evalKind === NUMERIC_KIND_NONE) ||
        (evalKind === NUMERIC_KIND_INT && expKind === NUMERIC_KIND_NONE);
      if (
        !numbersMatchFast(
          evalVal,
          expVal,
          isExactGraph
            ? COMPARISON_PURPOSE_EXACT_COPY
            : COMPARISON_PURPOSE_FORMULA,
          evalKind,
          expKind,
          expScale,
        )
      ) {
        return undefined;
      }
      const isExactObs =
        expExact ||
        (expKind === NUMERIC_KIND_INT && obsKind === NUMERIC_KIND_NONE) ||
        (obsKind === NUMERIC_KIND_INT && expKind === NUMERIC_KIND_NONE);
      if (
        !numbersMatchFast(
          obsVal,
          expVal,
          isExactObs
            ? COMPARISON_PURPOSE_EXACT_COPY
            : COMPARISON_PURPOSE_FORMULA,
          obsKind,
          expKind,
          expScale,
        )
      ) {
        return undefined;
      }
    }

    const caches = d.caches;
    for (let c = 0; c < caches.length; c += 1) {
      const cache = caches[c];
      if (!evaluator.evalNodeFast(cache.nodeIdx)) return undefined;
      const cEvalVal = nodeValues[cache.nodeIdx];
      const cEvalKind = nodeKinds[cache.nodeIdx];
      const cEvalFlags = nodeFlags[cache.nodeIdx];
      const cEvalScale = nodeScales[cache.nodeIdx];
      let cVal: number;
      let cKind: number;
      if (cache.source === 0 || cache.source === 1) {
        cVal = obsValues[cache.index];
        cKind = obsKinds[cache.index];
      } else if (cache.source === 2) {
        cVal = paramValues[cache.index];
        cKind = paramKinds[cache.index];
      } else {
        cVal = cache.staticValue;
        cKind = cache.staticKind;
      }
      const cExact =
        (cEvalFlags & DENSE_FLAG_EXACT) !== 0 ||
        (cEvalKind === NUMERIC_KIND_INT && cKind === NUMERIC_KIND_NONE) ||
        (cKind === NUMERIC_KIND_INT && cEvalKind === NUMERIC_KIND_NONE);
      if (
        !numbersMatchFast(
          cVal,
          cEvalVal,
          cExact ? COMPARISON_PURPOSE_EXACT_COPY : COMPARISON_PURPOSE_FORMULA,
          cKind,
          cEvalKind,
          cEvalScale,
        )
      ) {
        return undefined;
      }
    }
  }

  // 4. Check all authoring outputs.
  if (plan.hasAuthoring && outValues !== undefined && outKinds !== undefined) {
    const outSymIndices = plan.outputSymIndices;
    for (let u = 0; u < plan.outputCount; u += 1) {
      const symIdx = outSymIndices[u];
      if (!evaluator.evalSymbolFast(symIdx)) return undefined;
      const expVal = symValues[symIdx];
      const expKind = symKinds[symIdx];
      const expFlags = symFlags[symIdx];
      const expScale = symScales[symIdx];
      const outVal = outValues[u];
      const outKind = outKinds[u];
      const isExact =
        (expFlags & DENSE_FLAG_EXACT) !== 0 ||
        (expKind === NUMERIC_KIND_INT && outKind === NUMERIC_KIND_NONE) ||
        (outKind === NUMERIC_KIND_INT && expKind === NUMERIC_KIND_NONE);
      if (
        !numbersMatchFast(
          outVal,
          expVal,
          isExact ? COMPARISON_PURPOSE_EXACT_COPY : COMPARISON_PURPOSE_FORMULA,
          outKind,
          expKind,
          expScale,
        )
      ) {
        return undefined;
      }
    }
  }

  // 5. Check O(1) independent reference cases.
  let refChecked = 0;
  const refIndex = ctx.referenceIndex;
  if (refIndex.kind === 'indexed' && refIndex.hasLegacyCases) {
    const legacyKey = legacyReferenceKeyForPackedRow(ctx, rootValues);
    const matches = refIndex.byKey.get(legacyKey);
    if (matches !== undefined) {
      for (let m = 0; m < matches.length; m += 1) {
        const reference = matches[m].reference;
        if ('kind' in reference) continue;
        let boundIssues = refIndex.boundIssuesCache.get(reference);
        if (boundIssues === undefined) {
          boundIssues = staticBoundReferenceIssues(ctx, reference);
          refIndex.boundIssuesCache.set(reference, boundIssues);
        }
        if (boundIssues.length > 0) return undefined;
        for (let e = 0; e < reference.expected.length; e += 1) {
          const expected = reference.expected[e];
          const graph = evaluator.graphs.get(expected.symbolId);
          const obsIdx = plan.obsIndexBySymbolId.get(expected.symbolId);
          if (
            !graph ||
            obsIdx === undefined ||
            graph.definition.kind !== 'formula'
          ) {
            return undefined;
          }
          const rootNodeIdx = evaluator.nodeIndexOf(
            graph.symbol.id,
            graph.symbol.valueTree.rootKey,
          );
          if (rootNodeIdx < 0 || !evaluator.evalNodeFast(rootNodeIdx)) {
            return undefined;
          }
          const fVal = nodeValues[rootNodeIdx];
          const fKind = nodeKinds[rootNodeIdx];
          const oVal = obsValues[obsIdx];
          const oKind = obsKinds[obsIdx];
          const eKind = numericKindToCode(expected.numericKind);
          const tolerance = expected.tolerance ?? reference.tolerance;
          if (
            !numbersMatchFast(
              fVal,
              expected.value,
              COMPARISON_PURPOSE_REFERENCE,
              fKind,
              eKind,
              Number.NaN,
              tolerance,
            )
          ) {
            return undefined;
          }
          if (
            oKind !== NUMERIC_KIND_NONE &&
            fKind !== NUMERIC_KIND_NONE &&
            oKind !== fKind
          ) {
            return undefined;
          }
          const requireExactInt =
            fKind === NUMERIC_KIND_INT &&
            oKind === NUMERIC_KIND_NONE &&
            eKind === NUMERIC_KIND_INT;
          if (
            !numbersMatchFast(
              oVal,
              expected.value,
              requireExactInt
                ? COMPARISON_PURPOSE_EXACT_COPY
                : COMPARISON_PURPOSE_REFERENCE,
              oKind,
              eKind,
              Number.NaN,
              tolerance,
            )
          ) {
            return undefined;
          }
          refChecked += 1;
        }
      }
    }
  }

  return {
    ok: true,
    numericPolicy,
    checks: {
      executionValidity: { status: 'passed' },
      inputConsistency: makePassingCheck(plan.inputCount, plan.inputCacheCount),
      constantConsistency: makePassingCheck(
        plan.constantCount,
        plan.constantCacheCount,
      ),
      formulaConsistency: makePassingCheck(
        plan.formulaCount,
        plan.formulaCacheCount,
      ),
      outputConsistency: {
        status: plan.outputCount > 0 ? 'passed' : 'not_applicable',
        counts: {
          checked: plan.outputCount,
          passed: plan.outputCount,
          failed: 0,
        },
      },
      sourceToDocumentConsistency: { status: 'passed' },
      independentReferenceAgreement: {
        status: refChecked > 0 ? 'passed' : 'not_applicable',
        counts: { checked: refChecked, passed: refChecked, failed: 0 },
      },
    },
    diagnostics: [],
  };
};

const verifyPackedFastProtocol2 = (
  ctx: PreparedExecutionContext,
  snapshot: SnapshottedPackedRowDelta,
): VerificationReport | undefined => {
  const { evaluator, densePlan: plan } = ctx;
  evaluator.beginDenseRow();
  evaluator.paramValues.set(plan.paramValuesScratch);
  evaluator.paramKinds.set(plan.paramKindsScratch);
  if (snapshot.hasSnapshottedRootBindings) {
    evaluator.rootBindingValues.set(plan.rootBindingValuesScratch);
    evaluator.rootBindingKinds.set(plan.rootBindingKindsScratch);
  } else {
    const paramValues = evaluator.paramValues;
    const paramKinds = evaluator.paramKinds;
    const rootVals = evaluator.rootBindingValues;
    const rootKinds = evaluator.rootBindingKinds;
    const rootPlans = plan.rootBindings;
    for (let p = 0; p < rootPlans.length; p += 1) {
      const rp = rootPlans[p];
      if (rp.isBaseEntrySupplied) {
        rootVals[p] = paramValues[rp.paramSlot];
        rootKinds[p] = paramKinds[rp.paramSlot];
      } else {
        rootVals[p] = rp.baseValue;
        rootKinds[p] = rp.baseKind;
      }
    }
  }
  return verifyDenseProtocol2Loaded(
    ctx,
    plan.obsValuesScratch,
    plan.obsKindsScratch,
    snapshot.hasAuthoringOutputs ? plan.outValuesScratch : undefined,
    snapshot.hasAuthoringOutputs ? plan.outKindsScratch : undefined,
    plan.rootValuesScratch,
  );
};

const tryVerifyBoundRowFast = (
  ctx: PreparedExecutionContext,
  rowState: PreparedRowState,
): VerificationReport | undefined => {
  const plan = ctx.densePlan;
  if (
    rowState.isBase ||
    !plan.canRunFastProtocol2 ||
    rowState.operationObservations !== undefined ||
    rowState.symbolResultsOverride !== undefined ||
    rowState.nodeResultsOverride !== undefined ||
    rowState.hasExplicitSymbolLiterals === true
  ) {
    return undefined;
  }
  const { evaluator } = ctx;
  evaluator.beginDenseRow();
  const paramValues = evaluator.paramValues;
  const paramKinds = evaluator.paramKinds;
  const offsets = plan.invParamSlotOffsets;
  const invCount = plan.invParamNames.length;
  let rootValues: number[] | undefined;

  for (let k = 0; k < invCount; k += 1) {
    const invState = rowState.invocations[k];
    const names = plan.invParamNames[k];
    const resolved = invState.resolvedInputs;
    if (
      Object.keys(resolved).length !== names.length ||
      invState.inputBindings.length !== names.length
    ) {
      return undefined;
    }
    let slot = offsets[k];
    if (k === plan.rootInvIndex) {
      if (Object.keys(rowState.entry.resolvedInputs).length !== names.length) {
        return undefined;
      }
      rootValues = new Array<number>(names.length);
    }
    for (let p = 0; p < names.length; p += 1) {
      const name = names[p];
      if (!Object.hasOwn(resolved, name)) return undefined;
      const val = resolved[name];
      const kind = numericKindToCode(
        k === plan.rootInvIndex
          ? (resolvedInputKind(invState, name) ??
              resolvedInputKind(rowState.entry, name))
          : resolvedInputKind(invState, name),
      );
      paramValues[slot] = val;
      paramKinds[slot] = kind;
      if (k === plan.rootInvIndex && rootValues !== undefined) {
        rootValues[p] = val;
      }
      slot += 1;
    }
  }
  if (rootValues === undefined) return undefined;

  const rootInvState = rowState.invocations[plan.rootInvIndex];
  const rootVals = evaluator.rootBindingValues;
  const rootKinds = evaluator.rootBindingKinds;
  const rootNames = plan.invParamNames[plan.rootInvIndex];
  for (let p = 0; p < rootNames.length; p += 1) {
    const binding = rootInvState.bindingsByName.get(rootNames[p]);
    if (
      !binding ||
      (binding.kind !== 'entrySupplied' && binding.kind !== 'parsedDefault')
    ) {
      return undefined;
    }
    rootVals[p] = binding.value;
    rootKinds[p] = numericKindToCode(binding.numericKind);
  }

  const obsCount = plan.obsSymbolIds.length;
  const obsValues = new Array<number>(obsCount);
  const obsKinds = new Uint8Array(obsCount);
  for (let o = 0; o < obsCount; o += 1) {
    const obs = rowState.observationsBySymbolId.get(plan.obsSymbolIds[o]);
    if (!obs) return undefined;
    obsValues[o] = obs.value;
    obsKinds[o] = numericKindToCode(obs.numericKind);
  }

  let outValues: number[] | undefined;
  let outKinds: Uint8Array | undefined;
  if (plan.hasAuthoring) {
    if (rowState.outputs.length !== plan.outputCount) return undefined;
    outValues = new Array<number>(plan.outputCount);
    outKinds = new Uint8Array(plan.outputCount);
    for (let u = 0; u < plan.outputCount; u += 1) {
      const out = rowState.outputs[u];
      outValues[u] = out.value;
      outKinds[u] = numericKindToCode(out.numericKind);
    }
  }

  return verifyDenseProtocol2Loaded(
    ctx,
    obsValues,
    obsKinds,
    outValues,
    outKinds,
    rootValues,
  );
};

const verifyBoundRow = (
  ctx: PreparedExecutionContext,
  rowState: PreparedRowState,
): VerificationReport => {
  const fastReport = tryVerifyBoundRowFast(ctx, rowState);
  if (fastReport !== undefined) {
    return fastReport;
  }
  const { evaluator } = ctx;
  evaluator.bindRow(rowState.overlay);
  try {
    const source = verifyDefinitions(ctx, rowState);
    const outputs = verifyOutputs(rowState, evaluator);
    const reference = verifyReferences(ctx, rowState);
    const sourcePassed =
      Object.values(source.checks).every(
        (check) => check.status !== 'failed',
      ) && outputs.check.status !== 'failed';
    const diagnostics = uniqueDiagnostics([
      ...source.diagnostics,
      ...outputs.diagnostics,
      ...reference.diagnostics,
    ]);
    const { externalResultConsistency, ...sourceChecks } = source.checks;

    return VerificationReportSchema.parse({
      ok: sourcePassed && reference.check.status !== 'failed',
      ...(!ctx.hasExternal
        ? {}
        : {
            verificationVersion: '2',
            executionBinding: rowExecutionBinding(ctx, rowState),
            externalCoverage: {
              calls: ctx.externalCallsList.length,
              results: ctx.externalReferenceSlots.length,
              algorithmVerification: 'excluded',
            },
            externalReferenceCoverage: reference.externalReferenceCoverage,
          }),
      numericPolicy,
      checks: {
        executionValidity: { status: 'passed' },
        ...sourceChecks,
        ...(ctx.hasExternal ? { externalResultConsistency } : {}),
        outputConsistency: outputs.check,
        sourceToDocumentConsistency: {
          status: sourcePassed ? 'passed' : 'failed',
        },
        independentReferenceAgreement: reference.check,
      },
      diagnostics,
    });
  } finally {
    evaluator.resetRow();
  }
};

export const prepareExecutionVerifier = (
  baseExecution: ExecutionPayload,
  options?: PrepareExecutionVerifierOptions,
): PreparedExecutionVerifier => {
  let validatedExecution: ExecutionPayload;
  if (
    typeof baseExecution === 'object' &&
    baseExecution !== null &&
    validatedFrozenExecutions.has(baseExecution)
  ) {
    validatedExecution = baseExecution;
  } else {
    const parsedExecution = ExecutionPayloadSchema.safeParse(baseExecution);
    if (!parsedExecution.success) {
      const invalidReport = reportForInvalidExecution(
        issuesToDiagnostics({
          check: 'executionValidity',
          input: baseExecution,
          issues: parsedExecution.error.issues,
          stage: 'contract',
        }),
      );
      return {
        ok: false,
        invalidReport: structuredClone(invalidReport),
        verifyBase: () => structuredClone(invalidReport),
        verifyRow: () => structuredClone(invalidReport),
        verifyPackedRow: () => structuredClone(invalidReport),
      };
    }
    validatedExecution = parsedExecution.data;
  }

  const ctx = buildPreparedExecutionContext(
    validatedExecution,
    options?.referenceCases,
  );

  const verifyObjectRow = (rowDelta: BatchRowDelta): VerificationReport => {
    const parsed = BatchRowDeltaSchema.safeParse(rowDelta);
    if (!parsed.success) {
      return reportForInvalidExecution(
        issuesToDiagnostics({
          check: 'executionValidity',
          definitionSource: ctx.execution,
          input: rowDelta,
          issues: parsed.error.issues,
          stage: 'contract',
        }),
      );
    }
    const bound = bindAndValidateRowDelta(ctx, parsed.data);
    if (!bound.ok) {
      return reportForInvalidExecution(
        issuesToDiagnostics({
          check: 'executionValidity',
          definitionSource: ctx.execution,
          input: parsed.data,
          issues: bound.issues,
          stage: 'contract',
        }),
      );
    }
    return verifyBoundRow(ctx, bound.rowState);
  };

  let activeVerification = false;
  const reentrantVerificationReport = (): VerificationReport =>
    reportForInvalidExecution([
      {
        code: 'REENTRANT_VERIFICATION',
        message:
          'Re-entrant verification calls on the same prepared verifier are not allowed',
        stage: 'contract',
        check: 'executionValidity',
      },
    ]);

  return {
    ok: true,
    verifyBase: () => {
      if (activeVerification) return reentrantVerificationReport();
      activeVerification = true;
      try {
        return verifyBoundRow(ctx, buildBaseRowState(ctx));
      } finally {
        activeVerification = false;
      }
    },
    verifyRow: (rowDelta: BatchRowDelta): VerificationReport => {
      if (activeVerification) return reentrantVerificationReport();
      activeVerification = true;
      try {
        return verifyObjectRow(rowDelta);
      } finally {
        activeVerification = false;
      }
    },
    verifyPackedRow: (packedDelta: PackedBatchRowDelta): VerificationReport => {
      if (activeVerification) return reentrantVerificationReport();
      activeVerification = true;
      try {
        const validated = validatePackedRowDeltaFast(ctx, packedDelta);
        if (!validated.ok) {
          const schemaParsed = PackedBatchRowDeltaSchema.safeParse(packedDelta);
          if (!schemaParsed.success) {
            return reportForInvalidExecution(
              issuesToDiagnostics({
                check: 'executionValidity',
                definitionSource: ctx.execution,
                input: packedDelta,
                issues: schemaParsed.error.issues,
                stage: 'contract',
              }),
            );
          }
          return reportForInvalidExecution([
            {
              code: validated.code,
              message: `${validated.path.map(String).join('.') || '$'}: ${validated.message}`,
              stage: 'contract',
              check: 'executionValidity',
            },
          ]);
        }
        if (ctx.densePlan.canRunFastProtocol2) {
          const fastReport = verifyPackedFastProtocol2(ctx, validated.snapshot);
          if (fastReport !== undefined) {
            return fastReport;
          }
        }
        // Fallback for Protocol 3/4/5, base structural failures, or any failing check:
        // expand to canonical BatchRowDelta from the single-read snapshot and
        // execute the full diagnostic pipeline.
        return verifyObjectRow(unpackPackedRowDelta(ctx, validated.snapshot));
      } finally {
        activeVerification = false;
      }
    },
  };
};

export const verifyExecution: VerifyExecution = (input): VerificationReport => {
  const boundary = VerificationBoundarySchema.safeParse(input);
  if (!boundary.success) {
    return reportForInvalidExecution(
      issuesToDiagnostics({
        check: 'executionValidity',
        input,
        issues: boundary.error.issues,
        stage: 'contract',
      }),
    );
  }
  const verifier = prepareExecutionVerifier(
    boundary.data.execution as ExecutionPayload,
    boundary.data.referenceCases === undefined
      ? undefined
      : {
          referenceCases: boundary.data
            .referenceCases as readonly ReferenceCase[],
        },
  );
  return verifier.verifyBase();
};

export type { ReferenceCase };
