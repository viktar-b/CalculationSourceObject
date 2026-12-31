import type { CatalogReportSummary } from '@cs-object/core';
import {
  SECTION_CATALOG_IDS,
  SECTION_REGIONS,
  SECTION_SERIES_IDS,
  SECTION_SHAPES,
  UNIT_SYSTEMS,
} from '../../catalog/schema.ts';
import {
  DESIGN_BASIS_IDS,
  TABLE_MODE_ORDER,
} from '../../src/tables/table-config.ts';
import {
  DEFAULT_RATE_LIMIT_MAX,
  DEFAULT_RATE_LIMIT_WINDOW_SECONDS,
  RATE_LIMIT_POLICY_NAME,
} from './rate-limit.ts';
import {
  HOSTED_BATCH_MAX_BODY_BYTES,
  HOSTED_BATCH_MAX_ROWS,
} from './runtime.ts';
import {
  API_ROOT_URL,
  API_V1_ROOT_URL,
  API_VERSION,
  DOCS_MD_URL,
  DOCS_URL,
  LICENSE_URL,
  OPENAPI_URL,
  REPOSITORY_URL,
  SITE_NAME,
  SITE_ORIGIN,
  VERSIONING_DOCS_URL,
} from './site-config.ts';

function standardResponseHeaders(
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    'API-Version': { $ref: '#/components/headers/ApiVersion' },
    'RateLimit-Policy': { $ref: '#/components/headers/RateLimitPolicy' },
    RateLimit: { $ref: '#/components/headers/RateLimit' },
    'RateLimit-Limit': { $ref: '#/components/headers/RateLimitLimit' },
    'RateLimit-Remaining': { $ref: '#/components/headers/RateLimitRemaining' },
    'RateLimit-Reset': { $ref: '#/components/headers/RateLimitReset' },
    ...extra,
  };
}

function errorResponseRef(description: string) {
  return {
    description,
    content: {
      'application/problem+json': {
        schema: { $ref: '#/components/schemas/ErrorResponse' },
      },
    },
  };
}

function rateLimitErrorResponseRef() {
  return {
    description: `Per-IP rate limit exceeded (${DEFAULT_RATE_LIMIT_MAX} requests per ${DEFAULT_RATE_LIMIT_WINDOW_SECONDS}s window). Retry after Retry-After seconds.`,
    headers: standardResponseHeaders({
      'Retry-After': { $ref: '#/components/headers/RetryAfter' },
    }),
    content: {
      'application/problem+json': {
        schema: { $ref: '#/components/schemas/ErrorResponse' },
      },
    },
  };
}

export function buildApiCatalog(origin = SITE_ORIGIN) {
  const base = origin.replace(/\/+$/, '');
  return {
    linkset: [
      {
        anchor: `${base}/api/v1`,
        'service-desc': [
          {
            href: `${base}/openapi.json`,
            type: 'application/vnd.oai.openapi+json',
          },
        ],
        'service-doc': [
          {
            href: `${base}/docs`,
            type: 'text/html',
          },
          {
            href: `${base}/docs.md`,
            type: 'text/markdown',
          },
        ],
        deprecation: [
          {
            href: `${base}/docs#versioning-and-deprecation`,
            type: 'text/html',
          },
        ],
      },
    ],
  };
}

export function buildOpenApiSpec(
  catalog: readonly CatalogReportSummary[],
  origin = SITE_ORIGIN,
) {
  const base = origin.replace(/\/+$/, '');
  const exampleReportId =
    catalog.find((entry) => entry.id === 'en1993-hot-formed-i-beam-check')
      ?.id ??
    catalog[0]?.id ??
    'square';
  const reportCount = catalog.length;

  return {
    openapi: '3.1.0',
    info: {
      title: `${SITE_NAME} API`,
      version: '1.0.0',
      summary:
        'Public read and stateless calculation API for verified Eurocode 3 and cross-section calculations.',
      description: [
        `Programmatic REST API serving ${reportCount} maintained CalculationSourceObject (.cso.py) structural engineering calculations (Eurocode 3 / EN 1993 steel design and pure 2D section properties) and ${SECTION_SERIES_IDS.length} clean-room standard European (EN) structural steel section series under /api/v1/sections.`,
        'Every calculation executes constrained Python and is independently verified by @cs-object/core before returning outputs or generating reports.',
        `Canonical versioned routes live under /api/v1/* (API-Version: ${API_VERSION}); unversioned /api/* routes remain available as a stable backward-compatible alias with Link rel="successor-version" headers and no scheduled sunset.`,
        `Breaking changes are introduced under a new major path prefix (/api/v2/*), and any future deprecation will emit RFC 9745 Deprecation and RFC 8594 Sunset headers with at least 90 days notice (see ${base}/docs#versioning-and-deprecation).`,
        `Public endpoints enforce a flat per-IP fixed-window rate limit (${DEFAULT_RATE_LIMIT_MAX} requests / ${DEFAULT_RATE_LIMIT_WINDOW_SECONDS}s per serverless instance) advertised via IETF RateLimit-Policy and RateLimit headers (429 with Retry-After when exceeded).`,
        `Hosted batches are capped at ${HOSTED_BATCH_MAX_ROWS} rows and ${HOSTED_BATCH_MAX_BODY_BYTES / 1024} KiB, and server-side Chromium PDF rendering is disabled on the free tier (render PDF locally from evidence.json or report.html via @cs-object/react or @cs-object/cli; see ${base}/docs#local-pdf).`,
        'No authentication or API key is required. All calculations are provided under Apache-2.0 ("AS IS") and require qualified structural engineer review before design use.',
      ].join(' '),
      license: {
        name: 'Apache-2.0',
        identifier: 'Apache-2.0',
        url: LICENSE_URL,
      },
      contact: {
        name: 'CalculationSourceObject repository',
        url: REPOSITORY_URL,
      },
    },
    externalDocs: {
      description: 'API documentation, strict JSON rules, and error reference',
      url: base === SITE_ORIGIN ? DOCS_URL : `${base}/docs`,
    },
    servers: [
      {
        url: base,
        description: 'Hosted CSO Calculation Library',
      },
    ],
    tags: [
      {
        name: 'Discovery',
        description:
          'Discover routes, catalog entries, and static input/output definitions.',
      },
      {
        name: 'Sections',
        description:
          'Browse clean-room nominal geometric dimensions for standard European (EN) structural steel section catalogs and series.',
      },
      {
        name: 'Execution',
        description:
          'Execute single or batch calculations with independent AST verification.',
      },
      {
        name: 'Runs & Artifacts',
        description:
          'Create verified calculation runs and download HTML, PDF, structured steps, and evidence bundles.',
      },
    ],
    paths: {
      '/api/v1': {
        get: {
          operationId: 'getApiDirectory',
          tags: ['Discovery'],
          summary: 'Get API route directory',
          description:
            'Returns the server mode ("manifest"), API version, and /api/v1 route templates for discovering reports, definitions, calculations, batch evaluation, and verified runs. Unversioned GET /api returns the same shape with /api/* templates.',
          responses: {
            '200': {
              description: 'Manifest API directory',
              headers: standardResponseHeaders(),
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/ApiDirectory' },
                },
              },
            },
            '405': errorResponseRef('HTTP method not allowed'),
            '429': rateLimitErrorResponseRef(),
          },
        },
      },
      '/api/v1/reports': {
        get: {
          operationId: 'listReports',
          tags: ['Discovery'],
          summary: 'List all available calculations',
          description: `Returns the full catalog of ${reportCount} calculations with IDs, titles, concise shortTitle labels, groups, descriptions, governing standards, tags, and kind ("report" or "shared").`,
          responses: {
            '200': {
              description: 'Array of catalog report summaries',
              headers: standardResponseHeaders(),
              content: {
                'application/json': {
                  schema: {
                    type: 'array',
                    items: {
                      $ref: '#/components/schemas/CatalogReportSummary',
                    },
                  },
                },
              },
            },
            '405': errorResponseRef('HTTP method not allowed'),
            '429': rateLimitErrorResponseRef(),
          },
        },
      },
      '/api/v1/sections': {
        get: {
          operationId: 'listSectionSeries',
          tags: ['Sections'],
          summary: 'List standard steel section catalogs and series',
          description: `Returns all standard structural steel section catalogs and ${SECTION_SERIES_IDS.length} European (EN) series with entry counts, governing EN product standards, assembly shape mappings, regional tags, nominal input keys, and compatible calculation report IDs. Supports optional ?catalog=, ?region=, and ?shape= filters. Cached at the edge for 24 hours.`,
          parameters: [
            { $ref: '#/components/parameters/SectionCatalogFilter' },
            { $ref: '#/components/parameters/SectionRegion' },
            { $ref: '#/components/parameters/SectionShape' },
          ],
          responses: {
            '200': {
              description: 'Standard section catalogs and series directory',
              headers: {
                'API-Version': { $ref: '#/components/headers/ApiVersion' },
                'RateLimit-Policy': {
                  $ref: '#/components/headers/RateLimitPolicy',
                },
              },
              content: {
                'application/json': {
                  schema: {
                    $ref: '#/components/schemas/SectionSeriesListResponse',
                  },
                },
              },
            },
            '400': errorResponseRef('Invalid filter query parameter'),
            '405': errorResponseRef('HTTP method not allowed'),
            '429': rateLimitErrorResponseRef(),
          },
        },
      },
      '/api/v1/sections/{catalog}': {
        get: {
          operationId: 'getSectionCatalog',
          tags: ['Sections'],
          summary: 'List standard steel section series in one catalog',
          description:
            'Returns catalog metadata and all standard structural steel section series within one product catalog (for example "en"), with optional ?region= and ?shape= filters. Cached at the edge for 24 hours.',
          parameters: [
            { $ref: '#/components/parameters/SectionCatalog' },
            { $ref: '#/components/parameters/SectionRegion' },
            { $ref: '#/components/parameters/SectionShape' },
          ],
          responses: {
            '200': {
              description: 'Section catalog summary and matching series',
              headers: {
                'API-Version': { $ref: '#/components/headers/ApiVersion' },
                'RateLimit-Policy': {
                  $ref: '#/components/headers/RateLimitPolicy',
                },
              },
              content: {
                'application/json': {
                  schema: {
                    $ref: '#/components/schemas/SectionCatalogDetailResponse',
                  },
                },
              },
            },
            '400': errorResponseRef('Invalid filter query parameter'),
            '404': errorResponseRef('Unknown section catalog'),
            '405': errorResponseRef('HTTP method not allowed'),
            '429': rateLimitErrorResponseRef(),
          },
        },
      },
      '/api/v1/sections/{catalog}/{series}': {
        get: {
          operationId: 'listSectionsInSeries',
          tags: ['Sections'],
          summary: 'List sections in a standard series',
          description:
            'Returns compact nominal geometric designation entries for one standard structural steel section series, with optional substring filter (?q=), result limit (?limit=), and dynamic report-specific input projection (?report_id=). Supplying ?report_id= projects every returned section inputs object to the exact parameter subset declared by that report definition. Cached at the edge for 24 hours.',
          parameters: [
            { $ref: '#/components/parameters/SectionCatalog' },
            { $ref: '#/components/parameters/SectionSeries' },
            { $ref: '#/components/parameters/SectionQuery' },
            { $ref: '#/components/parameters/SectionLimit' },
            { $ref: '#/components/parameters/SectionReportId' },
          ],
          responses: {
            '200': {
              description: 'Matching sections within the requested series',
              headers: {
                'API-Version': { $ref: '#/components/headers/ApiVersion' },
                'RateLimit-Policy': {
                  $ref: '#/components/headers/RateLimitPolicy',
                },
              },
              content: {
                'application/json': {
                  schema: {
                    $ref: '#/components/schemas/SectionSeriesDetailResponse',
                  },
                },
              },
            },
            '400': errorResponseRef(
              'Invalid query parameter or report_id incompatible with the requested section series',
            ),
            '404': errorResponseRef(
              'Unknown section catalog, section series, or report_id',
            ),
            '405': errorResponseRef('HTTP method not allowed'),
            '429': rateLimitErrorResponseRef(),
          },
        },
      },
      '/api/v1/sections/{catalog}/{series}/tables/{mode}': {
        get: {
          operationId: 'getSectionSeriesTable',
          tags: ['Sections', 'Execution'],
          summary:
            'Evaluate a CDN-cacheable verified resistance or property table for one standard section series',
          description:
            'Evaluates all nominal sections in one standard European (EN) steel section series for a supported table mode (properties, compression, bending-ltb, shear-web, tension, beam-check, beam-column-check) and design basis (cen, uk, or de) in a single @cs-object/core-verified request. Supply optional design parameter overrides as query parameters (omitted parameters use the mode and design-basis defaults, including UK National Annex overlays for I/H, PFC, and RHS LTB/beam/beam-column modes, EN 1993-1-1 Table 6.6 / UK NA.2.17 k_c coupling, and German DIN NA gamma_m1 = 1.1). Includes massBySectionId so non-properties modes do not need a second batch call. Cached at the edge for 24 hours; parameter-free properties tables are served directly from build-time verified artifacts.',
          parameters: [
            { $ref: '#/components/parameters/SectionCatalog' },
            { $ref: '#/components/parameters/SectionSeries' },
            { $ref: '#/components/parameters/TableMode' },
            { $ref: '#/components/parameters/DesignBasis' },
          ],
          responses: {
            '200': {
              description:
                'Verified columnar series table payload with per-section outputs and massBySectionId',
              headers: {
                'API-Version': { $ref: '#/components/headers/ApiVersion' },
                'Cache-Status': { $ref: '#/components/headers/CacheStatus' },
                'RateLimit-Policy': {
                  $ref: '#/components/headers/RateLimitPolicy',
                },
              },
              content: {
                'application/json': {
                  schema: {
                    $ref: '#/components/schemas/SeriesTableResponse',
                  },
                },
              },
            },
            '400': errorResponseRef(
              'Unsupported table mode for series, invalid basis, or invalid design parameter query override',
            ),
            '404': errorResponseRef(
              'Unknown section catalog, section series, or table mode',
            ),
            '405': errorResponseRef('HTTP method not allowed'),
            '422': errorResponseRef('Series table verification failed'),
            '429': rateLimitErrorResponseRef(),
            '502': errorResponseRef('Python batch runtime failed'),
          },
        },
      },
      '/api/v1/sections/{catalog}/{series}/{id}': {
        get: {
          operationId: 'getSection',
          tags: ['Sections'],
          summary: 'Get one standard section designation and calculation links',
          description:
            'Returns nominal geometric designation inputs and compatible report IDs for a single standard structural steel section together with concrete REST action links where each entry in links.reports[] includes its own dynamically projected inputs ready to POST directly to calculate, calculateBatch, or runs. Supply optional ?report_id= to also project section.inputs for that compatible report. Cached at the edge for 24 hours.',
          parameters: [
            { $ref: '#/components/parameters/SectionCatalog' },
            { $ref: '#/components/parameters/SectionSeries' },
            { $ref: '#/components/parameters/SectionId' },
            { $ref: '#/components/parameters/SectionReportId' },
          ],
          responses: {
            '200': {
              description:
                'Single section entry with inputs and per-report dynamically projected calculation action links',
              headers: {
                'API-Version': { $ref: '#/components/headers/ApiVersion' },
                'RateLimit-Policy': {
                  $ref: '#/components/headers/RateLimitPolicy',
                },
              },
              content: {
                'application/json': {
                  schema: {
                    $ref: '#/components/schemas/SectionDetailResponse',
                  },
                },
              },
            },
            '400': errorResponseRef(
              'Invalid query parameter or report_id incompatible with the requested section series',
            ),
            '404': errorResponseRef(
              'Unknown section catalog, section series, section ID, or report_id',
            ),
            '405': errorResponseRef('HTTP method not allowed'),
            '429': rateLimitErrorResponseRef(),
          },
        },
      },
      '/api/v1/reports/{id}': {
        get: {
          operationId: 'getReport',
          tags: ['Discovery'],
          summary: 'Get metadata and links for one calculation',
          description:
            'Returns catalog metadata for a single report together with concrete action links (definition, calculate, calculateBatch, runs).',
          parameters: [{ $ref: '#/components/parameters/ReportId' }],
          responses: {
            '200': {
              description: 'Report summary with action links',
              headers: standardResponseHeaders(),
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/CatalogReportDetail' },
                },
              },
            },
            '404': errorResponseRef('Unknown report ID'),
            '405': errorResponseRef('HTTP method not allowed'),
            '429': rateLimitErrorResponseRef(),
          },
        },
      },
      '/api/v1/reports/{id}/definition': {
        get: {
          operationId: 'getReportDefinition',
          tags: ['Discovery'],
          summary: 'Get static input and output schema for a calculation',
          description:
            'Returns the complete static CalculationDefinition including every input name, numericType ("int" or "float"), glyph, description, unit, default value, allowed choices or bounds, declared outputs, and source closure hashes.',
          parameters: [{ $ref: '#/components/parameters/ReportId' }],
          responses: {
            '200': {
              description: 'Static calculation definition',
              headers: standardResponseHeaders(),
              content: {
                'application/json': {
                  schema: {
                    $ref: '#/components/schemas/CalculationDefinition',
                  },
                },
              },
            },
            '404': errorResponseRef('Unknown report ID'),
            '405': errorResponseRef('HTTP method not allowed'),
            '429': rateLimitErrorResponseRef(),
          },
        },
      },
      '/api/v1/reports/{id}/calculate': {
        post: {
          operationId: 'calculateReport',
          tags: ['Execution'],
          summary: 'Execute a calculation and return verified outputs',
          description:
            'Executes the calculation once, independently verifies every formula against Python observations, and returns a map of named public output values. Omitted parameters fall back to their declared defaults (or Class 1 scalar NDPs when ?basis=cen|uk|de is supplied). Use POST /api/v1/reports/{id}/runs followed by GET .../steps.json when you also need engineering check pass/fail outcomes, applicability qualifications, units, or formula traces.',
          parameters: [
            { $ref: '#/components/parameters/ReportId' },
            { $ref: '#/components/parameters/DesignBasis' },
          ],
          requestBody: {
            required: true,
            description:
              'Strict JSON object containing only an "inputs" object mapping parameter names to finite JSON numbers. Integer inputs require integer JSON tokens (no decimal point or exponent); duplicate keys are rejected. Max body size: 64 KiB.',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/CalculateRequest' },
                examples: {
                  defaults: {
                    summary: 'Run with declared default inputs',
                    value: { inputs: {} },
                  },
                  customBeam: {
                    summary: 'Override selected inputs on a beam check',
                    value: {
                      inputs: {
                        section_depth: 450.0,
                        section_width: 190.0,
                        steel_grade: 355,
                        applied_moment_y: 250.0,
                      },
                    },
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description:
                'Verified named public output values (units are declared in GET /api/v1/reports/{id}/definition)',
              headers: standardResponseHeaders({
                'Cache-Status': { $ref: '#/components/headers/CacheStatus' },
              }),
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/CalculateResponse' },
                },
              },
            },
            '400': errorResponseRef(
              'Invalid JSON, unknown/missing inputs, invalid numeric token, out-of-bounds/choice violation, or failed input precondition',
            ),
            '404': errorResponseRef('Unknown report ID'),
            '405': errorResponseRef('HTTP method not allowed'),
            '409': errorResponseRef('Source hash changed during request'),
            '413': errorResponseRef('Request body exceeds 64 KiB'),
            '415': errorResponseRef('Content-Type must be application/json'),
            '422': errorResponseRef('Calculation failed verification'),
            '429': rateLimitErrorResponseRef(),
            '502': errorResponseRef('Python calculation runtime failed'),
            '503': errorResponseRef('Runtime not configured'),
          },
        },
      },
      '/api/v1/reports/{id}/default-run': {
        get: {
          operationId: 'getDefaultReportRun',
          tags: ['Runs & Artifacts'],
          summary:
            'Retrieve the CDN-cacheable verified default run for a calculation',
          description:
            'Evaluates the calculation using its declared default inputs (optionally overlaid with Class 1 scalar NDPs for ?basis=cen|uk|de) and returns outputs, verification checks, and deterministic signed artifact links (html, evidence, steps). Cached at the edge for 24 hours.',
          parameters: [
            { $ref: '#/components/parameters/ReportId' },
            { $ref: '#/components/parameters/DesignBasis' },
          ],
          responses: {
            '200': {
              description:
                'Verified default run summary with signed artifact links',
              headers: {
                'API-Version': { $ref: '#/components/headers/ApiVersion' },
                'Cache-Status': { $ref: '#/components/headers/CacheStatus' },
                'RateLimit-Policy': {
                  $ref: '#/components/headers/RateLimitPolicy',
                },
              },
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/CreateRunResponse' },
                },
              },
            },
            '404': errorResponseRef(
              'Unknown report ID or report has required inputs without defaults',
            ),
            '405': errorResponseRef('HTTP method not allowed'),
            '429': rateLimitErrorResponseRef(),
          },
        },
      },
      '/api/v1/reports/{id}/calculate/batch': {
        post: {
          operationId: 'calculateReportBatch',
          tags: ['Execution'],
          summary: `Evaluate up to ${HOSTED_BATCH_MAX_ROWS} verified input rows in one hosted request`,
          description: `Compiles the calculation once and verifies up to ${HOSTED_BATCH_MAX_ROWS} rows in a single stateless hosted request (${HOSTED_BATCH_MAX_BODY_BYTES / 1024} KiB max body size; run @cs-object/cli locally for up to 10,000 rows / 4 MiB). Supply either columnar arrays ("columns" + array "rows") or object rows ("rows" without "columns"), plus optional "fixed" inputs, "outputs" projection, and "onError" ("collect" default or "fail-fast"). Optional ?basis=cen|uk|de applies Class 1 scalar NDPs below fixed and row inputs.`,
          parameters: [
            { $ref: '#/components/parameters/ReportId' },
            { $ref: '#/components/parameters/DesignBasis' },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/BatchRequest' },
                examples: {
                  columnar: {
                    summary: 'Columnar batch with shared fixed parameters',
                    value: {
                      fixed: { steel_grade: 355 },
                      columns: ['section_depth', 'applied_moment_y'],
                      rows: [
                        [450.0, 200.0],
                        [450.0, 350.0],
                      ],
                      outputs: ['governing_utilization', 'bending_resistance'],
                      onError: 'collect',
                    },
                  },
                  objectRows: {
                    summary: 'Object-row batch',
                    value: {
                      rows: [{ side_length: 100.0 }, { side_length: 200.0 }],
                    },
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'Columnar verified batch response',
              headers: standardResponseHeaders({
                'Cache-Status': { $ref: '#/components/headers/CacheStatus' },
              }),
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/BatchResponse' },
                },
              },
            },
            '400': errorResponseRef(
              'Invalid batch structure, row limit exceeded, or fail-fast input error',
            ),
            '404': errorResponseRef('Unknown report ID'),
            '405': errorResponseRef('HTTP method not allowed'),
            '409': errorResponseRef('Source hash changed during request'),
            '413': errorResponseRef(
              `Request body exceeds ${HOSTED_BATCH_MAX_BODY_BYTES / 1024} KiB`,
            ),
            '415': errorResponseRef('Content-Type must be application/json'),
            '422': errorResponseRef('Batch verification failed'),
            '429': rateLimitErrorResponseRef(),
            '502': errorResponseRef('Python batch runtime failed'),
          },
        },
      },
      '/api/v1/reports/{id}/runs': {
        post: {
          operationId: 'createReportRun',
          tags: ['Runs & Artifacts'],
          summary:
            'Create a verified calculation run with report artifact URLs',
          description:
            'Executes and verifies the calculation, prepares the full FormulaSheet document, and returns outputs, verification checks, and signed artifact URLs (html, evidence, steps) containing the "?t=" run token needed across serverless invocations. Optional ?basis=cen|uk|de applies Class 1 scalar NDPs below explicit inputs. Render PDF locally from evidence.json (@cs-object/react <PreparedFormulaSheet />) or report.html.',
          parameters: [
            { $ref: '#/components/parameters/ReportId' },
            { $ref: '#/components/parameters/DesignBasis' },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/CalculateRequest' },
                example: { inputs: {} },
              },
            },
          },
          responses: {
            '201': {
              description: 'Verified run created with signed artifact links',
              headers: standardResponseHeaders({
                'Cache-Status': { $ref: '#/components/headers/CacheStatus' },
              }),
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/CreateRunResponse' },
                },
              },
            },
            '400': errorResponseRef('Invalid calculation inputs'),
            '404': errorResponseRef('Unknown report ID'),
            '405': errorResponseRef('HTTP method not allowed'),
            '413': errorResponseRef('Request body exceeds 64 KiB'),
            '415': errorResponseRef('Content-Type must be application/json'),
            '422': errorResponseRef(
              'Calculation or document preparation failed',
            ),
            '429': rateLimitErrorResponseRef(),
          },
        },
      },
      '/api/v1/reports/{id}/runs/resolve': {
        get: {
          operationId: 'resolveReportRun',
          tags: ['Runs & Artifacts'],
          summary:
            'Resolve a CDN-cacheable verified calculation run for canonical query inputs',
          description:
            'Evaluates and independently verifies a calculation for numeric input overrides supplied as query parameters (omitted defaulted inputs use declared defaults, optionally overlaid with Class 1 scalar NDPs for ?basis=cen|uk|de) and returns a deterministic UUIDv5 run ID, outputs, verification checks, and signed artifact links (html, evidence, steps). Identical resolved inputs always map to the same deterministic run ID and signed artifact URLs across GET /runs/resolve, GET /default-run, and POST /runs. Cached at the edge for 24 hours.',
          parameters: [
            { $ref: '#/components/parameters/ReportId' },
            { $ref: '#/components/parameters/DesignBasis' },
          ],
          responses: {
            '200': {
              description:
                'Verified run summary with deterministic run ID and signed artifact links',
              headers: {
                'API-Version': { $ref: '#/components/headers/ApiVersion' },
                'Cache-Status': { $ref: '#/components/headers/CacheStatus' },
                'RateLimit-Policy': {
                  $ref: '#/components/headers/RateLimitPolicy',
                },
              },
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/CreateRunResponse' },
                },
              },
            },
            '400': errorResponseRef(
              'Unknown/duplicate/missing input query parameter, invalid numeric token, or failed precondition',
            ),
            '404': errorResponseRef('Unknown report ID'),
            '405': errorResponseRef('HTTP method not allowed'),
            '409': errorResponseRef('Source hash changed during request'),
            '422': errorResponseRef(
              'Calculation or document preparation failed',
            ),
            '429': rateLimitErrorResponseRef(),
          },
        },
      },
      '/api/v1/reports/{id}/runs/{runId}': {
        get: {
          operationId: 'getReportRun',
          tags: ['Runs & Artifacts'],
          summary: 'Retrieve run summary and artifact links',
          description:
            'Returns outputs, verification checks, and signed artifact URLs for an existing run. Supply the signed "t" query token from createReportRun to survive serverless cold starts.',
          parameters: [
            { $ref: '#/components/parameters/ReportId' },
            { $ref: '#/components/parameters/RunId' },
            { $ref: '#/components/parameters/RunTokenOptional' },
          ],
          responses: {
            '200': {
              description: 'Run summary',
              headers: standardResponseHeaders({
                'Cache-Status': { $ref: '#/components/headers/CacheStatus' },
              }),
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/CreateRunResponse' },
                },
              },
            },
            '404': errorResponseRef('Run expired, unknown, or invalid token'),
            '405': errorResponseRef('HTTP method not allowed'),
            '409': errorResponseRef(
              'Calculation source changed since run token was issued',
            ),
            '429': rateLimitErrorResponseRef(),
          },
        },
      },
      '/api/v1/reports/{id}/runs/{runId}/steps.json': {
        get: {
          operationId: 'getReportRunSteps',
          tags: ['Runs & Artifacts'],
          summary:
            'Get lightweight JSON calculation trace, checks, and applicability',
          description:
            'Returns structured calculation inputs, ordered sections with plaintext symbolic formulas and substituted values, scope text notes, engineering check pass/fail outcomes, applicability qualifications, and annotated outputs with units and isKeyOutput flags.',
          parameters: [
            { $ref: '#/components/parameters/ReportId' },
            { $ref: '#/components/parameters/RunId' },
            { $ref: '#/components/parameters/RunTokenOptional' },
          ],
          responses: {
            '200': {
              description: 'Structured calculation steps JSON',
              headers: standardResponseHeaders({
                'Cache-Status': { $ref: '#/components/headers/CacheStatus' },
              }),
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/RunSteps' },
                },
              },
            },
            '404': errorResponseRef('Run expired, unknown, or invalid token'),
            '405': errorResponseRef('HTTP method not allowed'),
            '429': rateLimitErrorResponseRef(),
          },
        },
      },
      '/api/v1/reports/{id}/runs/{runId}/evidence.json': {
        get: {
          operationId: 'getReportRunEvidence',
          tags: ['Runs & Artifacts'],
          summary: 'Download full verification evidence JSON bundle',
          description:
            'Returns the complete machine-readable evidence bundle binding execution observations, prepared document, verification report, and artifact SHA-256 hashes.',
          parameters: [
            { $ref: '#/components/parameters/ReportId' },
            { $ref: '#/components/parameters/RunId' },
            { $ref: '#/components/parameters/RunTokenOptional' },
          ],
          responses: {
            '200': {
              description: 'Complete calculation evidence JSON',
              headers: standardResponseHeaders({
                'Cache-Status': { $ref: '#/components/headers/CacheStatus' },
              }),
              content: {
                'application/json': {
                  schema: { type: 'object', additionalProperties: true },
                },
              },
            },
            '404': errorResponseRef('Run expired, unknown, or invalid token'),
            '405': errorResponseRef('HTTP method not allowed'),
            '429': rateLimitErrorResponseRef(),
          },
        },
      },
      '/api/v1/reports/{id}/runs/{runId}/report.html': {
        get: {
          operationId: 'getReportRunHtml',
          tags: ['Runs & Artifacts'],
          summary: 'Retrieve standalone verified HTML calculation report',
          description:
            'Returns the self-contained HTML FormulaSheet report with embedded CSS, MathML equations, and passive SVG diagrams.',
          parameters: [
            { $ref: '#/components/parameters/ReportId' },
            { $ref: '#/components/parameters/RunId' },
            { $ref: '#/components/parameters/RunTokenOptional' },
          ],
          responses: {
            '200': {
              description: 'Standalone HTML report',
              headers: standardResponseHeaders({
                'Cache-Status': { $ref: '#/components/headers/CacheStatus' },
              }),
              content: {
                'text/html': {
                  schema: { type: 'string' },
                },
              },
            },
            '404': errorResponseRef('Run expired, unknown, or invalid token'),
            '405': errorResponseRef('HTTP method not allowed'),
            '429': rateLimitErrorResponseRef(),
          },
        },
      },
    },
    components: {
      headers: {
        ApiVersion: {
          description: 'Active major REST API version serving this response.',
          schema: { type: 'string', example: API_VERSION },
        },
        CacheStatus: {
          description:
            'RFC 9211 Cache-Status diagnostic header indicating whether the origin served a warm cache hit (cso; hit), build-time precomputed verified table (cso; hit; detail="precomputed"), partial row-cache reuse (cso; fwd=miss; detail="partial"), or fresh verified execution (cso; fwd=miss).',
          schema: { type: 'string', example: 'cso; hit' },
        },
        RateLimitPolicy: {
          description:
            'IETF draft-ietf-httpapi-ratelimit-headers policy descriptor.',
          schema: {
            type: 'string',
            example: `"${RATE_LIMIT_POLICY_NAME}";q=${DEFAULT_RATE_LIMIT_MAX};w=${DEFAULT_RATE_LIMIT_WINDOW_SECONDS}`,
          },
        },
        RateLimit: {
          description:
            'IETF draft-ietf-httpapi-ratelimit-headers remaining quota and reset delta in seconds.',
          schema: {
            type: 'string',
            example: `"${RATE_LIMIT_POLICY_NAME}";r=${DEFAULT_RATE_LIMIT_MAX - 1};t=${DEFAULT_RATE_LIMIT_WINDOW_SECONDS}`,
          },
        },
        RateLimitLimit: {
          description: 'Maximum requests allowed in the current window.',
          schema: { type: 'integer', example: DEFAULT_RATE_LIMIT_MAX },
        },
        RateLimitRemaining: {
          description: 'Remaining requests in the current fixed window.',
          schema: { type: 'integer', example: DEFAULT_RATE_LIMIT_MAX - 1 },
        },
        RateLimitReset: {
          description: 'Seconds until the current fixed window resets.',
          schema: {
            type: 'integer',
            example: DEFAULT_RATE_LIMIT_WINDOW_SECONDS,
          },
        },
        RetryAfter: {
          description:
            'Seconds to wait before retrying after a 429 Too Many Requests response.',
          schema: {
            type: 'integer',
            example: DEFAULT_RATE_LIMIT_WINDOW_SECONDS,
          },
        },
      },
      parameters: {
        ReportId: {
          name: 'id',
          in: 'path',
          required: true,
          description:
            'Slug identifier of a calculation report from GET /api/v1/reports.',
          schema: {
            type: 'string',
            pattern: '^[a-z][a-z0-9-]*$',
            example: exampleReportId,
          },
        },
        RunId: {
          name: 'runId',
          in: 'path',
          required: true,
          description: 'UUID returned by POST /api/v1/reports/{id}/runs.',
          schema: { type: 'string', format: 'uuid' },
        },
        RunTokenOptional: {
          name: 't',
          in: 'query',
          required: false,
          description:
            'Signed HMAC run token included in URLs returned by POST /api/v1/reports/{id}/runs. Required if the serverless instance has cold-started.',
          schema: { type: 'string' },
        },
        SectionCatalog: {
          name: 'catalog',
          in: 'path',
          required: true,
          description:
            'Standard section product catalog identifier from GET /api/v1/sections (for example "en").',
          schema: {
            type: 'string',
            enum: [...SECTION_CATALOG_IDS],
            example: 'en',
          },
        },
        SectionCatalogFilter: {
          name: 'catalog',
          in: 'query',
          required: false,
          description: 'Optional product catalog filter (for example "en").',
          schema: {
            type: 'string',
            enum: [...SECTION_CATALOG_IDS],
            example: 'en',
          },
        },
        SectionSeries: {
          name: 'series',
          in: 'path',
          required: true,
          description:
            'Standard section series identifier within the catalog (for example "ipe", "hea", "hem", "upe", "ub", or "rhs-hf").',
          schema: {
            type: 'string',
            enum: [...SECTION_SERIES_IDS],
            example: 'ipe',
          },
        },
        TableMode: {
          name: 'mode',
          in: 'path',
          required: true,
          description:
            'Series resistance or property table mode supported for the requested section series shape.',
          schema: {
            type: 'string',
            enum: [...TABLE_MODE_ORDER],
            example: 'properties',
          },
        },
        DesignBasis: {
          name: 'basis',
          in: 'query',
          required: false,
          description:
            'Eurocode 3 National Annex design basis ("cen" default, "uk" UK National Annex with LTB overlays and scalar NDPs, or "de" German DIN NA scalar NDPs).',
          schema: {
            type: 'string',
            enum: [...DESIGN_BASIS_IDS],
            default: 'cen',
            example: 'cen',
          },
        },
        SectionId: {
          name: 'id',
          in: 'path',
          required: true,
          description:
            'Section slug identifier within the series (for example "ipe-300", "hem-200", "457x191x82", or "200x100x10").',
          schema: {
            type: 'string',
            pattern: '^[a-z0-9][a-z0-9._-]*$',
            example: 'ipe-300',
          },
        },
        SectionRegion: {
          name: 'region',
          in: 'query',
          required: false,
          description:
            'Optional regional availability tag filter ("eu" or "uk").',
          schema: {
            type: 'string',
            enum: [...SECTION_REGIONS],
            example: 'eu',
          },
        },
        SectionShape: {
          name: 'shape',
          in: 'query',
          required: false,
          description:
            'Optional assembly shape filter (for example "hot_rolled_i", "pfc", or "chs").',
          schema: {
            type: 'string',
            enum: [...SECTION_SHAPES],
            example: 'hot_rolled_i',
          },
        },
        SectionQuery: {
          name: 'q',
          in: 'query',
          required: false,
          description:
            'Optional case-insensitive substring or space-separated token filter matched against section ID and designation.',
          schema: { type: 'string', example: 'IPE 300' },
        },
        SectionLimit: {
          name: 'limit',
          in: 'query',
          required: false,
          description:
            'Optional maximum number of sections to return (integer between 1 and 500).',
          schema: { type: 'integer', minimum: 1, maximum: 500, example: 25 },
        },
        SectionReportId: {
          name: 'report_id',
          in: 'query',
          required: false,
          description:
            'Optional compatible report ID from GET /api/v1/reports (must belong to the series compatibleReportIds). Dynamically intersects returned section inputs with the parameters declared by that report definition (for example omitting manufacturing_process for en1993-chs or en1993-chs-detailing-fire).',
          schema: {
            type: 'string',
            pattern: '^[a-z][a-z0-9-]*$',
            example: 'en1993-chs',
          },
        },
      },
      schemas: {
        ApiDirectory: {
          type: 'object',
          required: ['mode', 'apiVersion', 'routes'],
          properties: {
            mode: { type: 'string', const: 'manifest' },
            apiVersion: { type: 'integer', const: 1 },
            routes: {
              type: 'object',
              additionalProperties: { type: 'string' },
            },
          },
        },
        CatalogReportSummary: {
          type: 'object',
          required: ['id', 'title'],
          properties: {
            id: { type: 'string', pattern: '^[a-z][a-z0-9-]*$' },
            title: { type: 'string' },
            shortTitle: {
              type: 'string',
              description:
                'Optional concise display label used in navigation trees, search rows, and workspace top bars.',
            },
            source: { type: 'string' },
            group: { type: 'string' },
            description: { type: 'string' },
            standards: { type: 'array', items: { type: 'string' } },
            tags: { type: 'array', items: { type: 'string' } },
            kind: { type: 'string', enum: ['report', 'shared'] },
          },
        },
        CatalogReportDetail: {
          allOf: [
            { $ref: '#/components/schemas/CatalogReportSummary' },
            {
              type: 'object',
              required: ['links'],
              properties: {
                links: {
                  type: 'object',
                  required: [
                    'definition',
                    'calculate',
                    'calculateBatch',
                    'runs',
                  ],
                  properties: {
                    definition: { type: 'string' },
                    calculate: { type: 'string' },
                    calculateBatch: { type: 'string' },
                    runs: { type: 'string' },
                  },
                },
              },
            },
          ],
        },
        SectionCatalogSummary: {
          type: 'object',
          required: [
            'id',
            'name',
            'description',
            'unitSystem',
            'seriesCount',
            'sectionCount',
            'links',
          ],
          properties: {
            id: { type: 'string', enum: [...SECTION_CATALOG_IDS] },
            name: { type: 'string' },
            description: { type: 'string' },
            unitSystem: { type: 'string', enum: [...UNIT_SYSTEMS] },
            seriesCount: { type: 'integer', minimum: 1 },
            sectionCount: { type: 'integer', minimum: 1 },
            links: {
              type: 'object',
              required: ['self'],
              properties: {
                self: { type: 'string' },
                catalogs: { type: 'string' },
              },
            },
          },
        },
        SectionSeriesSummary: {
          type: 'object',
          required: [
            'catalog',
            'id',
            'name',
            'description',
            'shape',
            'standard',
            'regions',
            'unitSystem',
            'count',
            'inputKeys',
            'compatibleReportIds',
            'links',
          ],
          properties: {
            catalog: { type: 'string', enum: [...SECTION_CATALOG_IDS] },
            id: { type: 'string', enum: [...SECTION_SERIES_IDS] },
            name: { type: 'string' },
            description: { type: 'string' },
            shape: { type: 'string', enum: [...SECTION_SHAPES] },
            standard: { type: 'string' },
            regions: {
              type: 'array',
              items: { type: 'string', enum: [...SECTION_REGIONS] },
            },
            unitSystem: { type: 'string', enum: [...UNIT_SYSTEMS] },
            count: { type: 'integer', minimum: 1 },
            inputKeys: { type: 'array', items: { type: 'string' } },
            compatibleReportIds: { type: 'array', items: { type: 'string' } },
            links: {
              type: 'object',
              required: ['self', 'catalog'],
              properties: {
                self: { type: 'string' },
                catalog: { type: 'string' },
              },
            },
          },
        },
        SectionSeriesListResponse: {
          type: 'object',
          required: [
            'totalCatalogs',
            'totalSeries',
            'totalSections',
            'catalogs',
            'series',
          ],
          properties: {
            totalCatalogs: { type: 'integer', minimum: 0 },
            totalSeries: { type: 'integer', minimum: 0 },
            totalSections: { type: 'integer', minimum: 0 },
            catalogs: {
              type: 'array',
              items: { $ref: '#/components/schemas/SectionCatalogSummary' },
            },
            series: {
              type: 'array',
              items: { $ref: '#/components/schemas/SectionSeriesSummary' },
            },
          },
        },
        SectionCatalogDetailResponse: {
          type: 'object',
          required: ['catalog', 'totalSeries', 'totalSections', 'series'],
          properties: {
            catalog: { $ref: '#/components/schemas/SectionCatalogSummary' },
            totalSeries: { type: 'integer', minimum: 0 },
            totalSections: { type: 'integer', minimum: 0 },
            series: {
              type: 'array',
              items: { $ref: '#/components/schemas/SectionSeriesSummary' },
            },
          },
        },
        SectionListEntry: {
          type: 'object',
          required: [
            'catalog',
            'series',
            'id',
            'designation',
            'shape',
            'standard',
            'unitSystem',
            'inputs',
            'links',
          ],
          properties: {
            catalog: { type: 'string', enum: [...SECTION_CATALOG_IDS] },
            series: { type: 'string', enum: [...SECTION_SERIES_IDS] },
            id: { type: 'string', pattern: '^[a-z0-9][a-z0-9._-]*$' },
            designation: { type: 'string' },
            shape: { type: 'string', enum: [...SECTION_SHAPES] },
            standard: { type: 'string' },
            unitSystem: { type: 'string', enum: [...UNIT_SYSTEMS] },
            inputs: {
              type: 'object',
              description:
                'Nominal geometric designation inputs mapped to .cso.py calculation parameter names (projected for ?report_id= when supplied).',
              additionalProperties: { type: 'number' },
            },
            links: {
              type: 'object',
              required: ['self'],
              properties: {
                self: { type: 'string' },
              },
            },
          },
        },
        SectionEntry: {
          type: 'object',
          required: [
            'catalog',
            'series',
            'id',
            'designation',
            'shape',
            'standard',
            'unitSystem',
            'inputs',
            'compatibleReportIds',
          ],
          properties: {
            catalog: { type: 'string', enum: [...SECTION_CATALOG_IDS] },
            series: { type: 'string', enum: [...SECTION_SERIES_IDS] },
            id: { type: 'string', pattern: '^[a-z0-9][a-z0-9._-]*$' },
            designation: { type: 'string' },
            shape: { type: 'string', enum: [...SECTION_SHAPES] },
            standard: { type: 'string' },
            unitSystem: { type: 'string', enum: [...UNIT_SYSTEMS] },
            inputs: {
              type: 'object',
              description:
                'Nominal geometric designation inputs mapped to .cso.py parameter names (projected for ?report_id= when supplied).',
              additionalProperties: { type: 'number' },
            },
            compatibleReportIds: { type: 'array', items: { type: 'string' } },
          },
        },
        SectionSeriesDetailResponse: {
          type: 'object',
          required: ['series', 'total', 'matched', 'returned', 'sections'],
          properties: {
            series: { $ref: '#/components/schemas/SectionSeriesSummary' },
            reportId: {
              type: 'string',
              description:
                'Present when ?report_id= was supplied; indicates the compatible report for which section inputs were projected.',
            },
            total: { type: 'integer', minimum: 0 },
            matched: { type: 'integer', minimum: 0 },
            returned: { type: 'integer', minimum: 0 },
            sections: {
              type: 'array',
              items: { $ref: '#/components/schemas/SectionListEntry' },
            },
          },
        },
        SectionDetailResponse: {
          type: 'object',
          required: ['section', 'links'],
          properties: {
            section: { $ref: '#/components/schemas/SectionEntry' },
            reportId: {
              type: 'string',
              description:
                'Present when ?report_id= was supplied; indicates the compatible report for which section.inputs were projected.',
            },
            links: {
              type: 'object',
              required: ['self', 'series', 'catalog', 'reports'],
              properties: {
                self: { type: 'string' },
                series: { type: 'string' },
                catalog: { type: 'string' },
                reports: {
                  type: 'array',
                  items: {
                    type: 'object',
                    required: [
                      'reportId',
                      'report',
                      'definition',
                      'calculate',
                      'calculateBatch',
                      'runs',
                      'inputs',
                    ],
                    properties: {
                      reportId: { type: 'string' },
                      report: { type: 'string' },
                      definition: { type: 'string' },
                      calculate: { type: 'string' },
                      calculateBatch: { type: 'string' },
                      runs: { type: 'string' },
                      inputs: {
                        type: 'object',
                        description:
                          'Exact .cso.py input object dynamically projected against this report definition, ready to pass in {"inputs": ...} to calculate, calculateBatch, or runs.',
                        additionalProperties: { type: 'number' },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        InputChoice: {
          type: 'object',
          required: ['value'],
          properties: {
            value: { type: 'number' },
            label: { type: 'string' },
          },
        },
        InputBounds: {
          type: 'object',
          properties: {
            gt: { type: 'number' },
            ge: { type: 'number' },
            lt: { type: 'number' },
            le: { type: 'number' },
            reason: { type: 'string' },
          },
        },
        InputParameter: {
          type: 'object',
          required: ['name', 'numericType', 'glyph', 'description', 'unit'],
          properties: {
            name: { type: 'string' },
            numericType: { type: 'string', enum: ['int', 'float'] },
            glyph: { type: 'string' },
            description: { type: 'string' },
            unit: { type: 'string' },
            default: { type: 'number' },
            defaultNumericKind: { type: 'string', enum: ['int', 'float'] },
            choices: {
              type: 'array',
              items: { $ref: '#/components/schemas/InputChoice' },
            },
            bounds: { $ref: '#/components/schemas/InputBounds' },
          },
        },
        OutputParameter: {
          type: 'object',
          required: ['name', 'numericType', 'glyph', 'description', 'unit'],
          properties: {
            name: { type: 'string' },
            numericType: { type: 'string', enum: ['int', 'float'] },
            glyph: { type: 'string' },
            description: { type: 'string' },
            unit: { type: 'string' },
          },
        },
        CalculationDefinition: {
          type: 'object',
          required: [
            'version',
            'function',
            'fingerprint',
            'entryModuleId',
            'entrySourceHash',
            'sourceManifest',
            'sourceClosureHash',
            'inputs',
            'outputs',
          ],
          properties: {
            version: { type: 'string', const: '1' },
            function: { type: 'string' },
            fingerprint: { type: 'string' },
            entryModuleId: { type: 'string' },
            entrySourceHash: { type: 'string' },
            sourceManifest: {
              type: 'array',
              items: {
                type: 'object',
                required: ['moduleId', 'sha256'],
                properties: {
                  moduleId: { type: 'string' },
                  sha256: { type: 'string' },
                },
              },
            },
            sourceClosureHash: { type: 'string' },
            inputs: {
              type: 'array',
              items: { $ref: '#/components/schemas/InputParameter' },
            },
            outputs: {
              type: 'array',
              items: { $ref: '#/components/schemas/OutputParameter' },
            },
          },
        },
        CalculateRequest: {
          type: 'object',
          required: ['inputs'],
          additionalProperties: false,
          properties: {
            inputs: {
              type: 'object',
              description:
                'Map of input parameter names (from /definition) to finite JSON numbers. Omitted inputs with defaults use their default values.',
              additionalProperties: { type: 'number' },
            },
          },
        },
        CalculateResponse: {
          type: 'object',
          description: 'Map of public output names to verified numeric values.',
          additionalProperties: { type: 'number' },
        },
        BatchRequest: {
          type: 'object',
          required: ['rows'],
          additionalProperties: false,
          properties: {
            columns: {
              type: 'array',
              description:
                'Parameter names corresponding to positional elements when rows are arrays. Must be omitted when rows are objects.',
              items: { type: 'string' },
            },
            rows: {
              type: 'array',
              maxItems: HOSTED_BATCH_MAX_ROWS,
              description: `Up to ${HOSTED_BATCH_MAX_ROWS} rows on the hosted API (use @cs-object/cli locally for up to 10,000 rows), either positional number arrays (requiring columns) or input objects (without columns).`,
              items: {
                oneOf: [
                  { type: 'array', items: { type: 'number' } },
                  {
                    type: 'object',
                    additionalProperties: { type: 'number' },
                  },
                ],
              },
            },
            fixed: {
              type: 'object',
              description:
                'Shared input overrides applied to every row (must be disjoint from columns/row keys).',
              additionalProperties: { type: 'number' },
            },
            outputs: {
              type: 'array',
              minItems: 1,
              description:
                'Optional subset of declared output names to return in order.',
              items: { type: 'string' },
            },
            onError: {
              type: 'string',
              enum: ['collect', 'fail-fast'],
              default: 'collect',
            },
          },
        },
        BatchRowError: {
          type: 'object',
          required: ['row', 'stage', 'code', 'message', 'diagnostics'],
          properties: {
            row: { type: 'integer', minimum: 0 },
            stage: { type: 'string' },
            code: { type: 'string' },
            message: { type: 'string' },
            diagnostics: {
              type: 'array',
              items: { $ref: '#/components/schemas/Diagnostic' },
            },
          },
        },
        BatchResponse: {
          type: 'object',
          required: ['columns', 'rows', 'errors', 'summary'],
          properties: {
            columns: { type: 'array', items: { type: 'string' } },
            rows: {
              type: 'array',
              items: {
                oneOf: [
                  { type: 'array', items: { type: 'number' } },
                  { type: 'null' },
                ],
              },
            },
            errors: {
              type: 'array',
              items: { $ref: '#/components/schemas/BatchRowError' },
            },
            summary: {
              type: 'object',
              required: [
                'total',
                'succeeded',
                'failed',
                'sourceClosureHash',
                'verification',
                'independentReferenceAgreement',
              ],
              properties: {
                total: { type: 'integer' },
                succeeded: { type: 'integer' },
                failed: { type: 'integer' },
                sourceClosureHash: { type: 'string' },
                verification: {
                  type: 'object',
                  properties: {
                    status: {
                      type: 'string',
                      enum: ['passed', 'not_applicable'],
                    },
                    numericPolicy: { type: 'string' },
                  },
                },
                independentReferenceAgreement: {
                  type: 'object',
                  properties: {
                    status: {
                      type: 'string',
                      enum: ['passed', 'not_applicable'],
                    },
                    matched: { type: 'integer' },
                  },
                },
              },
            },
          },
        },
        CheckStatus: {
          type: 'object',
          required: ['status'],
          properties: {
            status: {
              type: 'string',
              enum: ['passed', 'failed', 'not_applicable', 'pending'],
            },
          },
        },
        CreateRunResponse: {
          type: 'object',
          required: ['id', 'outputs', 'checks', 'html', 'evidence', 'steps'],
          properties: {
            id: { type: 'string', format: 'uuid' },
            outputs: { $ref: '#/components/schemas/CalculateResponse' },
            checks: {
              type: 'object',
              description:
                'Verification and artifact status checks (distinct from calculation engineering checks in steps.json).',
              additionalProperties: {
                $ref: '#/components/schemas/CheckStatus',
              },
            },
            html: { type: 'string' },
            evidence: { type: 'string' },
            steps: { type: 'string' },
          },
        },
        RunSteps: {
          type: 'object',
          required: [
            'title',
            'sourceClosureHash',
            'inputs',
            'sections',
            'outputs',
          ],
          properties: {
            runId: { type: 'string' },
            title: { type: 'string' },
            sourceClosureHash: { type: 'string' },
            checks: { type: 'object', additionalProperties: true },
            inputs: {
              type: 'array',
              items: { type: 'object', additionalProperties: true },
            },
            sections: {
              type: 'array',
              items: { type: 'object', additionalProperties: true },
            },
            outputs: {
              type: 'array',
              items: { type: 'object', additionalProperties: true },
            },
          },
        },
        SeriesTableResponse: {
          type: 'object',
          required: [
            'catalog',
            'series',
            'mode',
            'basis',
            'reportId',
            'reportTitle',
            'sourceClosureHash',
            'fixedParams',
            'columns',
            'rows',
            'errors',
            'summary',
            'massBySectionId',
          ],
          properties: {
            catalog: { type: 'string', enum: [...SECTION_CATALOG_IDS] },
            series: { $ref: '#/components/schemas/SectionSeriesSummary' },
            mode: { type: 'string', enum: [...TABLE_MODE_ORDER] },
            basis: { type: 'string', enum: [...DESIGN_BASIS_IDS] },
            reportId: { type: 'string' },
            reportTitle: { type: 'string' },
            sourceClosureHash: { type: 'string' },
            fixedParams: {
              type: 'object',
              additionalProperties: { type: 'number' },
            },
            columns: { type: 'array', items: { type: 'string' } },
            rows: {
              type: 'array',
              items: {
                oneOf: [
                  { type: 'array', items: { type: 'number' } },
                  { type: 'null' },
                ],
              },
            },
            errors: {
              type: 'array',
              items: { $ref: '#/components/schemas/BatchRowError' },
            },
            summary: { type: 'object', additionalProperties: true },
            massBySectionId: {
              type: 'object',
              additionalProperties: { type: 'number' },
            },
          },
        },
        Diagnostic: {
          type: 'object',
          required: ['code', 'stage', 'message'],
          properties: {
            code: { type: 'string' },
            stage: { type: 'string' },
            message: { type: 'string' },
          },
        },
        ErrorResponse: {
          type: 'object',
          required: [
            'type',
            'title',
            'status',
            'code',
            'error',
            'detail',
            'resolution',
            'documentation_url',
            'diagnostics',
          ],
          properties: {
            type: { type: 'string', format: 'uri' },
            title: { type: 'string' },
            status: { type: 'integer' },
            code: { type: 'string' },
            error: {
              type: 'string',
              description:
                'Human-readable summary message (compatible with CSO workspace clients).',
            },
            detail: { type: 'string' },
            resolution: {
              type: 'string',
              description:
                'Actionable hint describing how to resolve the error.',
            },
            documentation_url: { type: 'string', format: 'uri' },
            diagnostics: {
              type: 'array',
              items: { $ref: '#/components/schemas/Diagnostic' },
            },
          },
        },
      },
    },
    'x-discovery': {
      apiRoot: base === SITE_ORIGIN ? API_V1_ROOT_URL : `${base}/api/v1`,
      apiCompatRoot: base === SITE_ORIGIN ? API_ROOT_URL : `${base}/api`,
      openapi: base === SITE_ORIGIN ? OPENAPI_URL : `${base}/openapi.json`,
      docsMarkdown: base === SITE_ORIGIN ? DOCS_MD_URL : `${base}/docs.md`,
      versioningPolicy:
        base === SITE_ORIGIN
          ? VERSIONING_DOCS_URL
          : `${base}/docs#versioning-and-deprecation`,
    },
  };
}
