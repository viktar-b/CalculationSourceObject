import {
  DEFAULT_MAX_BODY_BYTES,
  HttpError,
  jsonBytes,
} from '@cs-object/cli/server';
import type { Diagnostic } from '@cs-object/core';
import {
  DOCS_URL,
  PROBLEM_JSON_CONTENT_TYPE,
  SITE_ORIGIN,
} from './site-config.ts';

export interface ProblemDetailsBody {
  readonly type: string;
  readonly title: string;
  readonly status: number;
  readonly code: string;
  readonly error: string;
  readonly detail: string;
  readonly resolution: string;
  readonly documentation_url: string;
  readonly diagnostics: readonly Diagnostic[];
}

export function corsHeaders(
  allowMethods = 'GET, HEAD, POST, OPTIONS',
): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': allowMethods,
    'Access-Control-Allow-Headers': 'Accept, Content-Type',
    'Access-Control-Expose-Headers':
      'API-Version, Cache-Status, Link, RateLimit, RateLimit-Policy, RateLimit-Limit, RateLimit-Remaining, RateLimit-Reset, Retry-After',
  };
}

export function assertJsonContentType(request: Request): void {
  const header = request.headers.get('content-type') ?? '';
  if (!/^application\/json(?:\s*;.*)?$/i.test(header)) {
    throw new HttpError(415, 'Content-Type must be application/json');
  }
}

export async function readUtf8Body(
  request: Request,
  maxBytes = DEFAULT_MAX_BODY_BYTES,
): Promise<string> {
  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader !== null) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new HttpError(413, `Request body exceeds ${maxBytes} bytes`);
    }
  }
  const arrayBuffer = await request.arrayBuffer();
  if (arrayBuffer.byteLength > maxBytes) {
    throw new HttpError(413, `Request body exceeds ${maxBytes} bytes`);
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(arrayBuffer);
  } catch {
    throw new HttpError(400, 'Request must be UTF-8 JSON');
  }
}

export function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {},
): Response {
  const data = jsonBytes(body);
  return new Response(new Uint8Array(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...corsHeaders(),
      ...extraHeaders,
    },
  });
}

function classifyFailure(
  failure: HttpError,
  origin: string,
): {
  readonly code: string;
  readonly title: string;
  readonly resolution: string;
} {
  const base = origin.replace(/\/+$/, '');
  const message = failure.message;
  const diagCodes = new Set(failure.diagnostics.map((item) => item.code));

  switch (failure.status) {
    case 400: {
      if (diagCodes.has('INPUT_PRECONDITION_FAILED')) {
        return {
          code: 'input_precondition_failed',
          title: 'Input precondition failed',
          resolution:
            'Adjust the conflicting input values to satisfy the precondition described in diagnostics[].message, or inspect defaults at GET /api/reports/{id}/definition.',
        };
      }
      if (message.startsWith('Query parameter ')) {
        return {
          code: 'invalid_request',
          title: 'Invalid request',
          resolution: message.includes('is not compatible with section series')
            ? `Pass a compatible report_id query parameter listed in the error message or inspect series.compatibleReportIds at GET ${base}/api/v1/sections.`
            : `Inspect valid query parameters in ${base}/openapi.json and ${base}/docs.`,
        };
      }
      if (
        message.startsWith('Request must contain only') ||
        message.startsWith('Unknown input') ||
        message.startsWith('Missing input') ||
        message.includes('must be one of:') ||
        message.includes('must satisfy') ||
        message.includes('requires a finite') ||
        message.includes('requires an integer token') ||
        message === 'Invalid calculation inputs'
      ) {
        return {
          code: 'invalid_inputs',
          title: 'Invalid calculation inputs',
          resolution: `Inspect required parameter names, numericType ("int" or "float"), choices, bounds, and defaults at GET ${base}/api/reports/{id}/definition, and wrap inputs in {"inputs":{...}}.`,
        };
      }
      return {
        code: 'invalid_request',
        title: 'Invalid request',
        resolution: `Send valid UTF-8 JSON matching the schema documented in ${base}/openapi.json and ${base}/docs.`,
      };
    }
    case 404: {
      if (message.startsWith('Unknown section catalog')) {
        return {
          code: 'section_catalog_not_found',
          title: 'Section catalog not found',
          resolution: `List valid section catalogs at GET ${base}/api/v1/sections (or ${base}/api/sections).`,
        };
      }
      if (message.startsWith('Unknown section series')) {
        return {
          code: 'section_series_not_found',
          title: 'Section series not found',
          resolution: `List valid section series at GET ${base}/api/v1/sections/{catalog} (or ${base}/api/v1/sections).`,
        };
      }
      if (message.startsWith('Unknown section')) {
        return {
          code: 'section_not_found',
          title: 'Section not found',
          resolution: `List valid section designations in the series at GET ${base}/api/v1/sections/{catalog}/{series}.`,
        };
      }
      if (message.startsWith('Unknown report')) {
        return {
          code: 'report_not_found',
          title: 'Report not found',
          resolution: `List valid report IDs at GET ${base}/api/v1/reports (or ${base}/api/reports).`,
        };
      }
      if (message.startsWith('Run expired')) {
        return {
          code: 'run_not_found',
          title: 'Run not found or expired',
          resolution:
            'Call POST /api/v1/reports/{id}/runs again and follow the returned artifact URLs including their signed ?t= token.',
        };
      }
      return {
        code: 'not_found',
        title: 'Resource not found',
        resolution: `Inspect available routes at GET ${base}/api/v1 (or ${base}/api) or read ${base}/openapi.json.`,
      };
    }
    case 405:
      return {
        code: 'method_not_allowed',
        title: 'Method not allowed',
        resolution: `Use one of the HTTP methods listed in the Allow response header. See ${base}/openapi.json for supported operations.`,
      };
    case 409:
      return {
        code: 'source_conflict',
        title: 'Calculation source changed',
        resolution:
          'Re-fetch GET /api/reports/{id}/definition and repeat the calculation request.',
      };
    case 410:
      return {
        code: 'pdf_not_hosted',
        title: 'Hosted PDF generation is disabled',
        resolution: `Server-side Chromium PDF rendering is disabled on the public free tier. Download evidence.json or report.html from POST ${base}/api/v1/reports/{id}/runs and render PDF locally with @cs-object/react (<PreparedFormulaSheet />) or @cs-object/cli (cso pdf). See ${base}/docs#local-pdf.`,
      };
    case 413:
      return {
        code: 'payload_too_large',
        title: 'Request body too large',
        resolution:
          'Keep single calculation/run payloads within 64 KiB and hosted batch payloads within 256 KiB (up to 100 rows; install @cs-object/cli locally for batches up to 10,000 rows / 4 MiB).',
      };
    case 415:
      return {
        code: 'unsupported_media_type',
        title: 'Unsupported media type',
        resolution:
          'Send header "Content-Type: application/json" with a UTF-8 JSON request body.',
      };
    case 422:
      if (
        diagCodes.has('DOCUMENT_LAYOUT_OVERFLOW') ||
        message.toLowerCase().includes('layout')
      ) {
        return {
          code: 'layout_failed',
          title: 'Report layout verification failed',
          resolution:
            'Inspect diagnostics[] for layout findings or retrieve the structured calculation trace at GET .../steps.json.',
        };
      }
      return {
        code: 'verification_failed',
        title: 'Calculation failed verification',
        resolution:
          'Inspect diagnostics[] for exact verification or execution failure details.',
      };
    case 429:
      return {
        code: 'rate_limit_exceeded',
        title: 'Rate limit exceeded',
        resolution: `Wait for the duration in the Retry-After or RateLimit response headers before retrying. See ${base}/docs#rate-limits for public rate limit details.`,
      };
    case 502:
      return {
        code: 'runtime_failed',
        title: 'Calculation runtime error',
        resolution:
          'Retry the request shortly. If the error persists, verify inputs against GET /api/reports/{id}/definition.',
      };
    case 503:
      return {
        code: 'service_unavailable',
        title: 'Service unavailable',
        resolution: 'Retry the request shortly.',
      };
    default:
      return {
        code: 'internal_error',
        title: 'Internal server error',
        resolution: `Retry the request or consult ${base}/docs#errors.`,
      };
  }
}

export function buildProblemDetails(
  error: unknown,
  origin = SITE_ORIGIN,
): { readonly status: number; readonly body: ProblemDetailsBody } {
  const failure =
    error instanceof HttpError
      ? error
      : new HttpError(
          500,
          error instanceof Error ? error.message : 'Request failed',
        );
  const base = origin.replace(/\/+$/, '');
  const docsBase = base === SITE_ORIGIN ? DOCS_URL : `${base}/docs`;
  const classified = classifyFailure(failure, base);
  const detail =
    failure.diagnostics.length > 0 &&
    failure.diagnostics[0]?.message &&
    failure.diagnostics[0].message !== failure.message
      ? `${failure.message}: ${failure.diagnostics[0].message}`
      : failure.message;

  return {
    status: failure.status,
    body: {
      type: `${docsBase}#error-${classified.code.replaceAll('_', '-')}`,
      title: classified.title,
      status: failure.status,
      code: classified.code,
      error: failure.message,
      detail,
      resolution: classified.resolution,
      documentation_url: `${docsBase}#errors`,
      diagnostics: failure.diagnostics,
    },
  };
}

export function errorResponse(
  error: unknown,
  extraHeaders: Record<string, string> = {},
  origin = SITE_ORIGIN,
): Response {
  const { status, body } = buildProblemDetails(error, origin);
  return jsonResponse(body, status, {
    'Content-Type': PROBLEM_JSON_CONTENT_TYPE,
    ...extraHeaders,
  });
}

export function methodNotAllowedResponse(
  allowedMethods: readonly string[],
  origin = SITE_ORIGIN,
  extraHeaders: Record<string, string> = {},
): Response {
  const allow = allowedMethods.join(', ');
  return errorResponse(
    new HttpError(405, `Method not allowed; use ${allow}`),
    {
      Allow: allow,
      ...corsHeaders(allow),
      ...extraHeaders,
    },
    origin,
  );
}

export function optionsResponse(allowedMethods: readonly string[]): Response {
  const allow = allowedMethods.join(', ');
  return new Response(null, {
    status: 204,
    headers: {
      Allow: allow,
      ...corsHeaders(allow),
      'Cache-Control': 'public, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export function toHeadResponse(response: Response): Response {
  return new Response(null, {
    status: response.status,
    statusText: response.statusText,
    headers: new Headers(response.headers),
  });
}

export const VERCEL_REWRITE_PARAMS: ReadonlySet<string> = new Set([
  '__prefix',
  '__route',
]);

function normalizeRouteToken(raw: string): string {
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    // Keep raw token when already decoded or containing literal '%'.
  }
  return decoded.replace(/^\/+|\/+$/g, '');
}

/**
 * Strip synthetic query parameters appended by Vercel's `vercel.json` rewrites
 * (`__prefix`, `__route`, and the named `:path*` capture that Vercel injects as
 * `path=<matched>` or repeated `path=<seg>` params) while preserving any genuine
 * user-supplied query parameters (including bogus `?path=...` values).
 */
export function stripVercelRewriteParams(
  url: URL,
  route: string,
): URLSearchParams {
  const rewrittenRoute = url.searchParams.get('__route');
  const cleaned = new URLSearchParams();
  if (rewrittenRoute === null) {
    for (const [key, value] of url.searchParams.entries()) {
      if (VERCEL_REWRITE_PARAMS.has(key)) continue;
      cleaned.append(key, value);
    }
    return cleaned;
  }

  const expectedTargets = new Set<string>([
    normalizeRouteToken(rewrittenRoute),
    normalizeRouteToken(route),
  ]);
  const pathValues = url.searchParams.getAll('path');
  const matchesSegmentedSyntheticPath =
    pathValues.length > 1 &&
    expectedTargets.has(normalizeRouteToken(pathValues.join('/')));

  let skippedSingleSyntheticPath = false;
  for (const [key, value] of url.searchParams.entries()) {
    if (VERCEL_REWRITE_PARAMS.has(key)) continue;
    if (key === 'path') {
      if (matchesSegmentedSyntheticPath) continue;
      if (
        !skippedSingleSyntheticPath &&
        (expectedTargets.has(normalizeRouteToken(value)) ||
          expectedTargets.has(normalizeRouteToken(value.replaceAll(',', '/'))))
      ) {
        skippedSingleSyntheticPath = true;
        continue;
      }
    }
    cleaned.append(key, value);
  }
  return cleaned;
}
