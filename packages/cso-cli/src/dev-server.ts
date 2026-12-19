import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { PythonIdentifierSchema } from '@cs-object/core';
import { executionTimeout, UsageError } from './arguments.ts';
import { HttpError } from './dev-errors.ts';
import {
  assertJsonContentType,
  assertSameOriginRequest,
  parseDevInputRequest,
  readBody,
  send,
  sendHttpError,
} from './dev-http.ts';
import {
  type ManifestDevOptions,
  startManifestDevServer,
} from './dev-manifest.ts';
import {
  createDevRuntime,
  type DevLimits,
  type DevTarget,
} from './dev-runtime.ts';
import { devPage } from './dev-ui.ts';
import { jsonBytes } from './evidence.ts';

export {
  type ParsedDevInputs,
  parseDevInputRequest,
  parseDevInputs,
} from './dev-http.ts';

export type SingleDevOptions = DevTarget & {
  port: number;
  readonly manifestPath?: undefined;
};
export type ManifestDevArgs = ManifestDevOptions & {
  readonly sourcePath?: undefined;
  readonly functionName?: undefined;
  readonly projectRoot?: undefined;
  readonly referencePath?: undefined;
};
export type ParsedDevArgs = SingleDevOptions | ManifestDevArgs;

export const devHelp = `Usage:
  cso dev <file.cso.py> --function <name> [--project-root <dir>] [--port <0-65535>] [--reference <file.json>] [--timeout <seconds>]
  cso dev --manifest <reports.json> [--port <0-65535>] [--timeout <seconds>] [--no-watch] [--static <dir>]

Serve a verified calculation or multi-report manifest on 127.0.0.1. Port 0 chooses an available port.
PYTHON selects the installed cs-object interpreter.
In single-file mode, source path and function are fixed at startup.
In manifest mode, sources and reports.json are watched for live reload unless --no-watch is set.
`;

function parsePort(spelling = '3000'): number {
  const port = Number(spelling);
  if (!/^\d+$/.test(spelling) || !Number.isInteger(port) || port > 65535) {
    throw new UsageError('--port must be an integer between 0 and 65535');
  }
  return port;
}

function parseManifestDevArgs(args: string[]): ManifestDevOptions {
  const values = new Map<string, string>();
  let watch = true;
  let sawNoWatch = false;
  for (let index = 0; index < args.length; ) {
    const key = args[index];
    if (key === '--no-watch') {
      if (sawNoWatch) throw new UsageError(devHelp);
      sawNoWatch = true;
      watch = false;
      index += 1;
      continue;
    }
    const value = args[index + 1];
    if (
      !['--manifest', '--port', '--timeout', '--static'].includes(key) ||
      values.has(key) ||
      !value ||
      value.startsWith('--')
    ) {
      throw new UsageError(devHelp);
    }
    values.set(key, value);
    index += 2;
  }
  const manifestPath = values.get('--manifest');
  if (!manifestPath) throw new UsageError(devHelp);
  const port = parsePort(values.get('--port'));
  const staticDir = values.get('--static');
  return {
    manifestPath: resolve(manifestPath),
    port,
    watch,
    ...(staticDir ? { staticDir: resolve(staticDir) } : {}),
    ...(values.has('--timeout')
      ? { executionTimeoutMs: executionTimeout(values.get('--timeout') ?? '') }
      : {}),
  };
}

export function parseDevArgs(args: string[]): ParsedDevArgs {
  if (args.includes('--manifest')) {
    return parseManifestDevArgs(args);
  }
  const [source, ...rest] = args;
  if (!source || source.startsWith('-')) throw new UsageError(devHelp);
  const values = new Map<string, string>();
  for (let index = 0; index < rest.length; index += 2) {
    const key = rest[index];
    const value = rest[index + 1];
    if (
      ![
        '--function',
        '--project-root',
        '--port',
        '--reference',
        '--timeout',
      ].includes(key) ||
      values.has(key) ||
      !value ||
      value.startsWith('--')
    )
      throw new UsageError(devHelp);
    values.set(key, value);
  }
  const functionName = values.get('--function');
  if (!functionName || !PythonIdentifierSchema.safeParse(functionName).success)
    throw new UsageError('--function requires a Python identifier');
  const normalizedFunction = functionName.normalize('NFKC');
  if (!PythonIdentifierSchema.safeParse(normalizedFunction).success)
    throw new UsageError(
      '--function does not normalize to a valid Python identifier',
    );
  const port = parsePort(values.get('--port'));
  const projectRoot = values.get('--project-root');
  const reference = values.get('--reference');
  return {
    sourcePath: resolve(source),
    functionName: normalizedFunction,
    ...(projectRoot ? { projectRoot: resolve(projectRoot) } : {}),
    port,
    ...(reference ? { referencePath: resolve(reference) } : {}),
    ...(values.has('--timeout')
      ? { executionTimeoutMs: executionTimeout(values.get('--timeout') ?? '') }
      : {}),
  };
}

function withLinks(
  summary: ReturnType<ReturnType<typeof createDevRuntime>['summary']>,
) {
  const base = `/api/runs/${summary.id}`;
  return {
    ...summary,
    html: `${base}/report.html`,
    pdf: `${base}/report.pdf`,
    evidence: `${base}/evidence.json`,
  };
}

export async function startDevServer(
  options: SingleDevOptions,
  limits?: DevLimits,
) {
  const runtime = createDevRuntime(options, limits);
  let origin = '';
  let stopping = false;
  const server = createServer(async (request, response) => {
    try {
      const url = assertSameOriginRequest(request, origin, stopping);
      if (request.method === 'GET' && url.pathname === '/') {
        response.setHeader(
          'Content-Security-Policy',
          "default-src 'self'; script-src 'self'; style-src 'unsafe-inline'; frame-src 'self'; object-src 'none'; base-uri 'none'",
        );
        return send(
          response,
          200,
          Buffer.from(devPage.html),
          'text/html; charset=utf-8',
        );
      }
      if (request.method === 'GET' && url.pathname === '/app.js')
        return send(
          response,
          200,
          Buffer.from(devPage.script),
          'text/javascript; charset=utf-8',
        );
      if (request.method === 'GET' && url.pathname === '/api/definition')
        return send(
          response,
          200,
          jsonBytes(runtime.definition()),
          'application/json',
        );
      if (
        request.method === 'POST' &&
        ['/api/calculate', '/api/runs'].includes(url.pathname)
      ) {
        assertJsonContentType(request);
        const body = await readBody(request);
        const definition = runtime.definition();
        const invocation = {
          definition,
          ...parseDevInputRequest(body, definition),
        };
        if (url.pathname === '/api/calculate')
          return send(
            response,
            200,
            jsonBytes(runtime.calculate(invocation)),
            'application/json',
          );
        return send(
          response,
          201,
          jsonBytes(withLinks(runtime.createRun(invocation))),
          'application/json',
        );
      }
      const match =
        /^\/api\/runs\/([\da-f-]{36})(?:\/(report\.html|report\.pdf|evidence\.json))?$/.exec(
          url.pathname,
        );
      if (request.method === 'GET' && match) {
        const id = match[1];
        if (match[2] === 'report.html')
          return send(
            response,
            200,
            runtime.html(id),
            'text/html; charset=utf-8',
          );
        if (match[2] === 'report.pdf') {
          const artifact = await runtime.pdf(id);
          response.setHeader(
            'Content-Disposition',
            'attachment; filename="calculation.pdf"',
          );
          response.setHeader('X-CSO-PDF-SHA256', artifact.sha256);
          return send(response, 200, artifact.bytes, 'application/pdf');
        }
        if (match[2] === 'evidence.json') {
          response.setHeader(
            'Content-Disposition',
            'attachment; filename="calculation-evidence.json"',
          );
          return send(response, 200, runtime.evidence(id), 'application/json');
        }
        return send(
          response,
          200,
          jsonBytes(withLinks(runtime.summary(id))),
          'application/json',
        );
      }
      throw new HttpError(404, 'Not found');
    } catch (error) {
      sendHttpError(response, error);
    }
  });
  server.requestTimeout = 15_000;
  server.headersTimeout = 10_000;
  server.maxConnections = 16;
  server.keepAliveTimeout = 5_000;
  try {
    await new Promise<void>((success, failure) => {
      server.once('error', failure);
      server.listen(options.port, '127.0.0.1', () => {
        server.off('error', failure);
        success();
      });
    });
  } catch (error) {
    await runtime.close();
    throw error;
  }
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Missing localhost address');
  origin = `http://127.0.0.1:${address.port}`;
  return {
    origin,
    close: async () => {
      stopping = true;
      const closed = new Promise<void>((done) => server.close(() => done()));
      server.closeAllConnections();
      await Promise.allSettled([closed, runtime.close()]);
    },
  };
}

export async function devCommand(args: string[]) {
  const parsed = parseDevArgs(args);
  const server =
    parsed.manifestPath !== undefined
      ? await startManifestDevServer(parsed)
      : await startDevServer(parsed);
  process.stdout.write(`CSO dev ${server.origin}\n`);
  const stop = () => {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    void server.close();
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
