import {
  HttpError,
  parseDevBatchRequest,
  parseDevInputRequest,
} from '@cs-object/cli/server';
import type { CatalogReportSummary } from '@cs-object/core';
import {
  DESIGN_BASIS_IDS,
  type DesignBasisId,
  isDesignBasisId,
} from '../src/tables/table-config.ts';
import {
  buildMcpServerCard,
  renderMcpGuideHtml,
  renderMcpGuideMarkdown,
} from './_lib/agent-discovery.ts';
import {
  buildProblemDetails,
  errorResponse,
  methodNotAllowedResponse,
  readUtf8Body,
  toHeadResponse,
} from './_lib/http.ts';
import {
  getCatalog,
  getCatalogEntry,
  getDefinition,
  getManifestEntry,
} from './_lib/manifest.ts';
import { negotiateContentType, prefersMarkdown } from './_lib/negotiate.ts';
import { consumeRateLimit } from './_lib/rate-limit.ts';
import {
  applyBasisScalarNdpsToBatch,
  applyBasisScalarNdpsToInputs,
  buildStepsPayload,
  executeBatchVerified,
  HOSTED_BATCH_MAX_BODY_BYTES,
  HOSTED_BATCH_MAX_ROWS,
  prepareRunDocument,
} from './_lib/runtime.ts';
import {
  getTotalSectionCount,
  isSectionCatalogId,
  isSectionRegion,
  isSectionSeriesId,
  isSectionShape,
  listHostedSectionCatalogs,
  listHostedSectionSeries,
  SECTION_CATALOG_IDS,
  SECTION_REGIONS,
  SECTION_SERIES_IDS,
  SECTION_SHAPES,
  searchHostedSections,
} from './_lib/sections.ts';
import {
  apiCatalogLinkHeader,
  HTML_CONTENT_TYPE,
  MARKDOWN_CONTENT_TYPE,
  MCP_PROTOCOL_VERSIONS,
  MCP_SERVER_CARD_CONTENT_TYPE,
  MCP_SERVER_NAME,
  MCP_SERVER_VERSION,
  resolveSiteOrigin,
} from './_lib/site-config.ts';
import { renderDocsMarkdown } from './_lib/site-content.ts';

interface JsonRpcRequest {
  readonly jsonrpc?: unknown;
  readonly id?: string | number | null;
  readonly method?: unknown;
  readonly params?: unknown;
}

const MCP_CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, POST, OPTIONS',
  'Access-Control-Allow-Headers':
    'Accept, Content-Type, MCP-Protocol-Version, Mcp-Session-Id',
  'Access-Control-Expose-Headers':
    'Link, RateLimit, RateLimit-Policy, RateLimit-Limit, RateLimit-Remaining, RateLimit-Reset, Retry-After',
};

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

const MCP_TOOLS = [
  {
    name: 'cso_search_calculations',
    title: 'Search CSO library calculations',
    description:
      'Filter the hosted Eurocode 3 (EN 1993) and 2D cross-section calculation catalog by keyword query, category group, governing standard, tag, or kind ("report" or "shared").',
    inputSchema: {
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description:
            'Space-separated search terms matched against ID, title, shortTitle, group, description, standards, and tags.',
        },
        group: {
          type: 'string',
          description:
            'Optional substring filter on category group (for example "Member Design Checks" or "Shared · Geometry").',
        },
        standard: {
          type: 'string',
          description:
            'Optional substring filter on governing standard (for example "EN 1993-1-8" or "EN 10025").',
        },
        tag: {
          type: 'string',
          description:
            'Optional exact tag filter (for example "bolts" or "ltb").',
        },
        kind: {
          type: 'string',
          enum: ['all', 'report', 'shared'],
          default: 'all',
          description: 'Filter by report kind.',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 200,
          default: 25,
          description: 'Maximum number of matching calculations to return.',
        },
      },
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: 'cso_get_definition',
    title: 'Get static calculation definition',
    description:
      'Retrieve the complete static CalculationDefinition for one calculation report ID, including all input parameter names, numericType ("int" or "float"), units, defaults, allowed choices, bounds, declared outputs, and source hashes.',
    inputSchema: {
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      type: 'object',
      required: ['report_id'],
      properties: {
        report_id: {
          type: 'string',
          pattern: '^[a-z][a-z0-9-]*$',
          description:
            'Calculation slug from cso_search_calculations (for example "en1993-hot-formed-i-beam-check").',
        },
      },
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: 'cso_calculate',
    title: 'Run a verified calculation with checks and applicability',
    description:
      'Execute one hosted CalculationSourceObject calculation with independent @cs-object/core verification. Returns outputs with units, engineering pass/fail check outcomes, applicability qualifications (not-applicable warnings), scope notes, and verification status. Omitted inputs use their declared defaults.',
    inputSchema: {
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      type: 'object',
      required: ['report_id'],
      properties: {
        report_id: {
          type: 'string',
          pattern: '^[a-z][a-z0-9-]*$',
          description: 'Calculation slug from cso_search_calculations.',
        },
        inputs: {
          type: 'object',
          default: {},
          description:
            'Map of input parameter names (from cso_get_definition) to finite numbers. Omitted inputs fall back to defaults (or active basis NDPs when basis is supplied).',
          additionalProperties: { type: 'number' },
        },
        basis: {
          type: 'string',
          enum: [...DESIGN_BASIS_IDS],
          default: 'cen',
          description:
            'Optional Eurocode 3 design basis preset ("cen", "uk", or "de") applying Class 1 scalar NDP defaults (e.g. DE γ_M1 = 1.1, UK cross-section γ_M2 = 1.1 and η = 1.0) below explicit inputs.',
        },
      },
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: 'cso_calculate_batch',
    title: 'Run a verified batch calculation',
    description:
      'Evaluate up to 100 verified input rows for one calculation in a single hosted request (install @cs-object/cli locally for batches up to 10,000 rows). Supply either columnar arrays (columns + array rows) or object rows (rows without columns), with optional fixed shared parameters, outputs subset, and on_error mode ("collect" or "fail-fast").',
    inputSchema: {
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      type: 'object',
      required: ['report_id', 'rows'],
      properties: {
        report_id: {
          type: 'string',
          pattern: '^[a-z][a-z0-9-]*$',
          description: 'Calculation slug from cso_search_calculations.',
        },
        columns: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Input parameter names when rows are positional arrays (omit when rows are objects).',
        },
        rows: {
          type: 'array',
          maxItems: HOSTED_BATCH_MAX_ROWS,
          description:
            'Array of positional numeric arrays or input objects (up to 100 rows on the hosted API).',
          items: {
            oneOf: [
              { type: 'array', items: { type: 'number' } },
              { type: 'object', additionalProperties: { type: 'number' } },
            ],
          },
        },
        fixed: {
          type: 'object',
          additionalProperties: { type: 'number' },
          description: 'Shared input values applied to every row.',
        },
        outputs: {
          type: 'array',
          minItems: 1,
          items: { type: 'string' },
          description: 'Optional subset of output names to return.',
        },
        on_error: {
          type: 'string',
          enum: ['collect', 'fail-fast'],
          default: 'collect',
        },
        basis: {
          type: 'string',
          enum: [...DESIGN_BASIS_IDS],
          default: 'cen',
          description:
            'Optional Eurocode 3 design basis preset ("cen", "uk", or "de") applying Class 1 scalar NDP defaults below fixed and row inputs.',
        },
      },
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: 'cso_list_section_series',
    title: 'List standard steel section catalogs and series',
    description:
      'List all clean-room standard European (EN) structural steel section catalogs and series (IPE, HEA, HEB, HEM, UPE, UB, UC, UBP, PFC, split tees, hot-finished and cold-formed CHS/SHS/RHS, hot-finished EHS, equal/unequal angles) with counts, governing EN product standards, regional tags, assembly shape mappings, nominal input keys, and compatible report IDs.',
    inputSchema: {
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      type: 'object',
      properties: {
        catalog: {
          type: 'string',
          enum: [...SECTION_CATALOG_IDS],
          description: 'Optional product catalog filter (for example "en").',
        },
        region: {
          type: 'string',
          enum: [...SECTION_REGIONS],
          description: 'Optional regional availability filter ("eu" or "uk").',
        },
        shape: {
          type: 'string',
          enum: [...SECTION_SHAPES],
          description:
            'Optional assembly shape filter (for example "hot_rolled_i", "pfc", or "chs").',
        },
        standard: {
          type: 'string',
          description:
            'Optional substring filter on governing product standard (for example "EN 10365", "EN 10210", or "EN 10056").',
        },
      },
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: 'cso_search_sections',
    title: 'Search standard steel sections',
    description:
      'Search clean-room nominal European (EN) structural steel section designations by catalog, series, region, assembly shape, keyword query, compatible report_id, or nominal dimension bounds (depth/diameter, width, thickness in mm). Returns exact .cso.py inputs ready to pass into cso_calculate or cso_calculate_batch; supply report_id to project inputs dynamically against that report definition (for example en1993-chs or en1993-chs-detailing-fire).',
    inputSchema: {
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      type: 'object',
      properties: {
        catalog: {
          type: 'string',
          enum: [...SECTION_CATALOG_IDS],
          description: 'Optional product catalog ID (for example "en").',
        },
        series: {
          type: 'string',
          enum: [...SECTION_SERIES_IDS],
          description:
            'Optional section series ID from cso_list_section_series (for example "ipe", "hem", "upe", "ub", or "rhs-hf").',
        },
        region: {
          type: 'string',
          enum: [...SECTION_REGIONS],
          description: 'Optional regional availability filter ("eu" or "uk").',
        },
        shape: {
          type: 'string',
          enum: [...SECTION_SHAPES],
          description: 'Optional assembly shape filter.',
        },
        query: {
          type: 'string',
          description:
            'Space-separated search terms matched against catalog, section ID, designation, series, shape, and standard (for example "IPE 300", "HEM 200", or "457x191").',
        },
        report_id: {
          type: 'string',
          pattern: '^[a-z][a-z0-9-]*$',
          description:
            'Optional compatible report ID filter; also dynamically projects each returned inputs object to match that report definition.',
        },
        min_depth: {
          type: 'number',
          minimum: 0,
          description:
            'Minimum primary outer dimension in mm (section_depth, outside_diameter, major_outer_diameter, side_length, or long_leg).',
        },
        max_depth: {
          type: 'number',
          minimum: 0,
          description: 'Maximum primary outer dimension in mm.',
        },
        min_width: {
          type: 'number',
          minimum: 0,
          description:
            'Minimum secondary outer dimension in mm (section_width, section_breadth, minor_outer_diameter, side_length, short_leg, outside_diameter, or section_depth for SHS).',
        },
        max_width: {
          type: 'number',
          minimum: 0,
          description:
            'Maximum secondary outer dimension in mm (same width mapping as min_width, including section_depth for SHS).',
        },
        min_thickness: {
          type: 'number',
          minimum: 0,
          description:
            'Minimum primary thickness in mm (wall_thickness, thickness, or flange_thickness).',
        },
        max_thickness: {
          type: 'number',
          minimum: 0,
          description: 'Maximum primary thickness in mm.',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 100,
          default: 25,
          description: 'Maximum number of matching sections to return.',
        },
      },
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
] as const;

const MCP_RESOURCES = [
  {
    uri: 'mcp://server-card.json',
    name: 'MCP Server Card',
    description:
      'Canonical MCP server card metadata for CSO Calculation Library.',
    mimeType: MCP_SERVER_CARD_CONTENT_TYPE.split(';')[0],
  },
  {
    uri: 'cso://catalog',
    name: 'Calculation Catalog',
    description: 'Full JSON list of all hosted calculation summaries.',
    mimeType: 'application/json',
  },
  {
    uri: 'cso://sections',
    name: 'Standard Steel Section Series Catalog',
    description:
      'JSON index of all clean-room European (EN) structural steel section catalogs and series (20 series, 975 sections) with compatible report IDs and /api/v1/sections/{catalog}/{series} links.',
    mimeType: 'application/json',
  },
  {
    uri: 'cso://docs',
    name: 'API and Agent Documentation',
    description:
      'Markdown guide covering endpoints, strict JSON rules, batch format, and error codes.',
    mimeType: 'text/markdown',
  },
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function prefersEventStreamOnly(acceptHeader: string | null): boolean {
  if (!acceptHeader?.trim()) return false;
  const chosen = negotiateContentType(acceptHeader, [
    'application/json',
    'text/event-stream',
  ]);
  return chosen === 'text/event-stream';
}

function sendJsonRpc(
  request: Request,
  payload: Record<string, unknown>,
  status = 200,
  extraHeaders: Record<string, string> = {},
): Response {
  const serialized = JSON.stringify(payload);
  if (prefersEventStreamOnly(request.headers.get('accept'))) {
    return new Response(`event: message\ndata: ${serialized}\n\n`, {
      status,
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'X-Content-Type-Options': 'nosniff',
        ...MCP_CORS_HEADERS,
        ...extraHeaders,
      },
    });
  }
  return new Response(serialized, {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...MCP_CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

function jsonRpcResult(
  request: Request,
  id: string | number | null,
  result: unknown,
  extraHeaders: Record<string, string> = {},
): Response {
  return sendJsonRpc(
    request,
    { jsonrpc: '2.0', id, result },
    200,
    extraHeaders,
  );
}

function jsonRpcError(
  request: Request,
  id: string | number | null,
  code: number,
  message: string,
  status = 200,
  data?: unknown,
  extraHeaders: Record<string, string> = {},
): Response {
  return sendJsonRpc(
    request,
    {
      jsonrpc: '2.0',
      id,
      error: {
        code,
        message,
        ...(data !== undefined ? { data } : {}),
      },
    },
    status,
    extraHeaders,
  );
}

function toolSuccess(
  structured: Record<string, unknown>,
  summaryText?: string,
) {
  return {
    content: [
      {
        type: 'text',
        text: summaryText ?? JSON.stringify(structured, null, 2),
      },
    ],
    structuredContent: structured,
    isError: false,
  };
}

function toolFailure(
  error: unknown,
  origin: string,
): {
  readonly content: readonly { readonly type: 'text'; readonly text: string }[];
  readonly structuredContent: Record<string, unknown>;
  readonly isError: true;
} {
  const { body } = buildProblemDetails(error, origin);
  return {
    content: [
      {
        type: 'text',
        text: `${body.error} (${body.code}). ${body.resolution}`,
      },
    ],
    structuredContent: body as unknown as Record<string, unknown>,
    isError: true,
  };
}

function searchCatalog(
  catalog: readonly CatalogReportSummary[],
  args: Record<string, unknown>,
) {
  const query = typeof args.query === 'string' ? args.query.trim() : '';
  const groupFilter =
    typeof args.group === 'string' ? args.group.trim().toLowerCase() : '';
  const standardFilter =
    typeof args.standard === 'string' ? args.standard.trim().toLowerCase() : '';
  const tagFilter =
    typeof args.tag === 'string' ? args.tag.trim().toLowerCase() : '';
  const kind =
    args.kind === 'report' || args.kind === 'shared' ? args.kind : 'all';
  const rawLimit =
    typeof args.limit === 'number' && Number.isInteger(args.limit)
      ? args.limit
      : 25;
  const limit = Math.min(200, Math.max(1, rawLimit));

  const tokens = query
    ? query
        .toLowerCase()
        .split(/\s+/)
        .filter((token) => token.length > 0)
    : [];

  const matched = catalog.filter((item) => {
    const effectiveKind = item.kind === 'shared' ? 'shared' : 'report';
    if (kind !== 'all' && effectiveKind !== kind) return false;
    if (
      groupFilter &&
      !(item.group ?? '').toLowerCase().includes(groupFilter)
    ) {
      return false;
    }
    if (
      standardFilter &&
      !(item.standards ?? []).some((s) =>
        s.toLowerCase().includes(standardFilter),
      )
    ) {
      return false;
    }
    if (
      tagFilter &&
      !(item.tags ?? []).some((t) => t.toLowerCase() === tagFilter)
    ) {
      return false;
    }
    if (tokens.length > 0) {
      const haystack = [
        item.id,
        item.title,
        item.shortTitle ?? '',
        item.group ?? '',
        item.description ?? '',
        ...(item.standards ?? []),
        ...(item.tags ?? []),
      ]
        .join(' ')
        .toLowerCase();
      if (!tokens.every((token) => haystack.includes(token))) return false;
    }
    return true;
  });

  const groups = Array.from(
    new Set(catalog.map((item) => item.group).filter(Boolean)),
  );
  const sliced = matched.slice(0, limit).map((item) => ({
    id: item.id,
    title: item.title,
    ...(item.shortTitle !== undefined ? { shortTitle: item.shortTitle } : {}),
    group: item.group,
    kind: item.kind ?? 'report',
    description: item.description,
    standards: item.standards,
    tags: item.tags,
  }));

  return {
    total_catalog: catalog.length,
    matched: matched.length,
    returned: sliced.length,
    available_groups: groups,
    reports: sliced,
  };
}

async function handleToolCall(
  name: string,
  args: Record<string, unknown>,
  origin: string,
) {
  if (name === 'cso_search_calculations') {
    const result = searchCatalog(getCatalog(), args);
    return toolSuccess(result);
  }

  if (name === 'cso_get_definition') {
    const reportId = args.report_id;
    if (typeof reportId !== 'string' || !reportId.trim()) {
      return toolFailure(
        new HttpError(400, 'report_id must be a non-empty string'),
        origin,
      );
    }
    const summary = getCatalogEntry(reportId);
    const definition = getDefinition(reportId);
    if (!summary || !definition) {
      return toolFailure(
        new HttpError(404, `Unknown report ${reportId}`),
        origin,
      );
    }
    return toolSuccess({
      report: summary,
      definition,
    });
  }

  if (name === 'cso_calculate') {
    const reportId = args.report_id;
    if (typeof reportId !== 'string' || !reportId.trim()) {
      return toolFailure(
        new HttpError(400, 'report_id must be a non-empty string'),
        origin,
      );
    }
    if (!getCatalogEntry(reportId)) {
      return toolFailure(
        new HttpError(404, `Unknown report ${reportId}`),
        origin,
      );
    }
    const entry = getManifestEntry(reportId);
    const definition = getDefinition(reportId);
    if (!entry || !definition) {
      return toolFailure(
        new HttpError(404, `Unknown report ${reportId}`),
        origin,
      );
    }
    const rawInputs = args.inputs === undefined ? {} : args.inputs;
    if (!isRecord(rawInputs)) {
      return toolFailure(
        new HttpError(400, 'inputs must be an object'),
        origin,
      );
    }
    let basis: DesignBasisId = 'cen';
    if (args.basis !== undefined) {
      if (typeof args.basis !== 'string' || !args.basis.trim()) {
        return toolFailure(
          new HttpError(
            400,
            `basis must be one of: ${DESIGN_BASIS_IDS.join(', ')}`,
          ),
          origin,
        );
      }
      const normalizedBasis = args.basis.trim().toLowerCase();
      if (!isDesignBasisId(normalizedBasis)) {
        return toolFailure(
          new HttpError(
            400,
            `basis must be one of: ${DESIGN_BASIS_IDS.join(', ')}`,
          ),
          origin,
        );
      }
      basis = normalizedBasis;
    }
    try {
      const parsed = parseDevInputRequest(
        JSON.stringify({ inputs: rawInputs }),
        definition,
      );
      const resolvedInputs = applyBasisScalarNdpsToInputs(
        entry.id,
        definition,
        basis,
        parsed.inputs,
        parsed.inputTokens,
      );
      const prepared = await prepareRunDocument(
        entry,
        definition,
        resolvedInputs.inputs,
        resolvedInputs.inputTokens,
      );
      const steps = buildStepsPayload('mcp-run', prepared);
      const engineeringChecks = steps.sections.flatMap(
        (section) => section.engineeringChecks ?? [],
      );
      const applicabilityNotes = steps.sections.flatMap(
        (section) => section.applicabilityNotes ?? [],
      );
      const scopeNotes = steps.sections
        .flatMap((section) => section.items)
        .filter((item) => item.kind === 'text')
        .slice(0, 6)
        .map((item) => item.content);

      const outputs = steps.outputs.map((out) => ({
        name: out.name,
        value: out.value,
        unit: out.unit,
        glyph: out.glyph,
        description: out.description,
        ...(out.isKeyOutput ? { isKeyOutput: true } : {}),
        ...(out.applicability ? { applicability: out.applicability } : {}),
      }));

      return toolSuccess({
        report_id: entry.id,
        title: steps.title,
        source_closure_hash: steps.sourceClosureHash,
        any_check_failed: engineeringChecks.some((chk) => !chk.value),
        any_output_not_applicable: outputs.some(
          (out) => out.applicability !== undefined,
        ),
        outputs,
        engineering_checks: engineeringChecks,
        applicability_notes: applicabilityNotes,
        scope_notes: scopeNotes,
        verification_checks: prepared.checks,
      });
    } catch (error) {
      return toolFailure(error, origin);
    }
  }

  if (name === 'cso_calculate_batch') {
    const reportId = args.report_id;
    if (typeof reportId !== 'string' || !reportId.trim()) {
      return toolFailure(
        new HttpError(400, 'report_id must be a non-empty string'),
        origin,
      );
    }
    if (!getCatalogEntry(reportId)) {
      return toolFailure(
        new HttpError(404, `Unknown report ${reportId}`),
        origin,
      );
    }
    const entry = getManifestEntry(reportId);
    const definition = getDefinition(reportId);
    if (!entry || !definition) {
      return toolFailure(
        new HttpError(404, `Unknown report ${reportId}`),
        origin,
      );
    }
    const batchBody: Record<string, unknown> = {
      rows: args.rows,
    };
    if (args.columns !== undefined) batchBody.columns = args.columns;
    if (args.fixed !== undefined) batchBody.fixed = args.fixed;
    if (args.outputs !== undefined) batchBody.outputs = args.outputs;
    const onError = args.on_error ?? args.onError;
    if (onError !== undefined) batchBody.onError = onError;

    let batchBasis: DesignBasisId = 'cen';
    if (args.basis !== undefined) {
      if (typeof args.basis !== 'string' || !args.basis.trim()) {
        return toolFailure(
          new HttpError(
            400,
            `basis must be one of: ${DESIGN_BASIS_IDS.join(', ')}`,
          ),
          origin,
        );
      }
      const normalizedBasis = args.basis.trim().toLowerCase();
      if (!isDesignBasisId(normalizedBasis)) {
        return toolFailure(
          new HttpError(
            400,
            `basis must be one of: ${DESIGN_BASIS_IDS.join(', ')}`,
          ),
          origin,
        );
      }
      batchBasis = normalizedBasis;
    }
    try {
      const parsedBatch = applyBasisScalarNdpsToBatch(
        entry.id,
        definition,
        batchBasis,
        parseDevBatchRequest(JSON.stringify(batchBody), definition, {
          maxRows: HOSTED_BATCH_MAX_ROWS,
        }),
      );
      const batchResult = await executeBatchVerified(
        entry,
        definition,
        parsedBatch,
      );
      return toolSuccess({
        report_id: entry.id,
        ...batchResult,
      });
    } catch (error) {
      return toolFailure(error, origin);
    }
  }

  if (name === 'cso_list_section_series') {
    let catalogFilter: (typeof SECTION_CATALOG_IDS)[number] | undefined;
    if (args.catalog !== undefined) {
      if (typeof args.catalog !== 'string' || !args.catalog.trim()) {
        return toolFailure(
          new HttpError(400, 'catalog must be a non-empty string'),
          origin,
        );
      }
      const normalized = args.catalog.trim().toLowerCase();
      if (!isSectionCatalogId(normalized)) {
        return toolFailure(
          new HttpError(404, `Unknown section catalog ${args.catalog}`),
          origin,
        );
      }
      catalogFilter = normalized;
    }

    let regionFilter: (typeof SECTION_REGIONS)[number] | undefined;
    if (args.region !== undefined) {
      if (typeof args.region !== 'string' || !args.region.trim()) {
        return toolFailure(
          new HttpError(400, 'region must be a non-empty string'),
          origin,
        );
      }
      const normalized = args.region.trim().toLowerCase();
      if (!isSectionRegion(normalized)) {
        return toolFailure(
          new HttpError(
            400,
            `Unknown region ${args.region}; valid regions: ${SECTION_REGIONS.join(', ')}`,
          ),
          origin,
        );
      }
      regionFilter = normalized;
    }

    let shapeFilter: (typeof SECTION_SHAPES)[number] | undefined;
    if (args.shape !== undefined) {
      if (typeof args.shape !== 'string' || !args.shape.trim()) {
        return toolFailure(
          new HttpError(400, 'shape must be a non-empty string'),
          origin,
        );
      }
      const normalized = args.shape.trim().toLowerCase();
      if (!isSectionShape(normalized)) {
        return toolFailure(
          new HttpError(
            400,
            `Unknown shape ${args.shape}; valid shapes: ${SECTION_SHAPES.join(', ')}`,
          ),
          origin,
        );
      }
      shapeFilter = normalized;
    }

    const standardFilter =
      typeof args.standard === 'string'
        ? args.standard.trim().toLowerCase()
        : '';
    const allCatalogs = listHostedSectionCatalogs();
    const allSeries = listHostedSectionSeries();
    const matched = listHostedSectionSeries({
      catalog: catalogFilter,
      region: regionFilter,
      shape: shapeFilter,
    }).filter((item) => {
      if (
        standardFilter &&
        !item.standard.toLowerCase().includes(standardFilter)
      ) {
        return false;
      }
      return true;
    });
    const matchedCatalogIds =
      regionFilter || shapeFilter || standardFilter
        ? new Set(matched.map((item) => item.catalog))
        : undefined;
    const catalogs = allCatalogs.filter(
      (item) =>
        (!catalogFilter || item.id === catalogFilter) &&
        (!matchedCatalogIds || matchedCatalogIds.has(item.id)),
    );
    return toolSuccess({
      total_catalogs: allCatalogs.length,
      total_series: allSeries.length,
      total_sections: getTotalSectionCount(),
      matched: matched.length,
      catalogs,
      series: matched,
    });
  }

  if (name === 'cso_search_sections') {
    let catalog: (typeof SECTION_CATALOG_IDS)[number] | undefined;
    if (args.catalog !== undefined) {
      if (typeof args.catalog !== 'string' || !args.catalog.trim()) {
        return toolFailure(
          new HttpError(400, 'catalog must be a non-empty string'),
          origin,
        );
      }
      const normalized = args.catalog.trim().toLowerCase();
      if (!isSectionCatalogId(normalized)) {
        return toolFailure(
          new HttpError(404, `Unknown section catalog ${args.catalog}`),
          origin,
        );
      }
      catalog = normalized;
    }

    let series: (typeof SECTION_SERIES_IDS)[number] | undefined;
    if (args.series !== undefined) {
      if (typeof args.series !== 'string' || !args.series.trim()) {
        return toolFailure(
          new HttpError(400, 'series must be a non-empty string'),
          origin,
        );
      }
      const normalized = args.series.trim().toLowerCase();
      if (!isSectionSeriesId(normalized)) {
        return toolFailure(
          new HttpError(404, `Unknown section series ${args.series}`),
          origin,
        );
      }
      series = normalized;
    }

    let region: (typeof SECTION_REGIONS)[number] | undefined;
    if (args.region !== undefined) {
      if (typeof args.region !== 'string' || !args.region.trim()) {
        return toolFailure(
          new HttpError(400, 'region must be a non-empty string'),
          origin,
        );
      }
      const normalized = args.region.trim().toLowerCase();
      if (!isSectionRegion(normalized)) {
        return toolFailure(
          new HttpError(
            400,
            `Unknown region ${args.region}; valid regions: ${SECTION_REGIONS.join(', ')}`,
          ),
          origin,
        );
      }
      region = normalized;
    }

    let shape: (typeof SECTION_SHAPES)[number] | undefined;
    if (args.shape !== undefined) {
      if (typeof args.shape !== 'string' || !args.shape.trim()) {
        return toolFailure(
          new HttpError(400, 'shape must be a non-empty string'),
          origin,
        );
      }
      const normalized = args.shape.trim().toLowerCase();
      if (!isSectionShape(normalized)) {
        return toolFailure(
          new HttpError(
            400,
            `Unknown shape ${args.shape}; valid shapes: ${SECTION_SHAPES.join(', ')}`,
          ),
          origin,
        );
      }
      shape = normalized;
    }

    const parseOptionalBound = (field: string): number | undefined => {
      const raw = args[field];
      if (raw === undefined) return undefined;
      if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) {
        throw new HttpError(400, `${field} must be a finite number >= 0`);
      }
      return raw;
    };

    let minDepth: number | undefined;
    let maxDepth: number | undefined;
    let minWidth: number | undefined;
    let maxWidth: number | undefined;
    let minThickness: number | undefined;
    let maxThickness: number | undefined;
    try {
      minDepth = parseOptionalBound('min_depth');
      maxDepth = parseOptionalBound('max_depth');
      minWidth = parseOptionalBound('min_width');
      maxWidth = parseOptionalBound('max_width');
      minThickness = parseOptionalBound('min_thickness');
      maxThickness = parseOptionalBound('max_thickness');
    } catch (error) {
      return toolFailure(error, origin);
    }

    const query =
      typeof args.query === 'string' && args.query.trim()
        ? args.query.trim()
        : undefined;
    let reportId: string | undefined;
    if (args.report_id !== undefined) {
      if (typeof args.report_id !== 'string' || !args.report_id.trim()) {
        return toolFailure(
          new HttpError(400, 'report_id must be a non-empty string'),
          origin,
        );
      }
      reportId = args.report_id.trim();
      if (!getCatalogEntry(reportId)) {
        return toolFailure(
          new HttpError(404, `Unknown report ${reportId}`),
          origin,
        );
      }
    }

    const rawLimit =
      typeof args.limit === 'number' && Number.isInteger(args.limit)
        ? args.limit
        : 25;
    const limit = Math.min(100, Math.max(1, rawLimit));

    const result = searchHostedSections({
      catalog,
      series,
      region,
      shape,
      query,
      reportId,
      minDepth,
      maxDepth,
      minWidth,
      maxWidth,
      minThickness,
      maxThickness,
      limit,
    });

    return toolSuccess({
      total_catalog_sections: getTotalSectionCount(),
      searched_pool: result.total,
      matched: result.matched,
      returned: result.sections.length,
      sections: result.sections,
    });
  }

  return null;
}

function handleResourceRead(uri: string, origin: string) {
  if (uri === 'mcp://server-card.json') {
    return {
      contents: [
        {
          uri,
          mimeType: MCP_SERVER_CARD_CONTENT_TYPE.split(';')[0],
          text: `${JSON.stringify(buildMcpServerCard(origin), null, 2)}\n`,
        },
      ],
    };
  }
  if (uri === 'cso://catalog') {
    return {
      contents: [
        {
          uri,
          mimeType: 'application/json',
          text: JSON.stringify(getCatalog()),
        },
      ],
    };
  }
  if (uri === 'cso://sections') {
    const catalogs = listHostedSectionCatalogs().map((item) => ({
      ...item,
      links: {
        self: `/api/v1/sections/${item.id}`,
      },
    }));
    const series = listHostedSectionSeries().map((item) => ({
      ...item,
      links: {
        self: `/api/v1/sections/${item.catalog}/${item.id}`,
        catalog: `/api/v1/sections/${item.catalog}`,
      },
    }));
    return {
      contents: [
        {
          uri,
          mimeType: 'application/json',
          text: JSON.stringify({
            totalCatalogs: catalogs.length,
            totalSeries: series.length,
            totalSections: getTotalSectionCount(),
            catalogs,
            series,
          }),
        },
      ],
    };
  }
  if (uri === 'cso://docs') {
    return {
      contents: [
        {
          uri,
          mimeType: 'text/markdown',
          text: renderDocsMarkdown(getCatalog(), origin),
        },
      ],
    };
  }
  return null;
}

export function GET(request: Request): Response {
  const origin = resolveSiteOrigin(request);
  const accept = request.headers.get('accept');
  // Stateless MCP server does not hold long-lived GET SSE streams.
  if (
    accept &&
    negotiateContentType(accept, [
      'text/html',
      'text/markdown',
      'text/event-stream',
    ]) === 'text/event-stream'
  ) {
    return errorResponse(
      new HttpError(
        405,
        'Server-sent event streams on GET /mcp are not supported by this stateless server; send JSON-RPC 2.0 requests via POST /mcp.',
      ),
      {
        Allow: 'POST, OPTIONS',
        Vary: 'Accept',
        ...MCP_CORS_HEADERS,
      },
      origin,
    );
  }
  const catalog = getCatalog();
  const link = apiCatalogLinkHeader(origin);
  if (prefersMarkdown(accept)) {
    return new Response(renderMcpGuideMarkdown(catalog, origin), {
      status: 200,
      headers: {
        'Content-Type': MARKDOWN_CONTENT_TYPE,
        'Cache-Control': 'public, max-age=300, s-maxage=3600',
        Vary: 'Accept',
        Link: link,
        'X-Content-Type-Options': 'nosniff',
        ...MCP_CORS_HEADERS,
      },
    });
  }
  return new Response(renderMcpGuideHtml(catalog, origin), {
    status: 200,
    headers: {
      'Content-Type': HTML_CONTENT_TYPE,
      'Cache-Control': 'public, max-age=300, s-maxage=3600',
      Vary: 'Accept',
      Link: link,
      'X-Content-Type-Options': 'nosniff',
      ...MCP_CORS_HEADERS,
    },
  });
}

export function HEAD(request: Request): Response {
  return toHeadResponse(GET(request));
}

export function OPTIONS(): Response {
  return new Response(null, {
    status: 204,
    headers: {
      Allow: 'GET, HEAD, POST, OPTIONS',
      ...MCP_CORS_HEADERS,
      'Cache-Control': 'public, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export async function POST(request: Request): Promise<Response> {
  const origin = resolveSiteOrigin(request);
  const rateLimit = consumeRateLimit(request);
  const rpcHeaders: Record<string, string> = {
    Link: apiCatalogLinkHeader(origin),
    ...rateLimit.headers,
  };

  if (!rateLimit.allowed) {
    return jsonRpcError(
      request,
      null,
      -32029,
      `Rate limit exceeded (${rateLimit.limit} requests per window). Retry after ${rateLimit.resetSeconds}s.`,
      429,
      {
        code: 'rate_limit_exceeded',
        retry_after: rateLimit.resetSeconds,
        documentation_url: `${origin.replace(/\/+$/, '')}/docs#rate-limits`,
      },
      rpcHeaders,
    );
  }

  const contentType = request.headers.get('content-type') ?? '';
  if (!/^application\/json(?:\s*;.*)?$/i.test(contentType)) {
    return jsonRpcError(
      request,
      null,
      -32600,
      'Content-Type must be application/json',
      415,
      undefined,
      rpcHeaders,
    );
  }

  let rawBody: string;
  try {
    rawBody = await readUtf8Body(request, HOSTED_BATCH_MAX_BODY_BYTES);
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 400;
    const message = error instanceof Error ? error.message : 'Invalid request';
    return jsonRpcError(
      request,
      null,
      -32700,
      message,
      status,
      undefined,
      rpcHeaders,
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return jsonRpcError(
      request,
      null,
      -32700,
      'Parse error: invalid JSON',
      400,
      undefined,
      rpcHeaders,
    );
  }

  if (!isRecord(parsed)) {
    return jsonRpcError(
      request,
      null,
      -32600,
      'Invalid Request: body must be a JSON-RPC 2.0 object',
      400,
      undefined,
      rpcHeaders,
    );
  }

  const rpc = parsed as JsonRpcRequest;
  const hasId = Object.hasOwn(parsed, 'id') && rpc.id !== undefined;
  const id =
    typeof rpc.id === 'string' || typeof rpc.id === 'number' || rpc.id === null
      ? rpc.id
      : null;

  if (rpc.jsonrpc !== '2.0' || typeof rpc.method !== 'string') {
    return jsonRpcError(
      request,
      id,
      -32600,
      'Invalid Request: jsonrpc "2.0" and method string are required',
      400,
      undefined,
      rpcHeaders,
    );
  }

  // Notifications receive 202 Accepted with no body per MCP Streamable HTTP spec.
  if (!hasId) {
    return new Response(null, {
      status: 202,
      headers: {
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        ...MCP_CORS_HEADERS,
        ...rpcHeaders,
      },
    });
  }

  const params = isRecord(rpc.params) ? rpc.params : {};

  if (rpc.method === 'initialize') {
    const requestedVersion =
      typeof params.protocolVersion === 'string'
        ? params.protocolVersion
        : undefined;
    const protocolVersion =
      requestedVersion &&
      (MCP_PROTOCOL_VERSIONS as readonly string[]).includes(requestedVersion)
        ? requestedVersion
        : '2025-06-18';
    return jsonRpcResult(
      request,
      id,
      {
        protocolVersion,
        capabilities: {
          tools: { listChanged: false },
          resources: { listChanged: false },
        },
        serverInfo: {
          name: MCP_SERVER_NAME,
          version: MCP_SERVER_VERSION,
        },
        instructions:
          'Use cso_search_calculations to find a Eurocode 3 or section-property report ID, cso_list_section_series and cso_search_sections to look up clean-room European (EN) standard structural steel section geometric inputs ready to plug into calculations, cso_get_definition to inspect exact input types, units, choices, and bounds, cso_calculate to execute one verified calculation (with engineering checks and applicability notes included), and cso_calculate_batch for up to 100 rows per hosted request. For local PDF generation or larger batches, install @cs-object/react or @cs-object/cli (see /docs#local-pdf). All tools are public and stateless; human structural engineer sign-off remains required before design use.',
      },
      rpcHeaders,
    );
  }

  if (rpc.method === 'ping') {
    return jsonRpcResult(request, id, {}, rpcHeaders);
  }

  if (rpc.method === 'tools/list') {
    return jsonRpcResult(request, id, { tools: MCP_TOOLS }, rpcHeaders);
  }

  if (rpc.method === 'tools/call') {
    const toolName = typeof params.name === 'string' ? params.name : '';
    const toolArgs = isRecord(params.arguments) ? params.arguments : {};
    if (!toolName) {
      return jsonRpcError(
        request,
        id,
        -32602,
        'Invalid params: tool name is required',
        200,
        undefined,
        rpcHeaders,
      );
    }
    const result = await handleToolCall(toolName, toolArgs, origin);
    if (!result) {
      return jsonRpcError(
        request,
        id,
        -32602,
        `Unknown tool: ${toolName}`,
        200,
        undefined,
        rpcHeaders,
      );
    }
    return jsonRpcResult(request, id, result, rpcHeaders);
  }

  if (rpc.method === 'resources/list') {
    return jsonRpcResult(request, id, { resources: MCP_RESOURCES }, rpcHeaders);
  }

  if (rpc.method === 'resources/read') {
    const uri = typeof params.uri === 'string' ? params.uri : '';
    if (!uri) {
      return jsonRpcError(
        request,
        id,
        -32602,
        'Invalid params: resource uri is required',
        200,
        undefined,
        rpcHeaders,
      );
    }
    const resource = handleResourceRead(uri, origin);
    if (!resource) {
      return jsonRpcError(
        request,
        id,
        -32002,
        `Resource not found: ${uri}`,
        200,
        undefined,
        rpcHeaders,
      );
    }
    return jsonRpcResult(request, id, resource, rpcHeaders);
  }

  return jsonRpcError(
    request,
    id,
    -32601,
    `Method not found: ${rpc.method}`,
    200,
    undefined,
    rpcHeaders,
  );
}

function rejectMethod(request: Request): Response {
  return methodNotAllowedResponse(
    ['GET', 'HEAD', 'POST', 'OPTIONS'],
    resolveSiteOrigin(request),
  );
}

export const PUT = rejectMethod;
export const PATCH = rejectMethod;
export const DELETE = rejectMethod;
