import { HttpError } from '@cs-object/cli/server';
import {
  corsHeaders,
  errorResponse,
  methodNotAllowedResponse,
  optionsResponse,
  toHeadResponse,
} from './_lib/http.ts';
import {
  getCatalogEntry,
  getDefinition,
  getManifestEntry,
} from './_lib/manifest.ts';
import { renderVerifiedPdf } from './_lib/pdf-renderer.ts';
import { consumeRateLimit } from './_lib/rate-limit.ts';
import {
  buildPdfStatusCookieHeader,
  verifyRunToken,
} from './_lib/run-token.ts';
import { decodeSignedInputs, prepareRunArtifacts } from './_lib/runtime.ts';
import {
  API_VERSION,
  apiDiscoveryLinkHeader,
  resolveSiteOrigin,
} from './_lib/site-config.ts';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isVersionedPdfRequest(url: URL): boolean {
  return (
    url.searchParams.get('__prefix') === '/api/v1' ||
    /^\/api\/v1(?:\/|$)/.test(url.pathname)
  );
}

function extractRouteIds(url: URL): {
  readonly reportId: string;
  readonly runId: string;
} {
  const fromQueryReport = url.searchParams.get('__reportId');
  const fromQueryRun = url.searchParams.get('__runId');
  if (fromQueryReport && fromQueryRun) {
    return { reportId: fromQueryReport, runId: fromQueryRun };
  }
  const match =
    /^\/api(?:\/v1)?\/reports\/([^/]+)\/runs\/([^/]+)\/report\.pdf$/.exec(
      url.pathname,
    );
  if (!match) {
    throw new HttpError(404, 'Not found');
  }
  try {
    return {
      reportId: decodeURIComponent(match[1]),
      runId: decodeURIComponent(match[2]),
    };
  } catch {
    throw new HttpError(400, 'Invalid path encoding');
  }
}

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const origin = resolveSiteOrigin(request);
  const secure = url.protocol === 'https:' || process.env.VERCEL === '1';
  const versioned = isVersionedPdfRequest(url);
  const rateLimit = consumeRateLimit(request);
  const apiHeaders: Record<string, string> = {
    'API-Version': API_VERSION,
    Link: apiDiscoveryLinkHeader(
      origin,
      versioned ? undefined : { successorVersionPath: '/api/v1' },
    ),
    ...rateLimit.headers,
  };

  if (!rateLimit.allowed) {
    return errorResponse(
      new HttpError(
        429,
        `Rate limit exceeded (${rateLimit.limit} requests per window). Retry after ${rateLimit.resetSeconds}s.`,
      ),
      apiHeaders,
      origin,
    );
  }

  let reportId = '';
  let runId = '';
  try {
    const ids = extractRouteIds(url);
    reportId = ids.reportId;
    runId = ids.runId;
    if (!UUID_PATTERN.test(runId)) {
      throw new HttpError(404, 'Not found');
    }
    if (!getCatalogEntry(reportId)) {
      throw new HttpError(404, `Unknown report ${reportId}`);
    }
    const token = url.searchParams.get('t');
    if (!token) {
      throw new HttpError(
        404,
        'Run expired or does not exist; calculate again',
      );
    }
    const entry = getManifestEntry(reportId);
    const definition = getDefinition(reportId);
    if (!entry || !definition) {
      throw new HttpError(404, `Unknown report ${reportId}`);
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
    const rendered = await renderVerifiedPdf(
      artifacts.document,
      artifacts.html.toString('utf8'),
    );
    const cookie = buildPdfStatusCookieHeader(
      { r: entry.id, u: runId, s: 'passed', p: rendered.sha256 },
      secure,
    );
    return new Response(new Uint8Array(rendered.bytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': 'attachment; filename="calculation.pdf"',
        'X-CSO-PDF-SHA256': rendered.sha256,
        'Cache-Control': 'private, max-age=300',
        'X-Content-Type-Options': 'nosniff',
        ...corsHeaders('GET, HEAD, OPTIONS'),
        ...apiHeaders,
        'Set-Cookie': cookie,
      },
    });
  } catch (error) {
    const extraHeaders: Record<string, string> = { ...apiHeaders };
    if (reportId && runId && UUID_PATTERN.test(runId)) {
      try {
        extraHeaders['Set-Cookie'] = buildPdfStatusCookieHeader(
          { r: reportId, u: runId, s: 'failed' },
          secure,
        );
      } catch {
        // Omit status cookie if signing secret is unavailable.
      }
    }
    return errorResponse(error, extraHeaders, origin);
  }
}

export async function HEAD(request: Request): Promise<Response> {
  return toHeadResponse(await GET(request));
}

export function OPTIONS(): Response {
  return optionsResponse(['GET', 'HEAD', 'OPTIONS']);
}

function rejectMethod(request: Request): Response {
  const origin = resolveSiteOrigin(request);
  const url = new URL(request.url);
  const versioned = isVersionedPdfRequest(url);
  const rateLimit = consumeRateLimit(request);
  const apiHeaders: Record<string, string> = {
    'API-Version': API_VERSION,
    Link: apiDiscoveryLinkHeader(
      origin,
      versioned ? undefined : { successorVersionPath: '/api/v1' },
    ),
    ...rateLimit.headers,
  };
  if (!rateLimit.allowed) {
    return errorResponse(
      new HttpError(
        429,
        `Rate limit exceeded (${rateLimit.limit} requests per window). Retry after ${rateLimit.resetSeconds}s.`,
      ),
      apiHeaders,
      origin,
    );
  }
  return methodNotAllowedResponse(
    ['GET', 'HEAD', 'OPTIONS'],
    origin,
    apiHeaders,
  );
}

export const POST = rejectMethod;
export const PUT = rejectMethod;
export const PATCH = rejectMethod;
export const DELETE = rejectMethod;
