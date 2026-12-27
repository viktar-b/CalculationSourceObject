import { readFileSync } from 'node:fs';
import {
  type CalculationDefinition,
  CalculationDefinitionResponseSchema,
  type CommandReport,
  DocumentPreparationError,
  type PreparedDocument,
  prepareExecutionDocument,
  projectRunSteps,
} from '@cs-object/core';
import { captureAssets, sha256 } from './assets.ts';
import {
  type BatchWorkerSpawner,
  type DevBatchResponse,
  executeDevBatch,
} from './dev-batch.ts';
import { HttpError } from './dev-errors.ts';
import type { ParsedDevBatchRequest } from './dev-http.ts';
import { jsonBytes, type PresentationMapping } from './evidence.ts';
import {
  buildCanonicalExecutionKey,
  type CacheOutcome,
  createVerifiedRowCache,
  deterministicRunId,
  resolveCanonicalInputs,
} from './execution-cache.ts';
import { LayoutInspectionError, renderPreparedPdf } from './pdf-rendering.ts';
import { buildPreparedHtml } from './prepared-html.ts';
import { runPythonProcessAsync } from './python-process.ts';
import { parseStrictJson } from './strict-json.ts';
import { executeAndVerifyAsync, type VerifiedCapture } from './verification.ts';
import type { VerifiedOptions } from './verified-arguments.ts';

export type DevTarget = Pick<
  VerifiedOptions,
  | 'sourcePath'
  | 'functionName'
  | 'projectRoot'
  | 'referencePath'
  | 'executionTimeoutMs'
>;
type Invocation = {
  definition: CalculationDefinition;
  inputs: Record<string, number>;
  inputTokens?: Readonly<Record<string, string>>;
  onCacheStatus?: (status: CacheOutcome) => void;
};
export type BatchInvocation = {
  readonly definition: CalculationDefinition;
  readonly request: ParsedDevBatchRequest;
  readonly signal?: AbortSignal;
  readonly onCacheStatus?: (status: CacheOutcome) => void;
};
export type DevLimits = {
  maximumRuns: number;
  maximumBytes: number;
  maximumAgeMs: number;
};
export interface ConcurrencyLock {
  tryAcquire(): boolean;
  release(): void;
}
export type PdfRenderLock = ConcurrencyLock;

export function createConcurrencyLock(): ConcurrencyLock {
  let busy = false;
  return {
    tryAcquire() {
      if (busy) return false;
      busy = true;
      return true;
    },
    release() {
      busy = false;
    },
  };
}
export interface DevRuntimeHooks {
  readonly skipInitialDescribe?: boolean;
  readonly cacheDefinition?: boolean | (() => boolean);
  readonly pdfLock?: ConcurrencyLock;
  readonly batchLock?: ConcurrencyLock;
  readonly spawnBatchWorker?: BatchWorkerSpawner;
}
export type DevRuntime = ReturnType<typeof createDevRuntime>;
type PdfState =
  | { kind: 'pending' }
  | { kind: 'rendering'; promise: Promise<Buffer> }
  | { kind: 'ready'; bytes: Buffer; presentation: PresentationMapping[] }
  | { kind: 'failed'; error: HttpError };
type Run = {
  id: string;
  canonicalKey?: string;
  outputs: Record<string, number>;
  checks: CommandReport['checks'];
  capture: VerifiedCapture;
  document: PreparedDocument;
  html: Buffer;
  bytes: number;
  expires: number;
  pdf: PdfState;
};
const defaults: DevLimits = {
  maximumRuns: 10,
  maximumBytes: 128 * 1024 * 1024,
  maximumAgeMs: 30 * 60_000,
};

async function describe(
  options: DevTarget,
  signal?: AbortSignal,
): Promise<CalculationDefinition> {
  const result = await runPythonProcessAsync({
    command: 'describe',
    args: [
      options.sourcePath,
      '--function',
      options.functionName,
      ...(options.projectRoot ? ['--project-root', options.projectRoot] : []),
    ],
    timeout: 30_000,
    killSignal: 'SIGKILL',
    maxBuffer: 4 * 1024 * 1024,
    signal,
  });
  if (signal?.aborted) {
    throw new HttpError(503, 'Server is shutting down');
  }
  if (result.error || result.signal)
    throw new HttpError(
      422,
      result.error?.message ?? `Python terminated by ${result.signal}`,
    );
  const response = CalculationDefinitionResponseSchema.parse(
    parseStrictJson(
      new TextDecoder('utf-8', { fatal: true }).decode(result.stdout),
    ),
  );
  if (!response.ok)
    throw new HttpError(
      422,
      'Cannot describe the calculation',
      response.diagnostics,
    );
  if (result.status !== 0)
    throw new HttpError(422, 'Python describe did not exit successfully');
  return response.definition;
}

export function createDevRuntime(
  options: DevTarget,
  limits: DevLimits = defaults,
  hooks?: DevRuntimeHooks,
) {
  const shouldCacheDefinition = () =>
    typeof hooks?.cacheDefinition === 'function'
      ? hooks.cacheDefinition()
      : Boolean(hooks?.cacheDefinition);
  let cachedDefinition: CalculationDefinition | undefined;
  let definitionVersion = 0;
  const cacheScopeId = `${options.sourcePath}:${options.functionName}`;
  const verifiedRowCache = createVerifiedRowCache({
    maxEntries: 2048,
    ttlMs: limits.maximumAgeMs,
  });
  const runIdByCanonicalKey = new Map<string, string>();
  function computeReferenceHash(): string | undefined | null {
    if (options.referencePath === undefined) return undefined;
    try {
      return sha256(readFileSync(options.referencePath));
    } catch {
      return null;
    }
  }
  let lastSourceClosureHash: string | undefined;
  function clearCachedDefinition() {
    definitionVersion += 1;
    cachedDefinition = undefined;
  }
  function noteDefinitionHash(hash: string) {
    if (lastSourceClosureHash !== undefined && lastSourceClosureHash !== hash) {
      verifiedRowCache.clear();
      runIdByCanonicalKey.clear();
    }
    lastSourceClosureHash = hash;
  }
  const runs = new Map<string, Run>();
  function deleteRun(id: string): void {
    const existing = runs.get(id);
    if (
      existing?.canonicalKey !== undefined &&
      runIdByCanonicalKey.get(existing.canonicalKey) === id
    ) {
      runIdByCanonicalKey.delete(existing.canonicalKey);
    }
    runs.delete(id);
  }
  const shutdown = new AbortController();
  const activeProcesses = new Set<Promise<unknown>>();
  let activePdf:
    | { run: Run; abort: AbortController; promise: Promise<Buffer> }
    | undefined;
  let activeBatch:
    | { abort: AbortController; promise: Promise<DevBatchResponse> }
    | undefined;
  let closed = false;
  let retiring = false;
  let retirePromise: Promise<void> | undefined;

  function trackProcess<T>(promise: Promise<T>): Promise<T> {
    const settled = promise.then(
      () => {
        activeProcesses.delete(settled);
      },
      () => {
        activeProcesses.delete(settled);
      },
    );
    activeProcesses.add(settled);
    return promise;
  }

  const retainedBytes = () =>
    [...runs.values()].reduce((sum, run) => sum + run.bytes, 0);
  function prune(extraBytes = 0, extraRuns = 0, keep?: Run) {
    if (
      extraBytes + (keep?.bytes ?? 0) > limits.maximumBytes ||
      extraRuns > limits.maximumRuns
    )
      throw new HttpError(
        413,
        'The retained report exceeds the local session limit',
      );
    for (const [id, run] of runs)
      if (run.expires <= Date.now() && run !== activePdf?.run && run !== keep)
        deleteRun(id);
    for (const [id, run] of runs) {
      if (
        retainedBytes() + extraBytes <= limits.maximumBytes &&
        runs.size + extraRuns <= limits.maximumRuns
      )
        break;
      if (run !== activePdf?.run && run !== keep) deleteRun(id);
    }
    if (
      retainedBytes() + extraBytes > limits.maximumBytes ||
      runs.size + extraRuns > limits.maximumRuns
    )
      throw new HttpError(
        413,
        'The retained report exceeds the local session limit',
      );
  }
  function pruneForRun(bytes: number, replace?: Run) {
    if (
      bytes > limits.maximumBytes ||
      limits.maximumRuns < 1 ||
      (replace !== undefined && replace === activePdf?.run)
    ) {
      throw new HttpError(
        413,
        'The retained report exceeds the local session limit',
      );
    }
    const protectedRun =
      activePdf && runs.has(activePdf.run.id) ? activePdf.run : undefined;
    if (
      (protectedRun?.bytes ?? 0) + bytes > limits.maximumBytes ||
      (protectedRun ? 1 : 0) + 1 > limits.maximumRuns
    ) {
      throw new HttpError(
        413,
        'The retained report exceeds the local session limit',
      );
    }
    for (const [id, run] of runs) {
      if (
        run.expires <= Date.now() &&
        run !== protectedRun &&
        run !== replace
      ) {
        deleteRun(id);
      }
    }
    const extraBytes = bytes - (replace?.bytes ?? 0);
    const extraRuns = replace ? 0 : 1;
    for (const [id, run] of runs) {
      if (
        retainedBytes() + extraBytes <= limits.maximumBytes &&
        runs.size + extraRuns <= limits.maximumRuns
      ) {
        break;
      }
      if (run !== protectedRun && run !== replace) {
        deleteRun(id);
      }
    }
    if (
      retainedBytes() + extraBytes > limits.maximumBytes ||
      runs.size + extraRuns > limits.maximumRuns
    ) {
      throw new HttpError(
        413,
        'The retained report exceeds the local session limit',
      );
    }
  }
  async function renderPdf(run: Run): Promise<Buffer> {
    if (run.pdf.kind === 'ready') return run.pdf.bytes;
    if (run.pdf.kind === 'rendering') return run.pdf.promise;
    if (run.pdf.kind === 'failed') throw run.pdf.error;
    if (activePdf)
      throw new HttpError(429, 'Another PDF is rendering; retry shortly');
    if (hooks?.pdfLock && !hooks.pdfLock.tryAcquire())
      throw new HttpError(429, 'Another PDF is rendering; retry shortly');
    let releaseLock = () => {
      hooks?.pdfLock?.release();
      releaseLock = () => {};
    };
    try {
      const abort = new AbortController();
      const timer = setTimeout(
        () => abort.abort(new Error('PDF rendering timed out')),
        90_000,
      );
      const promise = renderPreparedPdf(
        run.document,
        run.html.toString('utf8'),
        abort.signal,
      )
        .then((rendered) => {
          const addedBytes =
            rendered.pdf.length + jsonBytes(rendered.presentation).length;
          prune(addedBytes, 0, run);
          run.bytes += addedBytes;
          run.pdf = {
            kind: 'ready',
            bytes: rendered.pdf,
            presentation: rendered.presentation,
          };
          run.checks.rendering = { status: 'passed' };
          return rendered.pdf;
        })
        .catch((error: unknown) => {
          if (error instanceof HttpError && error.status === 413) {
            run.pdf = { kind: 'pending' };
            throw error;
          }
          const message =
            error instanceof Error ? error.message : 'PDF rendering failed';
          const failure = new HttpError(
            422,
            message,
            error instanceof LayoutInspectionError ? error.diagnostics : [],
          );
          run.pdf = { kind: 'failed', error: failure };
          run.checks.rendering = { status: 'failed' };
          throw failure;
        })
        .finally(() => {
          clearTimeout(timer);
          activePdf = undefined;
          releaseLock();
        });
      run.pdf = { kind: 'rendering', promise };
      activePdf = { run, abort, promise };
      return promise;
    } catch (error) {
      releaseLock();
      throw error;
    }
  }

  function assertOpen() {
    if (closed) throw new HttpError(503, 'Server is shutting down');
  }
  async function execute({ definition, inputs, inputTokens }: Invocation) {
    assertOpen();
    const verified = await trackProcess(
      executeAndVerifyAsync(
        {
          ...options,
          command: 'verify',
          inputs,
          ...(inputTokens === undefined ? {} : { inputTokens }),
        },
        options.executionTimeoutMs ?? 30_000,
        shutdown.signal,
      ),
    );
    assertOpen();
    if (verified.kind === 'failed') {
      const { provenance, diagnostics } = verified.outcome.report;
      const provenanceDrifted =
        (provenance.entrySourceHash !== undefined &&
          provenance.entrySourceHash !== definition.entrySourceHash) ||
        (provenance.sourceClosureHash !== undefined &&
          provenance.sourceClosureHash !== definition.sourceClosureHash);
      if (
        provenanceDrifted ||
        verified.outcome.exitCode === 2 ||
        diagnostics.some((diagnostic) => diagnostic.stage === 'source')
      ) {
        clearCachedDefinition();
      }
      throw new HttpError(
        verified.outcome.exitCode === 2 ? 400 : 422,
        verified.outcome.exitCode === 2
          ? 'Invalid calculation inputs'
          : 'Calculation failed verification',
        diagnostics,
      );
    }
    const { execution } = verified.capture;
    if (
      execution.entry.moduleId !== definition.entryModuleId ||
      execution.entry.sourceHash !== definition.entrySourceHash ||
      execution.sourceClosureHash !== definition.sourceClosureHash ||
      execution.entry.function !== definition.function
    ) {
      clearCachedDefinition();
      throw new HttpError(
        409,
        'Calculation source changed during the request; calculate again',
      );
    }
    if (!execution.authoring)
      throw new HttpError(422, 'Public output evidence is required');
    const outputs = Object.fromEntries(
      execution.authoring.outputs
        .filter(
          (output) => output.invocationId === execution.entry.invocationId,
        )
        .map((output) => [output.name, output.value]),
    );
    return { verified, execution, outputs };
  }
  function lookup(id: string): Run {
    assertOpen();
    prune();
    const run = runs.get(id);
    if (!run)
      throw new HttpError(
        404,
        'Run expired or does not exist; calculate again',
      );
    return run;
  }
  function summary(run: Run) {
    return structuredClone({
      id: run.id,
      outputs: run.outputs,
      checks: run.checks,
    });
  }
  async function createRun(invocation: Invocation) {
    assertOpen();
    prune();
    const referenceHash = computeReferenceHash();
    const resolved = resolveCanonicalInputs(
      invocation.definition,
      invocation.inputs,
      invocation.inputTokens,
    );
    const canonicalKey =
      referenceHash !== null
        ? buildCanonicalExecutionKey({
            scopeId: cacheScopeId,
            sourceClosureHash: invocation.definition.sourceClosureHash,
            canonicalInputSignature: resolved.signature,
            ...(referenceHash === undefined ? {} : { referenceHash }),
          })
        : undefined;
    if (canonicalKey !== undefined) {
      const existingId = runIdByCanonicalKey.get(canonicalKey);
      const existing = existingId ? runs.get(existingId) : undefined;
      if (
        existing &&
        existing.expires > Date.now() &&
        existing.pdf.kind !== 'failed'
      ) {
        existing.expires = Date.now() + limits.maximumAgeMs;
        runs.delete(existing.id);
        runs.set(existing.id, existing);
        invocation.onCacheStatus?.('hit');
        return summary(existing);
      }
    }

    const { verified, execution, outputs } = await execute(invocation);
    assertOpen();
    const capturedReferenceHash =
      verified.capture.referenceBytes !== undefined
        ? sha256(verified.capture.referenceBytes)
        : typeof referenceHash === 'string'
          ? referenceHash
          : undefined;
    const effectiveCanonicalKey =
      verified.capture.referenceBytes !== undefined
        ? buildCanonicalExecutionKey({
            scopeId: cacheScopeId,
            sourceClosureHash: invocation.definition.sourceClosureHash,
            canonicalInputSignature: resolved.signature,
            ...(capturedReferenceHash === undefined
              ? {}
              : { referenceHash: capturedReferenceHash }),
          })
        : canonicalKey;
    if (effectiveCanonicalKey !== undefined) {
      verifiedRowCache.set(effectiveCanonicalKey, {
        outputs: { ...outputs },
        matchedReference:
          verified.capture.verification.checks.independentReferenceAgreement
            .status === 'passed',
        formulaConsistency:
          verified.capture.verification.checks.formulaConsistency.status,
        ...(verified.capture.verification.externalCoverage === undefined
          ? {}
          : {
              externalCoverage: verified.capture.verification.externalCoverage,
            }),
      });
    }
    try {
      const document = prepareExecutionDocument({
        ...(execution.externalCalls
          ? { verificationReport: verified.capture.verification }
          : {}),
        execution,
        assets: captureAssets(
          options.sourcePath,
          execution,
          options.projectRoot,
        ),
      });
      const html = Buffer.from(buildPreparedHtml(document));
      const bytes =
        html.length +
        jsonBytes(document).length +
        verified.capture.executionBytes.length +
        (verified.capture.referenceBytes?.length ?? 0) +
        jsonBytes(verified.capture.verification).length;
      const runId = deterministicRunId({
        scopeId: cacheScopeId,
        sourceClosureHash: invocation.definition.sourceClosureHash,
        canonicalInputSignature: resolved.signature,
        ...(capturedReferenceHash
          ? { referenceHash: capturedReferenceHash }
          : {}),
      });
      const existingSameId = runs.get(runId);
      pruneForRun(bytes, existingSameId);
      if (existingSameId) {
        deleteRun(existingSameId.id);
      }
      const run: Run = {
        id: runId,
        ...(effectiveCanonicalKey === undefined
          ? {}
          : { canonicalKey: effectiveCanonicalKey }),
        outputs,
        checks: {
          ...verified.report.checks,
          documentContent: { status: 'passed' },
          visualInspection: { status: 'pending' },
        },
        capture: verified.capture,
        document,
        html,
        bytes,
        expires: Date.now() + limits.maximumAgeMs,
        pdf: { kind: 'pending' },
      };
      runs.set(run.id, run);
      if (effectiveCanonicalKey !== undefined) {
        runIdByCanonicalKey.set(effectiveCanonicalKey, run.id);
      }
      invocation.onCacheStatus?.('miss');
      return summary(run);
    } catch (error) {
      if (error instanceof DocumentPreparationError)
        throw new HttpError(422, error.message, error.diagnostics);
      throw error;
    }
  }
  const expiry = setInterval(
    () => prune(),
    Math.min(limits.maximumAgeMs, 60_000),
  );
  expiry.unref();
  return {
    async definition() {
      assertOpen();
      if (shouldCacheDefinition()) {
        if (cachedDefinition !== undefined) {
          return structuredClone(cachedDefinition);
        }
        const version = definitionVersion;
        const loaded = await trackProcess(describe(options, shutdown.signal));
        assertOpen();
        if (shouldCacheDefinition() && definitionVersion === version) {
          cachedDefinition = loaded;
        }
        noteDefinitionHash(loaded.sourceClosureHash);
        return structuredClone(loaded);
      }
      clearCachedDefinition();
      const loaded = await trackProcess(describe(options, shutdown.signal));
      assertOpen();
      noteDefinitionHash(loaded.sourceClosureHash);
      return loaded;
    },
    invalidateDefinition() {
      clearCachedDefinition();
      verifiedRowCache.clear();
      runIdByCanonicalKey.clear();
    },
    async calculate(invocation: Invocation) {
      assertOpen();
      const referenceHash = computeReferenceHash();
      let canonicalKey: string | undefined;
      if (referenceHash !== null) {
        const resolved = resolveCanonicalInputs(
          invocation.definition,
          invocation.inputs,
          invocation.inputTokens,
        );
        canonicalKey = buildCanonicalExecutionKey({
          scopeId: cacheScopeId,
          sourceClosureHash: invocation.definition.sourceClosureHash,
          canonicalInputSignature: resolved.signature,
          ...(referenceHash === undefined ? {} : { referenceHash }),
        });
        const cached = verifiedRowCache.get(canonicalKey);
        if (cached !== undefined) {
          invocation.onCacheStatus?.('hit');
          return { ...cached.outputs };
        }
      }
      const { verified, outputs } = await execute(invocation);
      if (canonicalKey !== undefined) {
        verifiedRowCache.set(canonicalKey, {
          outputs: { ...outputs },
          matchedReference:
            verified.capture.verification.checks.independentReferenceAgreement
              .status === 'passed',
          formulaConsistency:
            verified.capture.verification.checks.formulaConsistency.status,
          ...(verified.capture.verification.externalCoverage === undefined
            ? {}
            : {
                externalCoverage:
                  verified.capture.verification.externalCoverage,
              }),
        });
      }
      invocation.onCacheStatus?.('miss');
      return outputs;
    },
    async calculateBatch({
      definition,
      request,
      signal,
      onCacheStatus,
    }: BatchInvocation): Promise<DevBatchResponse> {
      assertOpen();
      if (retiring) {
        throw new HttpError(
          409,
          'Calculation source changed during the request; calculate again',
        );
      }
      if (signal?.aborted) {
        throw new HttpError(499, 'Client closed request');
      }
      if (activeBatch) {
        throw new HttpError(
          429,
          'Another batch calculation is running; retry shortly',
        );
      }
      if (hooks?.batchLock && !hooks.batchLock.tryAcquire()) {
        throw new HttpError(
          429,
          'Another batch calculation is running; retry shortly',
        );
      }
      let releaseLock = () => {
        hooks?.batchLock?.release();
        releaseLock = () => {};
      };
      let onShutdown: (() => void) | undefined;
      let onClientAbort: (() => void) | undefined;
      try {
        const abort = new AbortController();
        onShutdown = () => {
          abort.abort(new HttpError(503, 'Server is shutting down'));
        };
        onClientAbort = () => {
          abort.abort(new HttpError(499, 'Client closed request'));
        };
        if (shutdown.signal.aborted) {
          onShutdown();
        } else {
          shutdown.signal.addEventListener('abort', onShutdown, { once: true });
        }
        if (signal) {
          if (signal.aborted) {
            onClientAbort();
          } else {
            signal.addEventListener('abort', onClientAbort, { once: true });
          }
        }
        const promise = trackProcess(
          executeDevBatch({
            ...options,
            definition,
            request,
            signal: abort.signal,
            onClearCachedDefinition: clearCachedDefinition,
            rowCache: verifiedRowCache,
            cacheScopeId,
            ...(onCacheStatus === undefined ? {} : { onCacheStatus }),
            ...(hooks?.spawnBatchWorker === undefined
              ? {}
              : { spawnBatchWorker: hooks.spawnBatchWorker }),
          }),
        );
        activeBatch = { abort, promise };
        const result = await promise;
        assertOpen();
        return result;
      } finally {
        if (onShutdown) {
          shutdown.signal.removeEventListener('abort', onShutdown);
        }
        if (onClientAbort) {
          signal?.removeEventListener('abort', onClientAbort);
        }
        activeBatch = undefined;
        releaseLock();
      }
    },
    createRun,
    summary(id: string) {
      return summary(lookup(id));
    },
    html(id: string) {
      return lookup(id).html;
    },
    async pdf(id: string) {
      const bytes = await renderPdf(lookup(id));
      return { bytes, sha256: sha256(bytes) };
    },
    evidence(id: string) {
      const run = lookup(id);
      return jsonBytes({
        runId: run.id,
        execution: parseStrictJson(run.capture.executionBytes.toString('utf8')),
        document: run.document,
        verification: run.capture.verification,
        reference: run.capture.referenceBytes
          ? {
              sha256: sha256(run.capture.referenceBytes),
              content: parseStrictJson(
                run.capture.referenceBytes.toString('utf8'),
              ),
            }
          : null,
        checks: run.checks,
        artifacts: {
          html: { sha256: sha256(run.html) },
          pdf:
            run.pdf.kind === 'ready' ? { sha256: sha256(run.pdf.bytes) } : null,
        },
        presentation: run.pdf.kind === 'ready' ? run.pdf.presentation : [],
      });
    },
    steps(id: string) {
      const run = lookup(id);
      return jsonBytes(
        projectRunSteps(run.document, run.capture.execution, {
          runId: run.id,
          checks: run.checks,
          verification: run.capture.verification,
        }),
      );
    },
    retainedBytes,
    isRenderingPdf() {
      return activePdf !== undefined;
    },
    isBusy() {
      return (
        activePdf !== undefined ||
        activeBatch !== undefined ||
        activeProcesses.size > 0
      );
    },
    retire() {
      if (retirePromise) return retirePromise;
      retiring = true;
      clearCachedDefinition();
      clearInterval(expiry);
      activeBatch?.abort.abort(
        new HttpError(
          409,
          'Calculation source changed during the request; calculate again',
        ),
      );
      retirePromise = (async () => {
        while (!closed) {
          const pending: Promise<unknown>[] = [
            ...(activePdf ? [activePdf.promise] : []),
            ...(activeBatch ? [activeBatch.promise] : []),
            ...activeProcesses,
          ];
          if (pending.length === 0) break;
          await Promise.allSettled(pending);
          await new Promise<void>((resolve) => setImmediate(resolve));
        }
        closed = true;
        runs.clear();
        verifiedRowCache.clear();
        runIdByCanonicalKey.clear();
      })();
      return retirePromise;
    },
    async close() {
      closed = true;
      retiring = true;
      clearCachedDefinition();
      clearInterval(expiry);
      shutdown.abort(new Error('Server is shutting down'));
      const rendering = activePdf;
      rendering?.abort.abort(new Error('Server is shutting down'));
      const batch = activeBatch;
      batch?.abort.abort(new HttpError(503, 'Server is shutting down'));
      await Promise.allSettled([
        ...(rendering ? [rendering.promise] : []),
        ...(batch ? [batch.promise] : []),
        ...activeProcesses,
      ]);
      runs.clear();
      verifiedRowCache.clear();
      runIdByCanonicalKey.clear();
    },
  };
}
