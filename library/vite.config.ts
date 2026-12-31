import { readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import {
  canonicalizeNumericToken,
  validateJsonInputNumber,
} from '@cs-object/cli/server';
import {
  type CalculationDefinition,
  formatInputBounds,
  formatInputChoices,
  matchesInputBounds,
  matchesInputChoice,
} from '@cs-object/core';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import {
  getCatalog,
  getCatalogEntry,
  getReportDeclaredInputNames,
  getRouteIndex,
  getRouteMetaEntry,
} from './api/_lib/manifest.ts';
import { prefersMarkdown } from './api/_lib/negotiate.ts';
import {
  renderCalcChangesMarkdown,
  renderChangesIndexMarkdown,
  renderHomeMarkdown,
  renderNotFoundHtml,
  renderNotFoundMarkdown,
  renderReportMarkdown,
  renderTableDetailMarkdown,
  renderTablesMarkdown,
} from './api/_lib/site-content.ts';
import {
  getSectionCatalogMetadata,
  getSectionEntry,
  getSectionSeriesSummary,
  getSeriesSections,
  isSectionCatalogId,
  isSectionRegion,
  isSectionSeriesId,
  isSectionShape,
  listSectionCatalogs,
  listSectionSeries,
  projectInputsForReport,
  SECTION_CATALOG_IDS,
  SECTION_REGIONS,
  SECTION_SHAPES,
  type SectionCatalogId,
  type SectionRegion,
  type SectionSeriesId,
  type SectionShape,
  searchSeriesSectionList,
} from './catalog/index.ts';
import { buildLibraryHistory } from './scripts/build-history.mjs';
import { resolveLibraryRoute } from './src/lib/routes.ts';
import {
  DESIGN_BASIS_IDS,
  type DesignBasisId,
  getPropertiesReportIdForShape,
  getReportIdForShapeMode,
  getSupportedModesForShape,
  isDesignBasisId,
  isTableModeId,
  resolveBatchOutputKeys,
  resolveEffectiveFixedInputs,
  resolveParameterControls,
  type TableModeId,
} from './src/tables/table-config.ts';

const libraryDir = fileURLToPath(new URL('.', import.meta.url));

let cachedKnownReportIds: ReadonlySet<string> | undefined;

function getKnownReportIds(): ReadonlySet<string> {
  if (cachedKnownReportIds) return cachedKnownReportIds;
  const reports = JSON.parse(
    readFileSync(
      fileURLToPath(new URL('./reports.json', import.meta.url)),
      'utf8',
    ),
  ) as readonly { readonly id: string }[];
  cachedKnownReportIds = new Set(reports.map((item) => item.id));
  return cachedKnownReportIds;
}

function resolveDevSectionReportId(
  catalogId: SectionCatalogId,
  seriesId: SectionSeriesId,
  rawReportId: string | null,
):
  | { readonly ok: true; readonly reportId?: string }
  | { readonly ok: false; readonly status: number; readonly error: string } {
  if (rawReportId === null) {
    return { ok: true, reportId: undefined };
  }
  const reportId = rawReportId.trim();
  if (!reportId) {
    return {
      ok: false,
      status: 400,
      error: 'Query parameter "report_id" must be a non-empty report ID',
    };
  }
  if (!getKnownReportIds().has(reportId)) {
    return {
      ok: false,
      status: 404,
      error: `Unknown report ${reportId}`,
    };
  }
  const seriesSummary = getSectionSeriesSummary(catalogId, seriesId);
  if (!seriesSummary) {
    return {
      ok: false,
      status: 404,
      error: `Unknown section series ${seriesId} in catalog ${catalogId}`,
    };
  }
  if (!seriesSummary.compatibleReportIds.includes(reportId)) {
    return {
      ok: false,
      status: 400,
      error: `Query parameter "report_id" (${reportId}) is not compatible with section series ${catalogId}/${seriesId}; compatible reports: ${seriesSummary.compatibleReportIds.join(', ')}`,
    };
  }
  return { ok: true, reportId };
}

function projectDevInputsForReport(
  entry: { readonly inputs: Readonly<Record<string, number>> },
  reportId: string,
): Record<string, number> {
  const declared = getReportDeclaredInputNames(reportId);
  if (!declared) return { ...entry.inputs };
  return projectInputsForReport(entry, declared);
}

function resolveApiOrigin(raw: string | undefined): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  const parsed = new URL(trimmed);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')
    throw new Error(`Invalid CSO_API_ORIGIN protocol: ${parsed.protocol}`);
  return parsed.origin;
}

function sendJson(
  response: ServerResponse,
  status: number,
  body: unknown,
  isHead = false,
  extraHeaders?: Record<string, string>,
): void {
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  response.end(isHead ? undefined : payload);
}

function serializeDevBatchBody(
  rows: readonly Readonly<Record<string, number>>[],
  fixed: Readonly<Record<string, number>>,
  outputs: readonly string[],
  definition: CalculationDefinition,
): string {
  const typeByName = new Map(
    definition.inputs.map((input) => [input.name, input.numericType]),
  );
  const serializeRecord = (record: Readonly<Record<string, number>>): string =>
    `{${Object.entries(record)
      .map(
        ([name, val]) =>
          `${JSON.stringify(name)}:${canonicalizeNumericToken(val, typeByName.get(name) ?? 'float')}`,
      )
      .join(',')}}`;
  const parts = [
    `"rows":[${rows.map(serializeRecord).join(',')}]`,
    '"onError":"collect"',
  ];
  if (Object.keys(fixed).length > 0) {
    parts.push(`"fixed":${serializeRecord(fixed)}`);
  }
  if (outputs.length > 0) {
    parts.push(`"outputs":${JSON.stringify(outputs)}`);
  }
  return `{${parts.join(',')}}`;
}

const devSeriesMassCache = new Map<string, Readonly<Record<string, number>>>();

async function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return;
  await new Promise<void>((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

async function fetchDevBatch(
  url: string,
  body: string,
  signal: AbortSignal,
): Promise<Response> {
  // When a browser cancels a prior table fetch (e.g. rapid mode/parameter switch),
  // cso dev takes a few milliseconds to SIGTERM the prior Python batch worker and
  // release its single-flight batch lock. Retry briefly on 429 while still live.
  const maxRetries = 20;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      signal,
    });
    if (res.status !== 429 || attempt === maxRetries || signal.aborted) {
      return res;
    }
    // Drain body before retrying.
    await res.text().catch(() => {});
    await sleepAbortable(50, signal);
    if (signal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
  }
  throw new Error('Dev batch request exceeded retry budget');
}

async function handleDevSeriesTableRequest(
  apiPrefix: '/api' | '/api/v1',
  rawCatalog: SectionCatalogId,
  rawSeries: SectionSeriesId,
  rawMode: string,
  searchParams: URLSearchParams,
  request: IncomingMessage,
  response: ServerResponse,
  isHead: boolean,
  targetOrigin: string,
): Promise<void> {
  if (!isTableModeId(rawMode)) {
    sendJson(
      response,
      404,
      { error: `Unknown series table mode ${rawMode}` },
      isHead,
    );
    return;
  }
  const basisValues = searchParams.getAll('basis');
  let basis: DesignBasisId = 'cen';
  if (basisValues.length > 1) {
    sendJson(
      response,
      400,
      { error: 'Duplicate query parameter "basis"' },
      isHead,
    );
    return;
  }
  if (basisValues.length === 1) {
    const normalizedBasis = basisValues[0].trim().toLowerCase();
    if (!normalizedBasis || !isDesignBasisId(normalizedBasis)) {
      sendJson(
        response,
        400,
        {
          error: `Query parameter "basis" must be one of: ${DESIGN_BASIS_IDS.join(', ')}`,
        },
        isHead,
      );
      return;
    }
    basis = normalizedBasis;
  }

  const mode: TableModeId = rawMode;
  const seriesSummary = getSectionSeriesSummary(rawCatalog, rawSeries);
  if (!seriesSummary) {
    sendJson(
      response,
      404,
      {
        error: `Unknown section series ${rawSeries} in catalog ${rawCatalog}`,
      },
      isHead,
    );
    return;
  }
  const supported = getSupportedModesForShape(seriesSummary.shape);
  const reportId = getReportIdForShapeMode(seriesSummary.shape, mode, basis);
  if (!reportId || !supported.some((item) => item.id === mode)) {
    sendJson(
      response,
      400,
      {
        error: `Table mode "${mode}" is not supported for series ${rawCatalog}/${rawSeries}; supported modes: ${supported.map((item) => item.id).join(', ')}`,
      },
      isHead,
    );
    return;
  }

  const controller = new AbortController();
  const onDisconnect = () => {
    if (!response.writableEnded) {
      controller.abort();
    }
  };
  request.on('aborted', onDisconnect);
  response.on('close', onDisconnect);

  try {
    const defRes = await fetch(
      `${targetOrigin}/api/reports/${encodeURIComponent(reportId)}/definition`,
      { signal: controller.signal },
    );
    if (!defRes.ok) {
      if (controller.signal.aborted || response.writableEnded) return;
      sendJson(
        response,
        defRes.status,
        { error: `Failed to load definition for ${reportId}` },
        isHead,
      );
      return;
    }
    const definition = (await defRes.json()) as CalculationDefinition;
    const parameters = new Map(
      definition.inputs.map((input) => [input.name, input]),
    );
    const geometryKeys = new Set(seriesSummary.inputKeys);
    const controls = resolveParameterControls(
      mode,
      definition,
      seriesSummary.shape,
    );
    const controlDefaults: Record<string, number> = {};
    for (const control of controls) {
      if (parameters.has(control.name)) {
        controlDefaults[control.name] = control.defaultValue;
      }
    }

    const userOverrides: Record<string, number> = {};
    const userOverriddenKeys = new Set<string>();
    const seen = new Set<string>();
    for (const [name, rawValue] of searchParams.entries()) {
      if (name === 'basis') continue;
      if (seen.has(name)) {
        sendJson(response, 400, { error: `Duplicate input ${name}` }, isHead);
        return;
      }
      seen.add(name);
      const param = parameters.get(name);
      if (!param) {
        sendJson(response, 400, { error: `Unknown input ${name}` }, isHead);
        return;
      }
      if (geometryKeys.has(name)) {
        sendJson(
          response,
          400,
          {
            error: `Input ${name} is supplied per section and cannot be overridden as a series table parameter`,
          },
          isHead,
        );
        return;
      }
      const trimmed = rawValue.trim();
      if (!trimmed) {
        sendJson(
          response,
          400,
          {
            error: `${name} requires a finite ${param.numericType === 'int' ? 'safe integer' : 'number'}`,
          },
          isHead,
        );
        return;
      }
      const checked = validateJsonInputNumber(
        name,
        Number(trimmed),
        trimmed,
        param.numericType,
      );
      if (!checked.ok) {
        sendJson(response, 400, { error: checked.message }, isHead);
        return;
      }
      if (param.choices && !matchesInputChoice(checked.value, param.choices)) {
        sendJson(
          response,
          400,
          {
            error: `${name} must be one of: ${formatInputChoices(param.choices)}`,
          },
          isHead,
        );
        return;
      }
      if (param.bounds && !matchesInputBounds(checked.value, param.bounds)) {
        sendJson(
          response,
          400,
          {
            error: `${name} must satisfy ${formatInputBounds(param.bounds, { unit: param.unit })}${param.bounds.reason ? ` (${param.bounds.reason})` : ''}`,
          },
          isHead,
        );
        return;
      }
      userOverrides[name] = checked.value;
      userOverriddenKeys.add(name);
    }

    const fixedParams = resolveEffectiveFixedInputs({
      basis,
      definition,
      params: { ...controlDefaults, ...userOverrides },
      userOverriddenKeys,
    });

    const sections = getSeriesSections(rawCatalog, rawSeries);
    const declaredInputNames = new Set(parameters.keys());
    const rows = sections.map((section) =>
      projectInputsForReport(section, declaredInputNames),
    );
    const outputKeys = resolveBatchOutputKeys(mode, definition);

    const batchRes = await fetchDevBatch(
      `${targetOrigin}/api/reports/${encodeURIComponent(reportId)}/calculate/batch`,
      serializeDevBatchBody(rows, fixedParams, outputKeys, definition),
      controller.signal,
    );
    if (controller.signal.aborted || response.writableEnded) return;
    if (!batchRes.ok) {
      const errText = await batchRes.text();
      if (controller.signal.aborted || response.writableEnded) return;
      response.writeHead(batchRes.status, {
        'Content-Type':
          batchRes.headers.get('content-type') ??
          'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      response.end(isHead ? undefined : errText);
      return;
    }

    const cacheStatus = batchRes.headers.get('cache-status');
    const batchBody = (await batchRes.json()) as {
      columns: string[];
      rows: (number[] | null)[];
      errors: unknown[];
      summary: unknown;
    };

    const massBySectionId: Record<string, number> = {};
    const massColIdx = batchBody.columns.indexOf('mass_per_metre');
    if (massColIdx >= 0) {
      for (let i = 0; i < sections.length; i += 1) {
        const val = batchBody.rows[i]?.[massColIdx];
        if (typeof val === 'number' && Number.isFinite(val)) {
          massBySectionId[sections[i].id] = val;
        }
      }
      if (Object.keys(massBySectionId).length === sections.length) {
        devSeriesMassCache.set(
          `${rawCatalog}:${rawSeries}:${definition.sourceClosureHash}`,
          { ...massBySectionId },
        );
      }
    } else {
      const propsReportId = getPropertiesReportIdForShape(seriesSummary.shape);
      if (propsReportId) {
        const propsDefRes = await fetch(
          `${targetOrigin}/api/reports/${encodeURIComponent(propsReportId)}/definition`,
          { signal: controller.signal },
        );
        if (propsDefRes.ok) {
          const propsDef = (await propsDefRes.json()) as CalculationDefinition;
          const massCacheKey = `${rawCatalog}:${rawSeries}:${propsDef.sourceClosureHash}`;
          const cachedMass = devSeriesMassCache.get(massCacheKey);
          if (cachedMass) {
            Object.assign(massBySectionId, cachedMass);
          } else {
            const propsDeclared = new Set(
              propsDef.inputs.map((inp) => inp.name),
            );
            const propsRows = sections.map((section) =>
              projectInputsForReport(section, propsDeclared),
            );
            const massBatchRes = await fetchDevBatch(
              `${targetOrigin}/api/reports/${encodeURIComponent(propsReportId)}/calculate/batch`,
              serializeDevBatchBody(
                propsRows,
                {},
                ['mass_per_metre'],
                propsDef,
              ),
              controller.signal,
            );
            if (massBatchRes.ok) {
              const massBody = (await massBatchRes.json()) as {
                columns: string[];
                rows: (number[] | null)[];
              };
              const idx = massBody.columns.indexOf('mass_per_metre');
              if (idx >= 0) {
                for (let i = 0; i < sections.length; i += 1) {
                  const val = massBody.rows[i]?.[idx];
                  if (typeof val === 'number' && Number.isFinite(val)) {
                    massBySectionId[sections[i].id] = val;
                  }
                }
                if (Object.keys(massBySectionId).length === sections.length) {
                  devSeriesMassCache.set(massCacheKey, { ...massBySectionId });
                }
              }
            }
          }
        }
      }
    }

    if (controller.signal.aborted || response.writableEnded) return;
    sendJson(
      response,
      200,
      {
        catalog: rawCatalog,
        series: {
          ...seriesSummary,
          links: {
            self: `${apiPrefix}/sections/${rawCatalog}/${rawSeries}`,
            catalog: `${apiPrefix}/sections/${rawCatalog}`,
          },
        },
        mode,
        basis,
        reportId,
        reportTitle: getCatalogEntry(reportId)?.title ?? reportId,
        sourceClosureHash: definition.sourceClosureHash,
        fixedParams,
        columns: batchBody.columns,
        rows: batchBody.rows,
        errors: batchBody.errors,
        summary: batchBody.summary,
        massBySectionId,
      },
      isHead,
      cacheStatus ? { 'Cache-Status': cacheStatus } : undefined,
    );
  } catch (error) {
    if (
      controller.signal.aborted ||
      response.writableEnded ||
      response.destroyed
    ) {
      return;
    }
    sendJson(
      response,
      502,
      {
        error:
          error instanceof Error
            ? error.message
            : 'Dev series table evaluation failed',
      },
      isHead,
    );
  } finally {
    request.off('aborted', onDisconnect);
    response.off('close', onDisconnect);
  }
}

const STATIC_ASSET_EXT_RE =
  /\.(?:js|mjs|cjs|ts|tsx|jsx|css|scss|less|svg|png|jpg|jpeg|gif|webp|avif|ico|json|map|woff|woff2|ttf|otf|wasm|txt|xml)$/i;

function isViteInternalOrAssetPath(pathname: string): boolean {
  if (
    pathname === '/index.html' ||
    pathname.startsWith('/api/') ||
    pathname === '/api' ||
    pathname.startsWith('/history/') ||
    pathname.startsWith('/@') ||
    pathname.startsWith('/src/') ||
    pathname.startsWith('/node_modules/')
  ) {
    return true;
  }
  return STATIC_ASSET_EXT_RE.test(pathname);
}

function isManagedDevRouteNamespace(pathname: string): boolean {
  return (
    pathname === '/tables' ||
    pathname.startsWith('/tables/') ||
    pathname === '/standards' ||
    pathname.startsWith('/standards/') ||
    pathname === '/geometry' ||
    pathname.startsWith('/geometry/') ||
    pathname === '/calc' ||
    pathname.startsWith('/calc/') ||
    pathname === '/changes' ||
    pathname.startsWith('/changes/')
  );
}

export function shouldRewriteSpaRouteToIndex(
  request: IncomingMessage,
): boolean {
  const method = (request.method ?? 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') return false;
  const rawUrl = request.url;
  if (!rawUrl) return false;
  const parsed = new URL(rawUrl, 'http://127.0.0.1');
  const pathname = parsed.pathname;
  if (isViteInternalOrAssetPath(pathname)) return false;
  const accept = request.headers.accept ?? '';
  if (prefersMarkdown(accept)) return false;
  if (
    accept !== '' &&
    !accept.includes('text/html') &&
    !accept.includes('*/*')
  ) {
    return false;
  }
  const resolved = resolveLibraryRoute(
    pathname,
    parsed.searchParams,
    getRouteIndex(),
  );
  return (
    resolved.kind === 'tables-index' ||
    resolved.kind === 'tables' ||
    resolved.kind === 'changes-index' ||
    resolved.kind === 'calc' ||
    resolved.kind === 'calc-changes'
  );
}

export function handleDevSiteRequest(
  request: IncomingMessage,
  response: ServerResponse,
): boolean {
  const method = (request.method ?? 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') return false;
  const rawUrl = request.url;
  if (!rawUrl) return false;
  const parsed = new URL(rawUrl, 'http://127.0.0.1');
  const pathname = parsed.pathname;
  if (isViteInternalOrAssetPath(pathname)) return false;

  const isHead = method === 'HEAD';
  const host = request.headers.host ?? '127.0.0.1';
  const origin = `http://${host}`;
  const accept = request.headers.accept ?? '';
  const routeIndex = getRouteIndex();
  const resolved = resolveLibraryRoute(
    pathname,
    parsed.searchParams,
    routeIndex,
  );

  if (resolved.kind === 'redirect') {
    response.writeHead(resolved.status, {
      Location: resolved.location,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    response.end();
    return true;
  }

  if (resolved.kind === 'not-found') {
    if (!isManagedDevRouteNamespace(pathname)) {
      return false;
    }
    const wantsMarkdown = prefersMarkdown(accept);
    const body = wantsMarkdown
      ? renderNotFoundMarkdown(pathname, origin)
      : renderNotFoundHtml(pathname, origin);
    response.writeHead(404, {
      'Content-Type': wantsMarkdown
        ? 'text/markdown; charset=utf-8'
        : 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      Vary: 'Accept',
      'X-Content-Type-Options': 'nosniff',
    });
    response.end(isHead ? undefined : body);
    return true;
  }

  if (prefersMarkdown(accept)) {
    const catalog = getCatalog();
    let markdown: string | undefined;
    switch (resolved.kind) {
      case 'home':
        markdown = renderHomeMarkdown(catalog, origin, routeIndex);
        break;
      case 'tables-index':
        markdown = renderTablesMarkdown(catalog, origin);
        break;
      case 'tables':
        markdown = renderTableDetailMarkdown(
          resolved.series,
          resolved.mode,
          catalog,
          routeIndex,
          origin,
        );
        break;
      case 'changes-index':
        markdown = renderChangesIndexMarkdown(catalog, routeIndex, origin);
        break;
      case 'calc': {
        const meta = getRouteMetaEntry(resolved.reportId);
        if (meta) markdown = renderReportMarkdown(meta, origin);
        break;
      }
      case 'calc-changes': {
        const meta = getRouteMetaEntry(resolved.reportId);
        if (meta) markdown = renderCalcChangesMarkdown(meta, origin);
        break;
      }
    }
    if (markdown !== undefined) {
      response.writeHead(200, {
        'Content-Type': 'text/markdown; charset=utf-8',
        'Cache-Control': 'no-store',
        Vary: 'Accept',
        'X-Content-Type-Options': 'nosniff',
      });
      response.end(isHead ? undefined : markdown);
      return true;
    }
  }

  if (resolved.kind !== 'home' && shouldRewriteSpaRouteToIndex(request)) {
    request.url = '/index.html';
  }
  return false;
}

export function handleDevSectionsRequest(
  request: IncomingMessage,
  response: ServerResponse,
  targetOrigin = apiOrigin,
): boolean {
  const rawUrl = request.url;
  if (!rawUrl) return false;
  const parsed = new URL(rawUrl, 'http://127.0.0.1');
  let apiPrefix: '/api' | '/api/v1' | undefined;
  let route: string | undefined;
  if (
    parsed.pathname === '/api/v1/sections' ||
    parsed.pathname.startsWith('/api/v1/sections/')
  ) {
    apiPrefix = '/api/v1';
    route = parsed.pathname.slice('/api/v1'.length);
  } else if (
    parsed.pathname === '/api/sections' ||
    parsed.pathname.startsWith('/api/sections/')
  ) {
    apiPrefix = '/api';
    route = parsed.pathname.slice('/api'.length);
  } else {
    return false;
  }

  const method = (request.method ?? 'GET').toUpperCase();
  const isHead = method === 'HEAD';
  const segments = route.split('/').filter((segment) => segment.length > 0);
  const isSeriesTableRoute = segments.length === 5 && segments[3] === 'tables';
  if (segments.length > 4 && !isSeriesTableRoute) {
    sendJson(response, 404, { error: 'Not found' }, isHead);
    return true;
  }

  if (method === 'OPTIONS') {
    response.writeHead(204, { Allow: 'GET, HEAD, OPTIONS' });
    response.end();
    return true;
  }
  if (method !== 'GET' && !isHead) {
    response.writeHead(405, {
      Allow: 'GET, HEAD, OPTIONS',
      'Content-Type': 'application/json; charset=utf-8',
    });
    response.end(JSON.stringify({ error: 'Method not allowed' }));
    return true;
  }

  const parseOptionalRegion = ():
    | { readonly ok: true; readonly value?: SectionRegion }
    | { readonly ok: false; readonly error: string } => {
    const raw = parsed.searchParams.get('region');
    if (raw === null) return { ok: true, value: undefined };
    const normalized = raw.trim().toLowerCase();
    if (!normalized || !isSectionRegion(normalized)) {
      return {
        ok: false,
        error: `Query parameter "region" must be one of: ${SECTION_REGIONS.join(', ')}`,
      };
    }
    return { ok: true, value: normalized };
  };

  const parseOptionalShape = ():
    | { readonly ok: true; readonly value?: SectionShape }
    | { readonly ok: false; readonly error: string } => {
    const raw = parsed.searchParams.get('shape');
    if (raw === null) return { ok: true, value: undefined };
    const normalized = raw.trim().toLowerCase();
    if (!normalized || !isSectionShape(normalized)) {
      return {
        ok: false,
        error: `Query parameter "shape" must be one of: ${SECTION_SHAPES.join(', ')}`,
      };
    }
    return { ok: true, value: normalized };
  };

  if (segments.length === 1) {
    const rawCatalogParam = parsed.searchParams.get('catalog');
    let catalogFilter: SectionCatalogId | undefined;
    if (rawCatalogParam !== null) {
      const normalized = rawCatalogParam.trim().toLowerCase();
      if (!normalized || !isSectionCatalogId(normalized)) {
        sendJson(
          response,
          400,
          {
            error: `Query parameter "catalog" must be one of: ${SECTION_CATALOG_IDS.join(', ')}`,
          },
          isHead,
        );
        return true;
      }
      catalogFilter = normalized;
    }
    const regionRes = parseOptionalRegion();
    if (!regionRes.ok) {
      sendJson(response, 400, { error: regionRes.error }, isHead);
      return true;
    }
    const shapeRes = parseOptionalShape();
    if (!shapeRes.ok) {
      sendJson(response, 400, { error: shapeRes.error }, isHead);
      return true;
    }
    const region = regionRes.value;
    const shape = shapeRes.value;

    const series = listSectionSeries(undefined, {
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
      region || shape ? new Set(series.map((item) => item.catalog)) : undefined;
    const catalogs = listSectionCatalogs()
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
    sendJson(
      response,
      200,
      {
        totalCatalogs: catalogs.length,
        totalSeries: series.length,
        totalSections,
        catalogs,
        series,
      },
      isHead,
    );
    return true;
  }

  let rawCatalog: string;
  try {
    rawCatalog = decodeURIComponent(segments[1]).trim().toLowerCase();
  } catch {
    sendJson(response, 400, { error: 'Invalid path encoding' }, isHead);
    return true;
  }
  if (!isSectionCatalogId(rawCatalog)) {
    sendJson(
      response,
      404,
      { error: `Unknown section catalog ${segments[1]}` },
      isHead,
    );
    return true;
  }

  if (segments.length === 2) {
    const regionRes = parseOptionalRegion();
    if (!regionRes.ok) {
      sendJson(response, 400, { error: regionRes.error }, isHead);
      return true;
    }
    const shapeRes = parseOptionalShape();
    if (!shapeRes.ok) {
      sendJson(response, 400, { error: shapeRes.error }, isHead);
      return true;
    }
    const catalogMeta = getSectionCatalogMetadata(rawCatalog);
    const series = listSectionSeries(undefined, {
      catalog: rawCatalog,
      region: regionRes.value,
      shape: shapeRes.value,
    }).map((item) => ({
      ...item,
      links: {
        self: `${apiPrefix}/sections/${item.catalog}/${item.id}`,
        catalog: `${apiPrefix}/sections/${item.catalog}`,
      },
    }));
    const totalSections = series.reduce((sum, item) => sum + item.count, 0);
    sendJson(
      response,
      200,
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
      isHead,
    );
    return true;
  }

  let rawSeries: string;
  try {
    rawSeries = decodeURIComponent(segments[2]).trim().toLowerCase();
  } catch {
    sendJson(response, 400, { error: 'Invalid path encoding' }, isHead);
    return true;
  }

  if (!isSectionSeriesId(rawSeries)) {
    sendJson(
      response,
      404,
      {
        error: `Unknown section series ${segments[2]} in catalog ${rawCatalog}`,
      },
      isHead,
    );
    return true;
  }
  const seriesSummary = getSectionSeriesSummary(rawCatalog, rawSeries);
  if (!seriesSummary) {
    sendJson(
      response,
      404,
      {
        error: `Unknown section series ${segments[2]} in catalog ${rawCatalog}`,
      },
      isHead,
    );
    return true;
  }

  if (isSeriesTableRoute) {
    if (!targetOrigin) {
      sendJson(
        response,
        404,
        { error: 'Series table endpoint requires CSO_API_ORIGIN' },
        isHead,
      );
      return true;
    }
    let rawMode: string;
    try {
      rawMode = decodeURIComponent(segments[4]).trim().toLowerCase();
    } catch {
      sendJson(response, 400, { error: 'Invalid path encoding' }, isHead);
      return true;
    }
    void handleDevSeriesTableRequest(
      apiPrefix,
      rawCatalog,
      rawSeries,
      rawMode,
      parsed.searchParams,
      request,
      response,
      isHead,
      targetOrigin,
    );
    return true;
  }

  if (segments.length === 3) {
    const rawQuery = parsed.searchParams.get('q')?.trim() || undefined;
    const rawLimit = parsed.searchParams.get('limit');
    let limit: number | undefined;
    if (rawLimit !== null) {
      const trimmed = rawLimit.trim();
      if (!/^\d+$/.test(trimmed)) {
        sendJson(
          response,
          400,
          {
            error:
              'Query parameter "limit" must be an integer between 1 and 500',
          },
          isHead,
        );
        return true;
      }
      const parsedLimit = Number(trimmed);
      if (parsedLimit < 1 || parsedLimit > 500) {
        sendJson(
          response,
          400,
          {
            error:
              'Query parameter "limit" must be an integer between 1 and 500',
          },
          isHead,
        );
        return true;
      }
      limit = parsedLimit;
    }

    const resolvedReport = resolveDevSectionReportId(
      rawCatalog,
      rawSeries,
      parsed.searchParams.get('report_id'),
    );
    if (!resolvedReport.ok) {
      sendJson(
        response,
        resolvedReport.status,
        { error: resolvedReport.error },
        isHead,
      );
      return true;
    }
    const reportId = resolvedReport.reportId;
    const declaredInputNames = reportId
      ? getReportDeclaredInputNames(reportId)
      : undefined;
    const { total, matched, sections } = searchSeriesSectionList(
      rawCatalog,
      rawSeries,
      {
        query: rawQuery,
        limit,
        declaredInputNames,
      },
    );
    sendJson(
      response,
      200,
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
      isHead,
    );
    return true;
  }

  let sectionId: string;
  try {
    sectionId = decodeURIComponent(segments[3]);
  } catch {
    sendJson(response, 400, { error: 'Invalid path encoding' }, isHead);
    return true;
  }

  const entry = getSectionEntry(rawCatalog, rawSeries, sectionId);
  if (!entry) {
    sendJson(
      response,
      404,
      {
        error: `Unknown section ${sectionId} in series ${rawCatalog}/${rawSeries}`,
      },
      isHead,
    );
    return true;
  }

  const resolvedReport = resolveDevSectionReportId(
    rawCatalog,
    rawSeries,
    parsed.searchParams.get('report_id'),
  );
  if (!resolvedReport.ok) {
    sendJson(
      response,
      resolvedReport.status,
      { error: resolvedReport.error },
      isHead,
    );
    return true;
  }
  const reportId = resolvedReport.reportId;

  sendJson(
    response,
    200,
    {
      section: {
        ...entry,
        inputs: reportId
          ? projectDevInputsForReport(entry, reportId)
          : entry.inputs,
      },
      ...(reportId ? { reportId } : {}),
      links: {
        self: `${apiPrefix}/sections/${entry.catalog}/${entry.series}/${encodeURIComponent(entry.id)}`,
        series: `${apiPrefix}/sections/${entry.catalog}/${entry.series}`,
        catalog: `${apiPrefix}/sections/${entry.catalog}`,
        reports: entry.compatibleReportIds.map((compatibleId) => ({
          reportId: compatibleId,
          report: `${apiPrefix}/reports/${encodeURIComponent(compatibleId)}`,
          definition: `${apiPrefix}/reports/${encodeURIComponent(compatibleId)}/definition`,
          calculate: `${apiPrefix}/reports/${encodeURIComponent(compatibleId)}/calculate`,
          calculateBatch: `${apiPrefix}/reports/${encodeURIComponent(compatibleId)}/calculate/batch`,
          runs: `${apiPrefix}/reports/${encodeURIComponent(compatibleId)}/runs`,
          inputs: projectDevInputsForReport(entry, compatibleId),
        })),
      },
    },
    isHead,
  );
  return true;
}

const apiOrigin = resolveApiOrigin(process.env.CSO_API_ORIGIN);

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'cso-library-history-dev',
      configureServer(server) {
        let cached:
          | {
              readonly builtAt: number;
              readonly data: ReturnType<typeof buildLibraryHistory>;
            }
          | undefined;
        const getHistory = () => {
          if (!cached || Date.now() - cached.builtAt > 5_000) {
            const data = buildLibraryHistory(libraryDir);
            cached = { builtAt: Date.now(), data };
          }
          return cached.data;
        };
        server.middlewares.use((request, response, next) => {
          const urlPath = request.url?.split('?')[0];
          if (!urlPath?.startsWith('/history/')) return next();
          const name = urlPath.slice('/history/'.length);
          if (!name.endsWith('.json')) return next();
          const { index, byId } = getHistory();
          const key = name.slice(0, -'.json'.length);
          const payload =
            key === 'index' ? index : byId.get(decodeURIComponent(key));
          if (!payload) {
            response.writeHead(404, {
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': 'no-store',
            });
            response.end(
              JSON.stringify({ error: `Unknown history target: ${key}` }),
            );
            return;
          }
          response.writeHead(200, {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
          });
          response.end(JSON.stringify(payload));
        });
      },
    },
    {
      name: 'cso-api-origin-guard',
      configureServer(server) {
        server.middlewares.use((request, response, next) => {
          if (handleDevSiteRequest(request, response)) return;
          if (!request.url?.startsWith('/api')) return next();
          const address = server.httpServer?.address();
          const expected =
            address && typeof address === 'object'
              ? new URL(`http://127.0.0.1:${address.port}`)
              : undefined;
          if (
            !expected ||
            request.headers.host !== expected.host ||
            (request.headers.origin !== undefined &&
              request.headers.origin !== expected.origin)
          ) {
            response.writeHead(403, {
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': 'no-store',
              'X-Content-Type-Options': 'nosniff',
            });
            response.end(
              JSON.stringify({
                error: 'Only same-origin localhost requests are accepted',
              }),
            );
            return;
          }
          if (handleDevSectionsRequest(request, response)) return;
          next();
        });
      },
    },
  ],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    host: '127.0.0.1',
    cors: false,
    ...(apiOrigin
      ? {
          proxy: {
            '/api': {
              target: apiOrigin,
              changeOrigin: true,
              rewrite: (path) => path.replace(/^\/api\/v1(?=\/|$)/, '/api'),
              configure(proxy) {
                proxy.on('proxyReq', (request) => {
                  request.removeHeader('origin');
                });
              },
            },
          },
        }
      : {}),
  },
});
