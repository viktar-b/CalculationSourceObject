import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import {
  type CalculationDefinition,
  type Diagnostic,
  formatInputBounds,
  formatInputChoices,
  matchesInputBounds,
  matchesInputChoice,
} from '@cs-object/core';
import { HttpError } from './dev-errors.ts';
import { jsonBytes } from './evidence.ts';
import {
  parseStrictJsonWithTokens,
  validateJsonInputNumber,
} from './strict-json.ts';

export const DEFAULT_MAX_BODY_BYTES = 64 * 1024;
export const BATCH_MAX_BODY_BYTES = 4 * 1024 * 1024;
export const MAX_BATCH_ROWS = 10_000;

export interface ReadBodyOptions {
  readonly maxBytes?: number;
}

export interface ParsedDevInputs {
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

export interface ParsedDevBatchRequest {
  readonly totalRows: number;
  readonly outputColumns: readonly string[];
  readonly onError: BatchOnError;
  readonly validRows: readonly BatchRowInput[];
  readonly prevalidationErrors: readonly BatchRowError[];
}

export function parseDevInputRequest(
  text: string,
  definition: Pick<CalculationDefinition, 'inputs'>,
): ParsedDevInputs {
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
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    Object.keys(body).length !== 1 ||
    !('inputs' in body)
  )
    throw new HttpError(400, 'Request must contain only an inputs object');
  const values = body.inputs;
  if (!values || typeof values !== 'object' || Array.isArray(values))
    throw new HttpError(400, 'inputs must be an object');
  const valuesRecord = values as Record<string, unknown>;
  const parameters = new Map(
    definition.inputs.map((input) => [input.name, input]),
  );
  const entries: [string, number][] = [];
  const tokenEntries: [string, string][] = [];
  for (const [name, value] of Object.entries(valuesRecord)) {
    const input = parameters.get(name);
    if (!input) throw new HttpError(400, `Unknown input ${name}`);
    const checked = validateJsonInputNumber(
      name,
      value,
      tokens.getProperty(valuesRecord, name),
      input.numericType,
    );
    if (!checked.ok) throw new HttpError(400, checked.message);
    if (input.choices && !matchesInputChoice(checked.value, input.choices))
      throw new HttpError(
        400,
        `${name} must be one of: ${formatInputChoices(input.choices)}`,
      );
    if (input.bounds && !matchesInputBounds(checked.value, input.bounds))
      throw new HttpError(
        400,
        `${name} must satisfy ${formatInputBounds(input.bounds, { unit: input.unit })}${input.bounds.reason ? ` (${input.bounds.reason})` : ''}`,
      );
    entries.push([name, checked.value]);
    tokenEntries.push([name, checked.token]);
  }
  for (const input of definition.inputs) {
    if (!Object.hasOwn(valuesRecord, input.name) && input.default === undefined)
      throw new HttpError(400, `Missing input ${input.name}`);
  }
  return {
    inputs: Object.fromEntries(entries),
    inputTokens: Object.fromEntries(tokenEntries),
  };
}

export function parseDevInputs(
  text: string,
  definition: Pick<CalculationDefinition, 'inputs'>,
): Record<string, number> {
  return parseDevInputRequest(text, definition).inputs;
}

const ALLOWED_BATCH_KEYS = new Set([
  'rows',
  'columns',
  'fixed',
  'outputs',
  'onError',
]);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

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

export interface ParseDevBatchOptions {
  readonly maxRows?: number;
}

export function parseDevBatchRequest(
  body: string | Buffer,
  definition: Pick<CalculationDefinition, 'inputs' | 'outputs'>,
  options?: ParseDevBatchOptions,
): ParsedDevBatchRequest {
  let text: string;
  if (Buffer.isBuffer(body)) {
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(body);
    } catch {
      throw new HttpError(400, 'Request must be UTF-8 JSON');
    }
  } else {
    text = body;
  }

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
  const maxRows =
    options?.maxRows !== undefined &&
    Number.isInteger(options.maxRows) &&
    options.maxRows >= 0
      ? Math.min(options.maxRows, MAX_BATCH_ROWS)
      : MAX_BATCH_ROWS;
  if (rawRows.length > maxRows) {
    throw new HttpError(400, `Batch rows exceed maximum of ${maxRows}`);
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
    const fixedRecord = parsedValue.fixed;
    for (const [name, value] of Object.entries(fixedRecord)) {
      const input = parameters.get(name);
      if (!input) throw new HttpError(400, `Unknown input ${name}`);
      const checked = validateJsonInputNumber(
        name,
        value,
        tokens.getProperty(fixedRecord, name),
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

export function send(
  response: ServerResponse,
  status: number,
  data: Buffer,
  type: string,
): void {
  response.writeHead(status, {
    'Content-Type': type,
    'Content-Length': data.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  response.end(data);
}

function formatBodyLimitMessage(maxBytes: number): string {
  if (maxBytes % (1024 * 1024) === 0) {
    return `Request body exceeds ${maxBytes / (1024 * 1024)} MiB`;
  }
  if (maxBytes % 1024 === 0) {
    return `Request body exceeds ${maxBytes / 1024} KiB`;
  }
  return `Request body exceeds ${maxBytes} bytes`;
}

export async function readBody(
  request: IncomingMessage,
  options: ReadBodyOptions = {},
): Promise<string> {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BODY_BYTES;
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    length += bytes.length;
    if (length > maxBytes) {
      request.resume();
      throw new HttpError(413, formatBodyLimitMessage(maxBytes));
    }
    chunks.push(bytes);
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(
      Buffer.concat(chunks),
    );
  } catch {
    throw new HttpError(400, 'Request must be UTF-8 JSON');
  }
}

export function assertSameOriginRequest(
  request: IncomingMessage,
  origin: string,
  stopping: boolean,
): URL {
  if (stopping) throw new HttpError(503, 'Server is shutting down');
  if (
    request.headers.host !== new URL(origin).host ||
    (request.headers.origin !== undefined && request.headers.origin !== origin)
  ) {
    throw new HttpError(
      403,
      'Only same-origin localhost requests are accepted',
    );
  }
  const url = new URL(request.url ?? '/', origin);
  if (url.origin !== origin) {
    throw new HttpError(403, 'Invalid request origin');
  }
  return url;
}

export function assertJsonContentType(request: IncomingMessage): void {
  if (
    !/^application\/json(?:\s*;.*)?$/i.test(
      request.headers['content-type'] ?? '',
    )
  ) {
    throw new HttpError(415, 'Content-Type must be application/json');
  }
}

export function sendHttpError(response: ServerResponse, error: unknown): void {
  if (response.destroyed || response.headersSent) return;
  const failure =
    error instanceof HttpError
      ? error
      : new HttpError(
          500,
          error instanceof Error ? error.message : 'Request failed',
        );
  if (failure.status === 413) response.setHeader('Connection', 'close');
  send(
    response,
    failure.status,
    jsonBytes({ error: failure.message, diagnostics: failure.diagnostics }),
    'application/json',
  );
}

export interface LocalDevHttpServerOptions {
  readonly port: number;
  readonly maxConnections: number;
  readonly onRequest: (
    request: IncomingMessage,
    response: ServerResponse,
    url: URL,
  ) => Promise<void> | void;
  readonly onBeforeClose?: () => void;
  readonly onAfterClose?: () => Promise<void> | void;
}

export interface LocalDevHttpServer {
  readonly origin: string;
  readonly close: () => Promise<void>;
}

export async function startLocalDevHttpServer(
  options: LocalDevHttpServerOptions,
): Promise<LocalDevHttpServer> {
  let origin = '';
  let stopping = false;
  const server = createServer(async (request, response) => {
    try {
      const url = assertSameOriginRequest(request, origin, stopping);
      await options.onRequest(request, response, url);
    } catch (error) {
      sendHttpError(response, error);
    }
  });
  server.requestTimeout = 15_000;
  server.headersTimeout = 10_000;
  server.maxConnections = options.maxConnections;
  server.keepAliveTimeout = 5_000;
  await new Promise<void>((success, failure) => {
    server.once('error', failure);
    server.listen(options.port, '127.0.0.1', () => {
      server.off('error', failure);
      success();
    });
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    server.close();
    throw new Error('Missing localhost address');
  }
  origin = `http://127.0.0.1:${address.port}`;
  return {
    origin,
    close: async () => {
      stopping = true;
      options.onBeforeClose?.();
      const closed = new Promise<void>((done) => server.close(() => done()));
      server.closeAllConnections();
      await Promise.allSettled([closed, options.onAfterClose?.()]);
    },
  };
}
