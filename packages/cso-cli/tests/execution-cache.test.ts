import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CalculationDefinition } from '@cs-object/core';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { type BatchWorkerSpawner, executeDevBatch } from '../src/dev-batch.ts';
import { parseDevBatchRequest } from '../src/dev-http.ts';
import { startManifestDevServer } from '../src/dev-manifest.ts';
import { createDevRuntime } from '../src/dev-runtime.ts';
import {
  buildCanonicalExecutionKey,
  type CacheOutcome,
  canonicalizeNumericToken,
  createVerifiedRowCache,
  deterministicRunId,
  formatCacheStatusHeader,
  parseDevQueryInputs,
  resolveCanonicalInputs,
} from '../src/execution-cache.ts';
import * as pdfRenderer from '../src/pdf-rendering.ts';
import * as pythonProcess from '../src/python-process.ts';

const pythonExecutable = process.env.PYTHON?.trim() || 'python3';
const hasCsoPython =
  spawnSync(pythonExecutable, ['-I', '-m', 'cso_python', '--help'], {
    stdio: 'ignore',
  }).status === 0;

const sampleDefinition: CalculationDefinition = {
  version: '1',
  fingerprint: 'f'.repeat(64),
  entryModuleId: 'sample.cso.py',
  entrySourceHash: 'a'.repeat(64),
  sourceManifest: [{ moduleId: 'sample.cso.py', sha256: 'a'.repeat(64) }],
  sourceClosureHash: 'b'.repeat(64),
  function: 'area',
  inputs: [
    {
      name: 'width',
      glyph: 'w',
      description: 'Width',
      unit: 'mm',
      numericType: 'float',
      default: 10,
      defaultNumericKind: 'float',
      bounds: { gt: 0 },
    },
    {
      name: 'height',
      glyph: 'h',
      description: 'Height',
      unit: 'mm',
      numericType: 'float',
      default: 20,
      defaultNumericKind: 'float',
      bounds: { gt: 0 },
    },
    {
      name: 'count',
      glyph: 'n',
      description: 'Count',
      unit: '-',
      numericType: 'int',
      default: 1,
      defaultNumericKind: 'int',
      choices: [
        { value: 1, label: 'Single' },
        { value: 2, label: 'Double' },
      ],
    },
  ],
  outputs: [
    {
      name: 'area',
      glyph: 'A',
      description: 'Area',
      unit: 'mm^2',
      numericType: 'float',
    },
    {
      name: 'perimeter',
      glyph: 'P',
      description: 'Perimeter',
      unit: 'mm',
      numericType: 'float',
    },
  ],
};

const tempDirs: string[] = [];
const openServers: { close(): Promise<void> }[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  while (openServers.length > 0) {
    const server = openServers.pop();
    if (server) await server.close();
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe('canonical execution keys and query parsing', () => {
  test('normalizes omitted defaults, float spellings, signed zero, and preserves ADR-0005 int/float kind', () => {
    expect(canonicalizeNumericToken(-0, 'int')).toBe('0');
    expect(canonicalizeNumericToken(-0, 'float')).toBe('-0.0');
    expect(canonicalizeNumericToken(100, 'float')).toBe('100.0');
    expect(canonicalizeNumericToken(100, 'int')).toBe('100');
    expect(() => canonicalizeNumericToken(Number.NaN, 'float')).toThrow(
      /finite/,
    );
    expect(() =>
      canonicalizeNumericToken(Number.POSITIVE_INFINITY, 'float'),
    ).toThrow(/finite/);
    expect(() => canonicalizeNumericToken(1.5, 'int')).toThrow(/safe integer/);

    const omitted = resolveCanonicalInputs(sampleDefinition, {});
    const explicit = resolveCanonicalInputs(
      sampleDefinition,
      { width: 10, height: 20, count: 1 },
      { width: '10.00', height: '2e1', count: '1' },
    );
    expect(explicit.signature).toBe(omitted.signature);
    expect(omitted.canonicalTokens).toEqual({
      count: '1',
      height: '20.0',
      width: '10.0',
    });

    // ADR-0005: int literal 10 vs float literal 10.0 for a float param stay distinct
    const intLiteral = resolveCanonicalInputs(
      sampleDefinition,
      { width: 10 },
      { width: '10' },
    );
    const floatLiteral = resolveCanonicalInputs(
      sampleDefinition,
      { width: 10 },
      { width: '10.0' },
    );
    expect(intLiteral.signature).not.toBe(floatLiteral.signature);
  });

  test('produces deterministic UUIDv5 run IDs invalidated by sourceClosureHash, runtimeVersion, or inputs', () => {
    const baseSig = resolveCanonicalInputs(sampleDefinition, {}).signature;
    const altSig = resolveCanonicalInputs(
      sampleDefinition,
      { width: 15 },
      { width: '15.0' },
    ).signature;

    const id1 = deterministicRunId({
      scopeId: 'sample',
      sourceClosureHash: 'b'.repeat(64),
      runtimeVersion: 'py-1.2.0+core-1.2.0',
      canonicalInputSignature: baseSig,
    });
    const id2 = deterministicRunId({
      scopeId: 'sample',
      sourceClosureHash: 'b'.repeat(64),
      runtimeVersion: 'py-1.2.0+core-1.2.0',
      canonicalInputSignature: baseSig,
    });
    const idChangedSource = deterministicRunId({
      scopeId: 'sample',
      sourceClosureHash: 'c'.repeat(64),
      runtimeVersion: 'py-1.2.0+core-1.2.0',
      canonicalInputSignature: baseSig,
    });
    const idChangedRuntime = deterministicRunId({
      scopeId: 'sample',
      sourceClosureHash: 'b'.repeat(64),
      runtimeVersion: 'py-1.3.0+core-1.2.0',
      canonicalInputSignature: baseSig,
    });
    const idChangedInputs = deterministicRunId({
      scopeId: 'sample',
      sourceClosureHash: 'b'.repeat(64),
      runtimeVersion: 'py-1.2.0+core-1.2.0',
      canonicalInputSignature: altSig,
    });
    const idWithRefA = deterministicRunId({
      scopeId: 'sample',
      sourceClosureHash: 'b'.repeat(64),
      runtimeVersion: 'py-1.2.0+core-1.2.0',
      canonicalInputSignature: baseSig,
      referenceHash: '1'.repeat(64),
    });
    const idWithRefB = deterministicRunId({
      scopeId: 'sample',
      sourceClosureHash: 'b'.repeat(64),
      runtimeVersion: 'py-1.2.0+core-1.2.0',
      canonicalInputSignature: baseSig,
      referenceHash: '2'.repeat(64),
    });

    expect(id1).toBe(id2);
    expect(id1).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(idChangedSource).not.toBe(id1);
    expect(idChangedRuntime).not.toBe(id1);
    expect(idChangedInputs).not.toBe(id1);
    expect(idWithRefA).not.toBe(id1);
    expect(idWithRefB).not.toBe(id1);
    expect(idWithRefB).not.toBe(idWithRefA);
  });

  test('formats RFC 9211 Cache-Status headers accurately', () => {
    expect(formatCacheStatusHeader('hit')).toBe('cso; hit');
    expect(formatCacheStatusHeader('precomputed')).toBe(
      'cso; hit; detail="precomputed"',
    );
    expect(formatCacheStatusHeader('partial')).toBe(
      'cso; fwd=miss; detail="partial"',
    );
    expect(formatCacheStatusHeader('miss')).toBe('cso; fwd=miss');
  });

  test('parses strict query inputs and rejects duplicates, unknown names, bounds/choices violations, and missing required inputs', () => {
    const valid = parseDevQueryInputs(
      new URLSearchParams('width=12.5&count=2&__prefix=/api/v1&__route=/x'),
      sampleDefinition,
      { ignoreParams: new Set(['__prefix', '__route']) },
    );
    expect(valid).toEqual({
      inputs: { width: 12.5, count: 2 },
      inputTokens: { width: '12.5', count: '2' },
    });

    expect(() =>
      parseDevQueryInputs(
        new URLSearchParams('width=10.0&width=12.0'),
        sampleDefinition,
      ),
    ).toThrow(/Duplicate input width/);
    expect(() =>
      parseDevQueryInputs(new URLSearchParams('unknown=1'), sampleDefinition),
    ).toThrow(/Unknown input unknown/);
    expect(() =>
      parseDevQueryInputs(new URLSearchParams('count=1.0'), sampleDefinition),
    ).toThrow(/integer token/);
    expect(() =>
      parseDevQueryInputs(new URLSearchParams('count=1.5'), sampleDefinition),
    ).toThrow(/safe integer/);
    expect(() =>
      parseDevQueryInputs(new URLSearchParams('count=3'), sampleDefinition),
    ).toThrow(/must be one of/);
    expect(() =>
      parseDevQueryInputs(new URLSearchParams('width=-5.0'), sampleDefinition),
    ).toThrow(/must satisfy/);
    expect(() =>
      parseDevQueryInputs(new URLSearchParams('width=NaN'), sampleDefinition),
    ).toThrow(/finite/);
    expect(() =>
      parseDevQueryInputs(
        new URLSearchParams('width=Infinity'),
        sampleDefinition,
      ),
    ).toThrow(/finite/);
    expect(() =>
      parseDevQueryInputs(
        new URLSearchParams('width=9007199254740993'),
        sampleDefinition,
      ),
    ).toThrow(/safe integer range/);

    const requiredDef: CalculationDefinition = {
      ...sampleDefinition,
      inputs: [
        {
          name: 'req',
          glyph: 'r',
          description: 'Required',
          unit: 'mm',
          numericType: 'float',
        },
      ],
    };
    expect(() =>
      parseDevQueryInputs(new URLSearchParams(''), requiredDef),
    ).toThrow(/Missing input req/);
  });

  test('enforces bounded LRU eviction and TTL expiration in createVerifiedRowCache', () => {
    vi.useFakeTimers();
    try {
      const cache = createVerifiedRowCache({ maxEntries: 2, ttlMs: 1_000 });
      cache.set('k1', { outputs: { a: 1 }, matchedReference: false });
      cache.set('k2', { outputs: { a: 2 }, matchedReference: false });
      // Refresh k1 recency so k2 becomes LRU.
      expect(cache.get('k1')?.outputs.a).toBe(1);
      cache.set('k3', { outputs: { a: 3 }, matchedReference: false });
      expect(cache.get('k2')).toBeUndefined();
      expect(cache.get('k1')?.outputs.a).toBe(1);
      expect(cache.get('k3')?.outputs.a).toBe(3);

      vi.advanceTimersByTime(1_001);
      expect(cache.get('k1')).toBeUndefined();
      expect(cache.size).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('manifest dev server execution caching and GET /runs/resolve', () => {
  const leafCalculation = `from typing import Annotated
from cso_python import calculation, section, symbol

@calculation(id="rect_area", title="Cached Rectangle")
@section(title="Geometry", root=True)
def rect_area(
    width: Annotated[float, symbol(glyph="w_{rect}", description="Width", unit="m")] = 2.0,
    height: Annotated[float, symbol(glyph="h_{rect}", description="Height", unit="m")] = 3.0,
):
    area: Annotated[float, symbol(glyph="A_{rect}", description="Area", unit="m^2")] = width * height
    perimeter: Annotated[float, symbol(glyph="P_{rect}", description="Perimeter", unit="m")] = 2.0 * (width + height)
    return {"area": area, "perimeter": perimeter}
`;

  function createTempProject() {
    const dir = mkdtempSync(join(tmpdir(), 'cso-cache-test-'));
    tempDirs.push(dir);
    const calcPath = join(dir, 'rect.cso.py');
    const manifestPath = join(dir, 'reports.json');
    writeFileSync(calcPath, leafCalculation, 'utf8');
    writeFileSync(
      manifestPath,
      JSON.stringify([
        {
          id: 'rect-area',
          title: 'Cached Rectangle',
          source: 'rect.cso.py',
          function: 'rect_area',
        },
      ]),
      'utf8',
    );
    return { dir, calcPath, manifestPath };
  }

  test.skipIf(!hasCsoPython)(
    'deduplicates calculate, batch rows, GET /runs/resolve, and POST /runs and invalidates on source edit',
    async () => {
      const project = createTempProject();
      const processSpy = vi.spyOn(pythonProcess, 'runPythonProcessAsync');
      const batchSpy = vi.spyOn(pythonProcess, 'runPythonNdjsonStream');

      const server = await startManifestDevServer({
        manifestPath: project.manifestPath,
        port: 0,
        watch: false,
      });
      openServers.push(server);

      const clearSpies = () => {
        const execCalls = processSpy.mock.calls.filter(
          ([req]) => req.command === 'execute',
        ).length;
        const batchPayloads = batchSpy.mock.calls.map(
          ([req]) =>
            JSON.parse(
              typeof req.stdinPayload === 'string'
                ? req.stdinPayload
                : req.stdinPayload.toString('utf8'),
            ) as { rows: { row: number }[] },
        );
        processSpy.mockClear();
        batchSpy.mockClear();
        return { execCalls, batchPayloads };
      };

      // 1. Batch with duplicate row [5.0, 4.0] runs Python for 2 unique rows, not 3.
      clearSpies();
      const batch1Res = await fetch(
        `${server.origin}/api/reports/rect-area/calculate/batch`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{"columns":["width","height"],"rows":[[5.0,4.0],[6.0,4.0],[5.0,4.0]],"outputs":["area"]}',
        },
      );
      expect(batch1Res.status).toBe(200);
      expect(batch1Res.headers.get('cache-status')).toBe(
        'cso; fwd=miss; detail="partial"',
      );
      const batch1 = (await batch1Res.json()) as {
        rows: number[][];
        summary: { succeeded: number };
      };
      expect(batch1.rows).toEqual([[20], [24], [20]]);
      expect(batch1.summary.succeeded).toBe(3);
      const afterBatch1 = clearSpies();
      expect(afterBatch1.batchPayloads).toHaveLength(1);
      expect(afterBatch1.batchPayloads[0]?.rows).toHaveLength(2);

      // 2. Full cache hit on a DIFFERENT output column subset ('perimeter') skips Python completely.
      const batch2Res = await fetch(
        `${server.origin}/api/reports/rect-area/calculate/batch`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{"columns":["width","height"],"rows":[[6.0,4.0],[5.0,4.0]],"outputs":["perimeter","area"]}',
        },
      );
      expect(batch2Res.status).toBe(200);
      expect(batch2Res.headers.get('cache-status')).toBe('cso; hit');
      const batch2 = (await batch2Res.json()) as { rows: number[][] };
      expect(batch2.rows).toEqual([
        [20, 24],
        [18, 20],
      ]);
      expect(clearSpies().batchPayloads).toHaveLength(0);

      // 3. Partial overlap batch dispatches ONLY the 1 uncached row [7.0, 4.0].
      const batch3Res = await fetch(
        `${server.origin}/api/reports/rect-area/calculate/batch`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{"columns":["width","height"],"rows":[[5.0,4.0],[7.0,4.0]]}',
        },
      );
      expect(batch3Res.status).toBe(200);
      expect(batch3Res.headers.get('cache-status')).toBe(
        'cso; fwd=miss; detail="partial"',
      );
      const batch3 = (await batch3Res.json()) as { rows: number[][] };
      expect(batch3.rows).toEqual([
        [20, 18],
        [28, 22],
      ]);
      const afterBatch3 = clearSpies();
      expect(afterBatch3.batchPayloads).toHaveLength(1);
      expect(afterBatch3.batchPayloads[0]?.rows).toHaveLength(1);

      // 4. POST /calculate hits the verified row warmed by batch3 (0 Python executes!).
      const calcHitRes = await fetch(
        `${server.origin}/api/reports/rect-area/calculate`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{"inputs":{"width":7.0,"height":4.0}}',
        },
      );
      expect(calcHitRes.status).toBe(200);
      expect(calcHitRes.headers.get('cache-status')).toBe('cso; hit');
      expect(await calcHitRes.json()).toEqual({ area: 28, perimeter: 22 });
      expect(clearSpies().execCalls).toBe(0);

      // 5. GET /runs/resolve creates a deterministic run; repeat GET and POST /runs both hit cache with same runId!
      const resolve1Res = await fetch(
        `${server.origin}/api/reports/rect-area/runs/resolve?width=8.0`,
      );
      expect(resolve1Res.status).toBe(200);
      expect(resolve1Res.headers.get('cache-status')).toBe('cso; fwd=miss');
      const resolve1 = (await resolve1Res.json()) as {
        id: string;
        outputs: Record<string, number>;
        html: string;
      };
      expect(resolve1.outputs).toEqual({ area: 24, perimeter: 22 });
      expect(clearSpies().execCalls).toBe(1);

      // Equivalent explicit default + extra float zero ('8.00' & default height=3.0) hits the exact same run!
      const postRunRes = await fetch(
        `${server.origin}/api/reports/rect-area/runs`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{"inputs":{"width":8.00,"height":3.0}}',
        },
      );
      expect(postRunRes.status).toBe(201);
      expect(postRunRes.headers.get('cache-status')).toBe('cso; hit');
      const postRun = (await postRunRes.json()) as { id: string; html: string };
      expect(postRun.id).toBe(resolve1.id);
      expect(postRun.html).toBe(resolve1.html);
      expect(clearSpies().execCalls).toBe(0);

      // 6. Editing the source changes sourceClosureHash -> automatic cache invalidation!
      writeFileSync(
        project.calcPath,
        leafCalculation.replace('width * height', 'width * height * 10.0'),
        'utf8',
      );
      const afterEditRes = await fetch(
        `${server.origin}/api/reports/rect-area/runs/resolve?width=8.0`,
      );
      expect(afterEditRes.status).toBe(200);
      expect(afterEditRes.headers.get('cache-status')).toBe('cso; fwd=miss');
      const afterEdit = (await afterEditRes.json()) as {
        id: string;
        outputs: Record<string, number>;
      };
      expect(afterEdit.outputs.area).toBe(240);
      expect(afterEdit.id).not.toBe(resolve1.id);
      expect(clearSpies().execCalls).toBe(1);
    },
  );

  test.skipIf(!hasCsoPython)(
    'preserves previously retained runs when a subsequent oversized run returns 413',
    async () => {
      const project = createTempProject();
      const referencePath = join(project.dir, 'reference.json');
      const smallReference = '{"referenceVersion":"1","cases":[]}\n';
      writeFileSync(referencePath, smallReference, 'utf8');

      const runtime = createDevRuntime(
        {
          sourcePath: project.calcPath,
          functionName: 'rect_area',
          referencePath,
        },
        {
          maximumRuns: 2,
          maximumBytes: 512 * 1024,
          maximumAgeMs: 60_000,
        },
      );
      openServers.push(runtime);

      const definition = await runtime.definition();
      const first = await runtime.createRun({ definition, inputs: {} });
      const firstHtml = runtime.html(first.id).toString('utf8');
      expect(firstHtml).toContain('Cached Rectangle');

      // Oversized reference edit changes referenceHash and exceeds maximumBytes -> 413 without deleting first run.
      writeFileSync(
        referencePath,
        smallReference + ' '.repeat(512 * 1024),
        'utf8',
      );
      await expect(
        runtime.createRun({ definition, inputs: {} }),
      ).rejects.toMatchObject({ status: 413 });

      expect(runtime.html(first.id).toString('utf8')).toBe(firstHtml);
      expect(runtime.summary(first.id).id).toBe(first.id);
    },
  );

  test.skipIf(!hasCsoPython)(
    're-executes and replaces a retained run whose PDF rendering previously failed',
    async () => {
      const project = createTempProject();
      const renderSpy = vi.spyOn(pdfRenderer, 'renderPreparedPdf');

      const runtime = createDevRuntime({
        sourcePath: project.calcPath,
        functionName: 'rect_area',
      });
      openServers.push(runtime);

      const definition = await runtime.definition();
      const firstStatuses: CacheOutcome[] = [];
      const first = await runtime.createRun({
        definition,
        inputs: {},
        onCacheStatus: (status) => firstStatuses.push(status),
      });
      expect(firstStatuses).toEqual(['miss']);

      renderSpy.mockRejectedValueOnce(new Error('Synthetic PDF failure'));
      await expect(runtime.pdf(first.id)).rejects.toMatchObject({
        status: 422,
        message: 'Synthetic PDF failure',
      });

      // Repeating createRun after PDF failure must bypass the failed cached run and reset pdf state to pending.
      const retryStatuses: CacheOutcome[] = [];
      const retried = await runtime.createRun({
        definition,
        inputs: {},
        onCacheStatus: (status) => retryStatuses.push(status),
      });
      expect(retryStatuses).toEqual(['miss']);
      expect(retried.id).toBe(first.id);

      renderSpy.mockResolvedValueOnce({
        pdf: Buffer.from('%PDF-recovered'),
        presentation: [],
      });
      const recovered = await runtime.pdf(retried.id);
      expect(recovered.bytes.toString('utf8')).toBe('%PDF-recovered');
    },
  );

  test('does not pollute verified rowCache when batch stream fails verification or drifts', async () => {
    const cache = createVerifiedRowCache();
    const request = parseDevBatchRequest(
      '{"columns":["width","height"],"rows":[[10.0,20.0]]}',
      sampleDefinition,
    );
    const driftedWorker: BatchWorkerSpawner = async ({ onLine }) => {
      onLine(
        JSON.stringify({
          kind: 'header',
          sourceClosureHash: 'f'.repeat(64),
        }),
      );
      return { pid: 0, stderr: Buffer.alloc(0), status: 0, signal: null };
    };
    let status: CacheOutcome | undefined;
    await expect(
      executeDevBatch({
        sourcePath: 'sample.cso.py',
        functionName: 'area',
        definition: sampleDefinition,
        request,
        rowCache: cache,
        cacheScopeId: 'sample',
        onCacheStatus: (s) => {
          status = s;
        },
        spawnBatchWorker: driftedWorker,
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(cache.size).toBe(0);
    expect(status).toBeUndefined();
    expect(
      buildCanonicalExecutionKey({
        scopeId: 'sample',
        sourceClosureHash: sampleDefinition.sourceClosureHash,
        canonicalInputSignature: '[]',
      }),
    ).toBeTruthy();
  });
});
