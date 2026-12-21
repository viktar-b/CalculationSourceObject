import { createHash } from 'node:crypto';
import {
  type CalculationDefinition,
  type Diagnostic,
  formatInputBounds,
  formatInputChoices,
  matchesInputBounds,
  matchesInputChoice,
} from '@cs-object/core';
import {
  jsonBytes,
  parseStrictJsonWithTokens,
  validateJsonInputNumber,
} from './strict-json.ts';

export const DEFAULT_MAX_BODY_BYTES = 64 * 1024;
export const BATCH_MAX_BODY_BYTES = 4 * 1024 * 1024;
export const MAX_BATCH_ROWS = 10_000;

export class HttpError extends Error {
  readonly status: number;
  readonly diagnostics: Diagnostic[];

  constructor(status: number, message: string, diagnostics: Diagnostic[] = []) {
    super(message);
    this.status = status;
    this.diagnostics = diagnostics;
  }
}

export interface ParsedInputs {
  readonly inputs: Record<string, number>;
  readonly inputTokens: Record<string, string>;
}

export type BatchOnError = 'collect' | 'fail-fast';

export interface BatchRowInput {
  readonly row: number;
  readonly inputs: Record<string, number>;
  readonly inputTokens: Record<string, string>;
}

export interface BatchRowError {
  readonly row: number;
  readonly stage: Diagnostic['stage'];
  readonly code: string;
  readonly message: string;
  readonly diagnostics: Diagnostic[];
}

export interface ParsedBatchRequest {
  readonly totalRows: number;
  readonly outputColumns: readonly string[];
  readonly onError: BatchOnError;
  readonly validRows: readonly BatchRowInput[];
  readonly prevalidationErrors: readonly BatchRowError[];
}

export function sha256(bytes: Uint8Array | string): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function assertJsonContentType(request: Request): void {
  const header = request.headers.get('content-type') ?? '';
  if (!/^application\/json(?:\s*;.*)?$/i.test(header)) {
    throw new HttpError(415, 'Content-Type must be application/json');
  }
}

export async function readUtf8Body(
  request: Request,
  maxBytes = DEFAULT_MAX_BODY_BYTES,
): Promise<string> {
  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader !== null) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new HttpError(413, `Request body exceeds ${maxBytes} bytes`);
    }
  }
  const arrayBuffer = await request.arrayBuffer();
  if (arrayBuffer.byteLength > maxBytes) {
    throw new HttpError(413, `Request body exceeds ${maxBytes} bytes`);
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(arrayBuffer);
  } catch {
    throw new HttpError(400, 'Request must be UTF-8 JSON');
  }
}

export function parseInputRequest(
  text: string,
  definition: Pick<CalculationDefinition, 'inputs'>,
): ParsedInputs {
  let body: unknown;
  let tokens: ReturnType<typeof parseStrictJsonWithTokens>['tokens'];
  try {
    const parsed = parseStrictJsonWithTokens(text);
    body = parsed.value;
    tokens = parsed.tokens;
  } catch (error) {
    throw new HttpError(
      400,
      error instanceof Error ? error.message : 'Invalid JSON',
    );
  }
  if (
    !isPlainRecord(body) ||
    Object.keys(body).length !== 1 ||
    !Object.hasOwn(body, 'inputs')
  ) {
    throw new HttpError(400, 'Request must contain only an inputs object');
  }
  const values = body.inputs;
  if (!isPlainRecord(values)) {
    throw new HttpError(400, 'inputs must be an object');
  }
  const parameters = new Map(
    definition.inputs.map((input) => [input.name, input]),
  );
  const entries: [string, number][] = [];
  const tokenEntries: [string, string][] = [];
  for (const [name, value] of Object.entries(values)) {
    const input = parameters.get(name);
    if (!input) throw new HttpError(400, `Unknown input ${name}`);
    const checked = validateJsonInputNumber(
      name,
      value,
      tokens.getProperty(values, name),
      input.numericType,
    );
    if (!checked.ok) throw new HttpError(400, checked.message);
    if (input.choices && !matchesInputChoice(checked.value, input.choices)) {
      throw new HttpError(
        400,
        `${name} must be one of: ${formatInputChoices(input.choices)}`,
      );
    }
    if (input.bounds && !matchesInputBounds(checked.value, input.bounds)) {
      throw new HttpError(
        400,
        `${name} must satisfy ${formatInputBounds(input.bounds, { unit: input.unit })}${input.bounds.reason ? ` (${input.bounds.reason})` : ''}`,
      );
    }
    entries.push([name, checked.value]);
    tokenEntries.push([name, checked.token]);
  }
  for (const input of definition.inputs) {
    if (!Object.hasOwn(values, input.name) && input.default === undefined) {
      throw new HttpError(400, `Missing input ${input.name}`);
    }
  }
  return {
    inputs: Object.fromEntries(entries),
    inputTokens: Object.fromEntries(tokenEntries),
  };
}

const ALLOWED_BATCH_KEYS = new Set([
  'rows',
  'columns',
  'fixed',
  'outputs',
  'onError',
]);

function collectInputDomainDiagnostics(
  input: CalculationDefinition['inputs'][number],
  value: number,
  diagnostics: Diagnostic[],
): void {
  if (input.choices && !matchesInputChoice(value, input.choices)) {
    diagnostics.push({
      code: 'INPUT_CHOICE_INVALID',
      stage: 'usage',
      message: `${input.name} must be one of: ${formatInputChoices(input.choices)}`,
    });
  }
  if (input.bounds && !matchesInputBounds(value, input.bounds)) {
    diagnostics.push({
      code: 'INPUT_OUT_OF_RANGE',
      stage: 'usage',
      message: `${input.name} must satisfy ${formatInputBounds(input.bounds, { unit: input.unit })}${input.bounds.reason ? ` (${input.bounds.reason})` : ''}`,
    });
  }
}

export function parseBatchRequest(
  text: string,
  definition: Pick<CalculationDefinition, 'inputs' | 'outputs'>,
): ParsedBatchRequest {
  let parsedValue: unknown;
  let tokens: ReturnType<typeof parseStrictJsonWithTokens>['tokens'];
  try {
    const parsed = parseStrictJsonWithTokens(text);
    parsedValue = parsed.value;
    tokens = parsed.tokens;
  } catch (error) {
    throw new HttpError(
      400,
      error instanceof Error ? error.message : 'Invalid JSON',
    );
  }
  if (!isPlainRecord(parsedValue)) {
    throw new HttpError(400, 'Batch request body must be a JSON object');
  }
  for (const key of Object.keys(parsedValue)) {
    if (!ALLOWED_BATCH_KEYS.has(key)) {
      throw new HttpError(400, `Unknown batch request field ${key}`);
    }
  }
  if (!Object.hasOwn(parsedValue, 'rows') || !Array.isArray(parsedValue.rows)) {
    throw new HttpError(400, 'rows must be an array');
  }
  const rawRows = parsedValue.rows;
  if (rawRows.length > MAX_BATCH_ROWS) {
    throw new HttpError(400, `Batch rows exceed maximum of ${MAX_BATCH_ROWS}`);
  }

  let onError: BatchOnError = 'collect';
  if (parsedValue.onError !== undefined) {
    if (
      parsedValue.onError !== 'collect' &&
      parsedValue.onError !== 'fail-fast'
    ) {
      throw new HttpError(400, 'onError must be "collect" or "fail-fast"');
    }
    onError = parsedValue.onError;
  }

  const parameters = new Map(
    definition.inputs.map((input) => [input.name, input]),
  );
  const requiredParameters = definition.inputs.filter(
    (input) => input.default === undefined,
  );
  const declaredOutputs = new Set(
    definition.outputs.map((output) => output.name),
  );

  let outputColumns: string[];
  if (parsedValue.outputs === undefined) {
    outputColumns = definition.outputs.map((output) => output.name);
  } else {
    if (
      !Array.isArray(parsedValue.outputs) ||
      parsedValue.outputs.length === 0
    ) {
      throw new HttpError(
        400,
        'outputs must be a non-empty array of output names',
      );
    }
    const seenOutputs = new Set<string>();
    outputColumns = [];
    for (const item of parsedValue.outputs) {
      if (typeof item !== 'string' || !declaredOutputs.has(item)) {
        throw new HttpError(400, `Unknown output ${String(item)}`);
      }
      if (seenOutputs.has(item)) {
        throw new HttpError(400, `Duplicate output ${item}`);
      }
      seenOutputs.add(item);
      outputColumns.push(item);
    }
  }

  const fixedInputs: Record<string, number> = Object.create(null);
  const fixedTokens: Record<string, string> = Object.create(null);
  const fixedKeys = new Set<string>();
  const fixedDomainDiagnostics: Diagnostic[] = [];
  if (parsedValue.fixed !== undefined) {
    if (!isPlainRecord(parsedValue.fixed)) {
      throw new HttpError(400, 'fixed must be an object');
    }
    for (const [name, value] of Object.entries(parsedValue.fixed)) {
      const input = parameters.get(name);
      if (!input) throw new HttpError(400, `Unknown input ${name}`);
      const checked = validateJsonInputNumber(
        name,
        value,
        tokens.getProperty(parsedValue.fixed, name),
        input.numericType,
      );
      if (!checked.ok) throw new HttpError(400, checked.message);
      fixedInputs[name] = checked.value;
      fixedTokens[name] = checked.token;
      fixedKeys.add(name);
      collectInputDomainDiagnostics(
        input,
        checked.value,
        fixedDomainDiagnostics,
      );
    }
  }

  let columns: string[] | undefined;
  let columnsSet: Set<string> | undefined;
  if (parsedValue.columns !== undefined) {
    if (!Array.isArray(parsedValue.columns)) {
      throw new HttpError(400, 'columns must be an array of parameter names');
    }
    columns = [];
    columnsSet = new Set<string>();
    for (const item of parsedValue.columns) {
      if (typeof item !== 'string' || !parameters.has(item)) {
        throw new HttpError(400, `Unknown column ${String(item)}`);
      }
      if (columnsSet.has(item)) {
        throw new HttpError(400, `Duplicate column ${item}`);
      }
      if (fixedKeys.has(item)) {
        throw new HttpError(
          400,
          `Parameter ${item} cannot appear in both fixed and columns`,
        );
      }
      columnsSet.add(item);
      columns.push(item);
    }
  }

  if (rawRows.length === 0) {
    if (columnsSet !== undefined) {
      for (const required of requiredParameters) {
        if (!columnsSet.has(required.name) && !fixedKeys.has(required.name)) {
          throw new HttpError(400, `Missing input ${required.name}`);
        }
      }
    }
    if (onError === 'fail-fast' && fixedDomainDiagnostics.length > 0) {
      throw new HttpError(
        400,
        fixedDomainDiagnostics[0].message,
        fixedDomainDiagnostics,
      );
    }
    return {
      totalRows: 0,
      outputColumns,
      onError,
      validRows: [],
      prevalidationErrors: [],
    };
  }

  const validRows: BatchRowInput[] = [];
  const prevalidationErrors: BatchRowError[] = [];
  const firstRow = rawRows[0];

  if (Array.isArray(firstRow)) {
    if (columns === undefined || columnsSet === undefined) {
      throw new HttpError(400, 'columns is required when rows are arrays');
    }
    for (const required of requiredParameters) {
      if (!columnsSet.has(required.name) && !fixedKeys.has(required.name)) {
        throw new HttpError(400, `Missing input ${required.name}`);
      }
    }
    const columnInputs = columns.map((name) => {
      const input = parameters.get(name);
      if (!input) throw new HttpError(400, `Unknown column ${name}`);
      return input;
    });
    for (let rowIndex = 0; rowIndex < rawRows.length; rowIndex += 1) {
      const row = rawRows[rowIndex];
      if (!Array.isArray(row)) {
        throw new HttpError(400, `Row ${rowIndex} must be an array`);
      }
      if (row.length !== columnInputs.length) {
        throw new HttpError(
          400,
          `Row ${rowIndex} length (${row.length}) does not match columns length (${columnInputs.length})`,
        );
      }
      const rowInputs: Record<string, number> = Object.assign(
        Object.create(null),
        fixedInputs,
      );
      const rowTokens: Record<string, string> = Object.assign(
        Object.create(null),
        fixedTokens,
      );
      const rowDiagnostics: Diagnostic[] = [...fixedDomainDiagnostics];
      for (let colIndex = 0; colIndex < columnInputs.length; colIndex += 1) {
        const input = columnInputs[colIndex];
        const checked = validateJsonInputNumber(
          input.name,
          row[colIndex],
          tokens.getElement(row, colIndex),
          input.numericType,
        );
        if (!checked.ok) {
          throw new HttpError(400, `Row ${rowIndex}: ${checked.message}`);
        }
        rowInputs[input.name] = checked.value;
        rowTokens[input.name] = checked.token;
        collectInputDomainDiagnostics(input, checked.value, rowDiagnostics);
      }
      if (rowDiagnostics.length > 0) {
        prevalidationErrors.push({
          row: rowIndex,
          stage: rowDiagnostics[0].stage,
          code: rowDiagnostics[0].code,
          message: rowDiagnostics[0].message,
          diagnostics: rowDiagnostics,
        });
      } else {
        validRows.push({
          row: rowIndex,
          inputs: rowInputs,
          inputTokens: rowTokens,
        });
      }
    }
  } else if (isPlainRecord(firstRow)) {
    if (columns !== undefined) {
      throw new HttpError(400, 'columns cannot be used with object rows');
    }
    for (let rowIndex = 0; rowIndex < rawRows.length; rowIndex += 1) {
      const row = rawRows[rowIndex];
      if (!isPlainRecord(row)) {
        throw new HttpError(400, `Row ${rowIndex} must be an object`);
      }
      const rowInputs: Record<string, number> = Object.assign(
        Object.create(null),
        fixedInputs,
      );
      const rowTokens: Record<string, string> = Object.assign(
        Object.create(null),
        fixedTokens,
      );
      const rowDiagnostics: Diagnostic[] = [...fixedDomainDiagnostics];
      for (const [name, value] of Object.entries(row)) {
        const input = parameters.get(name);
        if (!input) {
          throw new HttpError(400, `Row ${rowIndex}: Unknown input ${name}`);
        }
        if (fixedKeys.has(name)) {
          throw new HttpError(
            400,
            `Row ${rowIndex}: Parameter ${name} cannot appear in both fixed and row inputs`,
          );
        }
        const checked = validateJsonInputNumber(
          name,
          value,
          tokens.getProperty(row, name),
          input.numericType,
        );
        if (!checked.ok) {
          throw new HttpError(400, `Row ${rowIndex}: ${checked.message}`);
        }
        rowInputs[name] = checked.value;
        rowTokens[name] = checked.token;
        collectInputDomainDiagnostics(input, checked.value, rowDiagnostics);
      }
      for (const required of requiredParameters) {
        if (!Object.hasOwn(rowInputs, required.name)) {
          throw new HttpError(
            400,
            `Row ${rowIndex}: Missing input ${required.name}`,
          );
        }
      }
      if (rowDiagnostics.length > 0) {
        prevalidationErrors.push({
          row: rowIndex,
          stage: rowDiagnostics[0].stage,
          code: rowDiagnostics[0].code,
          message: rowDiagnostics[0].message,
          diagnostics: rowDiagnostics,
        });
      } else {
        validRows.push({
          row: rowIndex,
          inputs: rowInputs,
          inputTokens: rowTokens,
        });
      }
    }
  } else {
    throw new HttpError(400, 'Row 0 must be an array or object');
  }

  if (onError === 'fail-fast' && prevalidationErrors.length > 0) {
    const first = prevalidationErrors[0];
    throw new HttpError(400, first.message, first.diagnostics);
  }

  return {
    totalRows: rawRows.length,
    outputColumns,
    onError,
    validRows,
    prevalidationErrors,
  };
}

export function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {},
): Response {
  const data = jsonBytes(body);
  return new Response(new Uint8Array(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders,
    },
  });
}

export function errorResponse(
  error: unknown,
  extraHeaders: Record<string, string> = {},
): Response {
  const failure =
    error instanceof HttpError
      ? error
      : new HttpError(
          500,
          error instanceof Error ? error.message : 'Request failed',
        );
  return jsonResponse(
    { error: failure.message, diagnostics: failure.diagnostics },
    failure.status,
    extraHeaders,
  );
}
