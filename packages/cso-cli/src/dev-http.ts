import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  type CalculationDefinition,
  formatInputBounds,
  formatInputChoices,
  matchesInputBounds,
  matchesInputChoice,
} from '@cs-object/core';
import { HttpError } from './dev-errors.ts';
import { jsonBytes } from './evidence.ts';
import { floatTokenPattern } from './json.ts';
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
  const entries: [string, number][] = [];
  for (const [name, value] of Object.entries(values)) {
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
    const normalized =
      input.numericType === 'int' && Object.is(value, -0) ? 0 : value;
    if (input.choices && !matchesInputChoice(normalized, input.choices))
      throw new HttpError(
        400,
        `${name} must be one of: ${formatInputChoices(input.choices)}`,
      );
    if (input.bounds && !matchesInputBounds(normalized, input.bounds))
      throw new HttpError(
        400,
        `${name} must satisfy ${formatInputBounds(input.bounds, { unit: input.unit })}${input.bounds.reason ? ` (${input.bounds.reason})` : ''}`,
      );
    entries.push([name, normalized]);
  }
  // JSON.parse rounds large integer tokens and strips float spellings before we inspect them.
  const tokenEntries: [string, string][] = [];
  for (const match of text.matchAll(
    /("(?:[^"\\]|\\.)*")\s*:\s*(-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/g,
  )) {
    const name: unknown = JSON.parse(match[1]);
    const token = match[2];
    const input = typeof name === 'string' ? parameters.get(name) : undefined;
    if (input?.numericType === 'int' && floatTokenPattern.test(token))
      throw new HttpError(
        400,
        `${name} requires an integer token without a decimal or exponent`,
      );
    const parsed = Number(token);
    if (!floatTokenPattern.test(token) && !Number.isSafeInteger(parsed))
      throw new HttpError(
        400,
        'Integer tokens must be within the safe integer range; use a decimal or exponent for floats',
      );
    if (typeof name === 'string' && input) {
      tokenEntries.push([
        name,
        Object.is(parsed, -0)
          ? input.numericType === 'int'
            ? '0'
            : '-0.0'
          : token,
      ]);
    }
  }
  if (tokenEntries.length !== entries.length)
    throw new HttpError(400, 'inputs must be an object of JSON numbers');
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
