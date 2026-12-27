import type { IncomingMessage, ServerResponse } from 'node:http';
import { HttpError } from './dev-errors.ts';
import {
  assertJsonContentType,
  BATCH_MAX_BODY_BYTES,
  parseDevBatchRequest,
  parseDevInputRequest,
  readBody,
  send,
} from './dev-http.ts';
import type { DevRuntime } from './dev-runtime.ts';
import { jsonBytes } from './evidence.ts';
import {
  type CacheOutcome,
  formatCacheStatusHeader,
  parseDevQueryInputs,
} from './execution-cache.ts';

export const DEV_API_VERSION = 1 as const;

export type DevServerMode = 'single' | 'manifest';

export const TARGET_ROUTE_SEGMENTS = {
  definition: 'definition',
  calculate: 'calculate',
  calculateBatch: 'calculate/batch',
  runs: 'runs',
  runsResolve: 'runs/resolve',
  reportHtml: 'report.html',
  reportPdf: 'report.pdf',
  evidence: 'evidence.json',
  steps: 'steps.json',
} as const;

export interface TargetLinks {
  readonly definition: string;
  readonly calculate: string;
  readonly calculateBatch: string;
  readonly runs: string;
}

export interface TargetRouteTemplates extends TargetLinks {
  readonly runsResolve: string;
  readonly run: string;
  readonly reportHtml: string;
  readonly reportPdf: string;
  readonly evidence: string;
  readonly steps: string;
}

export interface SingleApiDirectory {
  readonly mode: 'single';
  readonly apiVersion: typeof DEV_API_VERSION;
  readonly routes: {
    readonly api: '/api';
  } & TargetRouteTemplates;
}

export interface ManifestApiDirectory {
  readonly mode: 'manifest';
  readonly apiVersion: typeof DEV_API_VERSION;
  readonly routes: {
    readonly api: '/api';
    readonly reports: '/api/reports';
    readonly report: '/api/reports/:id';
    readonly events: '/api/events';
  } & TargetRouteTemplates;
}

export type DevApiDirectory = SingleApiDirectory | ManifestApiDirectory;

export interface DevTargetRouteContext {
  readonly basePath: string;
  readonly getRuntime: () => DevRuntime;
  readonly lookupRuntime: () => DevRuntime | undefined;
  readonly afterMutate?: () => void;
}

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const runArtifactPattern = [
  TARGET_ROUTE_SEGMENTS.reportHtml,
  TARGET_ROUTE_SEGMENTS.reportPdf,
  TARGET_ROUTE_SEGMENTS.evidence,
  TARGET_ROUTE_SEGMENTS.steps,
]
  .map(escapeRegExp)
  .join('|');

const runRoutePattern = new RegExp(
  `^${escapeRegExp(TARGET_ROUTE_SEGMENTS.runs)}/([\\da-f-]{36})(?:/(${runArtifactPattern}))?$`,
);

export function reportTargetBasePath(reportId: string): string {
  return `/api/reports/${encodeURIComponent(reportId)}`;
}

export function buildTargetLinks(basePath: string): TargetLinks {
  return {
    definition: `${basePath}/${TARGET_ROUTE_SEGMENTS.definition}`,
    calculate: `${basePath}/${TARGET_ROUTE_SEGMENTS.calculate}`,
    calculateBatch: `${basePath}/${TARGET_ROUTE_SEGMENTS.calculateBatch}`,
    runs: `${basePath}/${TARGET_ROUTE_SEGMENTS.runs}`,
  };
}

export function buildTargetRouteTemplates(
  basePath: string,
): TargetRouteTemplates {
  const runBase = `${basePath}/${TARGET_ROUTE_SEGMENTS.runs}/:runId`;
  return {
    ...buildTargetLinks(basePath),
    runsResolve: `${basePath}/${TARGET_ROUTE_SEGMENTS.runsResolve}`,
    run: runBase,
    reportHtml: `${runBase}/${TARGET_ROUTE_SEGMENTS.reportHtml}`,
    reportPdf: `${runBase}/${TARGET_ROUTE_SEGMENTS.reportPdf}`,
    evidence: `${runBase}/${TARGET_ROUTE_SEGMENTS.evidence}`,
    steps: `${runBase}/${TARGET_ROUTE_SEGMENTS.steps}`,
  };
}

export function buildApiDirectory(mode: 'single'): SingleApiDirectory;
export function buildApiDirectory(mode: 'manifest'): ManifestApiDirectory;
export function buildApiDirectory(mode: DevServerMode): DevApiDirectory;
export function buildApiDirectory(mode: DevServerMode): DevApiDirectory {
  if (mode === 'single') {
    return {
      mode: 'single',
      apiVersion: DEV_API_VERSION,
      routes: {
        api: '/api',
        ...buildTargetRouteTemplates('/api'),
      },
    };
  }
  return {
    mode: 'manifest',
    apiVersion: DEV_API_VERSION,
    routes: {
      api: '/api',
      reports: '/api/reports',
      report: '/api/reports/:id',
      events: '/api/events',
      ...buildTargetRouteTemplates('/api/reports/:id'),
    },
  };
}

export function withRunLinks(
  basePath: string,
  summary: ReturnType<DevRuntime['summary']>,
) {
  const runBase = `${basePath}/${TARGET_ROUTE_SEGMENTS.runs}/${summary.id}`;
  return {
    ...summary,
    html: `${runBase}/${TARGET_ROUTE_SEGMENTS.reportHtml}`,
    pdf: `${runBase}/${TARGET_ROUTE_SEGMENTS.reportPdf}`,
    evidence: `${runBase}/${TARGET_ROUTE_SEGMENTS.evidence}`,
    steps: `${runBase}/${TARGET_ROUTE_SEGMENTS.steps}`,
  };
}

export async function handleDevTargetRoute(
  request: IncomingMessage,
  response: ServerResponse,
  subpath: string,
  target: DevTargetRouteContext,
): Promise<boolean> {
  if (
    request.method === 'GET' &&
    subpath === TARGET_ROUTE_SEGMENTS.definition
  ) {
    const runtime = target.getRuntime();
    send(
      response,
      200,
      jsonBytes(await runtime.definition()),
      'application/json',
    );
    return true;
  }

  if (
    request.method === 'POST' &&
    subpath === TARGET_ROUTE_SEGMENTS.calculateBatch
  ) {
    assertJsonContentType(request);
    const clientAbort = new AbortController();
    const onResponseClose = () => {
      if (!response.writableFinished) {
        clientAbort.abort(new Error('Client disconnected'));
      }
    };
    response.once('close', onResponseClose);
    try {
      if (response.destroyed && !response.writableFinished) {
        clientAbort.abort(new Error('Client disconnected'));
        return true;
      }
      const body = await readBody(request, { maxBytes: BATCH_MAX_BODY_BYTES });
      if (clientAbort.signal.aborted) return true;
      const runtime = target.getRuntime();
      const definition = await runtime.definition();
      if (clientAbort.signal.aborted) return true;
      const batchRequest = parseDevBatchRequest(body, definition);
      let cacheStatus: CacheOutcome | undefined;
      const result = await runtime.calculateBatch({
        definition,
        request: batchRequest,
        signal: clientAbort.signal,
        onCacheStatus: (status) => {
          cacheStatus = status;
        },
      });
      if (!response.destroyed && !response.writableEnded) {
        if (cacheStatus !== undefined) {
          response.setHeader(
            'Cache-Status',
            formatCacheStatusHeader(cacheStatus),
          );
        }
        send(response, 200, jsonBytes(result), 'application/json');
      }
      return true;
    } finally {
      response.off('close', onResponseClose);
    }
  }

  if (
    request.method === 'GET' &&
    subpath === TARGET_ROUTE_SEGMENTS.runsResolve
  ) {
    const runtime = target.getRuntime();
    const definition = await runtime.definition();
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    const parsed = parseDevQueryInputs(url.searchParams, definition);
    let cacheStatus: CacheOutcome | undefined;
    const summary = await runtime.createRun({
      definition,
      ...parsed,
      onCacheStatus: (status) => {
        cacheStatus = status;
      },
    });
    target.afterMutate?.();
    if (cacheStatus !== undefined) {
      response.setHeader('Cache-Status', formatCacheStatusHeader(cacheStatus));
    }
    send(
      response,
      200,
      jsonBytes(withRunLinks(target.basePath, summary)),
      'application/json',
    );
    return true;
  }

  if (
    request.method === 'POST' &&
    (subpath === TARGET_ROUTE_SEGMENTS.calculate ||
      subpath === TARGET_ROUTE_SEGMENTS.runs)
  ) {
    assertJsonContentType(request);
    const body = await readBody(request);
    const runtime = target.getRuntime();
    const definition = await runtime.definition();
    let cacheStatus: CacheOutcome | undefined;
    const invocation = {
      definition,
      ...parseDevInputRequest(body, definition),
      onCacheStatus: (status: CacheOutcome) => {
        cacheStatus = status;
      },
    };
    if (subpath === TARGET_ROUTE_SEGMENTS.calculate) {
      const outputs = await runtime.calculate(invocation);
      if (cacheStatus !== undefined) {
        response.setHeader(
          'Cache-Status',
          formatCacheStatusHeader(cacheStatus),
        );
      }
      send(response, 200, jsonBytes(outputs), 'application/json');
      return true;
    }
    const summary = await runtime.createRun(invocation);
    target.afterMutate?.();
    if (cacheStatus !== undefined) {
      response.setHeader('Cache-Status', formatCacheStatusHeader(cacheStatus));
    }
    send(
      response,
      201,
      jsonBytes(withRunLinks(target.basePath, summary)),
      'application/json',
    );
    return true;
  }

  const runMatch = runRoutePattern.exec(subpath);
  if (request.method === 'GET' && runMatch) {
    const runtime = target.lookupRuntime();
    if (!runtime) {
      throw new HttpError(
        404,
        'Run expired or does not exist; calculate again',
      );
    }
    const runId = runMatch[1];
    const artifact = runMatch[2];
    if (artifact === TARGET_ROUTE_SEGMENTS.reportHtml) {
      send(response, 200, runtime.html(runId), 'text/html; charset=utf-8');
      return true;
    }
    if (artifact === TARGET_ROUTE_SEGMENTS.reportPdf) {
      const pdf = await runtime.pdf(runId);
      target.afterMutate?.();
      response.setHeader(
        'Content-Disposition',
        'attachment; filename="calculation.pdf"',
      );
      response.setHeader('X-CSO-PDF-SHA256', pdf.sha256);
      send(response, 200, pdf.bytes, 'application/pdf');
      return true;
    }
    if (artifact === TARGET_ROUTE_SEGMENTS.evidence) {
      response.setHeader(
        'Content-Disposition',
        'attachment; filename="calculation-evidence.json"',
      );
      send(response, 200, runtime.evidence(runId), 'application/json');
      return true;
    }
    if (artifact === TARGET_ROUTE_SEGMENTS.steps) {
      send(response, 200, runtime.steps(runId), 'application/json');
      return true;
    }
    send(
      response,
      200,
      jsonBytes(withRunLinks(target.basePath, runtime.summary(runId))),
      'application/json',
    );
    return true;
  }

  return false;
}
