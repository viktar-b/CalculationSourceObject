import { readFileSync } from 'node:fs';
import {
  type BatchRowDelta,
  type CalculationDefinition,
  contractIssuesToDiagnostics,
  DiagnosticSchema,
  type ExecutionPayload,
  type InputBinding,
  NUMERIC_POLICY_ID,
  type PackedBatchRowDelta,
  type PreparedExecutionVerifier,
  parseExecutionResponse,
  prepareExecutionVerifier,
  type ReferenceCase,
  type VerificationReport,
} from '@cs-object/core';
import { z } from 'zod';
import { sha256 } from './assets.ts';
import { HttpError } from './dev-errors.ts';
import type {
  BatchOnError,
  BatchRowError,
  BatchRowInput,
  ParsedDevBatchRequest,
} from './dev-http.ts';
import {
  buildCanonicalExecutionKey,
  type CachedVerifiedRow,
  type CacheOutcome,
  resolveCanonicalInputs,
  type VerifiedRowCache,
} from './execution-cache.ts';
import { floatTokenPattern, stringifyInputJson } from './json.ts';
import {
  DEFAULT_BATCH_TIMEOUT_MS,
  type PythonNdjsonStreamResult,
  runPythonNdjsonStream,
} from './python-process.ts';
import { captureReference } from './reference.ts';
import { parseStrictJson } from './strict-json.ts';

export const COLLECTABLE_ROW_ERROR_CODES = new Set<string>([
  'INPUT_OUT_OF_RANGE',
  'INPUT_CHOICE_INVALID',
  'INPUT_PRECONDITION_FAILED',
  'EXECUTION_FAILED',
  'NON_FINITE_VALUE',
  'EXTERNAL_EXECUTION_FAILED',
]);

const DiagnosticsListSchema = z.array(DiagnosticSchema).min(1);

export interface BatchWorkerRequest {
  readonly sourcePath: string;
  readonly functionName: string;
  readonly projectRoot?: string;
  readonly stdinPayload: string;
  readonly timeoutMs?: number;
  readonly signal: AbortSignal;
  readonly onLine: (line: string) => void;
}

export type BatchWorkerSpawner = (
  request: BatchWorkerRequest,
) => Promise<PythonNdjsonStreamResult>;

export interface DevBatchSummary {
  readonly total: number;
  readonly succeeded: number;
  readonly failed: number;
  readonly sourceClosureHash: string;
  readonly verification: {
    readonly status: 'passed' | 'not_applicable';
    readonly numericPolicy: typeof NUMERIC_POLICY_ID;
    readonly formulaConsistency?: VerificationReport['checks']['formulaConsistency']['status'];
    readonly externalCoverage?: VerificationReport['externalCoverage'];
  };
  readonly independentReferenceAgreement: {
    readonly status: 'passed' | 'not_applicable';
    readonly matched: number;
  };
}

export interface DevBatchResponse {
  readonly columns: readonly string[];
  readonly rows: (number[] | null)[];
  readonly errors: BatchRowError[];
  readonly summary: DevBatchSummary;
}

export interface ExecuteDevBatchOptions {
  readonly sourcePath: string;
  readonly functionName: string;
  readonly projectRoot?: string;
  readonly referencePath?: string;
  readonly executionTimeoutMs?: number;
  readonly definition: CalculationDefinition;
  readonly request: ParsedDevBatchRequest;
  readonly signal?: AbortSignal;
  readonly onClearCachedDefinition?: () => void;
  readonly spawnBatchWorker?: BatchWorkerSpawner;
  readonly rowCache?: VerifiedRowCache;
  readonly cacheScopeId?: string;
  readonly runtimeVersion?: string;
  readonly onCacheStatus?: (status: CacheOutcome) => void;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasExactKeys(
  record: Record<string, unknown>,
  allowed: readonly string[],
): boolean {
  const keys = Object.keys(record);
  return (
    keys.length === allowed.length &&
    allowed.every((key) => Object.hasOwn(record, key))
  );
}

export function serializeBatchStdinPayload(
  rows: readonly BatchRowInput[],
  onError: BatchOnError,
): string {
  const serializedRows = rows.map(
    (item) =>
      `{"row":${item.row},"inputs":${stringifyInputJson(item.inputs, item.inputTokens)},"inputTokens":${JSON.stringify(item.inputTokens)}}`,
  );
  return `{"rows":[${serializedRows.join(',')}],"onError":${JSON.stringify(onError)}}`;
}

export const defaultBatchWorkerSpawner: BatchWorkerSpawner = (request) =>
  runPythonNdjsonStream({
    command: 'execute-batch',
    args: [
      request.sourcePath,
      '--function',
      request.functionName,
      ...(request.projectRoot ? ['--project-root', request.projectRoot] : []),
      '--supported-execution-protocol',
      '4',
      '--supported-execution-protocol',
      '5',
      '--delta-format',
      'packed',
    ],
    stdinPayload: request.stdinPayload,
    timeout: request.timeoutMs ?? DEFAULT_BATCH_TIMEOUT_MS,
    killSignal: 'SIGKILL',
    signal: request.signal,
    onLine: request.onLine,
  });

function tokenNumericKind(token: string): 'int' | 'float' {
  return floatTokenPattern.test(token) ? 'float' : 'int';
}

function verifyDispatchedRootInputs({
  definitionInputs,
  dispatchedRow,
  resolvedInputs,
  resolvedInputKinds,
  inputBindings,
  baseSuppliedKeys,
}: {
  readonly definitionInputs: CalculationDefinition['inputs'];
  readonly dispatchedRow: BatchRowInput;
  readonly resolvedInputs: Readonly<Record<string, number>>;
  readonly resolvedInputKinds:
    | Readonly<Record<string, 'int' | 'float'>>
    | undefined;
  readonly inputBindings: readonly InputBinding[] | undefined;
  readonly baseSuppliedKeys: ReadonlySet<string> | undefined;
}): string | undefined {
  if (Object.keys(resolvedInputs).length !== definitionInputs.length) {
    return 'Returned root resolvedInputs parameter set does not match calculation definition';
  }
  let bindingsByName: Map<string, InputBinding> | undefined;
  if (inputBindings !== undefined) {
    if (inputBindings.length !== definitionInputs.length) {
      return 'Returned root inputBindings count does not match calculation definition';
    }
    bindingsByName = new Map<string, InputBinding>();
    for (const binding of inputBindings) {
      if (bindingsByName.has(binding.parameterName)) {
        return `Returned root inputBindings contains duplicate parameter ${binding.parameterName}`;
      }
      bindingsByName.set(binding.parameterName, binding);
    }
  } else {
    const suppliedNames = Object.keys(dispatchedRow.inputs);
    if (
      baseSuppliedKeys === undefined ||
      suppliedNames.length !== baseSuppliedKeys.size ||
      !suppliedNames.every((name) => baseSuppliedKeys.has(name))
    ) {
      return 'Delta row omitted root inputBindings despite a changed supplied-parameter subset';
    }
  }

  for (const defInput of definitionInputs) {
    const { name } = defInput;
    if (!Object.hasOwn(resolvedInputs, name)) {
      return `Returned root resolvedInputs omitted parameter ${name}`;
    }
    const isSupplied = Object.hasOwn(dispatchedRow.inputs, name);
    const expectedValue = isSupplied
      ? dispatchedRow.inputs[name]
      : defInput.default;
    if (
      expectedValue === undefined ||
      !Object.is(resolvedInputs[name], expectedValue)
    ) {
      return `Returned root resolvedInputs[${name}] does not match dispatched row input`;
    }
    let expectedKind: 'int' | 'float' | undefined;
    if (isSupplied) {
      if (!Object.hasOwn(dispatchedRow.inputTokens, name)) {
        return `Dispatched row is missing raw numeric token for parameter ${name}`;
      }
      expectedKind = tokenNumericKind(dispatchedRow.inputTokens[name]);
    } else {
      expectedKind = defInput.defaultNumericKind;
    }
    if (expectedKind !== undefined) {
      const actualKind =
        resolvedInputKinds !== undefined &&
        Object.hasOwn(resolvedInputKinds, name)
          ? resolvedInputKinds[name]
          : undefined;
      if (actualKind !== expectedKind) {
        return `Returned root resolvedInputKinds[${name}] does not match dispatched row numeric kind`;
      }
    }
    if (bindingsByName !== undefined) {
      const binding = bindingsByName.get(name);
      if (!binding) {
        return `Returned root inputBindings omitted parameter ${name}`;
      }
      const expectedBindingKind = isSupplied
        ? 'entrySupplied'
        : 'parsedDefault';
      if (binding.kind !== expectedBindingKind) {
        return `Returned root inputBindings[${name}] kind does not match dispatched row`;
      }
      if (!Object.is(binding.value, expectedValue)) {
        return `Returned root inputBindings[${name}] value does not match dispatched row`;
      }
      if (expectedKind !== undefined && binding.numericKind !== expectedKind) {
        return `Returned root inputBindings[${name}] numericKind does not match dispatched row`;
      }
    }
  }
  return undefined;
}

interface PackedRootInputSpec {
  readonly name: string;
  readonly pos: number;
  readonly defaultVal: number | undefined;
  readonly defaultKind: 'int' | 'float' | undefined;
}

function verifyDispatchedPackedRootInputs({
  rootSpecs,
  dispatchedRow,
  rootValues,
  rootKinds,
  inputBindings,
  baseSuppliedKeys,
}: {
  readonly rootSpecs: readonly PackedRootInputSpec[];
  readonly dispatchedRow: BatchRowInput;
  readonly rootValues: readonly number[];
  readonly rootKinds: string;
  readonly inputBindings: readonly InputBinding[] | undefined;
  readonly baseSuppliedKeys: ReadonlySet<string> | undefined;
}): string | undefined {
  if (
    rootValues.length !== rootSpecs.length ||
    rootKinds.length !== rootSpecs.length
  ) {
    return 'Returned root resolvedInputs parameter set does not match calculation definition';
  }
  let bindingsByName: Map<string, InputBinding> | undefined;
  if (inputBindings !== undefined) {
    if (inputBindings.length !== rootSpecs.length) {
      return 'Returned root inputBindings count does not match calculation definition';
    }
    bindingsByName = new Map<string, InputBinding>();
    for (const binding of inputBindings) {
      if (bindingsByName.has(binding.parameterName)) {
        return `Returned root inputBindings contains duplicate parameter ${binding.parameterName}`;
      }
      bindingsByName.set(binding.parameterName, binding);
    }
  } else {
    const suppliedNames = Object.keys(dispatchedRow.inputs);
    if (
      baseSuppliedKeys === undefined ||
      suppliedNames.length !== baseSuppliedKeys.size ||
      !suppliedNames.every((name) => baseSuppliedKeys.has(name))
    ) {
      return 'Delta row omitted root inputBindings despite a changed supplied-parameter subset';
    }
  }

  for (let i = 0; i < rootSpecs.length; i += 1) {
    const spec = rootSpecs[i];
    const { name, pos } = spec;
    const isSupplied = Object.hasOwn(dispatchedRow.inputs, name);
    const expectedValue = isSupplied
      ? dispatchedRow.inputs[name]
      : spec.defaultVal;
    if (
      expectedValue === undefined ||
      !Object.is(rootValues[pos], expectedValue)
    ) {
      return `Returned root resolvedInputs[${name}] does not match dispatched row input`;
    }
    let expectedKind: 'int' | 'float' | undefined;
    if (isSupplied) {
      if (!Object.hasOwn(dispatchedRow.inputTokens, name)) {
        return `Dispatched row is missing raw numeric token for parameter ${name}`;
      }
      expectedKind = tokenNumericKind(dispatchedRow.inputTokens[name]);
    } else {
      expectedKind = spec.defaultKind;
    }
    if (expectedKind !== undefined) {
      const kc = rootKinds.charCodeAt(pos);
      const actualKind =
        kc === 0x69 ? 'int' : kc === 0x66 ? 'float' : undefined;
      if (actualKind !== expectedKind) {
        return `Returned root resolvedInputKinds[${name}] does not match dispatched row numeric kind`;
      }
    }
    if (bindingsByName !== undefined) {
      const binding = bindingsByName.get(name);
      if (!binding) {
        return `Returned root inputBindings omitted parameter ${name}`;
      }
      const expectedBindingKind = isSupplied
        ? 'entrySupplied'
        : 'parsedDefault';
      if (binding.kind !== expectedBindingKind) {
        return `Returned root inputBindings[${name}] kind does not match dispatched row`;
      }
      if (!Object.is(binding.value, expectedValue)) {
        return `Returned root inputBindings[${name}] value does not match dispatched row`;
      }
      if (expectedKind !== undefined && binding.numericKind !== expectedKind) {
        return `Returned root inputBindings[${name}] numericKind does not match dispatched row`;
      }
    }
  }
  return undefined;
}

function extractRequestedOutputs(
  outputs: readonly { invocationId: string; name: string; value: number }[],
  rootInvocationId: string,
  requestedColumns: readonly string[],
): number[] | undefined {
  const byName = new Map<string, number>();
  for (const output of outputs) {
    if (output.invocationId === rootInvocationId) {
      byName.set(output.name, output.value);
    }
  }
  const values: number[] = new Array(requestedColumns.length);
  for (let i = 0; i < requestedColumns.length; i += 1) {
    const column = requestedColumns[i];
    if (!byName.has(column)) return undefined;
    values[i] = byName.get(column) as number;
  }
  return values;
}

function extractAllRootOutputs(
  outputs: readonly { invocationId: string; name: string; value: number }[],
  rootInvocationId: string,
): Record<string, number> {
  const byName: Record<string, number> = Object.create(null);
  for (const output of outputs) {
    if (output.invocationId === rootInvocationId) {
      byName[output.name] = output.value;
    }
  }
  return byName;
}

function computeReferenceHash(
  referencePath: string | undefined,
): string | undefined | null {
  if (referencePath === undefined) return undefined;
  try {
    return sha256(readFileSync(referencePath));
  } catch {
    return null;
  }
}

export async function executeDevBatch(
  options: ExecuteDevBatchOptions,
): Promise<DevBatchResponse> {
  const { definition, request } = options;

  if (request.validRows.length === 0) {
    const errors = [...request.prevalidationErrors].sort(
      (left, right) => left.row - right.row,
    );
    return {
      columns: [...request.outputColumns],
      rows: Array.from({ length: request.totalRows }, () => null),
      errors,
      summary: {
        total: request.totalRows,
        succeeded: 0,
        failed: errors.length,
        sourceClosureHash: definition.sourceClosureHash,
        verification: {
          status: 'not_applicable',
          numericPolicy: NUMERIC_POLICY_ID,
        },
        independentReferenceAgreement: {
          status: 'not_applicable',
          matched: 0,
        },
      },
    };
  }

  const outputRows: (number[] | null)[] = Array.from(
    { length: request.totalRows },
    () => null,
  );
  const errorsByRow = new Map<number, BatchRowError>(
    request.prevalidationErrors.map((item) => [item.row, item]),
  );

  let baseExternalCoverage: VerificationReport['externalCoverage'];
  let baseFormulaConsistencyStatus:
    | VerificationReport['checks']['formulaConsistency']['status']
    | undefined;
  let referenceMatchedCount = 0;
  let succeededCount = 0;
  let cachedHitCount = 0;

  let rowsToDispatch: readonly BatchRowInput[] = request.validRows;
  let groupByRepresentativeRow:
    | Map<number, { readonly rowIndices: number[]; readonly cacheKey: string }>
    | undefined;
  let pendingVerifiedCacheEntries: Map<string, CachedVerifiedRow> | undefined;

  if (options.rowCache !== undefined) {
    const referenceHash = computeReferenceHash(options.referencePath);
    if (referenceHash !== null) {
      const scopeId =
        options.cacheScopeId ?? `${options.sourcePath}:${options.functionName}`;
      const missGroups = new Map<
        string,
        {
          readonly representative: BatchRowInput;
          readonly rowIndices: number[];
          readonly cacheKey: string;
        }
      >();
      groupByRepresentativeRow = new Map();
      pendingVerifiedCacheEntries = new Map();

      for (const row of request.validRows) {
        const resolved = resolveCanonicalInputs(
          definition,
          row.inputs,
          row.inputTokens,
        );
        const cacheKey = buildCanonicalExecutionKey({
          scopeId,
          sourceClosureHash: definition.sourceClosureHash,
          runtimeVersion: options.runtimeVersion,
          canonicalInputSignature: resolved.signature,
          ...(referenceHash === undefined ? {} : { referenceHash }),
        });
        const cached = options.rowCache.get(cacheKey);
        if (
          cached !== undefined &&
          request.outputColumns.every((column) =>
            Object.hasOwn(cached.outputs, column),
          )
        ) {
          outputRows[row.row] = request.outputColumns.map(
            (column) => cached.outputs[column],
          );
          succeededCount += 1;
          cachedHitCount += 1;
          if (cached.matchedReference) {
            referenceMatchedCount += 1;
          }
          if (
            cached.externalCoverage !== undefined &&
            baseExternalCoverage === undefined
          ) {
            baseExternalCoverage = cached.externalCoverage;
          }
          if (
            cached.formulaConsistency !== undefined &&
            baseFormulaConsistencyStatus === undefined
          ) {
            baseFormulaConsistencyStatus = cached.formulaConsistency;
          }
          continue;
        }
        const existingGroup = missGroups.get(cacheKey);
        if (existingGroup !== undefined) {
          existingGroup.rowIndices.push(row.row);
        } else {
          const group = {
            representative: row,
            rowIndices: [row.row],
            cacheKey,
          };
          missGroups.set(cacheKey, group);
          groupByRepresentativeRow.set(row.row, group);
        }
      }

      rowsToDispatch = [...missGroups.values()].map(
        (group) => group.representative,
      );

      if (rowsToDispatch.length === 0) {
        options.onCacheStatus?.('hit');
        const errors = [...errorsByRow.values()].sort(
          (left, right) => left.row - right.row,
        );
        return {
          columns: [...request.outputColumns],
          rows: outputRows,
          errors,
          summary: {
            total: request.totalRows,
            succeeded: succeededCount,
            failed: errors.length,
            sourceClosureHash: definition.sourceClosureHash,
            verification: {
              status: succeededCount > 0 ? 'passed' : 'not_applicable',
              numericPolicy: NUMERIC_POLICY_ID,
              ...(baseExternalCoverage === undefined
                ? {}
                : {
                    ...(baseFormulaConsistencyStatus === undefined
                      ? {}
                      : { formulaConsistency: baseFormulaConsistencyStatus }),
                    externalCoverage: baseExternalCoverage,
                  }),
            },
            independentReferenceAgreement: {
              status: referenceMatchedCount > 0 ? 'passed' : 'not_applicable',
              matched: referenceMatchedCount,
            },
          },
        };
      }
    }
  }

  const dispatchedByRow = new Map<number, BatchRowInput>(
    rowsToDispatch.map((item) => [item.row, item]),
  );
  const receivedRows = new Set<number>();

  let headerSeen = false;
  let doneSeen = false;
  let doneUnchanged = false;
  let verifier: PreparedExecutionVerifier | undefined;
  let baseExecution: ExecutionPayload | undefined;
  let baseSuppliedKeys: ReadonlySet<string> | undefined;
  let baseRootInvIndex = -1;
  let packedRootInputSpecs: readonly PackedRootInputSpec[] | undefined;
  let packedOutputIndices: Int32Array | undefined;
  let packedAllRootOutputs:
    | readonly { readonly name: string; readonly idx: number }[]
    | undefined;
  let protocolError: HttpError | undefined;

  const recordVerifiedRow = (
    rowIndex: number,
    rowValues: number[],
    allRootOutputs: Record<string, number> | undefined,
    report: VerificationReport,
  ): void => {
    const group = groupByRepresentativeRow?.get(rowIndex);
    const targetIndices = group ? group.rowIndices : [rowIndex];
    const matchedRef =
      report.checks.independentReferenceAgreement.status === 'passed';
    for (const targetIndex of targetIndices) {
      outputRows[targetIndex] =
        targetIndex === rowIndex ? rowValues : [...rowValues];
      succeededCount += 1;
      if (matchedRef) {
        referenceMatchedCount += 1;
      }
    }
    if (
      group !== undefined &&
      pendingVerifiedCacheEntries !== undefined &&
      allRootOutputs !== undefined
    ) {
      pendingVerifiedCacheEntries.set(group.cacheKey, {
        outputs: allRootOutputs,
        matchedReference: matchedRef,
        formulaConsistency: report.checks.formulaConsistency.status,
        ...(report.externalCoverage === undefined
          ? {}
          : { externalCoverage: report.externalCoverage }),
      });
    }
  };

  const workerAbort = new AbortController();
  const failWorker = (error: HttpError) => {
    if (!protocolError) {
      protocolError = error;
      workerAbort.abort(error);
    }
  };

  const onParentAbort = () => {
    workerAbort.abort(options.signal?.reason ?? new Error('Batch aborted'));
  };

  const claimRowIndex = (rawRow: unknown): number | undefined => {
    if (
      typeof rawRow !== 'number' ||
      !Number.isInteger(rawRow) ||
      !dispatchedByRow.has(rawRow) ||
      receivedRows.has(rawRow)
    ) {
      failWorker(
        new HttpError(
          422,
          'Python batch worker returned an unknown or duplicate row index',
        ),
      );
      return undefined;
    }
    receivedRows.add(rawRow);
    return rawRow;
  };

  const handleLine = (rawLine: string): void => {
    if (protocolError) return;
    let frame: unknown;
    try {
      frame = parseStrictJson(rawLine);
    } catch (error) {
      failWorker(
        new HttpError(
          422,
          error instanceof Error
            ? `Invalid batch frame JSON: ${error.message}`
            : 'Invalid batch frame JSON',
        ),
      );
      return;
    }
    if (!isPlainRecord(frame) || typeof frame.kind !== 'string') {
      failWorker(new HttpError(422, 'Invalid batch frame structure'));
      return;
    }
    if (doneSeen) {
      failWorker(
        new HttpError(422, 'Unexpected batch frame received after completion'),
      );
      return;
    }

    switch (frame.kind) {
      case 'error': {
        const parsedDiagnostics = DiagnosticsListSchema.safeParse(
          frame.diagnostics,
        );
        const diagnostics = parsedDiagnostics.success
          ? parsedDiagnostics.data
          : [
              {
                code: 'BATCH_WORKER_FAILED',
                stage: 'execution' as const,
                message: 'Python batch worker failed',
              },
            ];
        if (diagnostics.some((d) => d.stage === 'source')) {
          options.onClearCachedDefinition?.();
        }
        const isPreHeaderUsage =
          !headerSeen && diagnostics.every((d) => d.stage === 'usage');
        failWorker(
          new HttpError(
            isPreHeaderUsage ? 400 : 422,
            isPreHeaderUsage
              ? 'Invalid calculation inputs'
              : 'Calculation failed verification',
            diagnostics,
          ),
        );
        return;
      }

      case 'header': {
        if (headerSeen) {
          failWorker(new HttpError(422, 'Duplicate batch header frame'));
          return;
        }
        if (
          !hasExactKeys(frame, ['kind', 'sourceClosureHash']) ||
          typeof frame.sourceClosureHash !== 'string'
        ) {
          failWorker(new HttpError(422, 'Invalid batch header frame'));
          return;
        }
        headerSeen = true;
        if (frame.sourceClosureHash !== definition.sourceClosureHash) {
          options.onClearCachedDefinition?.();
          failWorker(
            new HttpError(
              409,
              'Calculation source changed during the request; calculate again',
            ),
          );
        }
        return;
      }

      case 'base': {
        if (!headerSeen) {
          failWorker(
            new HttpError(422, 'Batch base frame received before header'),
          );
          return;
        }
        if (verifier !== undefined) {
          failWorker(new HttpError(422, 'Duplicate batch base frame'));
          return;
        }
        if (!hasExactKeys(frame, ['kind', 'row', 'response'])) {
          failWorker(new HttpError(422, 'Invalid batch base frame'));
          return;
        }
        const rowIndex = claimRowIndex(frame.row);
        if (rowIndex === undefined) return;

        const parsedResponse = parseExecutionResponse(frame.response);
        if (!parsedResponse.success) {
          failWorker(
            new HttpError(
              422,
              'Invalid base execution response',
              contractIssuesToDiagnostics(parsedResponse.error.issues),
            ),
          );
          return;
        }
        if (!parsedResponse.data.ok) {
          const { provenance, diagnostics } = parsedResponse.data;
          if (
            (provenance?.entrySourceHash !== undefined &&
              provenance.entrySourceHash !== definition.entrySourceHash) ||
            (provenance?.sourceClosureHash !== undefined &&
              provenance.sourceClosureHash !== definition.sourceClosureHash) ||
            diagnostics.some((d) => d.stage === 'source')
          ) {
            options.onClearCachedDefinition?.();
          }
          failWorker(
            new HttpError(422, 'Calculation failed verification', diagnostics),
          );
          return;
        }

        const execution = parsedResponse.data.execution;
        if (
          execution.entry.moduleId !== definition.entryModuleId ||
          execution.entry.sourceHash !== definition.entrySourceHash ||
          execution.sourceClosureHash !== definition.sourceClosureHash ||
          execution.entry.function !== definition.function
        ) {
          options.onClearCachedDefinition?.();
          failWorker(
            new HttpError(
              409,
              'Calculation source changed during the request; calculate again',
            ),
          );
          return;
        }
        if (!execution.authoring) {
          failWorker(new HttpError(422, 'Public output evidence is required'));
          return;
        }

        let referenceCases: readonly ReferenceCase[] | undefined;
        if (options.referencePath) {
          const capturedRef = captureReference(
            options.referencePath,
            execution,
          );
          if (capturedRef.kind === 'failed') {
            failWorker(
              new HttpError(
                422,
                'Calculation failed verification',
                capturedRef.diagnostics,
              ),
            );
            return;
          }
          referenceCases = capturedRef.cases;
        }

        const prepared = prepareExecutionVerifier(
          execution,
          referenceCases === undefined ? undefined : { referenceCases },
        );
        if (!prepared.ok) {
          failWorker(
            new HttpError(
              422,
              'Calculation failed verification',
              prepared.invalidReport?.diagnostics ?? [],
            ),
          );
          return;
        }
        const report = prepared.verifyBase();
        if (!report.ok) {
          failWorker(
            new HttpError(
              422,
              'Calculation failed verification',
              report.diagnostics,
            ),
          );
          return;
        }
        const dispatchedRow = dispatchedByRow.get(rowIndex);
        const baseRootInv = execution.invocations.find(
          (invocation) => invocation.id === execution.entry.invocationId,
        );
        if (!dispatchedRow || !baseRootInv) {
          failWorker(
            new HttpError(
              422,
              'Base row execution is missing root invocation input bindings',
            ),
          );
          return;
        }
        const baseInputMismatch = verifyDispatchedRootInputs({
          definitionInputs: definition.inputs,
          dispatchedRow,
          resolvedInputs: baseRootInv.resolvedInputs,
          resolvedInputKinds: baseRootInv.resolvedInputKinds,
          inputBindings: baseRootInv.inputBindings,
          baseSuppliedKeys: undefined,
        });
        if (baseInputMismatch !== undefined) {
          failWorker(new HttpError(422, baseInputMismatch));
          return;
        }
        const rowValues = extractRequestedOutputs(
          execution.authoring.outputs,
          execution.entry.invocationId,
          request.outputColumns,
        );
        if (!rowValues) {
          failWorker(
            new HttpError(
              422,
              'Base row execution omitted one or more requested outputs',
            ),
          );
          return;
        }

        const rootIndex = execution.invocations.findIndex(
          (invocation) => invocation.id === execution.entry.invocationId,
        );
        const baseRootParamPos = new Map<string, number>();
        const baseRootParamNames = Object.keys(baseRootInv.resolvedInputs);
        for (let i = 0; i < baseRootParamNames.length; i += 1) {
          baseRootParamPos.set(baseRootParamNames[i], i);
        }
        const rootSpecs: PackedRootInputSpec[] = definition.inputs.map(
          (defInput) => ({
            name: defInput.name,
            pos: baseRootParamPos.get(defInput.name) ?? -1,
            defaultVal: defInput.default,
            defaultKind: defInput.defaultNumericKind,
          }),
        );
        const outIdxByName = new Map<string, number>();
        const allRootOutputsSpec: {
          readonly name: string;
          readonly idx: number;
        }[] = [];
        for (let i = 0; i < execution.authoring.outputs.length; i += 1) {
          const out = execution.authoring.outputs[i];
          if (out.invocationId === execution.entry.invocationId) {
            outIdxByName.set(out.name, i);
            allRootOutputsSpec.push({ name: out.name, idx: i });
          }
        }
        const outputIndices = new Int32Array(request.outputColumns.length);
        for (let i = 0; i < request.outputColumns.length; i += 1) {
          outputIndices[i] = outIdxByName.get(request.outputColumns[i]) ?? -1;
        }

        verifier = prepared;
        baseExecution = execution;
        baseSuppliedKeys = new Set(Object.keys(dispatchedRow.inputs));
        baseRootInvIndex = rootIndex;
        packedRootInputSpecs = rootSpecs;
        packedOutputIndices = outputIndices;
        packedAllRootOutputs = allRootOutputsSpec;
        baseExternalCoverage = report.externalCoverage;
        baseFormulaConsistencyStatus = report.checks.formulaConsistency.status;
        recordVerifiedRow(
          rowIndex,
          rowValues,
          pendingVerifiedCacheEntries
            ? extractAllRootOutputs(
                execution.authoring.outputs,
                execution.entry.invocationId,
              )
            : undefined,
          report,
        );
        return;
      }

      case 'packed_delta': {
        if (
          !headerSeen ||
          verifier === undefined ||
          baseExecution === undefined ||
          baseRootInvIndex < 0 ||
          packedRootInputSpecs === undefined ||
          packedOutputIndices === undefined
        ) {
          failWorker(
            new HttpError(422, 'Batch delta frame received before base row'),
          );
          return;
        }
        if (!hasExactKeys(frame, ['kind', 'row', 'delta'])) {
          failWorker(new HttpError(422, 'Invalid batch delta frame'));
          return;
        }
        const rowIndex = claimRowIndex(frame.row);
        if (rowIndex === undefined) return;

        const packedPayload = frame.delta as PackedBatchRowDelta;
        const report = verifier.verifyPackedRow(packedPayload);
        if (!report.ok) {
          failWorker(
            new HttpError(
              422,
              'Calculation failed verification',
              report.diagnostics,
            ),
          );
          return;
        }
        const dispatchedRow = dispatchedByRow.get(rowIndex);
        const rootVals = packedPayload.iv?.[baseRootInvIndex];
        const rootKinds = packedPayload.ik?.[baseRootInvIndex];
        const packedInputMismatch =
          !dispatchedRow || rootVals === undefined || rootKinds === undefined
            ? 'Delta row is missing root invocation inputs'
            : verifyDispatchedPackedRootInputs({
                rootSpecs: packedRootInputSpecs,
                dispatchedRow,
                rootValues: rootVals,
                rootKinds,
                inputBindings: packedPayload.rb,
                baseSuppliedKeys,
              });
        if (packedInputMismatch !== undefined) {
          failWorker(new HttpError(422, packedInputMismatch));
          return;
        }
        const uv = packedPayload.uv;
        if (uv === undefined) {
          failWorker(
            new HttpError(
              422,
              'Delta row omitted one or more requested outputs',
            ),
          );
          return;
        }
        const rowValues = new Array<number>(packedOutputIndices.length);
        for (let i = 0; i < packedOutputIndices.length; i += 1) {
          const outIdx = packedOutputIndices[i];
          if (outIdx < 0 || outIdx >= uv.length) {
            failWorker(
              new HttpError(
                422,
                'Delta row omitted one or more requested outputs',
              ),
            );
            return;
          }
          rowValues[i] = uv[outIdx];
        }
        let allRootOutputs: Record<string, number> | undefined;
        if (
          pendingVerifiedCacheEntries !== undefined &&
          packedAllRootOutputs !== undefined
        ) {
          allRootOutputs = Object.create(null) as Record<string, number>;
          for (const spec of packedAllRootOutputs) {
            if (spec.idx >= 0 && spec.idx < uv.length) {
              allRootOutputs[spec.name] = uv[spec.idx];
            }
          }
        }
        recordVerifiedRow(rowIndex, rowValues, allRootOutputs, report);
        return;
      }

      case 'delta': {
        if (
          !headerSeen ||
          verifier === undefined ||
          baseExecution === undefined
        ) {
          failWorker(
            new HttpError(422, 'Batch delta frame received before base row'),
          );
          return;
        }
        if (!hasExactKeys(frame, ['kind', 'row', 'delta'])) {
          failWorker(new HttpError(422, 'Invalid batch delta frame'));
          return;
        }
        const rowIndex = claimRowIndex(frame.row);
        if (rowIndex === undefined) return;

        const deltaPayload = frame.delta as BatchRowDelta;
        const report = verifier.verifyRow(deltaPayload);
        if (!report.ok) {
          failWorker(
            new HttpError(
              422,
              'Calculation failed verification',
              report.diagnostics,
            ),
          );
          return;
        }
        const dispatchedRow = dispatchedByRow.get(rowIndex);
        const deltaRootInv = deltaPayload.invocations.find(
          (invocation) => invocation.id === baseExecution?.entry.invocationId,
        );
        const deltaInputMismatch =
          !dispatchedRow || !deltaRootInv
            ? 'Delta row is missing root invocation inputs'
            : verifyDispatchedRootInputs({
                definitionInputs: definition.inputs,
                dispatchedRow,
                resolvedInputs: deltaRootInv.resolvedInputs,
                resolvedInputKinds: deltaRootInv.resolvedInputKinds,
                inputBindings: deltaRootInv.inputBindings,
                baseSuppliedKeys,
              });
        if (deltaInputMismatch !== undefined) {
          failWorker(new HttpError(422, deltaInputMismatch));
          return;
        }
        const deltaOutputs = deltaPayload.outputs;
        const rowValues =
          deltaOutputs === undefined
            ? undefined
            : extractRequestedOutputs(
                deltaOutputs,
                baseExecution.entry.invocationId,
                request.outputColumns,
              );
        if (!rowValues) {
          failWorker(
            new HttpError(
              422,
              'Delta row omitted one or more requested outputs',
            ),
          );
          return;
        }
        recordVerifiedRow(
          rowIndex,
          rowValues,
          pendingVerifiedCacheEntries !== undefined &&
            deltaOutputs !== undefined
            ? extractAllRootOutputs(
                deltaOutputs,
                baseExecution.entry.invocationId,
              )
            : undefined,
          report,
        );
        return;
      }

      case 'row_error': {
        if (!headerSeen) {
          failWorker(
            new HttpError(422, 'Batch row_error frame received before header'),
          );
          return;
        }
        if (!hasExactKeys(frame, ['kind', 'row', 'diagnostics'])) {
          failWorker(new HttpError(422, 'Invalid batch row_error frame'));
          return;
        }
        const rowIndex = claimRowIndex(frame.row);
        if (rowIndex === undefined) return;

        const parsedDiagnostics = DiagnosticsListSchema.safeParse(
          frame.diagnostics,
        );
        if (!parsedDiagnostics.success) {
          failWorker(
            new HttpError(
              422,
              'Invalid row_error diagnostics',
              contractIssuesToDiagnostics(parsedDiagnostics.error.issues),
            ),
          );
          return;
        }
        const diagnostics = parsedDiagnostics.data;
        const primary = diagnostics[0];
        const isCollectable =
          COLLECTABLE_ROW_ERROR_CODES.has(primary.code) &&
          (primary.stage === 'usage' || primary.stage === 'execution') &&
          diagnostics.every(
            (diagnostic) =>
              (COLLECTABLE_ROW_ERROR_CODES.has(diagnostic.code) ||
                diagnostic.code === 'EXTERNAL_WARNING') &&
              (diagnostic.stage === 'usage' ||
                diagnostic.stage === 'execution'),
          );
        if (!isCollectable) {
          if (diagnostics.some((diagnostic) => diagnostic.stage === 'source')) {
            options.onClearCachedDefinition?.();
          }
          failWorker(
            new HttpError(422, 'Calculation failed verification', diagnostics),
          );
          return;
        }
        if (request.onError === 'fail-fast') {
          const allUsage = diagnostics.every(
            (diagnostic) => diagnostic.stage === 'usage',
          );
          failWorker(
            new HttpError(
              allUsage ? 400 : 422,
              allUsage
                ? 'Invalid calculation inputs'
                : 'Calculation failed verification',
              diagnostics,
            ),
          );
          return;
        }
        const group = groupByRepresentativeRow?.get(rowIndex);
        const targetIndices = group ? group.rowIndices : [rowIndex];
        for (const targetIndex of targetIndices) {
          outputRows[targetIndex] = null;
          errorsByRow.set(targetIndex, {
            row: targetIndex,
            stage: primary.stage,
            code: primary.code,
            message: primary.message,
            diagnostics,
          });
        }
        return;
      }

      case 'done': {
        if (!headerSeen) {
          failWorker(
            new HttpError(422, 'Batch done frame received before header'),
          );
          return;
        }
        if (
          !hasExactKeys(frame, ['kind', 'unchanged']) ||
          typeof frame.unchanged !== 'boolean'
        ) {
          failWorker(new HttpError(422, 'Invalid batch done frame'));
          return;
        }
        doneSeen = true;
        doneUnchanged = frame.unchanged;
        if (!doneUnchanged) {
          options.onClearCachedDefinition?.();
          failWorker(
            new HttpError(
              409,
              'Calculation source changed during the request; calculate again',
            ),
          );
        }
        return;
      }

      default: {
        failWorker(
          new HttpError(422, `Unknown batch frame kind ${frame.kind}`),
        );
      }
    }
  };

  if (options.signal?.aborted) {
    const reason = options.signal.reason;
    if (reason instanceof HttpError) throw reason;
    throw new HttpError(
      503,
      reason instanceof Error ? reason.message : 'Batch request aborted',
    );
  }

  const spawner = options.spawnBatchWorker ?? defaultBatchWorkerSpawner;
  let result: PythonNdjsonStreamResult;
  try {
    if (options.signal) {
      if (options.signal.aborted) {
        onParentAbort();
      } else {
        options.signal.addEventListener('abort', onParentAbort, { once: true });
      }
    }
    const stdinPayload = serializeBatchStdinPayload(
      rowsToDispatch,
      request.onError,
    );
    result = await spawner({
      sourcePath: options.sourcePath,
      functionName: options.functionName,
      ...(options.projectRoot === undefined
        ? {}
        : { projectRoot: options.projectRoot }),
      stdinPayload,
      ...(options.executionTimeoutMs === undefined
        ? {}
        : { timeoutMs: options.executionTimeoutMs }),
      signal: workerAbort.signal,
      onLine: handleLine,
    });
  } finally {
    options.signal?.removeEventListener('abort', onParentAbort);
  }

  if (result.stderr.length > 0 && options.spawnBatchWorker === undefined) {
    process.stderr.write(result.stderr);
  }

  if (protocolError) {
    throw protocolError;
  }
  if (options.signal?.aborted) {
    const reason = options.signal.reason;
    if (reason instanceof HttpError) throw reason;
    throw new HttpError(
      503,
      reason instanceof Error ? reason.message : 'Batch request aborted',
    );
  }
  if (result.error || result.signal) {
    const detail = result.error
      ? result.error.message
      : `Python terminated by ${result.signal}`;
    throw new HttpError(422, detail, [
      {
        code: 'PYTHON_PROCESS_FAILED',
        stage: 'execution',
        message: detail,
      },
    ]);
  }
  if (result.status !== 0) {
    throw new HttpError(
      422,
      `Python execute-batch exited with status ${result.status}`,
      [
        {
          code: 'PYTHON_PROCESS_FAILED',
          stage: 'execution',
          message: `Python execute-batch exited with status ${result.status}`,
        },
      ],
    );
  }
  if (!headerSeen || !doneSeen) {
    throw new HttpError(422, 'Incomplete batch stream from Python worker');
  }
  if (!doneUnchanged) {
    options.onClearCachedDefinition?.();
    throw new HttpError(
      409,
      'Calculation source changed during the request; calculate again',
    );
  }
  if (receivedRows.size !== dispatchedByRow.size) {
    throw new HttpError(
      422,
      'Python batch worker omitted one or more dispatched rows',
    );
  }

  if (
    options.rowCache !== undefined &&
    pendingVerifiedCacheEntries !== undefined
  ) {
    for (const [key, entry] of pendingVerifiedCacheEntries) {
      options.rowCache.set(key, entry);
    }
    options.onCacheStatus?.(
      cachedHitCount > 0 || rowsToDispatch.length < request.validRows.length
        ? 'partial'
        : 'miss',
    );
  } else {
    options.onCacheStatus?.('miss');
  }

  const errors = [...errorsByRow.values()].sort(
    (left, right) => left.row - right.row,
  );
  return {
    columns: [...request.outputColumns],
    rows: outputRows,
    errors,
    summary: {
      total: request.totalRows,
      succeeded: succeededCount,
      failed: errors.length,
      sourceClosureHash: definition.sourceClosureHash,
      verification: {
        status: succeededCount > 0 ? 'passed' : 'not_applicable',
        numericPolicy: NUMERIC_POLICY_ID,
        ...(baseExternalCoverage === undefined
          ? {}
          : {
              ...(baseFormulaConsistencyStatus === undefined
                ? {}
                : { formulaConsistency: baseFormulaConsistencyStatus }),
              externalCoverage: baseExternalCoverage,
            }),
      },
      independentReferenceAgreement: {
        status: referenceMatchedCount > 0 ? 'passed' : 'not_applicable',
        matched: referenceMatchedCount,
      },
    },
  };
}
