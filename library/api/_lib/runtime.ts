import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import {
  buildCanonicalExecutionKey,
  buildPreparedHtml,
  type CacheOutcome,
  canonicalizeNumericToken,
  captureAssetsFromRoot,
  createVerifiedRowCache,
  type DevBatchResponse,
  deterministicRunId,
  executeDevBatch,
  HttpError,
  type ParsedDevBatchRequest,
  parseStrictJson,
  resolveCanonicalInputs,
  sha256,
  validateJsonInputNumber,
} from '@cs-object/cli/server';
import {
  type CalculationDefinition,
  type CommandReport,
  contractIssuesToDiagnostics,
  DocumentPreparationError,
  type ExecutionPayload,
  type PreparedDocument,
  parseExecutionResponse,
  prepareExecutionDocument,
  projectRunSteps,
  type ReportManifestEntry,
  type VerificationReport,
  verifyExecution,
} from '@cs-object/core';
import {
  type DesignBasisId,
  resolveDifferingScalarNdpsForReport,
} from '../../src/tables/table-config.ts';
import {
  getCompiledStyleCss,
  getHostedRuntimeVersion,
  getPrecomputedSeriesProperties,
  LIBRARY_ROOT,
} from './manifest.ts';
import {
  invokePythonBatchPayload,
  invokePythonExecute,
} from './python-client.ts';
import { getHostedSeriesSections, projectInputsForReport } from './sections.ts';

export const HOSTED_BATCH_MAX_ROWS = 100;
export const HOSTED_BATCH_MAX_BODY_BYTES = 256 * 1024;

const RUNTIME_CACHE_TTL_MS = 15 * 60_000;
const MAX_VERIFIED_CACHE_ENTRIES = 256;
const MAX_DOCUMENT_CACHE_ENTRIES = 256;
const MAX_ARTIFACTS_CACHE_ENTRIES = 256;
const MAX_VERIFIED_ROW_CACHE_ENTRIES = 4096;
const MAX_WARM_RUN_CACHE_ENTRIES = 256;

export interface CachedWarmRun {
  readonly id: string;
  readonly reportId: string;
  readonly token: string;
  readonly artifacts: PreparedRunArtifacts;
  readonly expiresAt: number;
}

export interface VerifiedExecutionBundle {
  readonly execution: ExecutionPayload;
  readonly executionBytes: Buffer;
  readonly verification: VerificationReport;
  readonly outputs: Record<string, number>;
  readonly checks: CommandReport['checks'];
}

export interface PreparedRunDocument extends VerifiedExecutionBundle {
  readonly document: PreparedDocument;
}

export interface PreparedRunArtifacts extends PreparedRunDocument {
  readonly html: Buffer;
}

interface CacheEntry<T> {
  readonly value: T;
  readonly expiresAt: number;
}

const verifiedExecutionCache = new Map<
  string,
  CacheEntry<VerifiedExecutionBundle>
>();
const preparedDocumentCache = new Map<
  string,
  CacheEntry<PreparedRunDocument>
>();
const preparedArtifactsCache = new Map<
  string,
  CacheEntry<PreparedRunArtifacts>
>();
const verifiedRowCache = createVerifiedRowCache({
  maxEntries: MAX_VERIFIED_ROW_CACHE_ENTRIES,
  ttlMs: RUNTIME_CACHE_TTL_MS,
});
const warmRunCache = new Map<string, CachedWarmRun>();
const hydratedPrecomputedReports = new Map<string, number>();
const precomputedRowKeys = new Set<string>();
const inFlightExecutions = new Map<string, Promise<VerifiedExecutionBundle>>();
const inFlightArtifacts = new Map<string, Promise<PreparedRunArtifacts>>();
let runtimeCacheEpoch = 0;

export function cacheWarmRun(run: Omit<CachedWarmRun, 'expiresAt'>): void {
  const now = Date.now();
  for (const [key, entry] of warmRunCache) {
    if (entry.expiresAt <= now) warmRunCache.delete(key);
  }
  const cacheKey = `${run.reportId}:${run.id}`;
  if (warmRunCache.has(cacheKey)) {
    warmRunCache.delete(cacheKey);
  } else {
    while (warmRunCache.size >= MAX_WARM_RUN_CACHE_ENTRIES) {
      const oldest = warmRunCache.keys().next().value;
      if (oldest === undefined) break;
      warmRunCache.delete(oldest);
    }
  }
  warmRunCache.set(cacheKey, {
    ...run,
    expiresAt: now + RUNTIME_CACHE_TTL_MS,
  });
}

export function getWarmRun(
  reportId: string,
  runId: string,
): CachedWarmRun | undefined {
  const key = `${reportId}:${runId}`;
  const entry = warmRunCache.get(key);
  if (!entry) return undefined;
  if (entry.expiresAt <= Date.now()) {
    warmRunCache.delete(key);
    return undefined;
  }
  warmRunCache.delete(key);
  warmRunCache.set(key, entry);
  return entry;
}

function readLru<T>(
  cache: Map<string, CacheEntry<T>>,
  key: string,
): T | undefined {
  const entry = cache.get(key);
  if (!entry) return undefined;
  if (entry.expiresAt <= Date.now()) {
    cache.delete(key);
    return undefined;
  }
  cache.delete(key);
  cache.set(key, entry);
  return entry.value;
}

function writeLru<T>(
  cache: Map<string, CacheEntry<T>>,
  key: string,
  value: T,
  maxEntries: number,
): void {
  const now = Date.now();
  for (const [existingKey, existing] of cache) {
    if (existing.expiresAt <= now) cache.delete(existingKey);
  }
  if (cache.has(key)) {
    cache.delete(key);
  } else {
    while (cache.size >= maxEntries) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
  }
  cache.set(key, { value, expiresAt: now + RUNTIME_CACHE_TTL_MS });
}

function canonicalInputCacheKey(
  reportId: string,
  definition: CalculationDefinition,
  inputs: Readonly<Record<string, number>>,
  inputTokens: Readonly<Record<string, string>>,
): {
  readonly cacheKey: string;
  readonly canonicalTokens: Readonly<Record<string, string>>;
  readonly signature: string;
} {
  const resolved = resolveCanonicalInputs(definition, inputs, inputTokens);
  return {
    cacheKey: buildCanonicalExecutionKey({
      scopeId: reportId,
      sourceClosureHash: definition.sourceClosureHash,
      runtimeVersion: getHostedRuntimeVersion(),
      canonicalInputSignature: resolved.signature,
    }),
    canonicalTokens: resolved.canonicalTokens,
    signature: resolved.signature,
  };
}

export function hydratePrecomputedRowsForReport(
  reportId: string,
  definition: CalculationDefinition,
): void {
  const runtimeVersion = getHostedRuntimeVersion();
  const hydrationKey = `${reportId}:${definition.sourceClosureHash}:${runtimeVersion}`;
  const now = Date.now();
  const expiresAt = hydratedPrecomputedReports.get(hydrationKey);
  if (expiresAt !== undefined && expiresAt > now) return;
  hydratedPrecomputedReports.set(hydrationKey, now + RUNTIME_CACHE_TTL_MS);

  const precomputed = getPrecomputedSeriesProperties();
  if (!precomputed || precomputed.runtimeVersion !== runtimeVersion) return;
  const declaredInputNames = new Set(
    definition.inputs.map((item) => item.name),
  );

  for (const entry of Object.values(precomputed.series)) {
    if (!entry) continue;
    if (
      entry.reportId !== reportId ||
      entry.sourceClosureHash !== definition.sourceClosureHash ||
      entry.runtimeVersion !== runtimeVersion
    ) {
      continue;
    }
    const sections = getHostedSeriesSections(entry.catalog, entry.series);
    if (sections.length !== entry.rows.length) continue;
    for (let i = 0; i < sections.length; i += 1) {
      const rowValues = entry.rows[i];
      if (!rowValues) continue;
      const filteredInputs = projectInputsForReport(
        sections[i],
        declaredInputNames,
      );
      const outputs: Record<string, number> = Object.create(null);
      for (let colIdx = 0; colIdx < entry.columns.length; colIdx += 1) {
        const value = rowValues[colIdx];
        if (typeof value === 'number' && Number.isFinite(value)) {
          outputs[entry.columns[colIdx]] = value;
        }
      }
      try {
        const resolved = resolveCanonicalInputs(definition, filteredInputs);
        const key = buildCanonicalExecutionKey({
          scopeId: reportId,
          sourceClosureHash: definition.sourceClosureHash,
          runtimeVersion,
          canonicalInputSignature: resolved.signature,
        });
        verifiedRowCache.set(key, {
          outputs,
          matchedReference: false,
          formulaConsistency: entry.summary.verification.formulaConsistency,
          ...(entry.summary.verification.externalCoverage === undefined
            ? {}
            : {
                externalCoverage: entry.summary.verification.externalCoverage,
              }),
        });
        precomputedRowKeys.add(key);
      } catch {
        // Skip rows that cannot resolve canonically against the definition.
      }
    }
  }
}

export function resetRuntimeCaches(): void {
  runtimeCacheEpoch += 1;
  verifiedExecutionCache.clear();
  preparedDocumentCache.clear();
  preparedArtifactsCache.clear();
  verifiedRowCache.clear();
  warmRunCache.clear();
  hydratedPrecomputedReports.clear();
  precomputedRowKeys.clear();
  inFlightExecutions.clear();
  inFlightArtifacts.clear();
}

export function deterministicDefaultRunId(
  reportId: string,
  sourceClosureHash: string,
): string {
  const bytes = createHash('sha256')
    .update(`cso-default-run:v1:${reportId}:${sourceClosureHash}`)
    .digest()
    .subarray(0, 16);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x50;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export function deterministicHostedRunId(
  reportId: string,
  definition: CalculationDefinition,
  inputs: Readonly<Record<string, number>>,
  inputTokens: Readonly<Record<string, string>>,
): {
  readonly runId: string;
  readonly canonicalTokens: Readonly<Record<string, string>>;
} {
  const resolved = resolveCanonicalInputs(definition, inputs, inputTokens);
  return {
    runId: deterministicRunId({
      scopeId: reportId,
      sourceClosureHash: definition.sourceClosureHash,
      runtimeVersion: getHostedRuntimeVersion(),
      canonicalInputSignature: resolved.signature,
    }),
    canonicalTokens: resolved.canonicalTokens,
  };
}

export function applyBasisScalarNdpsToInputs(
  reportId: string,
  definition: CalculationDefinition,
  basis: DesignBasisId | undefined,
  inputs: Readonly<Record<string, number>>,
  inputTokens: Readonly<Record<string, string>>,
): {
  readonly inputs: Record<string, number>;
  readonly inputTokens: Record<string, string>;
} {
  if (!basis || basis === 'cen') {
    return {
      inputs: { ...inputs },
      inputTokens: { ...inputTokens },
    };
  }
  const differing = resolveDifferingScalarNdpsForReport(reportId, basis);
  if (Object.keys(differing).length === 0) {
    return {
      inputs: { ...inputs },
      inputTokens: { ...inputTokens },
    };
  }
  const paramByName = new Map(
    definition.inputs.map((input) => [input.name, input]),
  );
  const nextInputs: Record<string, number> = { ...inputs };
  const nextTokens: Record<string, string> = { ...inputTokens };
  for (const [key, value] of Object.entries(differing)) {
    if (Object.hasOwn(nextInputs, key)) continue;
    const param = paramByName.get(key);
    if (!param) continue;
    nextInputs[key] = value;
    nextTokens[key] = canonicalizeNumericToken(value, param.numericType);
  }
  return { inputs: nextInputs, inputTokens: nextTokens };
}

export function applyBasisScalarNdpsToBatch(
  reportId: string,
  definition: CalculationDefinition,
  basis: DesignBasisId | undefined,
  batch: ParsedDevBatchRequest,
): ParsedDevBatchRequest {
  if (!basis || basis === 'cen') return batch;
  const differing = resolveDifferingScalarNdpsForReport(reportId, basis);
  if (Object.keys(differing).length === 0) return batch;
  const paramByName = new Map(
    definition.inputs.map((input) => [input.name, input]),
  );
  const basisEntries: [string, number, string][] = [];
  for (const [key, value] of Object.entries(differing)) {
    const param = paramByName.get(key);
    if (!param) continue;
    basisEntries.push([
      key,
      value,
      canonicalizeNumericToken(value, param.numericType),
    ]);
  }
  if (basisEntries.length === 0) return batch;
  return {
    ...batch,
    validRows: batch.validRows.map((row) => {
      const nextInputs: Record<string, number> = Object.assign(
        Object.create(null),
        row.inputs,
      );
      const nextTokens: Record<string, string> = Object.assign(
        Object.create(null),
        row.inputTokens,
      );
      for (const [key, value, token] of basisEntries) {
        if (!Object.hasOwn(nextInputs, key)) {
          nextInputs[key] = value;
          nextTokens[key] = token;
        }
      }
      return {
        ...row,
        inputs: nextInputs,
        inputTokens: nextTokens,
      };
    }),
  };
}

export function buildDefaultInputs(
  definition: CalculationDefinition,
  options?: {
    readonly reportId?: string;
    readonly basis?: DesignBasisId;
  },
):
  | {
      readonly inputs: Record<string, number>;
      readonly inputTokens: Record<string, string>;
    }
  | undefined {
  const differing =
    options?.reportId && options?.basis && options.basis !== 'cen'
      ? resolveDifferingScalarNdpsForReport(options.reportId, options.basis)
      : {};
  const inputs: Record<string, number> = {};
  const inputTokens: Record<string, string> = {};
  for (const param of definition.inputs) {
    const basisOverride = differing[param.name];
    const resolvedValue = basisOverride ?? param.default;
    if (resolvedValue === undefined || !Number.isFinite(resolvedValue)) {
      return undefined;
    }
    const numericKind =
      basisOverride !== undefined
        ? param.numericType
        : (param.defaultNumericKind ?? param.numericType);
    if (numericKind === 'int' && !Number.isSafeInteger(resolvedValue)) {
      return undefined;
    }
    const rawToken = canonicalizeNumericToken(resolvedValue, numericKind);
    const checked = validateJsonInputNumber(
      param.name,
      resolvedValue,
      rawToken,
      param.numericType,
    );
    if (!checked.ok) return undefined;
    inputs[param.name] = checked.value;
    inputTokens[param.name] = checked.token;
  }
  return { inputs, inputTokens };
}

export function decodeSignedInputs(
  definition: CalculationDefinition,
  rawTokens: Readonly<Record<string, string>>,
): {
  readonly inputs: Record<string, number>;
  readonly inputTokens: Record<string, string>;
} {
  const parameters = new Map(
    definition.inputs.map((input) => [input.name, input]),
  );
  const inputs: Record<string, number> = {};
  const inputTokens: Record<string, string> = {};
  for (const [name, token] of Object.entries(rawTokens)) {
    const param = parameters.get(name);
    if (!param) throw new HttpError(400, `Unknown input ${name}`);
    const checked = validateJsonInputNumber(
      name,
      Number(token),
      token,
      param.numericType,
    );
    if (!checked.ok) throw new HttpError(400, checked.message);
    inputs[name] = checked.value;
    inputTokens[name] = checked.token;
  }
  return { inputs, inputTokens };
}

export async function executeAndVerify(
  entry: ReportManifestEntry,
  definition: CalculationDefinition,
  inputs: Record<string, number>,
  inputTokens: Readonly<Record<string, string>>,
  onCacheStatus?: (status: CacheOutcome) => void,
): Promise<VerifiedExecutionBundle> {
  const { cacheKey } = canonicalInputCacheKey(
    entry.id,
    definition,
    inputs,
    inputTokens,
  );
  const cached = readLru(verifiedExecutionCache, cacheKey);
  if (cached) {
    onCacheStatus?.('hit');
    return cached;
  }

  const existingInFlight = inFlightExecutions.get(cacheKey);
  if (existingInFlight) {
    const bundle = await existingInFlight;
    onCacheStatus?.('hit');
    return bundle;
  }

  const epoch = runtimeCacheEpoch;
  const runPromise = (async (): Promise<VerifiedExecutionBundle> => {
    const executionBytes = await invokePythonExecute(
      entry.id,
      inputs,
      inputTokens,
    );
    let parsedRaw: unknown;
    try {
      parsedRaw = parseStrictJson(
        new TextDecoder('utf-8', { fatal: true }).decode(executionBytes),
      );
    } catch (error) {
      throw new HttpError(
        502,
        error instanceof Error
          ? `Invalid execution JSON: ${error.message}`
          : 'Invalid execution JSON',
      );
    }

    const parsedResponse = parseExecutionResponse(parsedRaw);
    if (!parsedResponse.success) {
      throw new HttpError(
        422,
        'Invalid execution payload from Python runtime',
        contractIssuesToDiagnostics(parsedResponse.error.issues),
      );
    }
    if (!parsedResponse.data.ok) {
      const diagnostics = parsedResponse.data.diagnostics;
      const isUsage =
        diagnostics.length > 0 && diagnostics.every((d) => d.stage === 'usage');
      const isPrecondition =
        diagnostics.length > 0 &&
        diagnostics.every((d) => d.code === 'INPUT_PRECONDITION_FAILED');
      throw new HttpError(
        isUsage || isPrecondition ? 400 : 422,
        isPrecondition
          ? (diagnostics[0]?.message ?? 'Input precondition failed')
          : isUsage
            ? 'Invalid calculation inputs'
            : 'Calculation failed verification',
        diagnostics,
      );
    }

    const execution = parsedResponse.data.execution;
    if (
      execution.entry.moduleId !== definition.entryModuleId ||
      execution.entry.sourceHash !== definition.entrySourceHash ||
      execution.sourceClosureHash !== definition.sourceClosureHash ||
      execution.entry.function !== definition.function
    ) {
      throw new HttpError(
        409,
        'Calculation source changed during the request; calculate again',
      );
    }

    const verification = verifyExecution({ execution });
    if (!verification.ok) {
      throw new HttpError(
        422,
        'Calculation failed verification',
        verification.diagnostics,
      );
    }
    if (!execution.authoring) {
      throw new HttpError(422, 'Public output evidence is required');
    }

    const outputs = Object.fromEntries(
      execution.authoring.outputs
        .filter(
          (output) => output.invocationId === execution.entry.invocationId,
        )
        .map((output) => [output.name, output.value]),
    );

    const checks: CommandReport['checks'] = {
      ...verification.checks,
      documentContent: { status: 'not_applicable' },
      rendering: { status: 'not_applicable' },
      visualInspection: { status: 'not_applicable' },
    };

    const bundle: VerifiedExecutionBundle = {
      execution,
      executionBytes,
      verification,
      outputs,
      checks,
    };
    if (runtimeCacheEpoch === epoch) {
      writeLru(
        verifiedExecutionCache,
        cacheKey,
        bundle,
        MAX_VERIFIED_CACHE_ENTRIES,
      );
      verifiedRowCache.set(cacheKey, {
        outputs: { ...outputs },
        matchedReference:
          verification.checks.independentReferenceAgreement.status === 'passed',
        formulaConsistency: verification.checks.formulaConsistency.status,
        ...(verification.externalCoverage === undefined
          ? {}
          : { externalCoverage: verification.externalCoverage }),
      });
    }
    return bundle;
  })();

  inFlightExecutions.set(cacheKey, runPromise);
  try {
    const bundle = await runPromise;
    onCacheStatus?.('miss');
    return bundle;
  } finally {
    if (inFlightExecutions.get(cacheKey) === runPromise) {
      inFlightExecutions.delete(cacheKey);
    }
  }
}

export async function executeOutputsVerified(
  entry: ReportManifestEntry,
  definition: CalculationDefinition,
  inputs: Record<string, number>,
  inputTokens: Readonly<Record<string, string>>,
  onCacheStatus?: (status: CacheOutcome) => void,
): Promise<Record<string, number>> {
  hydratePrecomputedRowsForReport(entry.id, definition);
  const { cacheKey } = canonicalInputCacheKey(
    entry.id,
    definition,
    inputs,
    inputTokens,
  );
  const cachedRow = verifiedRowCache.get(cacheKey);
  if (
    cachedRow !== undefined &&
    definition.outputs.every((out) =>
      Object.hasOwn(cachedRow.outputs, out.name),
    )
  ) {
    onCacheStatus?.(precomputedRowKeys.has(cacheKey) ? 'precomputed' : 'hit');
    return { ...cachedRow.outputs };
  }
  const verified = await executeAndVerify(
    entry,
    definition,
    inputs,
    inputTokens,
    onCacheStatus,
  );
  return verified.outputs;
}

export async function prepareRunDocument(
  entry: ReportManifestEntry,
  definition: CalculationDefinition,
  inputs: Record<string, number>,
  inputTokens: Readonly<Record<string, string>>,
  onCacheStatus?: (status: CacheOutcome) => void,
): Promise<PreparedRunDocument> {
  const { cacheKey } = canonicalInputCacheKey(
    entry.id,
    definition,
    inputs,
    inputTokens,
  );
  const cached = readLru(preparedDocumentCache, cacheKey);
  if (cached) {
    onCacheStatus?.('hit');
    return cached;
  }

  const verified = await executeAndVerify(
    entry,
    definition,
    inputs,
    inputTokens,
    onCacheStatus,
  );
  try {
    const assetRoot = resolve(
      LIBRARY_ROOT,
      entry.projectRoot ?? dirname(entry.source),
    );
    const document = prepareExecutionDocument({
      ...(verified.execution.externalCalls
        ? { verificationReport: verified.verification }
        : {}),
      execution: verified.execution,
      assets: captureAssetsFromRoot(assetRoot, verified.execution),
    });
    const prepared: PreparedRunDocument = {
      ...verified,
      checks: {
        ...verified.checks,
        documentContent: { status: 'passed' },
        rendering: { status: 'not_applicable' },
        visualInspection: { status: 'pending' },
      },
      document,
    };
    writeLru(
      preparedDocumentCache,
      cacheKey,
      prepared,
      MAX_DOCUMENT_CACHE_ENTRIES,
    );
    return prepared;
  } catch (error) {
    if (error instanceof DocumentPreparationError) {
      throw new HttpError(422, error.message, error.diagnostics);
    }
    throw error;
  }
}

export async function prepareRunArtifacts(
  entry: ReportManifestEntry,
  definition: CalculationDefinition,
  inputs: Record<string, number>,
  inputTokens: Readonly<Record<string, string>>,
  onCacheStatus?: (status: CacheOutcome) => void,
): Promise<PreparedRunArtifacts> {
  const { cacheKey } = canonicalInputCacheKey(
    entry.id,
    definition,
    inputs,
    inputTokens,
  );
  const cached = readLru(preparedArtifactsCache, cacheKey);
  if (cached) {
    onCacheStatus?.('hit');
    return cached;
  }

  const existingInFlight = inFlightArtifacts.get(cacheKey);
  if (existingInFlight) {
    const artifacts = await existingInFlight;
    onCacheStatus?.('hit');
    return artifacts;
  }

  const epoch = runtimeCacheEpoch;
  const artifactsPromise = (async (): Promise<PreparedRunArtifacts> => {
    const preparedDoc = await prepareRunDocument(
      entry,
      definition,
      inputs,
      inputTokens,
      onCacheStatus,
    );
    const html = Buffer.from(
      buildPreparedHtml(preparedDoc.document, { css: getCompiledStyleCss() }),
      'utf8',
    );
    const artifacts: PreparedRunArtifacts = {
      ...preparedDoc,
      html,
    };
    if (runtimeCacheEpoch === epoch) {
      writeLru(
        preparedArtifactsCache,
        cacheKey,
        artifacts,
        MAX_ARTIFACTS_CACHE_ENTRIES,
      );
    }
    return artifacts;
  })();

  inFlightArtifacts.set(cacheKey, artifactsPromise);
  try {
    return await artifactsPromise;
  } finally {
    if (inFlightArtifacts.get(cacheKey) === artifactsPromise) {
      inFlightArtifacts.delete(cacheKey);
    }
  }
}

export function executeBatchVerified(
  entry: ReportManifestEntry,
  definition: CalculationDefinition,
  request: ParsedDevBatchRequest,
  onCacheStatus?: (status: CacheOutcome) => void,
): Promise<DevBatchResponse> {
  hydratePrecomputedRowsForReport(entry.id, definition);
  return executeDevBatch({
    sourcePath: resolve(LIBRARY_ROOT, entry.source),
    functionName: entry.function,
    ...(entry.projectRoot
      ? { projectRoot: resolve(LIBRARY_ROOT, entry.projectRoot) }
      : {}),
    definition,
    request,
    rowCache: verifiedRowCache,
    cacheScopeId: entry.id,
    runtimeVersion: getHostedRuntimeVersion(),
    ...(onCacheStatus === undefined ? {} : { onCacheStatus }),
    spawnBatchWorker: async ({ stdinPayload, signal, onLine }) => {
      const ndjson = await invokePythonBatchPayload(
        entry.id,
        stdinPayload,
        signal,
      );
      for (const line of ndjson.split('\n')) {
        const trimmed = line.trim();
        if (trimmed.length > 0) onLine(trimmed);
      }
      return {
        pid: 0,
        stderr: Buffer.alloc(0),
        status: 0,
        signal: null,
      };
    },
  });
}

export function buildEvidencePayload(
  runId: string,
  artifacts: PreparedRunArtifacts,
) {
  return {
    runId,
    execution: parseStrictJson(artifacts.executionBytes.toString('utf8')),
    document: artifacts.document,
    verification: artifacts.verification,
    reference: null,
    checks: artifacts.checks,
    artifacts: {
      html: { sha256: sha256(artifacts.html) },
      pdf: null,
    },
    presentation: [],
  };
}

export function buildStepsPayload(
  runId: string,
  artifacts: PreparedRunDocument,
) {
  return projectRunSteps(artifacts.document, artifacts.execution, {
    runId,
    checks: artifacts.checks,
    verification: artifacts.verification,
  });
}
