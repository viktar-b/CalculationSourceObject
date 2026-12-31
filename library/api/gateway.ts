import {
  buildApiDirectory,
  buildTargetLinks,
  type CacheOutcome,
  formatCacheStatusHeader,
  HttpError,
  parseDevBatchRequest,
  parseDevInputRequest,
  parseDevQueryInputs,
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
  methodNotAllowedResponse,
  optionsResponse,
  readUtf8Body,
  stripVercelRewriteParams,
  toHeadResponse,
  VERCEL_REWRITE_PARAMS,
} from './_lib/http.ts';
import {
  getCatalog,
  getCatalogEntry,
  getDefinition,
  getManifestEntry,
} from './_lib/manifest.ts';
import { consumeRateLimit, rateLimitPolicyHeader } from './_lib/rate-limit.ts';
import { signRunToken, verifyRunToken } from './_lib/run-token.ts';
import {
  applyBasisScalarNdpsToBatch,
  applyBasisScalarNdpsToInputs,
  buildDefaultInputs,
  buildEvidencePayload,
  buildStepsPayload,
  cacheWarmRun,
  decodeSignedInputs,
  deterministicHostedRunId,
  executeBatchVerified,
  executeOutputsVerified,
  getWarmRun,
  HOSTED_BATCH_MAX_BODY_BYTES,
  HOSTED_BATCH_MAX_ROWS,
  type PreparedRunArtifacts,
  type PreparedRunDocument,
  prepareRunArtifacts,
  prepareRunDocument,
} from './_lib/runtime.ts';
import {
  getHostedSectionEntry,
  getHostedSectionSeriesSummary,
  getSectionCatalogMetadata,
  isSectionCatalogId,
  isSectionRegion,
  isSectionSeriesId,
  isSectionShape,
  listHostedSectionCatalogs,
  listHostedSectionSeries,
  projectHostedInputsForReport,
  resolveHostedSectionReportId,
  SECTION_CATALOG_IDS,
  SECTION_REGIONS,
  SECTION_SHAPES,
  searchHostedSeriesSectionList,
} from './_lib/sections.ts';
import {
  isTableModeId,
  parseTableDesignBasis,
  resolveHostedSeriesTable,
} from './_lib/series-tables.ts';
import {
  API_VERSION,
  apiDiscoveryLinkHeader,
  resolveSiteOrigin,
} from './_lib/site-config.ts';

const DISCOVERY_CACHE_CONTROL =
  'public, max-age=300, s-maxage=86400, stale-while-revalidate=86400';
const SINGLE_REPORT_IGNORED_QUERY_PARAMS = new Set<string>([
  ...VERCEL_REWRITE_PARAMS,
  'basis',
]);
const SIGNED_ARTIFACT_CACHE_CONTROL =
  'public, max-age=300, s-maxage=86400, stale-while-revalidate=86400';

type ApiPrefix = '/api' | '/api/v1';

interface ResolvedApiRoute {
  readonly apiPrefix: ApiPrefix;
  readonly route: string;
  readonly url: URL;
}

const SAFE_SUCCESSOR_ROUTE_PATTERN =
  /^\/(?:events|sections(?:\/[a-z0-9_-]+(?:\/[a-z0-9_-]+(?:\/(?:tables\/[a-z0-9_-]+|[a-z0-9._-]+))?)?)?|reports(?:\/[a-z0-9-]+(?:\/(?:definition|default-run|calculate(?:\/batch)?|runs(?:\/(?:resolve|[0-9a-f-]{36}(?:\/(?:report\.html|report\.pdf|evidence\.json|steps\.json))?))?))?)?)?$/i;

function targetBasePath(reportId: string, apiPrefix: ApiPrefix): string {
  if (apiPrefix === '/api') {
    return reportTargetBasePath(reportId);
  }
  return `/api/v1/reports/${encodeURIComponent(reportId)}`;
}

function buildVersionedApiDirectory(apiPrefix: ApiPrefix) {
  const directory = buildApiDirectory('manifest');
  const sectionRoutes = {
    sections: `${apiPrefix}/sections`,
    sectionCatalog: `${apiPrefix}/sections/:catalog`,
    sectionSeries: `${apiPrefix}/sections/:catalog/:series`,
    section: `${apiPrefix}/sections/:catalog/:series/:id`,
    sectionTable: `${apiPrefix}/sections/:catalog/:series/tables/:mode`,
  };
  if (apiPrefix === '/api') {
    return {
      ...directory,
      routes: {
        ...directory.routes,
        ...sectionRoutes,
      },
    };
  }
  const routes: Record<string, string> = {};
  for (const [key, value] of Object.entries(directory.routes)) {
    routes[key] = value.replace(/^\/api(?=\/|$)/, '/api/v1');
  }
  return {
    ...directory,
    routes: {
      ...routes,
      ...sectionRoutes,
    },
  };
}

function buildRunLinks(
  reportId: string,
  runId: string,
  apiPrefix: ApiPrefix,
  token?: string,
) {
  const base = `${targetBasePath(reportId, apiPrefix)}/${TARGET_ROUTE_SEGMENTS.runs}/${runId}`;
  const suffix = token ? `?t=${encodeURIComponent(token)}` : '';
  return {
    html: `${base}/${TARGET_ROUTE_SEGMENTS.reportHtml}${suffix}`,
    evidence: `${base}/${TARGET_ROUTE_SEGMENTS.evidence}${suffix}`,
    steps: `${base}/${TARGET_ROUTE_SEGMENTS.steps}${suffix}`,
  };
}

function resolveApiRoute(request: Request): ResolvedApiRoute {
  const url = new URL(request.url);
  const rewrittenPrefix = url.searchParams.get('__prefix');
  const rewrittenRoute = url.searchParams.get('__route');

  let apiPrefix: ApiPrefix = '/api';
  let rawPath: string;

  if (rewrittenRoute !== null) {
    if (rewrittenPrefix === '/api/v1') {
      apiPrefix = '/api/v1';
      rawPath = rewrittenRoute;
    } else if (
      rewrittenPrefix === null &&
      /^\/v1(?:\/|$)/.test(rewrittenRoute)
    ) {
      apiPrefix = '/api/v1';
      rawPath = rewrittenRoute.replace(/^\/v1(?:\/|$)/, '/');
    } else {
      rawPath = rewrittenRoute;
    }
  } else if (/^\/api\/v1(?:\/|$)/.test(url.pathname)) {
    apiPrefix = '/api/v1';
    rawPath = url.pathname.replace(/^\/api\/v1(?:\/|$)/, '/');
  } else {
    rawPath = url.pathname.replace(/^\/api(?:\/|$)/, '/');
  }

  const normalized = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
  return {
    apiPrefix,
    route: normalized.length > 1 ? normalized.replace(/\/+$/, '') : '/',
    url,
  };
}

function resolveSuccessorVersionPath(
  apiPrefix: ApiPrefix,
  route: string,
): string | undefined {
  if (apiPrefix !== '/api') return undefined;
  if (route === '/') return '/api/v1';
  if (SAFE_SUCCESSOR_ROUTE_PATTERN.test(route)) {
    return `/api/v1${route}`;
  }
  return '/api/v1';
}

function isPublicDiscoveryGet(method: string, route: string): boolean {
  if (method !== 'GET' && method !== 'HEAD') return false;
  if (route === '/reports' || route === '/sections') return true;
  const segments = route.split('/').filter((segment) => segment.length > 0);
  if (segments[0] === 'sections') {
    return segments.length >= 2 && segments.length <= 4;
  }
  if (segments[0] !== 'reports') return false;
  if (segments.length === 2) return true;
  if (
    segments.length === 3 &&
    segments[2] === TARGET_ROUTE_SEGMENTS.definition
  ) {
    return true;
  }
  return false;
}

function withExtraHeaders(
  response: Response,
  extraHeaders: Record<string, string>,
): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(extraHeaders)) {
    headers.set(key, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function isPublicCacheableResponse(response: Response): boolean {
  if (response.status !== 200) return false;
  const cc = response.headers.get('cache-control') ?? '';
  return cc.includes('public') && cc.includes('s-maxage=');
}

function requireReport(reportId: string): {
  readonly entry: ReportManifestEntry;
  readonly definition: CalculationDefinition;
} {
  if (!getCatalogEntry(reportId)) {
    throw new HttpError(404, `Unknown report ${reportId}`);
  }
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
  onCacheStatus?: (status: CacheOutcome) => void,
): Promise<PreparedRunArtifacts> {
  const cached = getWarmRun(entry.id, runId);
  if (cached) {
    if (token) {
      verifyRunToken(
        token,
        entry.id,
        runId,
        definition.sourceClosureHash.slice(0, 16),
      );
    }
    onCacheStatus?.('hit');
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
    onCacheStatus,
  );
  cacheWarmRun({
    id: runId,
    reportId: entry.id,
    token,
    artifacts,
  });
  return artifacts;
}

async function resolveRunDocument(
  entry: ReportManifestEntry,
  definition: CalculationDefinition,
  runId: string,
  token: string | null,
  onCacheStatus?: (status: CacheOutcome) => void,
): Promise<PreparedRunDocument> {
  const cached = getWarmRun(entry.id, runId);
  if (cached) {
    if (token) {
      verifyRunToken(
        token,
        entry.id,
        runId,
        definition.sourceClosureHash.slice(0, 16),
      );
    }
    onCacheStatus?.('hit');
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
  return prepareRunDocument(
    entry,
    definition,
    inputs,
    inputTokens,
    onCacheStatus,
  );
}

async function handleRequest(
  request: Request,
  resolved: ResolvedApiRoute,
  origin: string,
): Promise<Response> {
  const method = request.method.toUpperCase();
  const isHead = method === 'HEAD';
  const effectiveMethod = isHead ? 'GET' : method;
  const { apiPrefix, route, url } = resolved;

  if (route === '/') {
    if (method === 'OPTIONS')
      return optionsResponse(['GET', 'HEAD', 'OPTIONS']);
    if (effectiveMethod !== 'GET') {
      return methodNotAllowedResponse(['GET', 'HEAD', 'OPTIONS'], origin);
    }
    const response = jsonResponse(buildVersionedApiDirectory(apiPrefix), 200, {
      'Cache-Control': 'private, max-age=0, must-revalidate',
    });
    return isHead ? toHeadResponse(response) : response;
  }

  if (route === '/events') {
    if (method === 'OPTIONS')
      return optionsResponse(['GET', 'HEAD', 'OPTIONS']);
    if (effectiveMethod !== 'GET') {
      return methodNotAllowedResponse(['GET', 'HEAD', 'OPTIONS'], origin);
    }
    return new Response(null, {
      status: 204,
      headers: {
        'Cache-Control': 'private, max-age=0, must-revalidate',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  if (route === '/reports') {
    if (method === 'OPTIONS')
      return optionsResponse(['GET', 'HEAD', 'OPTIONS']);
    if (effectiveMethod !== 'GET') {
      return methodNotAllowedResponse(['GET', 'HEAD', 'OPTIONS'], origin);
    }
    const response = jsonResponse(getCatalog(), 200, {
      'Cache-Control': DISCOVERY_CACHE_CONTROL,
    });
    return isHead ? toHeadResponse(response) : response;
  }

  const segments = route.split('/').filter((segment) => segment.length > 0);

  if (segments[0] === 'sections') {
    const isSeriesTableRoute =
      segments.length === 5 && segments[3] === 'tables';
    if (segments.length > 4 && !isSeriesTableRoute) {
      throw new HttpError(404, 'Not found');
    }
    if (method === 'OPTIONS') {
      return optionsResponse(['GET', 'HEAD', 'OPTIONS']);
    }
    if (effectiveMethod !== 'GET') {
      return methodNotAllowedResponse(['GET', 'HEAD', 'OPTIONS'], origin);
    }

    const parseOptionalRegion = () => {
      const raw = url.searchParams.get('region');
      if (raw === null) return undefined;
      const normalized = raw.trim().toLowerCase();
      if (!normalized || !isSectionRegion(normalized)) {
        throw new HttpError(
          400,
          `Query parameter "region" must be one of: ${SECTION_REGIONS.join(', ')}`,
        );
      }
      return normalized;
    };

    const parseOptionalShape = () => {
      const raw = url.searchParams.get('shape');
      if (raw === null) return undefined;
      const normalized = raw.trim().toLowerCase();
      if (!normalized || !isSectionShape(normalized)) {
        throw new HttpError(
          400,
          `Query parameter "shape" must be one of: ${SECTION_SHAPES.join(', ')}`,
        );
      }
      return normalized;
    };

    if (segments.length === 1) {
      const rawCatalogParam = url.searchParams.get('catalog');
      let catalogFilter: (typeof SECTION_CATALOG_IDS)[number] | undefined;
      if (rawCatalogParam !== null) {
        const normalized = rawCatalogParam.trim().toLowerCase();
        if (!normalized || !isSectionCatalogId(normalized)) {
          throw new HttpError(
            400,
            `Query parameter "catalog" must be one of: ${SECTION_CATALOG_IDS.join(', ')}`,
          );
        }
        catalogFilter = normalized;
      }
      const region = parseOptionalRegion();
      const shape = parseOptionalShape();

      const series = listHostedSectionSeries({
        catalog: catalogFilter,
        region,
        shape,
      }).map((item) => ({
        ...item,
        links: {
          self: `${apiPrefix}/sections/${item.catalog}/${item.id}`,
          catalog: `${apiPrefix}/sections/${item.catalog}`,
        },
      }));
      const matchedCatalogIds =
        region || shape
          ? new Set(series.map((item) => item.catalog))
          : undefined;
      const catalogs = listHostedSectionCatalogs()
        .filter(
          (item) =>
            (!catalogFilter || item.id === catalogFilter) &&
            (!matchedCatalogIds || matchedCatalogIds.has(item.id)),
        )
        .map((item) => ({
          ...item,
          links: {
            self: `${apiPrefix}/sections/${item.id}`,
          },
        }));
      const totalSections = series.reduce((sum, item) => sum + item.count, 0);
      const response = jsonResponse(
        {
          totalCatalogs: catalogs.length,
          totalSeries: series.length,
          totalSections,
          catalogs,
          series,
        },
        200,
        { 'Cache-Control': DISCOVERY_CACHE_CONTROL },
      );
      return isHead ? toHeadResponse(response) : response;
    }

    const rawCatalog = decodeSegment(segments[1]).trim().toLowerCase();
    if (!isSectionCatalogId(rawCatalog)) {
      throw new HttpError(404, `Unknown section catalog ${segments[1]}`);
    }

    if (segments.length === 2) {
      const region = parseOptionalRegion();
      const shape = parseOptionalShape();
      const catalogMeta = getSectionCatalogMetadata(rawCatalog);
      const series = listHostedSectionSeries({
        catalog: rawCatalog,
        region,
        shape,
      }).map((item) => ({
        ...item,
        links: {
          self: `${apiPrefix}/sections/${item.catalog}/${item.id}`,
          catalog: `${apiPrefix}/sections/${item.catalog}`,
        },
      }));
      const totalSections = series.reduce((sum, item) => sum + item.count, 0);
      const response = jsonResponse(
        {
          catalog: {
            ...catalogMeta,
            links: {
              self: `${apiPrefix}/sections/${rawCatalog}`,
              catalogs: `${apiPrefix}/sections`,
            },
          },
          totalSeries: series.length,
          totalSections,
          series,
        },
        200,
        { 'Cache-Control': DISCOVERY_CACHE_CONTROL },
      );
      return isHead ? toHeadResponse(response) : response;
    }

    const rawSeries = decodeSegment(segments[2]).trim().toLowerCase();
    if (!isSectionSeriesId(rawSeries)) {
      throw new HttpError(
        404,
        `Unknown section series ${segments[2]} in catalog ${rawCatalog}`,
      );
    }
    const seriesSummary = getHostedSectionSeriesSummary(rawCatalog, rawSeries);
    if (!seriesSummary) {
      throw new HttpError(
        404,
        `Unknown section series ${segments[2]} in catalog ${rawCatalog}`,
      );
    }

    if (isSeriesTableRoute) {
      const rawMode = decodeSegment(segments[4]).trim().toLowerCase();
      if (!isTableModeId(rawMode)) {
        throw new HttpError(404, `Unknown series table mode ${segments[4]}`);
      }
      const { payload, cacheStatus } = await resolveHostedSeriesTable({
        catalogId: rawCatalog,
        seriesId: rawSeries,
        mode: rawMode,
        searchParams: stripVercelRewriteParams(url, route),
        ignoreParams: VERCEL_REWRITE_PARAMS,
      });
      const response = jsonResponse(
        {
          ...payload,
          series: {
            ...payload.series,
            links: {
              self: `${apiPrefix}/sections/${rawCatalog}/${rawSeries}`,
              catalog: `${apiPrefix}/sections/${rawCatalog}`,
            },
          },
        },
        200,
        {
          'Cache-Control': DISCOVERY_CACHE_CONTROL,
          'Cache-Status': formatCacheStatusHeader(cacheStatus),
        },
      );
      return isHead ? toHeadResponse(response) : response;
    }

    if (segments.length === 3) {
      const rawQuery = url.searchParams.get('q')?.trim() || undefined;
      const rawLimit = url.searchParams.get('limit');
      let limit: number | undefined;
      if (rawLimit !== null) {
        const trimmed = rawLimit.trim();
        if (!/^\d+$/.test(trimmed)) {
          throw new HttpError(
            400,
            'Query parameter "limit" must be an integer between 1 and 500',
          );
        }
        const parsedLimit = Number(trimmed);
        if (parsedLimit < 1 || parsedLimit > 500) {
          throw new HttpError(
            400,
            'Query parameter "limit" must be an integer between 1 and 500',
          );
        }
        limit = parsedLimit;
      }

      const reportId = resolveHostedSectionReportId(
        rawCatalog,
        rawSeries,
        url.searchParams.get('report_id'),
      );
      const { total, matched, sections } = searchHostedSeriesSectionList(
        rawCatalog,
        rawSeries,
        {
          query: rawQuery,
          limit,
          reportId,
        },
      );
      const response = jsonResponse(
        {
          series: {
            ...seriesSummary,
            links: {
              self: `${apiPrefix}/sections/${rawCatalog}/${rawSeries}`,
              catalog: `${apiPrefix}/sections/${rawCatalog}`,
            },
          },
          ...(reportId ? { reportId } : {}),
          total,
          matched,
          returned: sections.length,
          sections: sections.map((item) => ({
            ...item,
            links: {
              self: `${apiPrefix}/sections/${item.catalog}/${item.series}/${encodeURIComponent(item.id)}`,
            },
          })),
        },
        200,
        { 'Cache-Control': DISCOVERY_CACHE_CONTROL },
      );
      return isHead ? toHeadResponse(response) : response;
    }

    const sectionId = decodeSegment(segments[3]);
    const entry = getHostedSectionEntry(rawCatalog, rawSeries, sectionId);
    if (!entry) {
      throw new HttpError(
        404,
        `Unknown section ${sectionId} in series ${rawCatalog}/${rawSeries}`,
      );
    }
    const reportId = resolveHostedSectionReportId(
      rawCatalog,
      rawSeries,
      url.searchParams.get('report_id'),
    );
    const response = jsonResponse(
      {
        section: {
          ...entry,
          inputs: reportId
            ? projectHostedInputsForReport(entry, reportId)
            : entry.inputs,
        },
        ...(reportId ? { reportId } : {}),
        links: {
          self: `${apiPrefix}/sections/${entry.catalog}/${entry.series}/${encodeURIComponent(entry.id)}`,
          series: `${apiPrefix}/sections/${entry.catalog}/${entry.series}`,
          catalog: `${apiPrefix}/sections/${entry.catalog}`,
          reports: entry.compatibleReportIds.map((compatibleId) => ({
            reportId: compatibleId,
            report: targetBasePath(compatibleId, apiPrefix),
            ...buildTargetLinks(targetBasePath(compatibleId, apiPrefix)),
            inputs: projectHostedInputsForReport(entry, compatibleId),
          })),
        },
      },
      200,
      { 'Cache-Control': DISCOVERY_CACHE_CONTROL },
    );
    return isHead ? toHeadResponse(response) : response;
  }

  if (segments[0] !== 'reports' || segments.length < 2) {
    throw new HttpError(404, 'Not found');
  }

  const reportId = decodeSegment(segments[1]);
  const subpath = segments.slice(2).join('/');

  if (subpath === '') {
    if (method === 'OPTIONS')
      return optionsResponse(['GET', 'HEAD', 'OPTIONS']);
    if (effectiveMethod !== 'GET') {
      return methodNotAllowedResponse(['GET', 'HEAD', 'OPTIONS'], origin);
    }
    const summary = getCatalogEntry(reportId);
    if (!summary) throw new HttpError(404, `Unknown report ${reportId}`);
    const response = jsonResponse(
      {
        ...summary,
        links: buildTargetLinks(targetBasePath(reportId, apiPrefix)),
      },
      200,
      { 'Cache-Control': DISCOVERY_CACHE_CONTROL },
    );
    return isHead ? toHeadResponse(response) : response;
  }

  const { entry, definition } = requireReport(reportId);

  if (subpath === TARGET_ROUTE_SEGMENTS.definition) {
    if (method === 'OPTIONS')
      return optionsResponse(['GET', 'HEAD', 'OPTIONS']);
    if (effectiveMethod !== 'GET') {
      return methodNotAllowedResponse(['GET', 'HEAD', 'OPTIONS'], origin);
    }
    const response = jsonResponse(definition, 200, {
      'Cache-Control': DISCOVERY_CACHE_CONTROL,
    });
    return isHead ? toHeadResponse(response) : response;
  }

  if (subpath === 'default-run') {
    if (method === 'OPTIONS')
      return optionsResponse(['GET', 'HEAD', 'OPTIONS']);
    if (effectiveMethod !== 'GET') {
      return methodNotAllowedResponse(['GET', 'HEAD', 'OPTIONS'], origin);
    }
    const basis = parseTableDesignBasis(stripVercelRewriteParams(url, route));
    const defaults = buildDefaultInputs(definition, {
      reportId: entry.id,
      basis,
    });
    if (!defaults) {
      throw new HttpError(
        404,
        `Report ${reportId} does not define default values for all inputs`,
      );
    }
    let cacheStatus: CacheOutcome = 'miss';
    const artifacts = await prepareRunArtifacts(
      entry,
      definition,
      defaults.inputs,
      defaults.inputTokens,
      (status) => {
        cacheStatus = status;
      },
    );
    const { runId, canonicalTokens } = deterministicHostedRunId(
      entry.id,
      definition,
      defaults.inputs,
      defaults.inputTokens,
    );
    const token = signRunToken({
      v: 1,
      r: entry.id,
      h: definition.sourceClosureHash.slice(0, 16),
      u: runId,
      i: canonicalTokens,
    });
    cacheWarmRun({
      id: runId,
      reportId: entry.id,
      token,
      artifacts,
    });
    const response = jsonResponse(
      {
        id: runId,
        outputs: artifacts.outputs,
        checks: artifacts.checks,
        ...buildRunLinks(entry.id, runId, apiPrefix, token),
      },
      200,
      {
        'Cache-Control': DISCOVERY_CACHE_CONTROL,
        'Cache-Status': formatCacheStatusHeader(cacheStatus),
      },
    );
    return isHead ? toHeadResponse(response) : response;
  }

  if (subpath === TARGET_ROUTE_SEGMENTS.runsResolve) {
    if (method === 'OPTIONS')
      return optionsResponse(['GET', 'HEAD', 'OPTIONS']);
    if (effectiveMethod !== 'GET') {
      return methodNotAllowedResponse(['GET', 'HEAD', 'OPTIONS'], origin);
    }
    const queryParams = stripVercelRewriteParams(url, route);
    const basis = parseTableDesignBasis(queryParams);
    const parsedQuery = parseDevQueryInputs(queryParams, definition, {
      ignoreParams: SINGLE_REPORT_IGNORED_QUERY_PARAMS,
    });
    const { inputs, inputTokens } = applyBasisScalarNdpsToInputs(
      entry.id,
      definition,
      basis,
      parsedQuery.inputs,
      parsedQuery.inputTokens,
    );
    let cacheStatus: CacheOutcome = 'miss';
    const artifacts = await prepareRunArtifacts(
      entry,
      definition,
      inputs,
      inputTokens,
      (status) => {
        cacheStatus = status;
      },
    );
    const { runId, canonicalTokens } = deterministicHostedRunId(
      entry.id,
      definition,
      inputs,
      inputTokens,
    );
    const token = signRunToken({
      v: 1,
      r: entry.id,
      h: definition.sourceClosureHash.slice(0, 16),
      u: runId,
      i: canonicalTokens,
    });
    cacheWarmRun({
      id: runId,
      reportId: entry.id,
      token,
      artifacts,
    });
    const response = jsonResponse(
      {
        id: runId,
        outputs: artifacts.outputs,
        checks: artifacts.checks,
        ...buildRunLinks(entry.id, runId, apiPrefix, token),
      },
      200,
      {
        'Cache-Control': DISCOVERY_CACHE_CONTROL,
        'Cache-Status': formatCacheStatusHeader(cacheStatus),
      },
    );
    return isHead ? toHeadResponse(response) : response;
  }

  if (subpath === TARGET_ROUTE_SEGMENTS.calculate) {
    if (method === 'OPTIONS') return optionsResponse(['POST', 'OPTIONS']);
    if (effectiveMethod !== 'POST') {
      return methodNotAllowedResponse(['POST', 'OPTIONS'], origin);
    }
    assertJsonContentType(request);
    const basis = parseTableDesignBasis(stripVercelRewriteParams(url, route));
    const body = await readUtf8Body(request);
    const parsedBody = parseDevInputRequest(body, definition);
    const { inputs, inputTokens } = applyBasisScalarNdpsToInputs(
      entry.id,
      definition,
      basis,
      parsedBody.inputs,
      parsedBody.inputTokens,
    );
    let cacheStatus: CacheOutcome = 'miss';
    const outputs = await executeOutputsVerified(
      entry,
      definition,
      inputs,
      inputTokens,
      (status) => {
        cacheStatus = status;
      },
    );
    return jsonResponse(outputs, 200, {
      'Cache-Status': formatCacheStatusHeader(cacheStatus),
    });
  }

  if (subpath === TARGET_ROUTE_SEGMENTS.calculateBatch) {
    if (method === 'OPTIONS') return optionsResponse(['POST', 'OPTIONS']);
    if (effectiveMethod !== 'POST') {
      return methodNotAllowedResponse(['POST', 'OPTIONS'], origin);
    }
    assertJsonContentType(request);
    const basis = parseTableDesignBasis(stripVercelRewriteParams(url, route));
    const body = await readUtf8Body(request, HOSTED_BATCH_MAX_BODY_BYTES);
    const parsedBatch = applyBasisScalarNdpsToBatch(
      entry.id,
      definition,
      basis,
      parseDevBatchRequest(body, definition, {
        maxRows: HOSTED_BATCH_MAX_ROWS,
      }),
    );
    let cacheStatus: CacheOutcome = 'miss';
    const result = await executeBatchVerified(
      entry,
      definition,
      parsedBatch,
      (status) => {
        cacheStatus = status;
      },
    );
    return jsonResponse(result, 200, {
      'Cache-Status': formatCacheStatusHeader(cacheStatus),
    });
  }

  if (subpath === TARGET_ROUTE_SEGMENTS.runs) {
    if (method === 'OPTIONS') return optionsResponse(['POST', 'OPTIONS']);
    if (effectiveMethod !== 'POST') {
      return methodNotAllowedResponse(['POST', 'OPTIONS'], origin);
    }
    assertJsonContentType(request);
    const basis = parseTableDesignBasis(stripVercelRewriteParams(url, route));
    const body = await readUtf8Body(request);
    const parsedBody = parseDevInputRequest(body, definition);
    const { inputs, inputTokens } = applyBasisScalarNdpsToInputs(
      entry.id,
      definition,
      basis,
      parsedBody.inputs,
      parsedBody.inputTokens,
    );
    let cacheStatus: CacheOutcome = 'miss';
    const artifacts = await prepareRunArtifacts(
      entry,
      definition,
      inputs,
      inputTokens,
      (status) => {
        cacheStatus = status;
      },
    );
    const { runId, canonicalTokens } = deterministicHostedRunId(
      entry.id,
      definition,
      inputs,
      inputTokens,
    );
    const token = signRunToken({
      v: 1,
      r: entry.id,
      h: definition.sourceClosureHash.slice(0, 16),
      u: runId,
      i: canonicalTokens,
    });
    cacheWarmRun({
      id: runId,
      reportId: entry.id,
      token,
      artifacts,
    });
    return jsonResponse(
      {
        id: runId,
        outputs: artifacts.outputs,
        checks: artifacts.checks,
        ...buildRunLinks(entry.id, runId, apiPrefix, token),
      },
      201,
      { 'Cache-Status': formatCacheStatusHeader(cacheStatus) },
    );
  }

  if (segments[2] === TARGET_ROUTE_SEGMENTS.runs && segments.length >= 4) {
    const runId = segments[3];
    const artifact = segments[4];

    if (
      segments.length === 5 &&
      artifact === TARGET_ROUTE_SEGMENTS.reportPdf &&
      UUID_PATTERN.test(runId)
    ) {
      if (method === 'OPTIONS')
        return optionsResponse(['GET', 'HEAD', 'OPTIONS']);
      if (effectiveMethod !== 'GET') {
        return methodNotAllowedResponse(['GET', 'HEAD', 'OPTIONS'], origin);
      }
      throw new HttpError(
        410,
        'Hosted PDF generation is disabled on this public service; render PDF locally from report.html or evidence.json using @cs-object/react or @cs-object/cli.',
      );
    }

    const isKnownRunRoute =
      UUID_PATTERN.test(runId) &&
      (segments.length === 4 ||
        (segments.length === 5 &&
          (artifact === TARGET_ROUTE_SEGMENTS.reportHtml ||
            artifact === TARGET_ROUTE_SEGMENTS.evidence ||
            artifact === TARGET_ROUTE_SEGMENTS.steps)));
    if (!isKnownRunRoute) {
      throw new HttpError(404, 'Not found');
    }
    if (method === 'OPTIONS')
      return optionsResponse(['GET', 'HEAD', 'OPTIONS']);
    if (effectiveMethod !== 'GET') {
      return methodNotAllowedResponse(['GET', 'HEAD', 'OPTIONS'], origin);
    }
    const token = url.searchParams.get('t');

    if (artifact === undefined && segments.length === 4) {
      const cached = getWarmRun(entry.id, runId);
      if (cached) {
        if (token) {
          verifyRunToken(
            token,
            entry.id,
            runId,
            definition.sourceClosureHash.slice(0, 16),
          );
        }
        const response = jsonResponse(
          {
            id: runId,
            outputs: cached.artifacts.outputs,
            checks: cached.artifacts.checks,
            ...buildRunLinks(entry.id, runId, apiPrefix, token ?? cached.token),
          },
          200,
          {
            'Cache-Control': token ? SIGNED_ARTIFACT_CACHE_CONTROL : 'no-store',
            'Cache-Status': formatCacheStatusHeader('hit'),
          },
        );
        return isHead ? toHeadResponse(response) : response;
      }
      if (token) {
        let cacheStatus: CacheOutcome = 'miss';
        const artifacts = await resolveRunArtifacts(
          entry,
          definition,
          runId,
          token,
          (status) => {
            cacheStatus = status;
          },
        );
        const response = jsonResponse(
          {
            id: runId,
            outputs: artifacts.outputs,
            checks: artifacts.checks,
            ...buildRunLinks(entry.id, runId, apiPrefix, token),
          },
          200,
          {
            'Cache-Control': SIGNED_ARTIFACT_CACHE_CONTROL,
            'Cache-Status': formatCacheStatusHeader(cacheStatus),
          },
        );
        return isHead ? toHeadResponse(response) : response;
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
      let cacheStatus: CacheOutcome = 'miss';
      const artifacts = await resolveRunArtifacts(
        entry,
        definition,
        runId,
        token,
        (status) => {
          cacheStatus = status;
        },
      );
      const response = new Response(new Uint8Array(artifacts.html), {
        status: 200,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': token
            ? SIGNED_ARTIFACT_CACHE_CONTROL
            : 'private, max-age=300',
          'Cache-Status': formatCacheStatusHeader(cacheStatus),
          'X-Content-Type-Options': 'nosniff',
        },
      });
      return isHead ? toHeadResponse(response) : response;
    }

    if (segments.length === 5 && artifact === TARGET_ROUTE_SEGMENTS.evidence) {
      let cacheStatus: CacheOutcome = 'miss';
      const artifacts = await resolveRunArtifacts(
        entry,
        definition,
        runId,
        token,
        (status) => {
          cacheStatus = status;
        },
      );
      const evidence = buildEvidencePayload(runId, artifacts);
      const response = jsonResponse(evidence, 200, {
        'Content-Disposition':
          'attachment; filename="calculation-evidence.json"',
        'Cache-Control': token ? SIGNED_ARTIFACT_CACHE_CONTROL : 'no-store',
        'Cache-Status': formatCacheStatusHeader(cacheStatus),
      });
      return isHead ? toHeadResponse(response) : response;
    }

    if (segments.length === 5 && artifact === TARGET_ROUTE_SEGMENTS.steps) {
      let cacheStatus: CacheOutcome = 'miss';
      const prepared = await resolveRunDocument(
        entry,
        definition,
        runId,
        token,
        (status) => {
          cacheStatus = status;
        },
      );
      const response = jsonResponse(buildStepsPayload(runId, prepared), 200, {
        'Cache-Control': token ? SIGNED_ARTIFACT_CACHE_CONTROL : 'no-store',
        'Cache-Status': formatCacheStatusHeader(cacheStatus),
      });
      return isHead ? toHeadResponse(response) : response;
    }
  }

  throw new HttpError(404, 'Not found');
}

async function dispatch(request: Request): Promise<Response> {
  const origin = resolveSiteOrigin(request);
  const method = request.method.toUpperCase();
  const isHead = method === 'HEAD';
  const resolved = resolveApiRoute(request);

  const apiMetaHeaders: Record<string, string> = {
    'API-Version': API_VERSION,
    Link: apiDiscoveryLinkHeader(origin, {
      successorVersionPath: resolveSuccessorVersionPath(
        resolved.apiPrefix,
        resolved.route,
      ),
    }),
  };

  if (method === 'OPTIONS') {
    try {
      return withExtraHeaders(
        await handleRequest(request, resolved, origin),
        apiMetaHeaders,
      );
    } catch (error) {
      return errorResponse(error, apiMetaHeaders, origin);
    }
  }

  if (isPublicDiscoveryGet(method, resolved.route)) {
    const publicHeaders: Record<string, string> = {
      ...apiMetaHeaders,
      'RateLimit-Policy': rateLimitPolicyHeader(),
    };
    try {
      return withExtraHeaders(
        await handleRequest(request, resolved, origin),
        publicHeaders,
      );
    } catch (error) {
      const response = errorResponse(error, publicHeaders, origin);
      return isHead ? toHeadResponse(response) : response;
    }
  }

  const rateLimit = consumeRateLimit(request);
  const combinedHeaders: Record<string, string> = {
    ...apiMetaHeaders,
    ...rateLimit.headers,
  };

  if (!rateLimit.allowed) {
    const limited = errorResponse(
      new HttpError(
        429,
        `Rate limit exceeded (${rateLimit.limit} requests per window). Retry after ${rateLimit.resetSeconds}s.`,
      ),
      combinedHeaders,
      origin,
    );
    return isHead ? toHeadResponse(limited) : limited;
  }

  try {
    const response = await handleRequest(request, resolved, origin);
    if (isPublicCacheableResponse(response)) {
      return withExtraHeaders(response, {
        ...apiMetaHeaders,
        'RateLimit-Policy': rateLimitPolicyHeader(),
      });
    }
    return withExtraHeaders(response, combinedHeaders);
  } catch (error) {
    const response = errorResponse(error, combinedHeaders, origin);
    return isHead ? toHeadResponse(response) : response;
  }
}

export const GET = dispatch;
export const HEAD = dispatch;
export const POST = dispatch;
export const PUT = dispatch;
export const PATCH = dispatch;
export const DELETE = dispatch;
export const OPTIONS = dispatch;
