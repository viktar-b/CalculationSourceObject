import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  applyQueryInputOverrides,
  buildWorkspaceResolveRunUrl,
  diffInputValuesFromDefaults,
} from '@cs-object/react/workspace';
import { chromium } from 'playwright';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { stripVercelRewriteParams } from '../../library/api/_lib/http.ts';
import {
  getCatalog,
  getDefinition,
  type PrecomputedSeriesPropertiesCatalog,
} from '../../library/api/_lib/manifest.ts';
import { buildOpenApiSpec } from '../../library/api/_lib/openapi.ts';
import { resetRateLimiter } from '../../library/api/_lib/rate-limit.ts';
import {
  applyBasisScalarNdpsToBatch,
  applyBasisScalarNdpsToInputs,
  buildDefaultInputs,
  resetRuntimeCaches,
} from '../../library/api/_lib/runtime.ts';
import { resetSeriesTableCache } from '../../library/api/_lib/series-tables.ts';
import * as gateway from '../../library/api/gateway.ts';
import {
  getSectionEntry,
  getTotalSectionCount,
  SECTION_SERIES_IDS,
} from '../../library/catalog/index.ts';
import { resolvePython } from '../../library/scripts/lib-runner-utils.mjs';
import {
  buildBatchCacheKey,
  buildSeriesTableGetUrl,
  fetchSeriesTable,
} from '../../library/src/tables/batch-engine.ts';
import {
  deriveUkMomentModificationKc,
  resolveEffectiveFixedInputs,
  resolveParameterControls,
} from '../../library/src/tables/table-config.ts';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const libraryDir = join(repoRoot, 'library');
const hasGeneratedArtifacts = existsSync(
  join(libraryDir, 'api', '_generated', 'definitions.json'),
);
const precomputedPropertiesPath = join(
  libraryDir,
  'api',
  '_generated',
  'series-properties.json',
);
const hasPrecomputedProperties = existsSync(precomputedPropertiesPath);

interface RecordedPythonCall {
  readonly mode: string;
  readonly reportId: string;
  readonly rowCount?: number;
}

async function startSpyPythonServer(): Promise<{
  readonly url: string;
  readonly secret: string;
  readonly calls: RecordedPythonCall[];
  close(): Promise<void>;
}> {
  const python = resolvePython(repoRoot);
  const vendorDir = join(libraryDir, 'api', '_py_vendor');
  const pythonEnv = {
    ...process.env,
    PYTHONPATH: existsSync(vendorDir)
      ? vendorDir
      : join(repoRoot, 'packages', 'cso-python', 'src'),
    PYTHONDONTWRITEBYTECODE: '1',
  };
  const secret = 'test-cso-internal-secret-caching';
  const calls: RecordedPythonCall[] = [];

  const pyBridgeScript = `
import json, sys
from pathlib import Path
sys.path.insert(0, sys.argv[1])
from cso_python.execution import execute, iter_batch_frames, _parse_raw_numeric_token
from cso_python.source import number

payload = json.loads(sys.stdin.read())
library_root = Path(sys.argv[2])
reports = {e["id"]: e for e in json.loads((library_root / "reports.json").read_text("utf-8"))}
entry = reports[payload["reportId"]]
source = (library_root / entry["source"]).resolve()
root = (library_root / entry["projectRoot"]).resolve() if entry.get("projectRoot") else None

if payload["mode"] == "execute":
    raw_inputs = payload.get("inputs", {})
    raw_tokens = payload.get("inputTokens") or {}
    parsed = {
        k: (_parse_raw_numeric_token(raw_tokens[k], k) if k in raw_tokens else number(v, stage="usage"))
        for k, v in raw_inputs.items()
    }
    res = execute(source, entry["function"], parsed, supports_external=True, supports_booleans=True, root=root)
    sys.stdout.write(json.dumps(res, ensure_ascii=False, separators=(",", ":"), allow_nan=False))
else:
    lines = [
        json.dumps(frame, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
        for frame in iter_batch_frames(
            source,
            entry["function"],
            payload["batchJson"],
            supports_external=True,
            supports_booleans=True,
            root=root,
            delta_format="packed",
        )
    ]
    sys.stdout.write("\\n".join(lines) + "\\n")
`;

  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      if (req.headers['x-cso-internal-secret'] !== secret) {
        res.writeHead(404);
        res.end();
        return;
      }
      const raw = Buffer.concat(chunks).toString('utf8');
      const parsed = JSON.parse(raw) as {
        mode: string;
        reportId: string;
        batchJson?: string;
      };
      let rowCount: number | undefined;
      if (parsed.mode === 'batch' && typeof parsed.batchJson === 'string') {
        const batchParsed = JSON.parse(parsed.batchJson) as {
          rows?: unknown[];
        };
        rowCount = Array.isArray(batchParsed.rows)
          ? batchParsed.rows.length
          : undefined;
      }
      calls.push({
        mode: parsed.mode,
        reportId: parsed.reportId,
        ...(rowCount === undefined ? {} : { rowCount }),
      });

      const run = spawnSync(
        python,
        ['-s', '-c', pyBridgeScript, pythonEnv.PYTHONPATH, libraryDir],
        {
          input: raw,
          env: pythonEnv,
          encoding: 'utf8',
          maxBuffer: 64 * 1024 * 1024,
        },
      );
      if (run.status !== 0) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: run.stderr || 'python error' }));
        return;
      }
      res.writeHead(200, {
        'Content-Type':
          parsed.mode === 'batch'
            ? 'application/x-ndjson; charset=utf-8'
            : 'application/json; charset=utf-8',
      });
      res.end(run.stdout);
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Failed to bind spy Python server');
  }
  return {
    url: `http://127.0.0.1:${address.port}/api/py/execute`,
    secret,
    calls,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
      }),
  };
}

describe('input-addressed execution caching contracts (discovery, OpenAPI, client helpers)', () => {
  beforeEach(() => {
    resetRateLimiter();
    resetRuntimeCaches();
    resetSeriesTableCache();
  });

  test('OpenAPI 3.1 and API directory advertise runs/resolve, Option A sections/{catalog}/{series}/tables/{mode}, basis parameter, and Cache-Status', async () => {
    const dirRes = await gateway.GET(
      new Request('https://library.cs-object.com/api/v1'),
    );
    expect(dirRes.status).toBe(200);
    const dir = (await dirRes.json()) as { routes: Record<string, string> };
    expect(dir.routes.runsResolve).toBe('/api/v1/reports/:id/runs/resolve');
    expect(dir.routes.sectionTable).toBe(
      '/api/v1/sections/:catalog/:series/tables/:mode',
    );
    expect(dirRes.headers.get('access-control-expose-headers')).toContain(
      'Cache-Status',
    );

    const compatTableRes = await gateway.OPTIONS(
      new Request(
        'https://library.cs-object.com/api/sections/en/ipe/tables/properties',
        { method: 'OPTIONS' },
      ),
    );
    expect(compatTableRes.status).toBe(204);
    expect(compatTableRes.headers.get('link')).toContain(
      '/api/v1/sections/en/ipe/tables/properties',
    );

    const spec = buildOpenApiSpec(getCatalog());
    expect(spec.paths['/api/v1/reports/{id}/runs/resolve']).toBeDefined();
    expect(
      spec.paths['/api/v1/sections/{catalog}/{series}/tables/{mode}'],
    ).toBeDefined();
    expect(spec.components.headers.CacheStatus).toBeDefined();
    expect(spec.components.parameters.TableMode).toBeDefined();
    expect(spec.components.parameters.DesignBasis).toBeDefined();
    expect(spec.components.schemas.SeriesTableResponse).toBeDefined();

    // Every route emitting Cache-Status in gateway.ts must advertise it in OpenAPI 3.1
    const expectedCacheStatusHeader = {
      $ref: '#/components/headers/CacheStatus',
    };
    expect(
      spec.paths['/api/v1/sections/{catalog}/{series}/tables/{mode}'].get
        .responses['200'].headers['Cache-Status'],
    ).toEqual(expectedCacheStatusHeader);
    expect(
      spec.paths['/api/v1/reports/{id}/default-run'].get.responses['200']
        .headers['Cache-Status'],
    ).toEqual(expectedCacheStatusHeader);
    expect(
      spec.paths['/api/v1/reports/{id}/runs/resolve'].get.responses['200']
        .headers['Cache-Status'],
    ).toEqual(expectedCacheStatusHeader);
    expect(
      spec.paths['/api/v1/reports/{id}/calculate'].post.responses['200']
        .headers['Cache-Status'],
    ).toEqual(expectedCacheStatusHeader);
    expect(
      spec.paths['/api/v1/reports/{id}/calculate/batch'].post.responses['200']
        .headers['Cache-Status'],
    ).toEqual(expectedCacheStatusHeader);
    expect(
      spec.paths['/api/v1/reports/{id}/runs'].post.responses['201'].headers[
        'Cache-Status'
      ],
    ).toEqual(expectedCacheStatusHeader);
    expect(
      spec.paths['/api/v1/reports/{id}/runs/{runId}'].get.responses['200']
        .headers['Cache-Status'],
    ).toEqual(expectedCacheStatusHeader);
    expect(
      spec.paths['/api/v1/reports/{id}/runs/{runId}/report.html'].get.responses[
        '200'
      ].headers['Cache-Status'],
    ).toEqual(expectedCacheStatusHeader);
    expect(
      spec.paths['/api/v1/reports/{id}/runs/{runId}/evidence.json'].get
        .responses['200'].headers['Cache-Status'],
    ).toEqual(expectedCacheStatusHeader);
    expect(
      spec.paths['/api/v1/reports/{id}/runs/{runId}/steps.json'].get.responses[
        '200'
      ].headers['Cache-Status'],
    ).toEqual(expectedCacheStatusHeader);

    // Single-report execution endpoints advertise the DesignBasis query parameter
    const expectedBasisParam = { $ref: '#/components/parameters/DesignBasis' };
    expect(
      spec.paths['/api/v1/reports/{id}/default-run'].get.parameters,
    ).toContainEqual(expectedBasisParam);
    expect(
      spec.paths['/api/v1/reports/{id}/runs/resolve'].get.parameters,
    ).toContainEqual(expectedBasisParam);
    expect(
      spec.paths['/api/v1/reports/{id}/calculate'].post.parameters,
    ).toContainEqual(expectedBasisParam);
    expect(
      spec.paths['/api/v1/reports/{id}/calculate/batch'].post.parameters,
    ).toContainEqual(expectedBasisParam);
    expect(
      spec.paths['/api/v1/reports/{id}/runs'].post.parameters,
    ).toContainEqual(expectedBasisParam);
  });

  test('applyBasisScalarNdpsToInputs, applyBasisScalarNdpsToBatch, and buildDefaultInputs apply DE/UK NDPs below explicit inputs', () => {
    const sampleDef = {
      inputs: [
        { name: 'section_depth', numericType: 'float' as const, default: 300 },
        { name: 'gamma_m0', numericType: 'float' as const, default: 1.0 },
        { name: 'gamma_m1', numericType: 'float' as const, default: 1.0 },
        { name: 'eta', numericType: 'float' as const, default: 1.2 },
      ],
    } as unknown as NonNullable<ReturnType<typeof getDefinition>>;

    // DE fills gamma_m1 = 1.1 on shear-web while leaving explicit gamma_m1 untouched
    expect(
      applyBasisScalarNdpsToInputs(
        'en1993-hot-formed-i-shear-web',
        sampleDef,
        'de',
        { section_depth: 450 },
        { section_depth: '450.0' },
      ),
    ).toEqual({
      inputs: { section_depth: 450, gamma_m1: 1.1 },
      inputTokens: { section_depth: '450.0', gamma_m1: '1.1' },
    });
    expect(
      applyBasisScalarNdpsToInputs(
        'en1993-hot-formed-i-shear-web',
        sampleDef,
        'de',
        { gamma_m1: 1.05 },
        { gamma_m1: '1.05' },
      ),
    ).toEqual({
      inputs: { gamma_m1: 1.05 },
      inputTokens: { gamma_m1: '1.05' },
    });

    // UK fills eta = 1.0 on shear-web and leaves unaffected properties untouched
    expect(
      applyBasisScalarNdpsToInputs(
        'en1993-hot-formed-i-shear-web',
        sampleDef,
        'uk',
        {},
        {},
      ),
    ).toEqual({
      inputs: { eta: 1.0 },
      inputTokens: { eta: '1.0' },
    });
    expect(
      applyBasisScalarNdpsToInputs(
        'en1993-hot-formed-i-section',
        sampleDef,
        'de',
        {},
        {},
      ),
    ).toEqual({ inputs: {}, inputTokens: {} });

    // buildDefaultInputs overlays DE gamma_m1 = 1.1 over CEN schema default 1.0
    const deDefaults = buildDefaultInputs(sampleDef, {
      reportId: 'en1993-hot-formed-i-shear-web',
      basis: 'de',
    });
    expect(deDefaults?.inputs.gamma_m1).toBe(1.1);
    expect(deDefaults?.inputTokens.gamma_m1).toBe('1.1');
    expect(deDefaults?.inputs.eta).toBe(1.2);

    // Batch helper injects DE gamma_m1 = 1.1 into rows missing gamma_m1 while respecting per-row override
    const batch = applyBasisScalarNdpsToBatch(
      'en1993-hot-formed-i-shear-web',
      sampleDef,
      'de',
      {
        totalRows: 2,
        outputColumns: ['plastic_shear_resistance'],
        onError: 'collect',
        prevalidationErrors: [],
        validRows: [
          {
            row: 0,
            inputs: { section_depth: 300 },
            inputTokens: { section_depth: '300.0' },
          },
          {
            row: 1,
            inputs: { section_depth: 400, gamma_m1: 1.2 },
            inputTokens: { section_depth: '400.0', gamma_m1: '1.2' },
          },
        ],
      },
    );
    expect(batch.validRows[0]?.inputs).toEqual({
      section_depth: 300,
      gamma_m1: 1.1,
    });
    expect(batch.validRows[1]?.inputs).toEqual({
      section_depth: 400,
      gamma_m1: 1.2,
    });
  });

  test('stripVercelRewriteParams strips __prefix, __route, and synthetic :path* captures while preserving user inputs and bogus path params', () => {
    // Single slash-joined synthetic path (standard Vercel :path* capture)
    const single = stripVercelRewriteParams(
      new URL(
        'https://library.cs-object.com/api/gateway?__prefix=/api&__route=/reports/en1993-welded-i-shear-web/runs/resolve&gamma_m1=1.1&path=reports/en1993-welded-i-shear-web/runs/resolve',
      ),
      '/reports/en1993-welded-i-shear-web/runs/resolve',
    );
    expect([...single.entries()]).toEqual([['gamma_m1', '1.1']]);

    // Percent-encoded synthetic path
    const encoded = stripVercelRewriteParams(
      new URL(
        'https://library.cs-object.com/api/gateway?__prefix=/api/v1&__route=/sections/en/rhs-hf/tables/properties&basis=cen&path=sections%2Fen%2Frhs-hf%2Ftables%2Fproperties',
      ),
      '/sections/en/rhs-hf/tables/properties',
    );
    expect([...encoded.entries()]).toEqual([['basis', 'cen']]);

    // Multi-segment repeated synthetic path
    const segmented = stripVercelRewriteParams(
      new URL(
        'https://library.cs-object.com/api/gateway?__prefix=/api/v1&__route=/sections/en/rhs-hf/tables/properties&basis=de&path=sections&path=en&path=rhs-hf&path=tables&path=properties',
      ),
      '/sections/en/rhs-hf/tables/properties',
    );
    expect([...segmented.entries()]).toEqual([['basis', 'de']]);

    // Comma-joined synthetic path
    const comma = stripVercelRewriteParams(
      new URL(
        'https://library.cs-object.com/api/gateway?__prefix=/api&__route=/reports/square/runs/resolve&width=100&path=reports,square,runs,resolve',
      ),
      '/reports/square/runs/resolve',
    );
    expect([...comma.entries()]).toEqual([['width', '100']]);

    // Direct request (no __route) MUST NOT strip user-supplied ?path=...
    const directBogus = stripVercelRewriteParams(
      new URL(
        'https://library.cs-object.com/api/reports/square/runs/resolve?path=123',
      ),
      '/reports/square/runs/resolve',
    );
    expect([...directBogus.entries()]).toEqual([['path', '123']]);

    // Rewritten request with BOTH user bogus ?path=123 and synthetic path retains bogus ?path=123
    const mixedBogus = stripVercelRewriteParams(
      new URL(
        'https://library.cs-object.com/api/gateway?__prefix=/api&__route=/reports/square/runs/resolve&path=123&path=reports/square/runs/resolve',
      ),
      '/reports/square/runs/resolve',
    );
    expect([...mixedBogus.entries()]).toEqual([['path', '123']]);
  });

  test('buildSeriesTableGetUrl handles Option A path, basis isolation, auto-coupled UK k_c omission, sorted params, and 404 fallback', async () => {
    const controls = [
      {
        name: 'steel_grade',
        label: 'Steel Grade',
        unit: '-',
        numericType: 'int' as const,
        defaultValue: 355,
      },
      {
        name: 'buckling_length_lt',
        label: 'L_LT',
        unit: 'mm',
        numericType: 'float' as const,
        defaultValue: 4000,
      },
    ];

    const urlDefault = buildSeriesTableGetUrl({
      catalogId: 'en',
      seriesId: 'ub',
      mode: 'bending-ltb',
      basis: 'cen',
      fixedParams: { steel_grade: 355, buckling_length_lt: 4000 },
      controls,
    });
    expect(urlDefault).toBe('/api/v1/sections/en/ub/tables/bending-ltb');

    const urlCustom = buildSeriesTableGetUrl({
      catalogId: 'en',
      seriesId: 'ub',
      mode: 'bending-ltb',
      basis: 'cen',
      fixedParams: { steel_grade: 275, buckling_length_lt: 6000 },
      controls,
    });
    expect(urlCustom).toBe(
      '/api/v1/sections/en/ub/tables/bending-ltb?buckling_length_lt=6000.0&steel_grade=275',
    );

    const urlDe = buildSeriesTableGetUrl({
      catalogId: 'en',
      seriesId: 'ipe',
      mode: 'bending-ltb',
      basis: 'de',
      fixedParams: { steel_grade: 355, buckling_length_lt: 4000 },
      controls,
    });
    expect(urlDe).toBe('/api/v1/sections/en/ipe/tables/bending-ltb?basis=de');

    // UK NA explicit moment_modification_kc = 1.0 override when C_1 = 1.5 MUST stay in URL
    // (must NOT be silently dropped because 1.0 happens to match static basisDefaults)
    const ukControls = [
      ...controls,
      {
        name: 'moment_factor_c1',
        label: 'C_1',
        unit: '-',
        numericType: 'float' as const,
        defaultValue: 1.0,
      },
      {
        name: 'ltb_method',
        label: 'LTB Method',
        unit: '-',
        numericType: 'int' as const,
        defaultValue: 1,
      },
      {
        name: 'moment_modification_kc',
        label: 'k_c',
        unit: '-',
        numericType: 'float' as const,
        defaultValue: 1.0,
      },
    ];
    const ukDef = {
      inputs: [
        { name: 'steel_grade', numericType: 'int', default: 355 },
        { name: 'buckling_length_lt', numericType: 'float', default: 4000 },
        { name: 'moment_factor_c1', numericType: 'float', default: 1.0 },
        { name: 'ltb_method', numericType: 'int', default: 1 },
        { name: 'moment_modification_kc', numericType: 'float', default: 1.0 },
      ],
    } as unknown as NonNullable<ReturnType<typeof getDefinition>>;
    const urlUkAutoKc = buildSeriesTableGetUrl({
      catalogId: 'en',
      seriesId: 'pfc',
      mode: 'bending-ltb',
      basis: 'uk',
      fixedParams: {
        steel_grade: 355,
        buckling_length_lt: 4000,
        moment_factor_c1: 1.5,
        ltb_method: 1,
        moment_modification_kc: deriveUkMomentModificationKc(1.5),
      },
      controls: ukControls,
      definition: ukDef,
    });
    expect(urlUkAutoKc).toBe(
      '/api/v1/sections/en/pfc/tables/bending-ltb?basis=uk&moment_factor_c1=1.5',
    );
    const urlUkExplicitKcOne = buildSeriesTableGetUrl({
      catalogId: 'en',
      seriesId: 'pfc',
      mode: 'bending-ltb',
      basis: 'uk',
      fixedParams: {
        steel_grade: 355,
        buckling_length_lt: 4000,
        moment_factor_c1: 1.5,
        ltb_method: 1,
        moment_modification_kc: 1.0,
      },
      controls: ukControls,
      userOverriddenKeys: new Set(['moment_modification_kc']),
      definition: ukDef,
    });
    expect(urlUkExplicitKcOne).toBe(
      '/api/v1/sections/en/pfc/tables/bending-ltb?basis=uk&moment_factor_c1=1.5&moment_modification_kc=1.0',
    );

    // Client batch cache keys isolate cen / uk / de strictly
    const keyCen = buildBatchCacheKey(
      'ipe',
      'en1993-hot-formed-i-beam-check',
      { gamma_m1: 1.0 },
      ['governing_utilization'],
      'cen',
      'en',
    );
    const keyDe = buildBatchCacheKey(
      'ipe',
      'en1993-hot-formed-i-beam-check',
      { gamma_m1: 1.1 },
      ['governing_utilization'],
      'de',
      'en',
    );
    const keyUk = buildBatchCacheKey(
      'ipe',
      'uk-en1993-hot-rolled-i-beam-check',
      { gamma_m1: 1.0 },
      ['governing_utilization'],
      'uk',
      'en',
    );
    expect(new Set([keyCen, keyDe, keyUk]).size).toBe(3);

    const fallback = await fetchSeriesTable({
      catalogId: 'en',
      seriesId: 'ub',
      mode: 'properties',
      fetchImpl: async () => new Response('Not found', { status: 404 }),
    });
    expect(fallback).toBeUndefined();
  });
});

describe.skipIf(!hasGeneratedArtifacts)(
  'hosted gateway end-to-end caching across sheets, batches, and Option A 2-axis Series Tables',
  () => {
    beforeEach(() => {
      resetRateLimiter();
      resetRuntimeCaches();
      resetSeriesTableCache();
    });

    test('PR #325 WorkspaceRouter canonical URL serialization matches /runs/resolve query params identically on real library definitions', () => {
      const def = getDefinition('en1993-hot-formed-i-beam-check');
      if (!def) {
        throw new Error('Expected en1993-hot-formed-i-beam-check definition');
      }
      const defaults = Object.fromEntries(
        def.inputs.map((inp) => [
          inp.name,
          inp.default === undefined
            ? ''
            : inp.numericType === 'float' && Number.isInteger(inp.default)
              ? `${inp.default}.0`
              : String(inp.default),
        ]),
      );
      const applied = applyQueryInputOverrides(
        def.inputs,
        defaults,
        new URLSearchParams('section_depth=300&gamma_m1=1.1'),
      );
      expect(applied.issues).toEqual([]);

      const routerDiff = diffInputValuesFromDefaults(
        def.inputs,
        applied.values,
      );
      const routerQuery = new URLSearchParams(routerDiff).toString();
      const resolveUrl = buildWorkspaceResolveRunUrl(
        '',
        'en1993-hot-formed-i-beam-check',
        def,
        applied.values,
      );
      expect(routerDiff).toEqual({
        gamma_m1: '1.1',
        section_depth: '300.0',
      });
      expect(resolveUrl).toBe(
        `/api/reports/en1993-hot-formed-i-beam-check/runs/resolve?${routerQuery}`,
      );
    });

    test('deterministic runId and signed URLs are shared across GET /default-run, GET /runs/resolve, and POST /runs with zero redundant Python executions', async () => {
      const spy = await startSpyPythonServer();
      const prevUrl = process.env.CSO_PYTHON_INTERNAL_URL;
      const prevSecret = process.env.CSO_INTERNAL_SECRET;
      process.env.CSO_PYTHON_INTERNAL_URL = spy.url;
      process.env.CSO_INTERNAL_SECRET = spy.secret;
      try {
        const compatResolveRes = await gateway.OPTIONS(
          new Request(
            'https://library.cs-object.com/api/reports/square-section-properties/runs/resolve',
            { method: 'OPTIONS' },
          ),
        );
        expect(compatResolveRes.status).toBe(204);
        expect(compatResolveRes.headers.get('link')).toContain(
          '/api/v1/reports/square-section-properties/runs/resolve',
        );

        // 1. Default run -> 1 Python execute
        const defaultRes = await gateway.GET(
          new Request(
            'https://library.cs-object.com/api/v1/reports/square-section-properties/default-run',
            { headers: { 'x-forwarded-for': '203.0.113.10' } },
          ),
        );
        expect(defaultRes.status).toBe(200);
        expect(defaultRes.headers.get('cache-control')).toContain(
          's-maxage=86400',
        );
        expect(defaultRes.headers.get('cache-status')).toBe('cso; fwd=miss');
        expect(defaultRes.headers.get('ratelimit-remaining')).toBeNull();
        const defaultRun = (await defaultRes.json()) as {
          id: string;
          html: string;
          evidence: string;
          steps: string;
        };
        expect(spy.calls).toHaveLength(1);

        // 2. GET /runs/resolve with no params -> same runId & signed HTML URL, 0 new Python calls!
        const resolveDefaultRes = await gateway.GET(
          new Request(
            'https://library.cs-object.com/api/v1/reports/square-section-properties/runs/resolve',
            { headers: { 'x-forwarded-for': '203.0.113.11' } },
          ),
        );
        expect(resolveDefaultRes.status).toBe(200);
        expect(resolveDefaultRes.headers.get('cache-status')).toBe('cso; hit');
        const resolveDefaultRun = (await resolveDefaultRes.json()) as {
          id: string;
          html: string;
        };
        expect(resolveDefaultRun.id).toBe(defaultRun.id);
        expect(resolveDefaultRun.html).toBe(defaultRun.html);
        expect(spy.calls).toHaveLength(1);

        // 3. POST /runs with empty inputs -> same runId & signed HTML URL, 0 new Python calls!
        const postDefaultRes = await gateway.POST(
          new Request(
            'https://library.cs-object.com/api/v1/reports/square-section-properties/runs',
            {
              method: 'POST',
              headers: {
                'content-type': 'application/json',
                'x-forwarded-for': '203.0.113.12',
              },
              body: '{"inputs":{}}',
            },
          ),
        );
        expect(postDefaultRes.status).toBe(201);
        expect(postDefaultRes.headers.get('cache-status')).toBe('cso; hit');
        const postDefaultRun = (await postDefaultRes.json()) as {
          id: string;
          html: string;
        };
        expect(postDefaultRun.id).toBe(defaultRun.id);
        expect(postDefaultRun.html).toBe(defaultRun.html);
        expect(spy.calls).toHaveLength(1);

        // 4. Non-default GET /runs/resolve?side_length=15.0 -> 1 Python call, CDN-cacheable;
        //    subsequent POST /runs with 15.00 returns identical deterministic runId & html URL with 0 Python calls!
        const nonDefaultGet = await gateway.GET(
          new Request(
            'https://library.cs-object.com/api/v1/reports/square-section-properties/runs/resolve?side_length=15.0',
            { headers: { 'x-forwarded-for': '203.0.113.13' } },
          ),
        );
        expect(nonDefaultGet.status).toBe(200);
        expect(nonDefaultGet.headers.get('cache-control')).toContain(
          's-maxage=86400',
        );
        expect(nonDefaultGet.headers.get('cache-status')).toBe('cso; fwd=miss');
        expect(nonDefaultGet.headers.get('ratelimit-remaining')).toBeNull();
        const nonDefaultRun = (await nonDefaultGet.json()) as {
          id: string;
          html: string;
          outputs: Record<string, number>;
        };
        expect(nonDefaultRun.outputs.area).toBe(225);
        expect(spy.calls).toHaveLength(2);

        const nonDefaultPost = await gateway.POST(
          new Request(
            'https://library.cs-object.com/api/v1/reports/square-section-properties/runs',
            {
              method: 'POST',
              headers: {
                'content-type': 'application/json',
                'x-forwarded-for': '203.0.113.14',
              },
              body: '{"inputs":{"side_length":15.00}}',
            },
          ),
        );
        expect(nonDefaultPost.status).toBe(201);
        expect(nonDefaultPost.headers.get('cache-status')).toBe('cso; hit');
        const nonDefaultPostRun = (await nonDefaultPost.json()) as {
          id: string;
          html: string;
        };
        expect(nonDefaultPostRun.id).toBe(nonDefaultRun.id);
        expect(nonDefaultPostRun.html).toBe(nonDefaultRun.html);
        expect(spy.calls).toHaveLength(2);

        // 5. Fetching signed report.html hits warm cache, and GET /runs/{runId} verifies token + sets Cache-Control
        const htmlRes = await gateway.GET(
          new Request(`https://library.cs-object.com${nonDefaultRun.html}`, {
            headers: { 'x-forwarded-for': '203.0.113.15' },
          }),
        );
        expect(htmlRes.status).toBe(200);
        expect(htmlRes.headers.get('cache-status')).toBe('cso; hit');
        expect(htmlRes.headers.get('cache-control')).toContain(
          's-maxage=86400',
        );
        expect(htmlRes.headers.get('cache-control')).toContain(
          'stale-while-revalidate=86400',
        );
        expect(spy.calls).toHaveLength(2);

        // Forged ?t= token on warm-cached GET /runs/{runId} MUST be rejected (not served from warm cache!)
        const forgedRunRes = await gateway.GET(
          new Request(
            `https://library.cs-object.com/api/v1/reports/square-section-properties/runs/${nonDefaultRun.id}?t=forged`,
            { headers: { 'x-forwarded-for': '203.0.113.15' } },
          ),
        );
        expect(forgedRunRes.status).toBe(404);

        // Valid signed ?t= token on warm-cached GET /runs/{runId} returns 200 with SIGNED_ARTIFACT_CACHE_CONTROL
        const validToken = new URL(
          `https://library.cs-object.com${nonDefaultRun.html}`,
        ).searchParams.get('t');
        expect(validToken).toBeTruthy();
        const warmSignedRunRes = await gateway.GET(
          new Request(
            `https://library.cs-object.com/api/v1/reports/square-section-properties/runs/${nonDefaultRun.id}?t=${encodeURIComponent(validToken ?? '')}`,
            { headers: { 'x-forwarded-for': '203.0.113.15' } },
          ),
        );
        expect(warmSignedRunRes.status).toBe(200);
        expect(warmSignedRunRes.headers.get('cache-status')).toBe('cso; hit');
        expect(warmSignedRunRes.headers.get('cache-control')).toContain(
          's-maxage=86400',
        );
        expect(warmSignedRunRes.headers.get('cache-control')).toContain(
          'stale-while-revalidate=86400',
        );
        expect(warmSignedRunRes.headers.get('ratelimit-remaining')).toBeNull();

        // Unsigned warm-cached GET /runs/{runId} returns 200 with Cache-Control: no-store
        const warmUnsignedRunRes = await gateway.GET(
          new Request(
            `https://library.cs-object.com/api/v1/reports/square-section-properties/runs/${nonDefaultRun.id}`,
            { headers: { 'x-forwarded-for': '203.0.113.15' } },
          ),
        );
        expect(warmUnsignedRunRes.status).toBe(200);
        expect(warmUnsignedRunRes.headers.get('cache-status')).toBe('cso; hit');
        expect(warmUnsignedRunRes.headers.get('cache-control')).toBe(
          'no-store',
        );
        expect(spy.calls).toHaveLength(2);

        // 6. Partial-hit POST /calculate/batch and cross-endpoint sharing with POST /calculate
        const batch1 = await gateway.POST(
          new Request(
            'https://library.cs-object.com/api/v1/reports/square-section-properties/calculate/batch',
            {
              method: 'POST',
              headers: {
                'content-type': 'application/json',
                'x-forwarded-for': '203.0.113.16',
              },
              body: '{"columns":["side_length"],"rows":[[10.0],[15.0],[10.0]]}',
            },
          ),
        );
        expect(batch1.status).toBe(200);
        // 15.0 was already warmed by the sheet run above; 10.0 is deduplicated from 2 rows to 1!
        expect(batch1.headers.get('cache-status')).toBe(
          'cso; fwd=miss; detail="partial"',
        );
        expect(spy.calls).toHaveLength(3);
        expect(spy.calls[2]).toMatchObject({
          mode: 'batch',
          reportId: 'square-section-properties',
          rowCount: 1,
        });

        // Repeat batch + POST /calculate for side_length=10.0 both hit with 0 Python calls!
        const batch2 = await gateway.POST(
          new Request(
            'https://library.cs-object.com/api/v1/reports/square-section-properties/calculate/batch',
            {
              method: 'POST',
              headers: {
                'content-type': 'application/json',
                'x-forwarded-for': '203.0.113.17',
              },
              body: '{"columns":["side_length"],"rows":[[10.0],[15.0]]}',
            },
          ),
        );
        expect(batch2.status).toBe(200);
        expect(batch2.headers.get('cache-status')).toBe('cso; hit');
        expect(spy.calls).toHaveLength(3);

        const calc10 = await gateway.POST(
          new Request(
            'https://library.cs-object.com/api/v1/reports/square-section-properties/calculate',
            {
              method: 'POST',
              headers: {
                'content-type': 'application/json',
                'x-forwarded-for': '203.0.113.18',
              },
              body: '{"inputs":{"side_length":10.0}}',
            },
          ),
        );
        expect(calc10.status).toBe(200);
        expect(calc10.headers.get('cache-status')).toBe('cso; hit');
        expect((await calc10.json()) as Record<string, number>).toMatchObject({
          area: 100,
        });
        expect(spy.calls).toHaveLength(3);
      } finally {
        process.env.CSO_PYTHON_INTERNAL_URL = prevUrl;
        process.env.CSO_INTERNAL_SECRET = prevSecret;
        await spy.close();
      }
    }, 60_000);

    test('concurrent cold GET /default-run requests coalesce into a single Python execution', async () => {
      const spy = await startSpyPythonServer();
      const prevUrl = process.env.CSO_PYTHON_INTERNAL_URL;
      const prevSecret = process.env.CSO_INTERNAL_SECRET;
      process.env.CSO_PYTHON_INTERNAL_URL = spy.url;
      process.env.CSO_INTERNAL_SECRET = spy.secret;
      try {
        resetRuntimeCaches();
        const [resA, resB] = await Promise.all([
          gateway.GET(
            new Request(
              'https://library.cs-object.com/api/v1/reports/square-section-properties/default-run',
              { headers: { 'x-forwarded-for': '203.0.113.41' } },
            ),
          ),
          gateway.GET(
            new Request(
              'https://library.cs-object.com/api/v1/reports/square-section-properties/default-run',
              { headers: { 'x-forwarded-for': '203.0.113.42' } },
            ),
          ),
        ]);
        expect(resA.status).toBe(200);
        expect(resB.status).toBe(200);
        const bodyA = (await resA.json()) as { id: string; html: string };
        const bodyB = (await resB.json()) as { id: string; html: string };
        expect(bodyA.id).toBe(bodyB.id);
        expect(bodyA.html).toBe(bodyB.html);
        expect(spy.calls).toHaveLength(1);
      } finally {
        process.env.CSO_PYTHON_INTERNAL_URL = prevUrl;
        process.env.CSO_INTERNAL_SECRET = prevSecret;
        await spy.close();
      }
    }, 60_000);

    test('buildDefaultInputs preserves defaultNumericKind (ADR-0005) so GET /default-run, GET /runs/resolve, and POST /runs share one runId and warm cache on unequal-tapered-i-beam-section-properties', async () => {
      const def = getDefinition('unequal-tapered-i-beam-section-properties');
      if (!def) {
        throw new Error(
          'Expected unequal-tapered-i-beam-section-properties definition',
        );
      }
      const intDefaultFloatParams = def.inputs.filter(
        (param) =>
          param.numericType === 'float' && param.defaultNumericKind === 'int',
      );
      expect(intDefaultFloatParams.length).toBeGreaterThan(0);

      const defaults = buildDefaultInputs(def);
      expect(defaults).toBeDefined();
      for (const param of intDefaultFloatParams) {
        expect(defaults?.inputTokens[param.name]).toBe(String(param.default));
      }

      const spy = await startSpyPythonServer();
      const prevUrl = process.env.CSO_PYTHON_INTERNAL_URL;
      const prevSecret = process.env.CSO_INTERNAL_SECRET;
      process.env.CSO_PYTHON_INTERNAL_URL = spy.url;
      process.env.CSO_INTERNAL_SECRET = spy.secret;
      try {
        const defaultRes = await gateway.GET(
          new Request(
            'https://library.cs-object.com/api/v1/reports/unequal-tapered-i-beam-section-properties/default-run',
            { headers: { 'x-forwarded-for': '203.0.113.40' } },
          ),
        );
        expect(defaultRes.status).toBe(200);
        expect(defaultRes.headers.get('cache-status')).toBe('cso; fwd=miss');
        const defaultRun = (await defaultRes.json()) as {
          id: string;
          html: string;
          evidence: string;
          steps: string;
        };
        expect(spy.calls).toHaveLength(1);

        const resolveRes = await gateway.GET(
          new Request(
            'https://library.cs-object.com/api/v1/reports/unequal-tapered-i-beam-section-properties/runs/resolve',
            { headers: { 'x-forwarded-for': '203.0.113.41' } },
          ),
        );
        expect(resolveRes.status).toBe(200);
        expect(resolveRes.headers.get('cache-status')).toBe('cso; hit');
        const resolveRun = (await resolveRes.json()) as typeof defaultRun;
        expect(resolveRun.id).toBe(defaultRun.id);
        expect(resolveRun.html).toBe(defaultRun.html);
        expect(resolveRun.evidence).toBe(defaultRun.evidence);
        expect(resolveRun.steps).toBe(defaultRun.steps);
        expect(spy.calls).toHaveLength(1);

        const postRes = await gateway.POST(
          new Request(
            'https://library.cs-object.com/api/v1/reports/unequal-tapered-i-beam-section-properties/runs',
            {
              method: 'POST',
              headers: {
                'content-type': 'application/json',
                'x-forwarded-for': '203.0.113.42',
              },
              body: '{"inputs":{}}',
            },
          ),
        );
        expect(postRes.status).toBe(201);
        expect(postRes.headers.get('cache-status')).toBe('cso; hit');
        const postRun = (await postRes.json()) as typeof defaultRun;
        expect(postRun.id).toBe(defaultRun.id);
        expect(postRun.html).toBe(defaultRun.html);
        expect(postRun.evidence).toBe(defaultRun.evidence);
        expect(postRun.steps).toBe(defaultRun.steps);
        expect(spy.calls).toHaveLength(1);
      } finally {
        process.env.CSO_PYTHON_INTERNAL_URL = prevUrl;
        process.env.CSO_INTERNAL_SECRET = prevSecret;
        await spy.close();
      }
    }, 60_000);

    test.skipIf(!hasPrecomputedProperties)(
      'serves all 20 precomputed EN properties tables (975 sections), enforces 2-axis CEN/UK/DE basis isolation with UK overlay + k_c + DE gamma_m1=1.1 parity, and validates errors',
      async () => {
        const precomputed = JSON.parse(
          readFileSync(precomputedPropertiesPath, 'utf8'),
        ) as PrecomputedSeriesPropertiesCatalog;
        const precomputedIds = Object.keys(precomputed.series);
        expect(precomputedIds).toHaveLength(20);
        expect(precomputedIds.sort()).toEqual([...SECTION_SERIES_IDS].sort());
        expect(precomputed.series.hem).toBeDefined();
        expect(precomputed.series.upe).toBeDefined();
        const totalPrecomputedRows = Object.values(precomputed.series).reduce(
          (sum, entry) => sum + (entry?.rows.length ?? 0),
          0,
        );
        expect(totalPrecomputedRows).toBe(getTotalSectionCount('en'));
        expect(totalPrecomputedRows).toBe(975);

        const spy = await startSpyPythonServer();
        const prevUrl = process.env.CSO_PYTHON_INTERNAL_URL;
        const prevSecret = process.env.CSO_INTERNAL_SECRET;
        process.env.CSO_PYTHON_INTERNAL_URL = spy.url;
        process.env.CSO_INTERNAL_SECRET = spy.secret;
        try {
          // 1. Cold Lambda properties tables (including hem & upe) -> 0 Python calls (precomputed!)
          for (const seriesId of ['ub', 'hem', 'upe'] as const) {
            const propsRes = await gateway.GET(
              new Request(
                `https://library.cs-object.com/api/v1/sections/en/${seriesId}/tables/properties`,
                { headers: { 'x-forwarded-for': '203.0.113.20' } },
              ),
            );
            expect(propsRes.status).toBe(200);
            expect(propsRes.headers.get('cache-control')).toContain(
              's-maxage=86400',
            );
            expect(propsRes.headers.get('cache-status')).toBe(
              'cso; hit; detail="precomputed"',
            );
            expect(propsRes.headers.get('ratelimit-remaining')).toBeNull();
            const propsBody = (await propsRes.json()) as {
              catalog: string;
              series: {
                id: string;
                links: { self: string; catalog: string };
              };
              basis: string;
              reportId: string;
              rows: number[][];
              massBySectionId: Record<string, number>;
            };
            expect(propsBody.catalog).toBe('en');
            expect(propsBody.series.links).toEqual({
              self: `/api/v1/sections/en/${seriesId}`,
              catalog: '/api/v1/sections/en',
            });
            expect(propsBody.basis).toBe('cen');
            expect(propsBody.rows.length).toBeGreaterThan(0);
            expect(Object.keys(propsBody.massBySectionId)).toHaveLength(
              propsBody.rows.length,
            );
          }
          // Unversioned /api alias emits /api/sections/... links while sharing the warm cache
          const compatPropsRes = await gateway.GET(
            new Request(
              'https://library.cs-object.com/api/sections/en/ub/tables/properties',
              { headers: { 'x-forwarded-for': '203.0.113.20' } },
            ),
          );
          expect(compatPropsRes.status).toBe(200);
          expect(compatPropsRes.headers.get('cache-status')).toBe('cso; hit');
          const compatPropsBody = (await compatPropsRes.json()) as {
            series: { links: { self: string; catalog: string } };
          };
          expect(compatPropsBody.series.links).toEqual({
            self: '/api/sections/en/ub',
            catalog: '/api/sections/en',
          });
          expect(spy.calls).toHaveLength(0);

          // 2. Cold Lambda POST /calculate for UB 457x191x82 gross properties -> 0 Python calls (hydrated from precomputed!)
          const ub457 = getSectionEntry('en', 'ub', '457x191x82', getCatalog());
          const propsDef = getDefinition('en1993-hot-formed-i-section');
          if (!ub457 || !propsDef) {
            throw new Error(
              'Expected UB 457x191x82 entry and en1993-hot-formed-i-section definition',
            );
          }
          const floatFormattedInputs = Object.entries(ub457.inputs)
            .map(([k, v]) => {
              const p = propsDef.inputs.find((item) => item.name === k);
              const tok =
                p?.numericType === 'float' && Number.isInteger(v)
                  ? `${v}.0`
                  : String(v);
              return `${JSON.stringify(k)}:${tok}`;
            })
            .join(',');
          const calcPreRes = await gateway.POST(
            new Request(
              'https://library.cs-object.com/api/v1/reports/en1993-hot-formed-i-section/calculate',
              {
                method: 'POST',
                headers: {
                  'content-type': 'application/json',
                  'x-forwarded-for': '203.0.113.21',
                },
                body: `{"inputs":{${floatFormattedInputs}}}`,
              },
            ),
          );
          expect(calcPreRes.status).toBe(200);
          expect(calcPreRes.headers.get('cache-status')).toBe(
            'cso; hit; detail="precomputed"',
          );
          expect(spy.calls).toHaveLength(0);

          // 2b. hydratedPrecomputedReports expires after the 15-minute TTL and cleanly re-hydrates
          const nowSpy = vi
            .spyOn(Date, 'now')
            .mockReturnValue(Date.now() + 15 * 60_000 + 1000);
          try {
            const calcRehydratedRes = await gateway.POST(
              new Request(
                'https://library.cs-object.com/api/v1/reports/en1993-hot-formed-i-section/calculate',
                {
                  method: 'POST',
                  headers: {
                    'content-type': 'application/json',
                    'x-forwarded-for': '203.0.113.21',
                  },
                  body: `{"inputs":{${floatFormattedInputs}}}`,
                },
              ),
            );
            expect(calcRehydratedRes.status).toBe(200);
            expect(calcRehydratedRes.headers.get('cache-status')).toBe(
              'cso; hit; detail="precomputed"',
            );
            expect(spy.calls).toHaveLength(0);
          } finally {
            nowSpy.mockRestore();
          }

          // 3. 2-Axis Design Basis (CEN / UK / DE) isolation & parity on PFC bending-ltb
          const pfcCenDef = getDefinition('en1993-pfc-bending-ltb');
          const pfcUkDef = getDefinition('uk-en1993-pfc-bending-ltb');
          if (!pfcCenDef || !pfcUkDef) {
            throw new Error(
              'Expected CEN and UK PFC bending-ltb report definitions',
            );
          }
          const pfcCenControls = resolveParameterControls(
            'bending-ltb',
            pfcCenDef,
            'pfc',
          );
          const pfcUkControls = resolveParameterControls(
            'bending-ltb',
            pfcUkDef,
            'pfc',
          );

          // 3a. CEN baseline (single Python batch; massBySectionId reused from precomputed properties!)
          const cenRes = await gateway.GET(
            new Request(
              'https://library.cs-object.com/api/v1/sections/en/pfc/tables/bending-ltb?basis=cen',
              { headers: { 'x-forwarded-for': '203.0.113.22' } },
            ),
          );
          expect(cenRes.status).toBe(200);
          expect(cenRes.headers.get('cache-status')).toBe('cso; fwd=miss');
          expect(cenRes.headers.get('ratelimit-remaining')).toBeNull();
          const cenBody = (await cenRes.json()) as {
            catalog: string;
            basis: string;
            reportId: string;
            fixedParams: Record<string, number>;
            columns: string[];
            rows: (number[] | null)[];
            massBySectionId: Record<string, number>;
          };
          expect(cenBody.catalog).toBe('en');
          expect(cenBody.basis).toBe('cen');
          expect(cenBody.reportId).toBe('en1993-pfc-bending-ltb');
          expect(cenBody.fixedParams.gamma_m1).toBe(1.0);
          expect(Object.keys(cenBody.massBySectionId)).toHaveLength(
            cenBody.rows.length,
          );
          expect(spy.calls).toHaveLength(1);
          expect(spy.calls[0]).toMatchObject({
            mode: 'batch',
            reportId: 'en1993-pfc-bending-ltb',
            rowCount: cenBody.rows.length,
          });

          // Omitted basis hits the exact same CEN cache entry (0 Python calls!)
          const cenOmittedRes = await gateway.GET(
            new Request(
              'https://library.cs-object.com/api/v1/sections/en/pfc/tables/bending-ltb',
              { headers: { 'x-forwarded-for': '203.0.113.23' } },
            ),
          );
          expect(cenOmittedRes.status).toBe(200);
          expect(cenOmittedRes.headers.get('cache-status')).toBe('cso; hit');
          expect(spy.calls).toHaveLength(1);

          // 3b. DE basis on same reportId (en1993-pfc-bending-ltb) MUST NOT hit CEN cache!
          //     Applies gamma_m1 = 1.1 -> strictly lower M_b,Rd = M_b,Rd(CEN) / 1.1
          const deRes = await gateway.GET(
            new Request(
              'https://library.cs-object.com/api/v1/sections/en/pfc/tables/bending-ltb?basis=de',
              { headers: { 'x-forwarded-for': '203.0.113.24' } },
            ),
          );
          expect(deRes.status).toBe(200);
          expect(deRes.headers.get('cache-status')).toBe('cso; fwd=miss');
          const deBody = (await deRes.json()) as typeof cenBody;
          expect(deBody.basis).toBe('de');
          expect(deBody.reportId).toBe('en1993-pfc-bending-ltb');
          expect(deBody.fixedParams.gamma_m1).toBe(1.1);
          expect(spy.calls).toHaveLength(2);

          const mbCenIdx = cenBody.columns.indexOf(
            'buckling_moment_resistance',
          );
          const mbDeIdx = deBody.columns.indexOf('buckling_moment_resistance');
          expect(mbCenIdx).toBeGreaterThanOrEqual(0);
          expect(mbDeIdx).toBeGreaterThanOrEqual(0);
          const cenMb0 = cenBody.rows[0]?.[mbCenIdx] ?? 0;
          const deMb0 = deBody.rows[0]?.[mbDeIdx] ?? 0;
          expect(cenMb0).toBeGreaterThan(0);
          expect(deMb0).toBeCloseTo(cenMb0 / 1.1, 4);

          // 3c. UK basis routes to UK overlay (uk-en1993-pfc-bending-ltb) + NA.2.18 k_c = 1/sqrt(C_1) coupling!
          const ukEffective = resolveEffectiveFixedInputs({
            basis: 'uk',
            definition: pfcUkDef,
            params: {
              steel_grade: 355,
              buckling_length_lt: 4000,
              moment_factor_c1: 1.5,
              ltb_method: 1,
            },
          });
          const ukUrl = buildSeriesTableGetUrl({
            catalogId: 'en',
            seriesId: 'pfc',
            mode: 'bending-ltb',
            basis: 'uk',
            shape: 'pfc',
            fixedParams: ukEffective,
            controls: pfcUkControls,
            definition: pfcUkDef,
          });
          expect(ukUrl).toBe(
            '/api/v1/sections/en/pfc/tables/bending-ltb?basis=uk&moment_factor_c1=1.5',
          );

          const ukRes = await gateway.GET(
            new Request(`https://library.cs-object.com${ukUrl}`, {
              headers: { 'x-forwarded-for': '203.0.113.25' },
            }),
          );
          expect(ukRes.status).toBe(200);
          expect(ukRes.headers.get('cache-status')).toBe('cso; fwd=miss');
          const ukBody = (await ukRes.json()) as typeof cenBody;
          expect(ukBody.basis).toBe('uk');
          expect(ukBody.reportId).toBe('uk-en1993-pfc-bending-ltb');
          expect(ukBody.fixedParams.moment_modification_kc).toBe(
            deriveUkMomentModificationKc(1.5),
          );
          expect(spy.calls).toHaveLength(3);
          expect(spy.calls[2]).toMatchObject({
            mode: 'batch',
            reportId: 'uk-en1993-pfc-bending-ltb',
          });

          // Explicit k_c override on UK basis must NOT be overwritten by auto-coupling and must get its own cache entry
          const ukOverrideRes = await gateway.GET(
            new Request(
              'https://library.cs-object.com/api/v1/sections/en/pfc/tables/bending-ltb?basis=uk&moment_factor_c1=1.5&moment_modification_kc=0.9',
              { headers: { 'x-forwarded-for': '203.0.113.26' } },
            ),
          );
          expect(ukOverrideRes.status).toBe(200);
          expect(ukOverrideRes.headers.get('cache-status')).toBe(
            'cso; fwd=miss',
          );
          const ukOverrideBody = (await ukOverrideRes.json()) as typeof cenBody;
          expect(ukOverrideBody.fixedParams.moment_modification_kc).toBe(0.9);
          expect(spy.calls).toHaveLength(4);

          // Explicit k_c = 1.0 override on UK basis with C_1 = 1.5 MUST stay in buildSeriesTableGetUrl,
          // return strictly lower conservative M_b,Rd than auto-coupled k_c = 0.816497, and avoid cache collision
          const ukEffectiveKcOne = resolveEffectiveFixedInputs({
            basis: 'uk',
            definition: pfcUkDef,
            params: {
              steel_grade: 355,
              buckling_length_lt: 4000,
              moment_factor_c1: 1.5,
              ltb_method: 1,
              moment_modification_kc: 1.0,
            },
            userOverriddenKeys: new Set(['moment_modification_kc']),
          });
          expect(ukEffectiveKcOne.moment_modification_kc).toBe(1.0);
          const ukKcOneUrl = buildSeriesTableGetUrl({
            catalogId: 'en',
            seriesId: 'pfc',
            mode: 'bending-ltb',
            basis: 'uk',
            shape: 'pfc',
            fixedParams: ukEffectiveKcOne,
            controls: pfcUkControls,
            userOverriddenKeys: new Set(['moment_modification_kc']),
            definition: pfcUkDef,
          });
          expect(ukKcOneUrl).toBe(
            '/api/v1/sections/en/pfc/tables/bending-ltb?basis=uk&moment_factor_c1=1.5&moment_modification_kc=1.0',
          );

          const ukKcOneRes = await gateway.GET(
            new Request(`https://library.cs-object.com${ukKcOneUrl}`, {
              headers: { 'x-forwarded-for': '203.0.113.26' },
            }),
          );
          expect(ukKcOneRes.status).toBe(200);
          expect(ukKcOneRes.headers.get('cache-status')).toBe('cso; fwd=miss');
          const ukKcOneBody = (await ukKcOneRes.json()) as typeof cenBody & {
            series: { links: { self: string; catalog: string } };
          };
          expect(ukKcOneBody.series.links).toEqual({
            self: '/api/v1/sections/en/pfc',
            catalog: '/api/v1/sections/en',
          });
          expect(ukKcOneBody.fixedParams.moment_modification_kc).toBe(1.0);
          expect(spy.calls).toHaveLength(5);

          const mbUkAutoIdx = ukBody.columns.indexOf(
            'buckling_moment_resistance',
          );
          const mbUkOneIdx = ukKcOneBody.columns.indexOf(
            'buckling_moment_resistance',
          );
          expect(mbUkAutoIdx).toBeGreaterThanOrEqual(0);
          expect(mbUkOneIdx).toBeGreaterThanOrEqual(0);
          let strictlyLowerCount = 0;
          for (let i = 0; i < ukBody.rows.length; i += 1) {
            const mbAuto = ukBody.rows[i]?.[mbUkAutoIdx];
            const mbOne = ukKcOneBody.rows[i]?.[mbUkOneIdx];
            if (mbAuto !== undefined && mbOne !== undefined) {
              expect(mbOne).toBeLessThanOrEqual(mbAuto + 1e-9);
              if (mbOne < mbAuto - 1e-3) strictlyLowerCount += 1;
            }
          }
          expect(strictlyLowerCount).toBeGreaterThan(0);

          // 3d. Repeat CEN, DE, UK auto-k_c, and UK explicit k_c=1.0 requests all hit isolated warm cache entries (0 new Python calls!)
          const cenHit = await gateway.GET(
            new Request(
              'https://library.cs-object.com/api/v1/sections/en/pfc/tables/bending-ltb?basis=cen',
              { headers: { 'x-forwarded-for': '203.0.113.27' } },
            ),
          );
          const deHit = await gateway.GET(
            new Request(
              'https://library.cs-object.com/api/v1/sections/en/pfc/tables/bending-ltb?basis=de',
              { headers: { 'x-forwarded-for': '203.0.113.28' } },
            ),
          );
          const ukHit = await gateway.GET(
            new Request(`https://library.cs-object.com${ukUrl}`, {
              headers: { 'x-forwarded-for': '203.0.113.29' },
            }),
          );
          const ukKcOneHit = await gateway.GET(
            new Request(`https://library.cs-object.com${ukKcOneUrl}`, {
              headers: { 'x-forwarded-for': '203.0.113.29' },
            }),
          );
          expect(cenHit.headers.get('cache-status')).toBe('cso; hit');
          expect(deHit.headers.get('cache-status')).toBe('cso; hit');
          expect(ukHit.headers.get('cache-status')).toBe('cso; hit');
          expect(ukKcOneHit.headers.get('cache-status')).toBe('cso; hit');
          expect(((await cenHit.json()) as typeof cenBody).basis).toBe('cen');
          expect(((await deHit.json()) as typeof cenBody).basis).toBe('de');
          const ukHitBody = (await ukHit.json()) as typeof cenBody;
          const ukKcOneHitBody = (await ukKcOneHit.json()) as typeof cenBody;
          expect(ukHitBody.reportId).toBe('uk-en1993-pfc-bending-ltb');
          expect(ukHitBody.fixedParams.moment_modification_kc).toBe(
            deriveUkMomentModificationKc(1.5),
          );
          expect(ukKcOneHitBody.fixedParams.moment_modification_kc).toBe(1.0);
          expect(spy.calls).toHaveLength(5);

          // 4. fetchSeriesTable parses the response cleanly into MergedBatchResult + massBySectionId Map
          const fetched = await fetchSeriesTable({
            catalogId: 'en',
            seriesId: 'pfc',
            mode: 'bending-ltb',
            basis: 'cen',
            shape: 'pfc',
            fixedParams: resolveEffectiveFixedInputs({
              basis: 'cen',
              definition: pfcCenDef,
              params: { steel_grade: 355, buckling_length_lt: 4000 },
            }),
            controls: pfcCenControls,
            definition: pfcCenDef,
            fetchImpl: (input) =>
              gateway.GET(
                new Request(`https://library.cs-object.com${String(input)}`, {
                  headers: { 'x-forwarded-for': '203.0.113.30' },
                }),
              ),
          });
          if (!fetched) {
            throw new Error('Expected fetchSeriesTable to return table data');
          }
          expect(fetched.batchResult.outputsByRow).toHaveLength(
            cenBody.rows.length,
          );
          expect(fetched.massBySectionId.size).toBe(cenBody.rows.length);
          expect(spy.calls).toHaveLength(5);

          // 5. Error validation on /sections/{catalog}/{series}/tables/{mode}
          const badCatalog = await gateway.GET(
            new Request(
              'https://library.cs-object.com/api/v1/sections/aisc/ub/tables/properties',
            ),
          );
          expect(badCatalog.status).toBe(404);

          const badMode = await gateway.GET(
            new Request(
              'https://library.cs-object.com/api/v1/sections/en/ub/tables/nonexistent',
            ),
          );
          expect(badMode.status).toBe(404);

          const unsupportedMode = await gateway.GET(
            new Request(
              'https://library.cs-object.com/api/v1/sections/en/ehs-hf/tables/beam-check',
            ),
          );
          expect(unsupportedMode.status).toBe(400);

          const invalidBasis = await gateway.GET(
            new Request(
              'https://library.cs-object.com/api/v1/sections/en/ipe/tables/bending-ltb?basis=fr',
            ),
          );
          expect(invalidBasis.status).toBe(400);

          const duplicateBasis = await gateway.GET(
            new Request(
              'https://library.cs-object.com/api/v1/sections/en/ipe/tables/bending-ltb?basis=cen&basis=de',
            ),
          );
          expect(duplicateBasis.status).toBe(400);

          const geometryOverride = await gateway.GET(
            new Request(
              'https://library.cs-object.com/api/v1/sections/en/ub/tables/bending-ltb?section_depth=500.0',
            ),
          );
          expect(geometryOverride.status).toBe(400);

          // 6. Vercel `:path*` rewrite parameter injection regression:
          //    Vercel appends `&path=<matched>` (or repeated `&path=<seg>`) alongside `__prefix` & `__route`.
          //    Both `/reports/:id/runs/resolve` and `/sections/:catalog/:series/tables/:mode` must succeed,
          //    while genuine bogus `?path=...` values must still return 400 Unknown input path.
          const rewrittenTableSinglePath = await gateway.GET(
            new Request(
              'https://library.cs-object.com/api/gateway?__prefix=/api/v1&__route=/sections/en/rhs-hf/tables/properties&basis=cen&path=sections/en/rhs-hf/tables/properties',
              { headers: { 'x-forwarded-for': '203.0.113.31' } },
            ),
          );
          expect(rewrittenTableSinglePath.status).toBe(200);
          const rewrittenTableBody = (await rewrittenTableSinglePath.json()) as {
            reportId: string;
            rows: unknown[];
          };
          expect(rewrittenTableBody.reportId).toBe('en1993-rhs');
          expect(rewrittenTableBody.rows.length).toBeGreaterThan(0);

          const rewrittenTableSegmentedPath = await gateway.GET(
            new Request(
              'https://library.cs-object.com/api/gateway?__prefix=/api/v1&__route=/sections/en/rhs-hf/tables/properties&basis=de&path=sections&path=en&path=rhs-hf&path=tables&path=properties',
              { headers: { 'x-forwarded-for': '203.0.113.32' } },
            ),
          );
          expect(rewrittenTableSegmentedPath.status).toBe(200);

          const rewrittenResolveDe = await gateway.GET(
            new Request(
              'https://library.cs-object.com/api/gateway?__prefix=/api&__route=/reports/en1993-welded-i-shear-web/runs/resolve&gamma_m1=1.1&path=reports/en1993-welded-i-shear-web/runs/resolve',
              { headers: { 'x-forwarded-for': '203.0.113.33' } },
            ),
          );
          expect(rewrittenResolveDe.status).toBe(200);
          const rewrittenResolveDeBody = (await rewrittenResolveDe.json()) as {
            outputs: Record<string, number>;
          };
          expect(
            rewrittenResolveDeBody.outputs.transverse_force_resistance,
          ).toBeGreaterThan(0);

          const rewrittenResolveSegmented = await gateway.GET(
            new Request(
              'https://library.cs-object.com/api/gateway?__prefix=/api&__route=/reports/en1993-welded-i-shear-web/runs/resolve&eta=1.0&path=reports&path=en1993-welded-i-shear-web&path=runs&path=resolve',
              { headers: { 'x-forwarded-for': '203.0.113.34' } },
            ),
          );
          expect(rewrittenResolveSegmented.status).toBe(200);

          const bogusDirectPath = await gateway.GET(
            new Request(
              'https://library.cs-object.com/api/reports/en1993-welded-i-shear-web/runs/resolve?path=999',
              { headers: { 'x-forwarded-for': '203.0.113.35' } },
            ),
          );
          expect(bogusDirectPath.status).toBe(400);

          const bogusRewrittenPath = await gateway.GET(
            new Request(
              'https://library.cs-object.com/api/gateway?__prefix=/api&__route=/reports/en1993-welded-i-shear-web/runs/resolve&path=999&path=reports/en1993-welded-i-shear-web/runs/resolve',
              { headers: { 'x-forwarded-for': '203.0.113.36' } },
            ),
          );
          expect(bogusRewrittenPath.status).toBe(400);

          const bogusTablePath = await gateway.GET(
            new Request(
              'https://library.cs-object.com/api/gateway?__prefix=/api/v1&__route=/sections/en/rhs-hf/tables/properties&path=999',
              { headers: { 'x-forwarded-for': '203.0.113.37' } },
            ),
          );
          expect(bogusTablePath.status).toBe(400);
        } finally {
          process.env.CSO_PYTHON_INTERNAL_URL = prevUrl;
          process.env.CSO_INTERNAL_SECRET = prevSecret;
          await spy.close();
        }
      },
      60_000,
    );
  },
);

function startLibraryDevServer(): Promise<{
  readonly origin: string;
  stop(): Promise<void>;
}> {
  return new Promise((resolveStart, rejectStart) => {
    const child: ChildProcess = spawn(
      process.execPath,
      [join(libraryDir, 'scripts/dev.ts'), '--port', '0'],
      {
        cwd: libraryDir,
        env: { ...process.env },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    let stdout = '';
    let stderr = '';
    let settled = false;
    const stop = async () => {
      if (child.exitCode === null && !child.killed) {
        child.kill('SIGTERM');
        await new Promise<void>((res) => {
          const timer = setTimeout(() => {
            child.kill('SIGKILL');
            res();
          }, 5000);
          child.once('exit', () => {
            clearTimeout(timer);
            res();
          });
        });
      }
    };
    const timeout = setTimeout(() => {
      if (!settled) {
        settled = true;
        void stop();
        rejectStart(
          new Error(
            `Library dev server timed out.\nstdout: ${stdout}\nstderr: ${stderr}`,
          ),
        );
      }
    }, 60_000);

    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.stdout?.on('data', (chunk: string) => {
      stdout += chunk;
      const match = /CSO dev (http:\/\/127\.0\.0\.1:\d+)/.exec(stdout);
      if (match?.[1] && !settled) {
        settled = true;
        clearTimeout(timeout);
        resolveStart({ origin: match[1], stop });
      }
    });
    child.once('exit', (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timeout);
        rejectStart(
          new Error(
            `Library dev server exited (${code}).\nstdout: ${stdout}\nstderr: ${stderr}`,
          ),
        );
      }
    });
  });
}

describe('live browser caching across sheets and Option A Series Tables (Playwright)', () => {
  test('browser uses GET /runs/resolve + Option A GET /sections/en/{series}/tables/{mode} and makes zero repeat network requests when switching sheets, bases, or round-tripping tables', {
    timeout: 120_000,
  }, async () => {
    const server = await startLibraryDevServer();
    const browser = await chromium.launch();
    try {
      const context = await browser.newContext({
        viewport: { width: 1366, height: 900 },
      });
      const page = await context.newPage();
      const pageErrors: string[] = [];
      page.on('pageerror', (err) => pageErrors.push(err.message));
      page.on('console', (msg) => {
        if (msg.type() === 'error') pageErrors.push(msg.text());
      });

      const apiRequests: { method: string; path: string }[] = [];
      page.on('request', (req) => {
        const url = new URL(req.url());
        if (url.pathname.startsWith('/api/')) {
          apiRequests.push({
            method: req.method(),
            path: `${url.pathname}${url.search}`,
          });
        }
      });

      // 1. Open Sheet A (/geometry/sections/square) -> uses GET /runs/resolve
      await page.goto(`${server.origin}/geometry/sections/square`, {
        waitUntil: 'domcontentloaded',
      });
      await page
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      expect(
        apiRequests.some(
          (r) =>
            r.method === 'GET' &&
            r.path.includes(
              '/api/reports/square-section-properties/runs/resolve',
            ),
        ),
      ).toBe(true);

      // 2. Switch to Sheet B (/geometry/sections/rectangle) via sidebar link
      await page
        .locator('a[href="/geometry/sections/rectangle"]')
        .first()
        .click();
      await page
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });

      // 3. Switch BACK to Sheet A (/geometry/sections/square) -> ZERO network requests!
      apiRequests.length = 0;
      await page.locator('a[href="/geometry/sections/square"]').first().click();
      await page
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 10_000 });
      await page.waitForTimeout(250);
      expect(apiRequests).toEqual([]);

      // 4. Open Series Tables -> uses single-hop Option A GET /api/v1/sections/en/ipe/tables/properties
      apiRequests.length = 0;
      const tablesRailLink = page.getByRole('link', {
        name: /Series Tables \(EN 1993\)/,
      });
      await tablesRailLink.click();
      await page.getByRole('link', { name: /IPE 300/ }).waitFor({
        timeout: 30_000,
      });
      expect(
        apiRequests.some(
          (r) =>
            r.method === 'GET' &&
            r.path === '/api/v1/sections/en/ipe/tables/properties',
        ),
      ).toBe(true);
      expect(apiRequests.some((r) => r.path.includes('/calculate/batch'))).toBe(
        false,
      );

      // 5. Drill down into IPE 300 -> opens canonical sheet via GET /runs/resolve?
      apiRequests.length = 0;
      await page.getByRole('link', { name: /IPE 300/ }).click();
      await page
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 30_000 });
      expect(
        apiRequests.some(
          (r) => r.method === 'GET' && r.path.includes('/runs/resolve?'),
        ),
      ).toBe(true);

      // 6. Back to IPE Table -> 0 network requests; drill down into IPE 300 again -> 0 network requests!
      apiRequests.length = 0;
      await page
        .locator('[data-slot="back-to-table-link"]', {
          hasText: '← Back to IPE Properties Table',
        })
        .click();
      await page.getByRole('link', { name: /IPE 300/ }).waitFor({
        timeout: 10_000,
      });
      await page.getByRole('link', { name: /IPE 300/ }).click();
      await page
        .getByRole('status')
        .filter({ hasText: 'Report ready' })
        .waitFor({ timeout: 10_000 });
      await page.waitForTimeout(250);
      expect(apiRequests).toEqual([]);
      expect(pageErrors).toEqual([]);

      // 7. Dev server Option A table endpoints emit series.links matching the requested prefix (/api/v1 vs /api)
      const devV1TableRes = await fetch(
        `${server.origin}/api/v1/sections/en/ipe/tables/properties`,
      );
      expect(devV1TableRes.status).toBe(200);
      const devV1TableBody = (await devV1TableRes.json()) as {
        series: { links: { self: string; catalog: string } };
      };
      expect(devV1TableBody.series.links).toEqual({
        self: '/api/v1/sections/en/ipe',
        catalog: '/api/v1/sections/en',
      });

      const devCompatTableRes = await fetch(
        `${server.origin}/api/sections/en/ipe/tables/properties`,
      );
      expect(devCompatTableRes.status).toBe(200);
      const devCompatTableBody = (await devCompatTableRes.json()) as {
        series: { links: { self: string; catalog: string } };
      };
      expect(devCompatTableBody.series.links).toEqual({
        self: '/api/sections/en/ipe',
        catalog: '/api/sections/en',
      });
    } finally {
      await browser.close();
      await server.stop();
    }
  });
});
