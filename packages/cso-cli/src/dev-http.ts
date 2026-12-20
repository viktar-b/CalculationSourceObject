import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import {
  type CalculationDefinition,
  formatInputBounds,
  formatInputChoices,
  matchesInputBounds,
  matchesInputChoice,
} from '@cs-object/core';
import { HttpError } from './dev-errors.ts';
import { jsonBytes } from './evidence.ts';
import {
  NumericTokenError,
  parseNumericToken,
  readFlatJsonNumberTokens,
} from './numeric-tokens.ts';
import { parseStrictJson } from './strict-json.ts';

export interface ParsedDevInputs {
  readonly inputs: Record<string, number>;
  readonly inputTokens: Record<string, string>;
}

export function parseDevInputRequest(
  text: string,
  definition: Pick<CalculationDefinition, 'inputs'>,
): ParsedDevInputs {
  let body: unknown;
  try {
    body = parseStrictJson(text);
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
  const parameters = new Map(
    definition.inputs.map((input) => [input.name, input]),
  );
  const parsedEntries = Object.entries(values);
  for (const [name, value] of parsedEntries) {
    const input = parameters.get(name);
    if (!input) throw new HttpError(400, `Unknown input ${name}`);
    if (
      typeof value !== 'number' ||
      !Number.isFinite(value) ||
      (input.numericType === 'int' && !Number.isSafeInteger(value))
    )
      throw new HttpError(
        400,
        `${name} requires a finite ${input.numericType === 'int' ? 'safe integer' : 'number'}`,
      );
  }

  // JSON.parse rounds large integer tokens and strips float spellings before we inspect them.
  let rawTokens: [string, string][];
  try {
    rawTokens = readFlatJsonNumberTokens(text, {
      wrapperKey: 'inputs',
      prevalidated: true,
    });
  } catch (error) {
    throw new HttpError(
      400,
      error instanceof NumericTokenError
        ? 'inputs must be an object of JSON numbers'
        : error instanceof Error
          ? error.message
          : 'Invalid JSON',
    );
  }
  if (rawTokens.length !== parsedEntries.length)
    throw new HttpError(400, 'inputs must be an object of JSON numbers');

  const entries: [string, number][] = [];
  const tokenEntries: [string, string][] = [];
  for (const [name, rawToken] of rawTokens) {
    const input = parameters.get(name);
    if (!input) throw new HttpError(400, `Unknown input ${name}`);
    let parsed: { value: number; token: string };
    try {
      parsed = parseNumericToken(rawToken, {
        numericType: input.numericType,
        name,
      });
    } catch (error) {
      if (error instanceof NumericTokenError) {
        throw new HttpError(400, error.message);
      }
      throw error;
    }
    if (input.choices && !matchesInputChoice(parsed.value, input.choices))
      throw new HttpError(
        400,
        `${name} must be one of: ${formatInputChoices(input.choices)}`,
      );
    if (input.bounds && !matchesInputBounds(parsed.value, input.bounds))
      throw new HttpError(
        400,
        `${name} must satisfy ${formatInputBounds(input.bounds, { unit: input.unit })}${input.bounds.reason ? ` (${input.bounds.reason})` : ''}`,
      );
    entries.push([name, parsed.value]);
    tokenEntries.push([name, parsed.token]);
  }
  for (const input of definition.inputs) {
    if (!Object.hasOwn(values, input.name) && input.default === undefined)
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

export async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    length += bytes.length;
    if (length > 64 * 1024) {
      request.resume();
      throw new HttpError(413, 'Request body exceeds 64 KiB');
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
