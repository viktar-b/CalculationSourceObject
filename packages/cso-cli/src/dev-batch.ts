import {
  type BatchRowDelta,
  type CalculationDefinition,
  contractIssuesToDiagnostics,
  DiagnosticSchema,
  type ExecutionPayload,
  NUMERIC_POLICY_ID,
  parseExecutionResponse,
  type PreparedExecutionVerifier,
  prepareExecutionVerifier,
  type ReferenceCase,
} from '@cs-object/core';
import { z } from 'zod';
import { HttpError } from './dev-errors.ts';
import type {
  BatchOnError,
  BatchRowError,
  BatchRowInput,
  ParsedDevBatchRequest,
} from './dev-http.ts';
import { stringifyInputJson } from './json.ts';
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
    ],
    stdinPayload: request.stdinPayload,
    timeout: request.timeoutMs ?? DEFAULT_BATCH_TIMEOUT_MS,
    killSignal: 'SIGKILL',
    signal: request.signal,
    onLine: request.onLine,
  });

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

  const dispatchedRows = new Set<number>(
    request.validRows.map((item) => item.row),
  );
  const receivedRows = new Set<number>();
  const outputRows: (number[] | null)[] = Array.from(
    { length: request.totalRows },
    () => null,
  );
  const errorsByRow = new Map<number, BatchRowError>(
    request.prevalidationErrors.map((item) => [item.row, item]),
  );

  let headerSeen = false;
  let doneSeen = false;
  let doneUnchanged = false;
  let verifier: PreparedExecutionVerifier | undefined;
  let baseExecution: ExecutionPayload | undefined;
  let referenceMatchedCount = 0;
  let succeededCount = 0;
  let protocolError: HttpError | undefined;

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
  if (options.signal) {
    if (options.signal.aborted) {
      onParentAbort();
    } else {
      options.signal.addEventListener('abort', onParentAbort, { once: true });
    }
  }

  const claimRowIndex = (rawRow: unknown): number | undefined => {
    if (
      typeof rawRow !== 'number' ||
      !Number.isInteger(rawRow) ||
      !dispatchedRows.has(rawRow) ||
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

        verifier = prepared;
        baseExecution = execution;
        outputRows[rowIndex] = rowValues;
        succeededCount += 1;
        if (report.checks.independentReferenceAgreement.status === 'passed') {
          referenceMatchedCount += 1;
        }
        return;
      }

      case 'delta': {
        if (!headerSeen || verifier === undefined || baseExecution === undefined) {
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

        const report = verifier.verifyRow(frame.delta as BatchRowDelta);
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
        const deltaOutputs = (frame.delta as BatchRowDelta).outputs;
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
        outputRows[rowIndex] = rowValues;
        succeededCount += 1;
        if (report.checks.independentReferenceAgreement.status === 'passed') {
          referenceMatchedCount += 1;
        }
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
        outputRows[rowIndex] = null;
        errorsByRow.set(rowIndex, {
          row: rowIndex,
          stage: primary.stage,
          code: primary.code,
          message: primary.message,
          diagnostics,
        });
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

  const spawner = options.spawnBatchWorker ?? defaultBatchWorkerSpawner;
  const stdinPayload = serializeBatchStdinPayload(
    request.validRows,
    request.onError,
  );
  let result: PythonNdjsonStreamResult;
  try {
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
  if (receivedRows.size !== dispatchedRows.size) {
    throw new HttpError(
      422,
      'Python batch worker omitted one or more dispatched rows',
    );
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
      },
      independentReferenceAgreement: {
        status: referenceMatchedCount > 0 ? 'passed' : 'not_applicable',
        matched: referenceMatchedCount,
      },
    },
  };
}
