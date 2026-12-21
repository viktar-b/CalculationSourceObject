import { readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import {
  type CalculationDefinition,
  type CommandReport,
  contractIssuesToDiagnostics,
  type Diagnostic,
  DiagnosticSchema,
  DocumentPreparationError,
  type ExecutionPayload,
  type InputBinding,
  NUMERIC_POLICY_ID,
  type PackedBatchRowDelta,
  type PreparedDocument,
  type PreparedExecutionVerifier,
  parseExecutionResponse,
  prepareExecutionDocument,
  prepareExecutionVerifier,
  projectRunSteps,
  type ReportManifestEntry,
  type ResolvedAsset,
  ResolvedAssetSchema,
  type VerificationReport,
  verifyExecution,
} from '@cs-object/core';
import { PreparedFormulaSheet } from '@cs-object/react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { z } from 'zod';
import { getCompiledStyleCss, LIBRARY_ROOT } from './manifest.ts';
import { invokePythonBatch, invokePythonExecute } from './python-client.ts';
import {
  type BatchRowError,
  type BatchRowInput,
  HttpError,
  type ParsedBatchRequest,
  sha256,
} from './request-parsing.ts';
import {
  floatTokenPattern,
  parseStrictJson,
  validateJsonInputNumber,
} from './strict-json.ts';

const DiagnosticsListSchema = z.array(DiagnosticSchema).min(1);

const COLLECTABLE_ROW_ERROR_CODES = new Set<string>([
  'INPUT_OUT_OF_RANGE',
  'INPUT_CHOICE_INVALID',
  'INPUT_PRECONDITION_FAILED',
  'EXECUTION_FAILED',
  'NON_FINITE_VALUE',
  'EXTERNAL_EXECUTION_FAILED',
]);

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

export interface HostedBatchResponse {
  readonly columns: readonly string[];
  readonly rows: (number[] | null)[];
  readonly errors: BatchRowError[];
  readonly summary: {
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
  };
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

function assertContainedPath(
  root: string,
  target: string,
  label: string,
): void {
  const rel = relative(root, target);
  if (rel.startsWith('..') || isAbsolute(rel)) {
    throw new Error(`${label} escapes containment root`);
  }
}

export function captureAssets(
  entry: ReportManifestEntry,
  execution: ExecutionPayload,
): ResolvedAsset[] {
  if (execution.assets.length === 0) return [];
  const rootRel = entry.projectRoot ?? dirname(entry.source);
  const libraryReal = realpathSync(LIBRARY_ROOT);
  const root = realpathSync(resolve(libraryReal, rootRel));
  assertContainedPath(libraryReal, root, 'Asset root');

  const captures = new Map<string, Buffer>();
  return execution.assets.map((asset) => {
    try {
      const assetPath = realpathSync(
        resolve(root, dirname(asset.moduleId), asset.path),
      );
      assertContainedPath(root, assetPath, 'Asset');
      if (!statSync(assetPath).isFile()) {
        throw new Error('Asset is not a regular file');
      }
      let bytes = captures.get(assetPath);
      if (!bytes) {
        bytes = readFileSync(assetPath);
        captures.set(assetPath, bytes);
      }
      if (sha256(bytes) !== asset.sha256) {
        throw new Error('Asset bytes changed since Python capture');
      }
      const png = bytes
        .subarray(0, 8)
        .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
      const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
      if (asset.mediaType === 'image/png' && !png) {
        throw new Error('Declared PNG has the wrong media signature');
      }
      if (asset.mediaType === 'image/jpeg' && !jpeg) {
        throw new Error('Declared JPEG has the wrong media signature');
      }
      if (asset.mediaType === 'image/svg+xml') {
        const xml = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        const xmlDecl = /^<\?xml[ \t\r\n][^?]*\?>/;
        const svgProlog =
          /^(?:[ \t\r\n]|<!--(?:[^-]|-(?!-))*-->)*<svg[ \t\r\n>]/;
        const body = xml.replace(xmlDecl, '');
        if (
          png ||
          jpeg ||
          /<!DOCTYPE|<!ENTITY/i.test(xml) ||
          body.includes('<?') ||
          !svgProlog.test(body)
        ) {
          throw new Error(
            'SVG requires UTF-8 SVG markup without document types or entities',
          );
        }
      }
      return ResolvedAssetSchema.parse({
        asset,
        dataUrl: `data:${asset.mediaType};base64,${bytes.toString('base64')}`,
      });
    } catch (error) {
      throw new DocumentPreparationError([
        {
          code: 'ASSET_CAPTURE_FAILED',
          stage: 'document',
          message: `${asset.moduleId}:${asset.path}: ${error instanceof Error ? error.message : String(error)}`,
        },
      ]);
    }
  });
}

function cssStringLiteral(value: string): string {
  let escaped = '"';
  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i];
    const code = value.charCodeAt(i);
    if (ch === '\\') escaped += '\\\\';
    else if (ch === '"') escaped += '\\"';
    else if (code === 0x0a || code === 0x0d || code === 0x0c) escaped += ' ';
    else if (ch === '<') escaped += '\\3c ';
    else if (ch === '>') escaped += '\\3e ';
    else if (ch === '/') escaped += '\\2f ';
    else if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
      escaped += `\\${code.toString(16)} `;
    } else {
      escaped += ch;
    }
  }
  return `${escaped}"`;
}

export function buildPreparedHtml(preparedDocument: PreparedDocument): string {
  const css = getCompiledStyleCss();
  const title = preparedDocument.title.trim();
  const runningTitleCss =
    title.length > 0
      ? `@media print{@page{margin:14mm 10mm 12mm 10mm;@top-left{content:${cssStringLiteral(title)};font-family:var(--cso-font-sans);font-size:8.5px;color:#667085;vertical-align:bottom;padding-bottom:2mm;max-width:140mm;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}}@page :first{margin-top:10mm;@top-left{content:none;}}}`
      : '';
  const markup = renderToStaticMarkup(
    createElement(PreparedFormulaSheet, { document: preparedDocument }),
  );
  return [
    '<!doctype html><html lang="en"><head><meta charset="utf-8">',
    renderToStaticMarkup(createElement('title', null, preparedDocument.title)),
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'; font-src data:">',
    `<meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}${runningTitleCss}</style></head><body class="cso-standalone-report">`,
    `<div class="cso-standalone-page">${markup}</div></body></html>`,
  ].join('');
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
    throw new HttpError(
      isUsage ? 400 : 422,
      isUsage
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
    const document = prepareExecutionDocument({
      ...(verified.execution.externalCalls
        ? { verificationReport: verified.verification }
        : {}),
      execution: verified.execution,
      assets: captureAssets(entry, verified.execution),
    });
    const html = Buffer.from(buildPreparedHtml(document), 'utf8');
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

function tokenNumericKind(token: string): 'int' | 'float' {
  return floatTokenPattern.test(token) ? 'float' : 'int';
}

interface PackedRootInputSpec {
  readonly name: string;
  readonly pos: number;
  readonly defaultVal: number | undefined;
  readonly defaultKind: 'int' | 'float' | undefined;
}

function verifyDispatchedRootInputs(
  definitionInputs: CalculationDefinition['inputs'],
  dispatchedRow: BatchRowInput,
  resolvedInputs: Readonly<Record<string, number>>,
  resolvedInputKinds: Readonly<Record<string, 'int' | 'float'>> | undefined,
  inputBindings: readonly InputBinding[] | undefined,
): string | undefined {
  if (Object.keys(resolvedInputs).length !== definitionInputs.length) {
    return 'Returned root resolvedInputs parameter set does not match calculation definition';
  }
  const bindingsByName = inputBindings
    ? new Map(inputBindings.map((b) => [b.parameterName, b]))
    : undefined;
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
    const expectedKind = isSupplied
      ? tokenNumericKind(dispatchedRow.inputTokens[name])
      : defInput.defaultNumericKind;
    if (
      expectedKind !== undefined &&
      resolvedInputKinds?.[name] !== expectedKind
    ) {
      return `Returned root resolvedInputKinds[${name}] does not match dispatched row numeric kind`;
    }
    if (bindingsByName) {
      const binding = bindingsByName.get(name);
      if (
        !binding ||
        binding.kind !== (isSupplied ? 'entrySupplied' : 'parsedDefault') ||
        !Object.is(binding.value, expectedValue)
      ) {
        return `Returned root inputBindings[${name}] does not match dispatched row`;
      }
    }
  }
  return undefined;
}

function verifyDispatchedPackedRootInputs(
  rootSpecs: readonly PackedRootInputSpec[],
  dispatchedRow: BatchRowInput,
  rootValues: readonly number[],
  rootKinds: string,
  inputBindings: readonly InputBinding[] | undefined,
  baseSuppliedKeys: ReadonlySet<string> | undefined,
): string | undefined {
  if (
    rootValues.length !== rootSpecs.length ||
    rootKinds.length !== rootSpecs.length
  ) {
    return 'Returned root resolvedInputs parameter set does not match calculation definition';
  }
  if (inputBindings === undefined) {
    const suppliedNames = Object.keys(dispatchedRow.inputs);
    if (
      baseSuppliedKeys === undefined ||
      suppliedNames.length !== baseSuppliedKeys.size ||
      !suppliedNames.every((name) => baseSuppliedKeys.has(name))
    ) {
      return 'Delta row omitted root inputBindings despite a changed supplied-parameter subset';
    }
  }
  for (const spec of rootSpecs) {
    const isSupplied = Object.hasOwn(dispatchedRow.inputs, spec.name);
    const expectedValue = isSupplied
      ? dispatchedRow.inputs[spec.name]
      : spec.defaultVal;
    if (
      expectedValue === undefined ||
      !Object.is(rootValues[spec.pos], expectedValue)
    ) {
      return `Returned root resolvedInputs[${spec.name}] does not match dispatched row input`;
    }
    const expectedKind = isSupplied
      ? tokenNumericKind(dispatchedRow.inputTokens[spec.name])
      : spec.defaultKind;
    if (expectedKind !== undefined) {
      const kc = rootKinds.charCodeAt(spec.pos);
      const actualKind =
        kc === 0x69 ? 'int' : kc === 0x66 ? 'float' : undefined;
      if (actualKind !== expectedKind) {
        return `Returned root resolvedInputKinds[${spec.name}] does not match dispatched row numeric kind`;
      }
    }
  }
  return undefined;
}

export async function executeBatchVerified(
  entry: ReportManifestEntry,
  definition: CalculationDefinition,
  request: ParsedBatchRequest,
): Promise<HostedBatchResponse> {
  if (request.validRows.length === 0) {
    const errors = [...request.prevalidationErrors].sort(
      (a, b) => a.row - b.row,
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

  const ndjson = await invokePythonBatch(
    entry.id,
    request.validRows,
    request.onError,
  );
  const lines = ndjson
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const dispatchedByRow = new Map<number, BatchRowInput>(
    request.validRows.map((item) => [item.row, item]),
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
  let baseSuppliedKeys: ReadonlySet<string> | undefined;
  let baseRootInvIndex = -1;
  let packedRootInputSpecs: readonly PackedRootInputSpec[] | undefined;
  let packedOutputIndices: Int32Array | undefined;
  let baseExternalCoverage: VerificationReport['externalCoverage'];
  let baseFormulaConsistencyStatus:
    | VerificationReport['checks']['formulaConsistency']['status']
    | undefined;
  let succeededCount = 0;

  const claimRowIndex = (rawRow: unknown): number => {
    if (
      typeof rawRow !== 'number' ||
      !Number.isInteger(rawRow) ||
      !dispatchedByRow.has(rawRow) ||
      receivedRows.has(rawRow)
    ) {
      throw new HttpError(
        422,
        'Python batch runtime returned an unknown or duplicate row index',
      );
    }
    receivedRows.add(rawRow);
    return rawRow;
  };

  for (const rawLine of lines) {
    let frame: unknown;
    try {
      frame = parseStrictJson(rawLine);
    } catch (error) {
      throw new HttpError(
        422,
        error instanceof Error
          ? `Invalid batch frame JSON: ${error.message}`
          : 'Invalid batch frame JSON',
      );
    }
    if (!isPlainRecord(frame) || typeof frame.kind !== 'string') {
      throw new HttpError(422, 'Invalid batch frame structure');
    }
    if (doneSeen) {
      throw new HttpError(422, 'Unexpected batch frame after completion');
    }

    switch (frame.kind) {
      case 'error': {
        const parsedDiag = DiagnosticsListSchema.safeParse(frame.diagnostics);
        const diagnostics: Diagnostic[] = parsedDiag.success
          ? parsedDiag.data
          : [
              {
                code: 'BATCH_WORKER_FAILED',
                stage: 'execution',
                message: 'Python batch worker failed',
              },
            ];
        const isPreHeaderUsage =
          !headerSeen && diagnostics.every((d) => d.stage === 'usage');
        throw new HttpError(
          isPreHeaderUsage ? 400 : 422,
          isPreHeaderUsage
            ? 'Invalid calculation inputs'
            : 'Calculation failed verification',
          diagnostics,
        );
      }

      case 'header': {
        if (
          headerSeen ||
          !hasExactKeys(frame, ['kind', 'sourceClosureHash']) ||
          typeof frame.sourceClosureHash !== 'string'
        ) {
          throw new HttpError(422, 'Invalid batch header frame');
        }
        if (frame.sourceClosureHash !== definition.sourceClosureHash) {
          throw new HttpError(
            409,
            'Calculation source changed during the request; calculate again',
          );
        }
        headerSeen = true;
        break;
      }

      case 'base': {
        if (!headerSeen || verifier !== undefined) {
          throw new HttpError(422, 'Invalid batch base frame sequence');
        }
        const rowIndex = claimRowIndex(frame.row);
        const parsedResponse = parseExecutionResponse(frame.response);
        if (!parsedResponse.success) {
          throw new HttpError(
            422,
            'Invalid base execution response',
            contractIssuesToDiagnostics(parsedResponse.error.issues),
          );
        }
        if (!parsedResponse.data.ok) {
          throw new HttpError(
            422,
            'Calculation failed verification',
            parsedResponse.data.diagnostics,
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
        if (!execution.authoring) {
          throw new HttpError(422, 'Public output evidence is required');
        }
        const prepared = prepareExecutionVerifier(execution);
        if (!prepared.ok) {
          throw new HttpError(
            422,
            'Calculation failed verification',
            prepared.invalidReport?.diagnostics ?? [],
          );
        }
        const report = prepared.verifyBase();
        if (!report.ok) {
          throw new HttpError(
            422,
            'Calculation failed verification',
            report.diagnostics,
          );
        }
        const dispatchedRow = dispatchedByRow.get(rowIndex);
        const rootIndex = execution.invocations.findIndex(
          (inv) => inv.id === execution.entry.invocationId,
        );
        const baseRootInv = execution.invocations[rootIndex];
        if (!dispatchedRow || !baseRootInv) {
          throw new HttpError(422, 'Missing base row root invocation');
        }
        const mismatch = verifyDispatchedRootInputs(
          definition.inputs,
          dispatchedRow,
          baseRootInv.resolvedInputs,
          baseRootInv.resolvedInputKinds,
          baseRootInv.inputBindings,
        );
        if (mismatch) throw new HttpError(422, mismatch);

        const baseRootParamPos = new Map<string, number>();
        const baseRootParamNames = Object.keys(baseRootInv.resolvedInputs);
        for (let i = 0; i < baseRootParamNames.length; i += 1) {
          baseRootParamPos.set(baseRootParamNames[i], i);
        }
        packedRootInputSpecs = definition.inputs.map((defInput) => ({
          name: defInput.name,
          pos: baseRootParamPos.get(defInput.name) ?? -1,
          defaultVal: defInput.default,
          defaultKind: defInput.defaultNumericKind,
        }));
        const outIdxByName = new Map<string, number>();
        for (let i = 0; i < execution.authoring.outputs.length; i += 1) {
          const out = execution.authoring.outputs[i];
          if (out.invocationId === execution.entry.invocationId) {
            outIdxByName.set(out.name, i);
          }
        }
        const outputIndices = new Int32Array(request.outputColumns.length);
        const rowValues = new Array<number>(request.outputColumns.length);
        for (let i = 0; i < request.outputColumns.length; i += 1) {
          const outIdx = outIdxByName.get(request.outputColumns[i]) ?? -1;
          if (outIdx < 0) {
            throw new HttpError(422, 'Base row omitted requested output');
          }
          outputIndices[i] = outIdx;
          rowValues[i] = execution.authoring.outputs[outIdx].value;
        }
        verifier = prepared;
        baseSuppliedKeys = new Set(Object.keys(dispatchedRow.inputs));
        baseRootInvIndex = rootIndex;
        packedOutputIndices = outputIndices;
        baseExternalCoverage = report.externalCoverage;
        baseFormulaConsistencyStatus = report.checks.formulaConsistency.status;
        outputRows[rowIndex] = rowValues;
        succeededCount += 1;
        break;
      }

      case 'packed_delta': {
        if (
          !headerSeen ||
          !verifier ||
          baseRootInvIndex < 0 ||
          !packedRootInputSpecs ||
          !packedOutputIndices
        ) {
          throw new HttpError(422, 'Batch delta frame received before base');
        }
        const rowIndex = claimRowIndex(frame.row);
        const packedPayload = frame.delta as PackedBatchRowDelta;
        const report = verifier.verifyPackedRow(packedPayload);
        if (!report.ok) {
          throw new HttpError(
            422,
            'Calculation failed verification',
            report.diagnostics,
          );
        }
        const dispatchedRow = dispatchedByRow.get(rowIndex);
        const rootVals = packedPayload.iv?.[baseRootInvIndex];
        const rootKinds = packedPayload.ik?.[baseRootInvIndex];
        if (!dispatchedRow || !rootVals || !rootKinds) {
          throw new HttpError(422, 'Delta row missing root inputs');
        }
        const mismatch = verifyDispatchedPackedRootInputs(
          packedRootInputSpecs,
          dispatchedRow,
          rootVals,
          rootKinds,
          packedPayload.rb,
          baseSuppliedKeys,
        );
        if (mismatch) throw new HttpError(422, mismatch);
        const uv = packedPayload.uv;
        if (!uv) throw new HttpError(422, 'Delta row omitted outputs');
        const rowValues = new Array<number>(packedOutputIndices.length);
        for (let i = 0; i < packedOutputIndices.length; i += 1) {
          const outIdx = packedOutputIndices[i];
          if (outIdx < 0 || outIdx >= uv.length) {
            throw new HttpError(422, 'Delta row omitted requested output');
          }
          rowValues[i] = uv[outIdx];
        }
        outputRows[rowIndex] = rowValues;
        succeededCount += 1;
        break;
      }

      case 'row_error': {
        const rowIndex = claimRowIndex(frame.row);
        const parsedDiag = DiagnosticsListSchema.safeParse(frame.diagnostics);
        if (!parsedDiag.success) {
          throw new HttpError(422, 'Invalid row_error diagnostics');
        }
        const primary = parsedDiag.data[0];
        if (!COLLECTABLE_ROW_ERROR_CODES.has(primary.code)) {
          throw new HttpError(
            422,
            'Calculation failed verification',
            parsedDiag.data,
          );
        }
        if (request.onError === 'fail-fast') {
          throw new HttpError(
            primary.stage === 'usage' ? 400 : 422,
            primary.message,
            parsedDiag.data,
          );
        }
        errorsByRow.set(rowIndex, {
          row: rowIndex,
          stage: primary.stage,
          code: primary.code,
          message: primary.message,
          diagnostics: parsedDiag.data,
        });
        break;
      }

      case 'done': {
        if (!headerSeen || typeof frame.unchanged !== 'boolean') {
          throw new HttpError(422, 'Invalid batch done frame');
        }
        doneSeen = true;
        doneUnchanged = frame.unchanged;
        break;
      }

      default:
        throw new HttpError(422, `Unsupported batch frame kind ${frame.kind}`);
    }
  }

  if (!doneSeen || !doneUnchanged) {
    throw new HttpError(
      422,
      'Batch calculation did not complete cleanly with unchanged source',
    );
  }
  if (receivedRows.size !== request.validRows.length) {
    throw new HttpError(
      422,
      'Batch calculation did not return every dispatched row',
    );
  }

  const errors = [...errorsByRow.values()].sort((a, b) => a.row - b.row);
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
        ...(baseFormulaConsistencyStatus
          ? { formulaConsistency: baseFormulaConsistencyStatus }
          : {}),
        ...(baseExternalCoverage
          ? { externalCoverage: baseExternalCoverage }
          : {}),
      },
      independentReferenceAgreement: {
        status: 'not_applicable',
        matched: 0,
      },
    },
  };
}
