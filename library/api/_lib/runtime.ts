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

export interface VerifiedExecutionBundle {
  readonly execution: ExecutionPayload;
  readonly executionBytes: Buffer;
  readonly verification: VerificationReport;
  readonly outputs: Record<string, number>;
  readonly checks: CommandReport['checks'];
}

export interface PreparedRunArtifacts extends VerifiedExecutionBundle {
  readonly document: PreparedDocument;
  readonly html: Buffer;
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

  return {
    execution,
    executionBytes,
    verification,
    outputs,
    checks,
  };
}

export async function prepareRunArtifacts(
  entry: ReportManifestEntry,
  definition: CalculationDefinition,
  inputs: Record<string, number>,
  inputTokens: Readonly<Record<string, string>>,
): Promise<PreparedRunArtifacts> {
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
    const html = Buffer.from(
      buildPreparedHtml(document, { css: getCompiledStyleCss() }),
      'utf8',
    );
    return {
      ...verified,
      checks: {
        ...verified.checks,
        documentContent: { status: 'passed' },
        rendering: { status: 'not_applicable' },
        visualInspection: { status: 'pending' },
      },
      document,
      html,
    };
  } catch (error) {
    if (error instanceof DocumentPreparationError) {
      throw new HttpError(422, error.message, error.diagnostics);
    }
    throw error;
  }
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
  pdfMeta?: { readonly sha256: string },
) {
  return {
    runId,
    execution: parseStrictJson(artifacts.executionBytes.toString('utf8')),
    document: artifacts.document,
    verification: artifacts.verification,
    reference: null,
    checks: {
      ...artifacts.checks,
      ...(pdfMeta ? { rendering: { status: 'passed' as const } } : {}),
    },
    artifacts: {
      html: { sha256: sha256(artifacts.html) },
      pdf: pdfMeta ? { sha256: pdfMeta.sha256 } : null,
    },
    presentation: [],
  };
}

export function buildStepsPayload(
  runId: string,
  artifacts: PreparedRunArtifacts,
) {
  return projectRunSteps(artifacts.document, artifacts.execution, {
    runId,
    checks: artifacts.checks,
    verification: artifacts.verification,
  });
}
