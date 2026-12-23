import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import {
  buildPreparedHtml,
  captureAssetsFromRoot,
  type DevBatchResponse,
  executeDevBatch,
  HttpError,
  type ParsedDevBatchRequest,
  parseStrictJson,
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
import { getCompiledStyleCss, LIBRARY_ROOT } from './manifest.ts';
import {
  invokePythonBatchPayload,
  invokePythonExecute,
} from './python-client.ts';

export const HOSTED_BATCH_MAX_ROWS = 100;
export const HOSTED_BATCH_MAX_BODY_BYTES = 256 * 1024;

const RUNTIME_CACHE_TTL_MS = 15 * 60_000;
const MAX_VERIFIED_CACHE_ENTRIES = 256;
const MAX_DOCUMENT_CACHE_ENTRIES = 64;
const MAX_ARTIFACTS_CACHE_ENTRIES = 32;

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
  sourceClosureHash: string,
  inputTokens: Readonly<Record<string, string>>,
): string {
  const sorted = Object.entries(inputTokens).sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  return `${reportId}:${sourceClosureHash.slice(0, 16)}:${JSON.stringify(sorted)}`;
}

export function resetRuntimeCaches(): void {
  verifiedExecutionCache.clear();
  preparedDocumentCache.clear();
  preparedArtifactsCache.clear();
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

export function buildDefaultInputs(definition: CalculationDefinition):
  | {
      readonly inputs: Record<string, number>;
      readonly inputTokens: Record<string, string>;
    }
  | undefined {
  const inputs: Record<string, number> = {};
  const inputTokens: Record<string, string> = {};
  for (const param of definition.inputs) {
    if (param.default === undefined) return undefined;
    const rawToken =
      param.numericType === 'float' && Number.isInteger(param.default)
        ? `${param.default}.0`
        : String(param.default);
    const checked = validateJsonInputNumber(
      param.name,
      param.default,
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
): Promise<VerifiedExecutionBundle> {
  const cacheKey = canonicalInputCacheKey(
    entry.id,
    definition.sourceClosureHash,
    inputTokens,
  );
  const cached = readLru(verifiedExecutionCache, cacheKey);
  if (cached) return cached;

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
      .filter((output) => output.invocationId === execution.entry.invocationId)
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
  writeLru(
    verifiedExecutionCache,
    cacheKey,
    bundle,
    MAX_VERIFIED_CACHE_ENTRIES,
  );
  return bundle;
}

export async function prepareRunDocument(
  entry: ReportManifestEntry,
  definition: CalculationDefinition,
  inputs: Record<string, number>,
  inputTokens: Readonly<Record<string, string>>,
): Promise<PreparedRunDocument> {
  const cacheKey = canonicalInputCacheKey(
    entry.id,
    definition.sourceClosureHash,
    inputTokens,
  );
  const cached = readLru(preparedDocumentCache, cacheKey);
  if (cached) return cached;

  const verified = await executeAndVerify(
    entry,
    definition,
    inputs,
    inputTokens,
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
): Promise<PreparedRunArtifacts> {
  const cacheKey = canonicalInputCacheKey(
    entry.id,
    definition.sourceClosureHash,
    inputTokens,
  );
  const cached = readLru(preparedArtifactsCache, cacheKey);
  if (cached) return cached;

  const preparedDoc = await prepareRunDocument(
    entry,
    definition,
    inputs,
    inputTokens,
  );
  const html = Buffer.from(
    buildPreparedHtml(preparedDoc.document, { css: getCompiledStyleCss() }),
    'utf8',
  );
  const artifacts: PreparedRunArtifacts = {
    ...preparedDoc,
    html,
  };
  writeLru(
    preparedArtifactsCache,
    cacheKey,
    artifacts,
    MAX_ARTIFACTS_CACHE_ENTRIES,
  );
  return artifacts;
}

export function executeBatchVerified(
  entry: ReportManifestEntry,
  definition: CalculationDefinition,
  request: ParsedDevBatchRequest,
): Promise<DevBatchResponse> {
  return executeDevBatch({
    sourcePath: resolve(LIBRARY_ROOT, entry.source),
    functionName: entry.function,
    ...(entry.projectRoot
      ? { projectRoot: resolve(LIBRARY_ROOT, entry.projectRoot) }
      : {}),
    definition,
    request,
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
