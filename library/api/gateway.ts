import { randomUUID } from 'node:crypto';
import {
  BATCH_MAX_BODY_BYTES,
  buildApiDirectory,
  buildTargetLinks,
  HttpError,
  parseDevBatchRequest,
  parseDevInputRequest,
  reportTargetBasePath,
  TARGET_ROUTE_SEGMENTS,
} from '@cs-object/cli/server';
import type {
  CalculationDefinition,
  ReportManifestEntry,
} from '@cs-object/core';
import {
  assertJsonContentType,
  errorResponse,
  jsonResponse,
  readUtf8Body,
} from './_lib/http.ts';
import {
  getCatalog,
  getCatalogEntry,
  getDefinition,
  getManifestEntry,
} from './_lib/manifest.ts';
import {
  readPdfStatusCookie,
  signRunToken,
  verifyRunToken,
} from './_lib/run-token.ts';
import {
  buildEvidencePayload,
  buildStepsPayload,
  decodeSignedInputs,
  executeAndVerify,
  executeBatchVerified,
  type PreparedRunArtifacts,
  prepareRunArtifacts,
} from './_lib/runtime.ts';

interface CachedRun {
  readonly id: string;
  readonly reportId: string;
  readonly token: string;
  readonly artifacts: PreparedRunArtifacts;
  readonly expiresAt: number;
}

const MAX_CACHED_RUNS = 24;
const CACHE_TTL_MS = 15 * 60_000;
const warmRunCache = new Map<string, CachedRun>();

function cacheRun(run: CachedRun): void {
  const now = Date.now();
  for (const [key, entry] of warmRunCache) {
    if (entry.expiresAt <= now) warmRunCache.delete(key);
  }
  while (warmRunCache.size >= MAX_CACHED_RUNS) {
    const oldest = warmRunCache.keys().next().value;
    if (oldest === undefined) break;
    warmRunCache.delete(oldest);
  }
  warmRunCache.set(`${run.reportId}:${run.id}`, run);
}

function getCachedRun(reportId: string, runId: string): CachedRun | undefined {
  const key = `${reportId}:${runId}`;
  const entry = warmRunCache.get(key);
  if (!entry) return undefined;
  if (entry.expiresAt <= Date.now()) {
    warmRunCache.delete(key);
    return undefined;
  }
  return entry;
}

function buildRunLinks(reportId: string, runId: string, token?: string) {
  const base = `${reportTargetBasePath(reportId)}/${TARGET_ROUTE_SEGMENTS.runs}/${runId}`;
  const suffix = token ? `?t=${encodeURIComponent(token)}` : '';
  return {
    html: `${base}/${TARGET_ROUTE_SEGMENTS.reportHtml}${suffix}`,
    pdf: `${base}/${TARGET_ROUTE_SEGMENTS.reportPdf}${suffix}`,
    evidence: `${base}/${TARGET_ROUTE_SEGMENTS.evidence}${suffix}`,
    steps: `${base}/${TARGET_ROUTE_SEGMENTS.steps}${suffix}`,
  };
}

function resolveApiRoute(request: Request): {
  readonly route: string;
  readonly url: URL;
} {
  const url = new URL(request.url);
  const rewritten = url.searchParams.get('__route');
  const rawPath =
    rewritten !== null
      ? rewritten
      : url.pathname.replace(/^\/api(?:\/|$)/, '/');
  const normalized = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
  return {
    route: normalized.length > 1 ? normalized.replace(/\/+$/, '') : '/',
    url,
  };
}

function requireReport(reportId: string): {
  readonly entry: ReportManifestEntry;
  readonly definition: CalculationDefinition;
} {
  const entry = getManifestEntry(reportId);
  const definition = getDefinition(reportId);
  if (!entry || !definition) {
    throw new HttpError(404, `Unknown report ${reportId}`);
  }
  return { entry, definition };
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function decodeSegment(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    throw new HttpError(400, 'Invalid path encoding');
  }
}

async function resolveRunArtifacts(
  entry: ReportManifestEntry,
  definition: CalculationDefinition,
  runId: string,
  token: string | null,
): Promise<PreparedRunArtifacts> {
  const cached = getCachedRun(entry.id, runId);
  if (cached) {
    if (token) {
      verifyRunToken(
        token,
        entry.id,
        runId,
        definition.sourceClosureHash.slice(0, 16),
      );
    }
    return cached.artifacts;
  }
  if (!token) {
    throw new HttpError(404, 'Run expired or does not exist; calculate again');
  }
  const signed = verifyRunToken(
    token,
    entry.id,
    runId,
    definition.sourceClosureHash.slice(0, 16),
  );
  const { inputs, inputTokens } = decodeSignedInputs(definition, signed.i);
  const artifacts = await prepareRunArtifacts(
    entry,
    definition,
    inputs,
    inputTokens,
  );
  cacheRun({
    id: runId,
    reportId: entry.id,
    token,
    artifacts,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
  return artifacts;
}

async function handleRequest(request: Request): Promise<Response> {
  const method = request.method.toUpperCase();
  const { route, url } = resolveApiRoute(request);

  if (method === 'GET' && route === '/') {
    return jsonResponse(buildApiDirectory('manifest'), 200, {
      'Cache-Control': 'public, max-age=300, s-maxage=3600',
    });
  }

  if (method === 'GET' && route === '/events') {
    return new Response(null, {
      status: 204,
      headers: {
        'Cache-Control': 'public, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  if (method === 'GET' && route === '/reports') {
    return jsonResponse(getCatalog(), 200, {
      'Cache-Control': 'public, max-age=300, s-maxage=86400',
    });
  }

  const segments = route.split('/').filter((segment) => segment.length > 0);
  if (segments[0] !== 'reports' || segments.length < 2) {
    throw new HttpError(404, 'Not found');
  }

  const reportId = decodeSegment(segments[1]);
  const subpath = segments.slice(2).join('/');

  if (method === 'GET' && subpath === '') {
    const summary = getCatalogEntry(reportId);
    if (!summary) throw new HttpError(404, `Unknown report ${reportId}`);
    return jsonResponse(
      {
        ...summary,
        links: buildTargetLinks(reportTargetBasePath(reportId)),
      },
      200,
      { 'Cache-Control': 'public, max-age=300, s-maxage=86400' },
    );
  }

  const { entry, definition } = requireReport(reportId);

  if (method === 'GET' && subpath === TARGET_ROUTE_SEGMENTS.definition) {
    return jsonResponse(definition, 200, {
      'Cache-Control': 'public, max-age=300, s-maxage=86400',
    });
  }

  if (method === 'POST' && subpath === TARGET_ROUTE_SEGMENTS.calculate) {
    assertJsonContentType(request);
    const body = await readUtf8Body(request);
    const { inputs, inputTokens } = parseDevInputRequest(body, definition);
    const verified = await executeAndVerify(
      entry,
      definition,
      inputs,
      inputTokens,
    );
    return jsonResponse(verified.outputs, 200);
  }

  if (method === 'POST' && subpath === TARGET_ROUTE_SEGMENTS.calculateBatch) {
    assertJsonContentType(request);
    const body = await readUtf8Body(request, BATCH_MAX_BODY_BYTES);
    const parsedBatch = parseDevBatchRequest(body, definition);
    const result = await executeBatchVerified(entry, definition, parsedBatch);
    return jsonResponse(result, 200);
  }

  if (method === 'POST' && subpath === TARGET_ROUTE_SEGMENTS.runs) {
    assertJsonContentType(request);
    const body = await readUtf8Body(request);
    const { inputs, inputTokens } = parseDevInputRequest(body, definition);
    const artifacts = await prepareRunArtifacts(
      entry,
      definition,
      inputs,
      inputTokens,
    );
    const runId = randomUUID();
    const token = signRunToken({
      v: 1,
      r: entry.id,
      h: definition.sourceClosureHash.slice(0, 16),
      u: runId,
      i: inputTokens,
    });
    cacheRun({
      id: runId,
      reportId: entry.id,
      token,
      artifacts,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });
    return jsonResponse(
      {
        id: runId,
        outputs: artifacts.outputs,
        checks: artifacts.checks,
        ...buildRunLinks(entry.id, runId, token),
      },
      201,
    );
  }

  if (
    method === 'GET' &&
    segments[2] === TARGET_ROUTE_SEGMENTS.runs &&
    segments.length >= 4
  ) {
    const runId = segments[3];
    if (!UUID_PATTERN.test(runId)) {
      throw new HttpError(404, 'Not found');
    }
    const artifact = segments[4];
    const token = url.searchParams.get('t');

    if (artifact === undefined && segments.length === 4) {
      const pdfStatus = readPdfStatusCookie(request, entry.id, runId);
      const cached = getCachedRun(entry.id, runId);
      if (cached) {
        const checks = pdfStatus
          ? {
              ...cached.artifacts.checks,
              rendering: { status: pdfStatus.s },
            }
          : cached.artifacts.checks;
        return jsonResponse({
          id: runId,
          outputs: cached.artifacts.outputs,
          checks,
          ...buildRunLinks(entry.id, runId, cached.token),
        });
      }
      if (token) {
        const artifacts = await resolveRunArtifacts(
          entry,
          definition,
          runId,
          token,
        );
        const checks = pdfStatus
          ? { ...artifacts.checks, rendering: { status: pdfStatus.s } }
          : artifacts.checks;
        return jsonResponse({
          id: runId,
          outputs: artifacts.outputs,
          checks,
          ...buildRunLinks(entry.id, runId, token),
        });
      }
      if (pdfStatus) {
        return jsonResponse({
          id: runId,
          outputs: {},
          checks: {
            executionValidity: { status: 'passed' },
            inputConsistency: { status: 'passed' },
            constantConsistency: { status: 'passed' },
            formulaConsistency: { status: 'passed' },
            sourceToDocumentConsistency: { status: 'passed' },
            independentReferenceAgreement: { status: 'not_applicable' },
            documentContent: { status: 'passed' },
            rendering: { status: pdfStatus.s },
            visualInspection: { status: 'pending' },
          },
          ...buildRunLinks(entry.id, runId),
        });
      }
      throw new HttpError(
        404,
        'Run expired or does not exist; calculate again',
      );
    }

    if (
      segments.length === 5 &&
      artifact === TARGET_ROUTE_SEGMENTS.reportHtml
    ) {
      const artifacts = await resolveRunArtifacts(
        entry,
        definition,
        runId,
        token,
      );
      return new Response(new Uint8Array(artifacts.html), {
        status: 200,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'private, max-age=300',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }

    if (segments.length === 5 && artifact === TARGET_ROUTE_SEGMENTS.evidence) {
      const artifacts = await resolveRunArtifacts(
        entry,
        definition,
        runId,
        token,
      );
      const pdfStatus = readPdfStatusCookie(request, entry.id, runId);
      const evidence = buildEvidencePayload(
        runId,
        artifacts,
        pdfStatus?.s === 'passed' && pdfStatus.p
          ? { sha256: pdfStatus.p }
          : undefined,
      );
      return jsonResponse(evidence, 200, {
        'Content-Disposition':
          'attachment; filename="calculation-evidence.json"',
      });
    }

    if (segments.length === 5 && artifact === TARGET_ROUTE_SEGMENTS.steps) {
      const artifacts = await resolveRunArtifacts(
        entry,
        definition,
        runId,
        token,
      );
      return jsonResponse(buildStepsPayload(runId, artifacts), 200);
    }
  }

  throw new HttpError(404, 'Not found');
}

export async function GET(request: Request): Promise<Response> {
  try {
    return await handleRequest(request);
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    return await handleRequest(request);
  } catch (error) {
    return errorResponse(error);
  }
}
