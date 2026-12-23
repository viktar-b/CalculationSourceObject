import { readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import {
  getSectionEntry,
  getSectionSeriesSummary,
  getTotalSectionCount,
  isSectionSeriesId,
  listSectionSeries,
  projectInputsForReport,
  type SectionSeriesId,
  searchSections,
} from './catalog/index.ts';
import { buildLibraryHistory } from './scripts/build-history.mjs';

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
  const seriesSummary = getSectionSeriesSummary(seriesId);
  if (!seriesSummary.compatibleReportIds.includes(reportId)) {
    return {
      ok: false,
      status: 400,
      error: `Report ${reportId} is not compatible with section series ${seriesId}; compatible reports: ${seriesSummary.compatibleReportIds.join(', ')}`,
    };
  }
  return { ok: true, reportId };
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
): void {
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  response.end(isHead ? undefined : payload);
}

export function handleDevSectionsRequest(
  request: IncomingMessage,
  response: ServerResponse,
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
  if (method === 'OPTIONS') {
    response.writeHead(204, { Allow: 'GET, HEAD, OPTIONS' });
    response.end();
    return true;
  }
  const isHead = method === 'HEAD';
  if (method !== 'GET' && !isHead) {
    response.writeHead(405, {
      Allow: 'GET, HEAD, OPTIONS',
      'Content-Type': 'application/json; charset=utf-8',
    });
    response.end(JSON.stringify({ error: 'Method not allowed' }));
    return true;
  }

  const segments = route.split('/').filter((segment) => segment.length > 0);
  if (segments.length === 1) {
    const series = listSectionSeries().map((item) => ({
      ...item,
      links: { self: `${apiPrefix}/sections/${item.id}` },
    }));
    sendJson(
      response,
      200,
      {
        totalSeries: series.length,
        totalSections: getTotalSectionCount(),
        series,
      },
      isHead,
    );
    return true;
  }

  if (segments.length > 3) {
    sendJson(response, 404, { error: 'Not found' }, isHead);
    return true;
  }

  let rawSeries: string;
  try {
    rawSeries = decodeURIComponent(segments[1]).trim().toLowerCase();
  } catch {
    sendJson(response, 400, { error: 'Invalid path encoding' }, isHead);
    return true;
  }

  if (!isSectionSeriesId(rawSeries)) {
    sendJson(
      response,
      404,
      { error: `Unknown section series ${segments[1]}` },
      isHead,
    );
    return true;
  }

  if (segments.length === 2) {
    const rawQuery = parsed.searchParams.get('q')?.trim() || undefined;
    const rawLimit = parsed.searchParams.get('limit');
    let limit: number | undefined;
    if (rawLimit !== null && rawLimit.trim() !== '') {
      const trimmed = rawLimit.trim();
      const parsedLimit = /^\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN;
      if (
        !Number.isInteger(parsedLimit) ||
        parsedLimit < 1 ||
        parsedLimit > 500
      ) {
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
    const seriesSummary = getSectionSeriesSummary(rawSeries);
    const resolvedReport = resolveDevSectionReportId(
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
    const { total, matched, sections } = searchSections({
      series: rawSeries,
      query: rawQuery,
      reportId,
      limit,
    });
    sendJson(
      response,
      200,
      {
        series: {
          ...seriesSummary,
          links: { self: `${apiPrefix}/sections/${rawSeries}` },
        },
        ...(reportId ? { reportId } : {}),
        total,
        matched,
        returned: sections.length,
        sections: sections.map((item) => ({
          ...item,
          links: {
            self: `${apiPrefix}/sections/${item.series}/${encodeURIComponent(item.id)}`,
          },
        })),
      },
      isHead,
    );
    return true;
  }

  let sectionId: string;
  try {
    sectionId = decodeURIComponent(segments[2]);
  } catch {
    sendJson(response, 400, { error: 'Invalid path encoding' }, isHead);
    return true;
  }

  const entry = getSectionEntry(rawSeries, sectionId);
  if (!entry) {
    sendJson(
      response,
      404,
      { error: `Unknown section ${sectionId} in series ${rawSeries}` },
      isHead,
    );
    return true;
  }

  const resolvedReport = resolveDevSectionReportId(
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
  const seriesSummary = getSectionSeriesSummary(rawSeries);

  sendJson(
    response,
    200,
    {
      ...entry,
      inputs: reportId ? projectInputsForReport(entry, reportId) : entry.inputs,
      ...(reportId ? { reportId } : {}),
      ...(seriesSummary.notes ? { notes: seriesSummary.notes } : {}),
      links: {
        self: `${apiPrefix}/sections/${entry.series}/${encodeURIComponent(entry.id)}`,
        series: `${apiPrefix}/sections/${entry.series}`,
        reports: entry.compatibleReportIds.map((compatibleId) => ({
          id: compatibleId,
          report: `${apiPrefix}/reports/${encodeURIComponent(compatibleId)}`,
          definition: `${apiPrefix}/reports/${encodeURIComponent(compatibleId)}/definition`,
          calculate: `${apiPrefix}/reports/${encodeURIComponent(compatibleId)}/calculate`,
          calculateBatch: `${apiPrefix}/reports/${encodeURIComponent(compatibleId)}/calculate/batch`,
          runs: `${apiPrefix}/reports/${encodeURIComponent(compatibleId)}/runs`,
          inputs: projectInputsForReport(entry, compatibleId),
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
          | { readonly builtAt: number; readonly data: ReturnType<typeof buildLibraryHistory> }
          | undefined;
        const getHistory = () => {
          const now = Date.now();
          if (!cached || now - cached.builtAt > 5_000) {
            cached = { builtAt: now, data: buildLibraryHistory(libraryDir) };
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
          const payload = key === 'index' ? index : byId.get(decodeURIComponent(key));
          if (!payload) {
            response.writeHead(404, {
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': 'no-store',
            });
            response.end(JSON.stringify({ error: `Unknown history target: ${key}` }));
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
