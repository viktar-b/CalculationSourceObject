import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { type IncomingHttpHeaders, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  CalculationDefinitionSchema,
  CatalogReportListSchema,
  RunStepsSchema,
  sourceClosureHash,
} from '@cs-object/core';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { calcCommand } from '../src/calc.ts';
import {
  loadReportManifest,
  startManifestDevServer,
} from '../src/dev-manifest.ts';
import { createDevRuntime } from '../src/dev-runtime.ts';
import { parseDevArgs, startDevServer } from '../src/dev-server.ts';
import * as pdfRenderer from '../src/pdf-rendering.ts';
import * as pythonProcess from '../src/python-process.ts';

const pythonExecutable = process.env.PYTHON?.trim() || 'python3';
const hasCsoPython =
  spawnSync(pythonExecutable, ['-I', '-m', 'cso_python', '--help'], {
    stdio: 'ignore',
  }).status === 0;

const leafCalculation = `from typing import Annotated
from cso_python import calculation, section, symbol

@calculation(id="area", title="Rectangle area")
@section(title="Rectangle", root=True)
def calculate(
    width: Annotated[float, symbol(glyph="w_{rect}", description="Width", unit="m")] = 2.0,
    height: Annotated[float, symbol(glyph="h_{rect}", description="Height", unit="m")] = 3.0,
):
    area: Annotated[float, symbol(glyph="A_{rect}", description="Area", unit="m^2")] = width * height
    return {"area": area}
`;

const composedCalculation = `from typing import Annotated
from cso_python import calculation, section, symbol
from _cso_bindings.area import calculate as area_calc

@calculation(id="volume", title="Prism volume")
@section(title="Prism", root=True)
def calculate(
    width: Annotated[float, symbol(glyph="w_{prism}", description="Width", unit="m")] = 2.0,
    height: Annotated[float, symbol(glyph="h_{prism}", description="Height", unit="m")] = 3.0,
    length: Annotated[float, symbol(glyph="L_{prism}", description="Length", unit="m")] = 4.0,
):
    base = area_calc(width=width, height=height)
    base_area: Annotated[float, symbol(glyph="A_{base}", description="Base area", unit="m^2")] = base["area"]
    volume: Annotated[float, symbol(glyph="V_{prism}", description="Volume", unit="m^3")] = base_area * length
    return {"volume": volume}
`;

const brokenCalculation = 'def calculate(:\n    pass\n';

const cleanupDirs: string[] = [];
const activeServers: { close: () => Promise<void> }[] = [];

function makeTempDir(prefix = 'cso-dev-manifest-'): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  cleanupDirs.push(dir);
  return dir;
}

function trackServer<T extends { close: () => Promise<void> }>(server: T): T {
  activeServers.push(server);
  return server;
}

afterEach(async () => {
  vi.restoreAllMocks();
  for (const server of activeServers.splice(0)) {
    await server.close();
  }
  for (const dir of cleanupDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function createSyntheticProject(options?: {
  readonly includeBroken?: boolean;
  readonly includeReference?: boolean;
}) {
  const dir = makeTempDir();
  const calcsDir = join(dir, 'calculations');
  mkdirSync(calcsDir, { recursive: true });
  const areaPath = join(calcsDir, 'area.cso.py');
  const volumePath = join(calcsDir, 'volume.cso.py');
  writeFileSync(areaPath, leafCalculation);
  writeFileSync(volumePath, composedCalculation);

  const manifestEntries: Record<string, unknown>[] = [
    {
      id: 'rect-area',
      title: 'Rectangle area',
      source: 'calculations/area.cso.py',
      function: 'calculate',
      group: 'Geometry · Basic',
      description: 'Computes the area of a rectangle from width and height.',
      standards: ['ISO 80000-3'],
      tags: ['geometry', 'area'],
      kind: 'shared',
    },
    {
      id: 'prism-volume',
      title: 'Prism volume',
      source: 'calculations/volume.cso.py',
      function: 'calculate',
      projectRoot: 'calculations',
      group: 'Geometry · Composed',
      description: 'Computes prism volume from base area and length.',
      standards: ['ISO 80000-3', 'EN 1990'],
      tags: ['geometry', 'volume', 'composed'],
      kind: 'report',
    },
  ];

  if (options?.includeReference) {
    const refPath = join(calcsDir, 'area.reference.json');
    writeFileSync(refPath, '{"referenceVersion":"1","cases":[]}\n');
    manifestEntries[0].reference = 'calculations/area.reference.json';
  }

  if (options?.includeBroken) {
    const brokenDir = join(dir, 'broken');
    mkdirSync(brokenDir, { recursive: true });
    writeFileSync(join(brokenDir, 'syntax_error.cso.py'), brokenCalculation);
    manifestEntries.push({
      id: 'broken-report',
      title: 'Broken calculation',
      source: 'broken/syntax_error.cso.py',
      function: 'calculate',
      group: 'Diagnostics',
      kind: 'report',
    });
  }

  const manifestPath = join(dir, 'reports.json');
  writeFileSync(manifestPath, `${JSON.stringify(manifestEntries, null, 2)}\n`);
  return { dir, calcsDir, areaPath, volumePath, manifestPath };
}

async function openSseStream(origin: string) {
  return new Promise<{
    statusCode: number | undefined;
    headers: IncomingHttpHeaders;
    waitForChunk: (
      predicate: (accumulated: string) => boolean,
      timeoutMs?: number,
    ) => Promise<string>;
    close: () => void;
  }>((resolveOpen, rejectOpen) => {
    const req = request(`${origin}/api/events`, (res) => {
      let buffer = '';
      const waiters: {
        predicate: (text: string) => boolean;
        resolve: (text: string) => void;
        reject: (err: Error) => void;
        timer: ReturnType<typeof setTimeout>;
      }[] = [];

      const flush = () => {
        for (let i = waiters.length - 1; i >= 0; i -= 1) {
          const waiter = waiters[i];
          if (waiter.predicate(buffer)) {
            clearTimeout(waiter.timer);
            waiters.splice(i, 1);
            waiter.resolve(buffer);
          }
        }
      };

      res.setEncoding('utf8');
      res.on('data', (chunk: string) => {
        buffer += chunk;
        flush();
      });

      const waitForChunk = (
        predicate: (accumulated: string) => boolean,
        timeoutMs = 5_000,
      ) => {
        if (predicate(buffer)) return Promise.resolve(buffer);
        return new Promise<string>((resolveWait, rejectWait) => {
          const timer = setTimeout(() => {
            const idx = waiters.findIndex((w) => w.resolve === resolveWait);
            if (idx >= 0) waiters.splice(idx, 1);
            rejectWait(
              new Error(
                `Timed out waiting for SSE chunk; received:\n${buffer}`,
              ),
            );
          }, timeoutMs);
          waiters.push({
            predicate,
            resolve: resolveWait,
            reject: rejectWait,
            timer,
          });
        });
      };

      resolveOpen({
        statusCode: res.statusCode,
        headers: res.headers,
        waitForChunk,
        close: () => {
          for (const waiter of waiters.splice(0)) {
            clearTimeout(waiter.timer);
          }
          res.destroy();
          req.destroy();
        },
      });
    });
    req.once('error', rejectOpen);
    req.end();
  });
}

describe('parseDevArgs manifest and single-file forms', () => {
  test('parses --manifest with defaults and optional flags in any order', () => {
    expect(parseDevArgs(['--manifest', 'reports.json'])).toEqual({
      manifestPath: resolve('reports.json'),
      port: 3000,
      watch: true,
    });
    expect(
      parseDevArgs([
        '--port',
        '0',
        '--no-watch',
        '--manifest',
        'proj/reports.json',
        '--timeout',
        '15',
        '--static',
        'dist',
      ]),
    ).toEqual({
      manifestPath: resolve('proj/reports.json'),
      port: 0,
      watch: false,
      executionTimeoutMs: 15_000,
      staticDir: resolve('dist'),
    });
  });

  test('preserves single-file parseDevArgs backwards compatibility', () => {
    expect(
      parseDevArgs([
        'report.cso.py',
        '--function',
        'calculate',
        '--project-root',
        'calcs',
        '--reference',
        'ref.json',
        '--port',
        '4123',
        '--timeout',
        '10',
      ]),
    ).toEqual({
      sourcePath: resolve('report.cso.py'),
      functionName: 'calculate',
      projectRoot: resolve('calcs'),
      referencePath: resolve('ref.json'),
      port: 4123,
      executionTimeoutMs: 10_000,
    });
  });

  test.each([
    [[]],
    [['--manifest']],
    [['--manifest', '--port', '3000']],
    [['--manifest', 'a.json', '--manifest', 'b.json']],
    [['--manifest', 'a.json', '--no-watch', '--no-watch']],
    [['--manifest', 'a.json', '--function', 'calculate']],
    [['--manifest', 'a.json', '--project-root', 'calcs']],
    [['--manifest', 'a.json', '--reference', 'ref.json']],
    [['report.cso.py', '--manifest', 'a.json']],
    [['report.cso.py', '--function', 'calculate', '--no-watch']],
    [['report.cso.py', '--function', 'calculate', '--static', 'dist']],
    [['--manifest', 'a.json', '--port', '70000']],
    [['--manifest', 'a.json', '--port', '-1']],
    [['--manifest', 'a.json', '--host', '0.0.0.0']],
    [['--manifest', 'a.json', '--static']],
    [['--no-watch']],
  ])('rejects invalid dev argument combination %j', (args) => {
    expect(() => parseDevArgs(args)).toThrow();
  });
});

describe('manifest containment and security validation', () => {
  test('rejects path traversal and symlink escapes for source, projectRoot, and reference', async () => {
    const root = makeTempDir('cso-manifest-security-');
    const outside = join(root, 'outside');
    const project = join(root, 'project');
    mkdirSync(outside, { recursive: true });
    mkdirSync(join(project, 'calculations'), { recursive: true });
    writeFileSync(join(outside, 'secret.cso.py'), leafCalculation);
    writeFileSync(join(outside, 'secret.json'), '{"referenceVersion":"1"}');
    writeFileSync(join(project, 'calculations', 'ok.cso.py'), leafCalculation);

    // Relative .. traversal in source
    const travSource = join(project, 'trav-source.json');
    writeFileSync(
      travSource,
      JSON.stringify([
        {
          id: 'bad',
          title: 'Bad',
          source: '../outside/secret.cso.py',
          function: 'calculate',
        },
      ]),
    );
    expect(() => loadReportManifest(travSource)).toThrow();
    await expect(
      startManifestDevServer({
        manifestPath: travSource,
        port: 0,
        watch: false,
      }),
    ).rejects.toThrow();

    // Relative .. traversal in projectRoot
    const travRoot = join(project, 'trav-root.json');
    writeFileSync(
      travRoot,
      JSON.stringify([
        {
          id: 'bad',
          title: 'Bad',
          source: 'calculations/ok.cso.py',
          function: 'calculate',
          projectRoot: '../outside',
        },
      ]),
    );
    expect(() => loadReportManifest(travRoot)).toThrow();

    // Relative .. traversal in reference
    const travRef = join(project, 'trav-ref.json');
    writeFileSync(
      travRef,
      JSON.stringify([
        {
          id: 'bad',
          title: 'Bad',
          source: 'calculations/ok.cso.py',
          function: 'calculate',
          reference: '../outside/secret.json',
        },
      ]),
    );
    expect(() => loadReportManifest(travRef)).toThrow(
      'Reference must be a project-relative path with forward slashes',
    );

    // Symlink escape for source
    symlinkSync(
      join(outside, 'secret.cso.py'),
      join(project, 'calculations', 'linked.cso.py'),
    );
    const linkSource = join(project, 'link-source.json');
    writeFileSync(
      linkSource,
      JSON.stringify([
        {
          id: 'bad',
          title: 'Bad',
          source: 'calculations/linked.cso.py',
          function: 'calculate',
        },
      ]),
    );
    expect(() => loadReportManifest(linkSource)).toThrow(
      'Source resolves outside the project directory',
    );

    // Symlink escape for projectRoot
    symlinkSync(
      outside,
      join(project, 'linked-root'),
      process.platform === 'win32' ? 'junction' : 'dir',
    );
    const linkRoot = join(project, 'link-root.json');
    writeFileSync(
      linkRoot,
      JSON.stringify([
        {
          id: 'bad',
          title: 'Bad',
          source: 'calculations/ok.cso.py',
          function: 'calculate',
          projectRoot: 'linked-root',
        },
      ]),
    );
    expect(() => loadReportManifest(linkRoot)).toThrow(
      'Project root resolves outside the project directory',
    );

    // Symlink escape for reference
    symlinkSync(
      join(outside, 'secret.json'),
      join(project, 'calculations', 'linked.json'),
    );
    const linkRef = join(project, 'link-ref.json');
    writeFileSync(
      linkRef,
      JSON.stringify([
        {
          id: 'bad',
          title: 'Bad',
          source: 'calculations/ok.cso.py',
          function: 'calculate',
          reference: 'calculations/linked.json',
        },
      ]),
    );
    expect(() => loadReportManifest(linkRef)).toThrow(
      'Reference resolves outside the project directory',
    );
  });
});

describe('startManifestDevServer catalog, security, staticDir, and SSE reload', () => {
  test('serves enriched /api/reports catalog, enforces 404/403 guards, and supports staticDir', async () => {
    const project = createSyntheticProject({ includeBroken: true });
    const staticDir = join(project.dir, 'public');
    const outsideDir = makeTempDir('cso-static-outside-');
    mkdirSync(join(staticDir, 'assets'), { recursive: true });
    mkdirSync(join(staticDir, 'nested'), { recursive: true });
    writeFileSync(
      join(staticDir, 'index.html'),
      '<!doctype html><title>Workspace</title>',
    );
    writeFileSync(join(staticDir, 'app.js'), 'export const ok = true;\n');
    writeFileSync(
      join(staticDir, 'assets', 'chunk.js'),
      'export const chunk = 1;\n',
    );
    writeFileSync(
      join(staticDir, 'nested', 'index.html'),
      '<!doctype html><title>Nested</title>',
    );
    writeFileSync(join(outsideDir, 'secret.txt'), 'top-secret');
    symlinkSync(join(outsideDir, 'secret.txt'), join(staticDir, 'escape.txt'));

    const server = trackServer(
      await startManifestDevServer({
        manifestPath: project.manifestPath,
        port: 0,
        watch: false,
        staticDir,
      }),
    );

    const catalogRes = await fetch(`${server.origin}/api/reports`);
    expect(catalogRes.status).toBe(200);
    expect(catalogRes.headers.get('link')).toBeNull();
    const catalog = CatalogReportListSchema.parse(await catalogRes.json());
    expect(catalog).toEqual([
      {
        id: 'rect-area',
        title: 'Rectangle area',
        source: 'calculations/area.cso.py',
        group: 'Geometry · Basic',
        description: 'Computes the area of a rectangle from width and height.',
        standards: ['ISO 80000-3'],
        tags: ['geometry', 'area'],
        kind: 'shared',
      },
      {
        id: 'prism-volume',
        title: 'Prism volume',
        source: 'calculations/volume.cso.py',
        group: 'Geometry · Composed',
        description: 'Computes prism volume from base area and length.',
        standards: ['ISO 80000-3', 'EN 1990'],
        tags: ['geometry', 'volume', 'composed'],
        kind: 'report',
      },
      {
        id: 'broken-report',
        title: 'Broken calculation',
        source: 'broken/syntax_error.cso.py',
        group: 'Diagnostics',
        kind: 'report',
      },
    ]);

    // API discovery root returns manifest mode, version, and routes without Link headers
    const apiRes = await fetch(`${server.origin}/api`);
    expect(apiRes.status).toBe(200);
    expect(apiRes.headers.get('link')).toBeNull();
    expect(await apiRes.json()).toEqual({
      mode: 'manifest',
      apiVersion: 1,
      routes: {
        api: '/api',
        reports: '/api/reports',
        report: '/api/reports/:id',
        events: '/api/events',
        definition: '/api/reports/:id/definition',
        calculate: '/api/reports/:id/calculate',
        calculateBatch: '/api/reports/:id/calculate/batch',
        runs: '/api/reports/:id/runs',
        runsResolve: '/api/reports/:id/runs/resolve',
        run: '/api/reports/:id/runs/:runId',
        reportHtml: '/api/reports/:id/runs/:runId/report.html',
        reportPdf: '/api/reports/:id/runs/:runId/report.pdf',
        evidence: '/api/reports/:id/runs/:runId/evidence.json',
        steps: '/api/reports/:id/runs/:runId/steps.json',
      },
    });

    // OpenAPI endpoint is deliberately omitted
    const openApiRes = await fetch(`${server.origin}/api/openapi.json`);
    expect(openApiRes.status).toBe(404);

    // Individual report detail returns summary + links without eagerly executing Python
    const reportDetailRes = await fetch(
      `${server.origin}/api/reports/rect-area`,
    );
    expect(reportDetailRes.status).toBe(200);
    expect(reportDetailRes.headers.get('link')).toBeNull();
    expect(await reportDetailRes.json()).toEqual({
      id: 'rect-area',
      title: 'Rectangle area',
      source: 'calculations/area.cso.py',
      group: 'Geometry · Basic',
      description: 'Computes the area of a rectangle from width and height.',
      standards: ['ISO 80000-3'],
      tags: ['geometry', 'area'],
      kind: 'shared',
      links: {
        definition: '/api/reports/rect-area/definition',
        calculate: '/api/reports/rect-area/calculate',
        calculateBatch: '/api/reports/rect-area/calculate/batch',
        runs: '/api/reports/rect-area/runs',
      },
    });

    // Broken report detail succeeds lazily because it does not invoke Python
    const brokenDetailRes = await fetch(
      `${server.origin}/api/reports/broken-report`,
    );
    expect(brokenDetailRes.status).toBe(200);
    expect(await brokenDetailRes.json()).toEqual({
      id: 'broken-report',
      title: 'Broken calculation',
      source: 'broken/syntax_error.cso.py',
      group: 'Diagnostics',
      kind: 'report',
      links: {
        definition: '/api/reports/broken-report/definition',
        calculate: '/api/reports/broken-report/calculate',
        calculateBatch: '/api/reports/broken-report/calculate/batch',
        runs: '/api/reports/broken-report/runs',
      },
    });

    // Unknown report detail returns 404
    const missingDetailRes = await fetch(
      `${server.origin}/api/reports/does-not-exist`,
    );
    expect(missingDetailRes.status).toBe(404);
    expect(await missingDetailRes.json()).toMatchObject({
      error: 'Unknown report does-not-exist',
    });

    // Non-GET on report detail, trailing slash, invalid encoding, and foreign Origin on /api
    const postDetailRes = await fetch(
      `${server.origin}/api/reports/rect-area`,
      { method: 'POST' },
    );
    expect(postDetailRes.status).toBe(404);
    const trailingSlashRes = await fetch(
      `${server.origin}/api/reports/rect-area/`,
    );
    expect(trailingSlashRes.status).toBe(404);
    const badEncodingRes = await fetch(`${server.origin}/api/reports/%E0%A4%A`);
    expect(badEncodingRes.status).toBe(400);
    const foreignApiOrigin = await fetch(`${server.origin}/api`, {
      headers: { Origin: 'https://evil.example' },
    });
    expect(foreignApiOrigin.status).toBe(403);

    // Unknown report returns 404 with expected error message
    const missingRes = await fetch(
      `${server.origin}/api/reports/does-not-exist/definition`,
    );
    expect(missingRes.status).toBe(404);
    expect(await missingRes.json()).toMatchObject({
      error: 'Unknown report does-not-exist',
    });

    // Foreign Origin rejected with 403
    const foreignOrigin = await fetch(`${server.origin}/api/reports`, {
      headers: { Origin: 'https://evil.example' },
    });
    expect(foreignOrigin.status).toBe(403);

    // Foreign Host header rejected with 403
    const foreignHostStatus = await new Promise<number | undefined>(
      (resolveStatus, rejectStatus) => {
        const req = request(
          `${server.origin}/api/reports`,
          { headers: { Host: 'evil.example' } },
          (res) => {
            res.resume();
            resolveStatus(res.statusCode);
          },
        );
        req.once('error', rejectStatus);
        req.end();
      },
    );
    expect(foreignHostStatus).toBe(403);

    // Static asset serving + SPA fallback + symlink escape rejection
    const assetRes = await fetch(`${server.origin}/app.js`);
    expect(assetRes.status).toBe(200);
    expect(assetRes.headers.get('content-type')).toBe(
      'text/javascript; charset=utf-8',
    );
    expect(await assetRes.text()).toContain('export const ok = true;');

    const nestedAssetRes = await fetch(`${server.origin}/assets/chunk.js`);
    expect(nestedAssetRes.status).toBe(200);
    expect(await nestedAssetRes.text()).toContain('export const chunk = 1;');

    const nestedDirRes = await fetch(`${server.origin}/nested`);
    expect(nestedDirRes.status).toBe(200);
    expect(await nestedDirRes.text()).toContain('<title>Nested</title>');

    const fileSegmentFallback = await fetch(`${server.origin}/app.js/extra`);
    expect(fileSegmentFallback.status).toBe(200);
    expect(await fileSegmentFallback.text()).toContain(
      '<title>Workspace</title>',
    );

    const spaRes = await fetch(`${server.origin}/reports/prism-volume`);
    expect(spaRes.status).toBe(200);
    expect(spaRes.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await spaRes.text()).toContain('<title>Workspace</title>');

    const escapeRes = await fetch(`${server.origin}/escape.txt`);
    expect(escapeRes.status).toBe(403);

    const serverUrl = new URL(server.origin);
    const encodedTraversal = await new Promise<number | undefined>(
      (resolveStatus, rejectStatus) => {
        const req = request(
          {
            hostname: serverUrl.hostname,
            port: serverUrl.port,
            path: '/%2e%2e/reports.json',
            method: 'GET',
          },
          (res) => {
            res.resume();
            resolveStatus(res.statusCode);
          },
        );
        req.once('error', rejectStatus);
        req.end();
      },
    );
    expect(encodedTraversal).toBe(403);
  });

  test('streams /api/events as text/event-stream and emits reload when a .cso.py file changes', async () => {
    const project = createSyntheticProject();
    const server = trackServer(
      await startManifestDevServer({
        manifestPath: project.manifestPath,
        port: 0,
        watch: true,
      }),
    );

    const sse = await openSseStream(server.origin);
    try {
      expect(sse.statusCode).toBe(200);
      expect(sse.headers['content-type']).toBe('text/event-stream');
      expect(sse.headers['cache-control']).toBe('no-store');
      await sse.waitForChunk((text) => text.includes(': connected\n\n'));
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 50));

      writeFileSync(
        project.areaPath,
        leafCalculation.replace('width * height', 'width * height * 1.0'),
      );

      const received = await sse.waitForChunk(
        (text) =>
          text.includes('event: reload\n') &&
          text.includes('"reason":"source-changed"'),
      );
      const match = /event: reload\ndata: ([^\n]+)\n\n/.exec(received);
      expect(match?.[1]).toBeTruthy();
      const payload = JSON.parse(match?.[1] ?? '{}') as {
        reason: string;
        timestamp: number;
      };
      expect(payload.reason).toBe('source-changed');
      expect(typeof payload.timestamp).toBe('number');
    } finally {
      sse.close();
    }
  });

  test('calc check --manifest validates mutually exclusive CLI options', async () => {
    await expect(
      calcCommand(['check', '--manifest', 'reports.json', '--all']),
    ).rejects.toThrow('Specify exactly one');
    await expect(
      calcCommand([
        'check',
        '--manifest',
        'reports.json',
        '--project-root',
        'calcs',
      ]),
    ).rejects.toThrow('--project-root cannot be combined with --manifest');
    await expect(calcCommand(['check', '--manifest'])).rejects.toThrow(
      '--manifest requires a reports.json path',
    );
  });

  test.skipIf(process.platform === 'win32')(
    'keeps concurrent HTTP requests and SSE streams responsive during slow Python describe and watcher bindings sync',
    async () => {
      const project = createSyntheticProject();
      const gateDir = makeTempDir('cso-manifest-async-');
      const describeStarted = join(gateDir, 'describe-started');
      const describeRelease = join(gateDir, 'describe-release');
      const bindingsGateArm = join(gateDir, 'bindings-gate-arm');
      const bindingsStarted = join(gateDir, 'bindings-started');
      const bindingsRelease = join(gateDir, 'bindings-release');
      const stubPython = join(gateDir, 'gated-manifest-python');

      const sourceManifest = [
        { moduleId: 'calculations/area.cso.py', sha256: 'a'.repeat(64) },
      ];
      const definitionResponse = {
        ok: true,
        definition: {
          version: '1',
          function: 'calculate',
          fingerprint: 'c'.repeat(64),
          entryModuleId: 'calculations/area.cso.py',
          entrySourceHash: 'a'.repeat(64),
          sourceManifest,
          sourceClosureHash: sourceClosureHash(sourceManifest),
          inputs: [],
          outputs: [],
        },
        diagnostics: [],
      };
      writeFileSync(
        stubPython,
        `#!/usr/bin/env node
import { existsSync, writeFileSync } from 'node:fs';
const cmdIndex = process.argv.indexOf('cso_python') + 1;
const command = process.argv[cmdIndex];
function waitForGate(started, release, onDone) {
  writeFileSync(started, 'started');
  const timer = setInterval(() => {
    if (existsSync(release)) {
      clearInterval(timer);
      onDone();
    }
  }, 10);
  setTimeout(() => process.exit(1), 10000).unref();
}
if (command === 'describe') {
  waitForGate(${JSON.stringify(describeStarted)}, ${JSON.stringify(describeRelease)}, () => {
    process.stdout.write(${JSON.stringify(JSON.stringify(definitionResponse))});
    process.exit(0);
  });
} else if (command === 'bindings') {
  if (existsSync(${JSON.stringify(bindingsGateArm)})) {
    waitForGate(${JSON.stringify(bindingsStarted)}, ${JSON.stringify(bindingsRelease)}, () => {
      process.stdout.write(JSON.stringify({ ok: true }));
      process.exit(0);
    });
  } else {
    process.stdout.write(JSON.stringify({ ok: true }));
    process.exit(0);
  }
} else {
  process.stdout.write(JSON.stringify({ ok: true }));
  process.exit(0);
}
`,
        { mode: 0o755 },
      );

      const previousPython = process.env.PYTHON;
      process.env.PYTHON = stubPython;
      let sse1: Awaited<ReturnType<typeof openSseStream>> | undefined;
      let sse2: Awaited<ReturnType<typeof openSseStream>> | undefined;
      try {
        const server = trackServer(
          await startManifestDevServer({
            manifestPath: project.manifestPath,
            port: 0,
            watch: true,
          }),
        );

        sse1 = await openSseStream(server.origin);
        await sse1.waitForChunk((text) => text.includes(': connected\n\n'));

        // Start a slow Python describe request and verify concurrent HTTP + new SSE stay responsive.
        const slowDefPromise = fetch(
          `${server.origin}/api/reports/rect-area/definition`,
        );
        await expect.poll(() => existsSync(describeStarted)).toBe(true);

        const catalogDuringDescribe = await fetch(
          `${server.origin}/api/reports`,
        );
        expect(catalogDuringDescribe.status).toBe(200);
        sse2 = await openSseStream(server.origin);
        await sse2.waitForChunk((text) => text.includes(': connected\n\n'));
        expect(existsSync(describeRelease)).toBe(false);

        writeFileSync(describeRelease, 'go');
        const slowDefRes = await slowDefPromise;
        expect(slowDefRes.status).toBe(200);

        // Arm slow watcher bindings sync and verify HTTP remains responsive while watcher flushes.
        writeFileSync(bindingsGateArm, 'arm');
        writeFileSync(
          project.areaPath,
          leafCalculation.replace('width * height', 'width * height * 1.0'),
        );
        await expect.poll(() => existsSync(bindingsStarted)).toBe(true);

        const catalogDuringBindings = await fetch(
          `${server.origin}/api/reports`,
        );
        expect(catalogDuringBindings.status).toBe(200);
        expect(existsSync(bindingsRelease)).toBe(false);

        writeFileSync(bindingsRelease, 'go');
        await sse1.waitForChunk(
          (text) =>
            text.includes('event: reload\n') &&
            text.includes('"reason":"source-changed"'),
        );
      } finally {
        writeFileSync(describeRelease, 'go');
        writeFileSync(bindingsRelease, 'go');
        sse1?.close();
        sse2?.close();
        if (previousPython === undefined) delete process.env.PYTHON;
        else process.env.PYTHON = previousPython;
      }
    },
  );
});

describe.skipIf(!hasCsoPython)(
  'startManifestDevServer Python execution, bindings sync, PDF lock, and calc check --manifest',
  () => {
    test('lazily serves leaf + composed reports with auto-synced bindings, prefixed run links, and isolates broken reports', async () => {
      const project = createSyntheticProject({
        includeBroken: true,
        includeReference: true,
      });
      const server = trackServer(
        await startManifestDevServer({
          manifestPath: project.manifestPath,
          port: 0,
          watch: false,
        }),
      );

      // Broken report did not prevent startup, and only fails when accessed
      const brokenDef = await fetch(
        `${server.origin}/api/reports/broken-report/definition`,
      );
      expect(brokenDef.status).toBe(422);

      // Discover leaf report links from /api/reports/:id and follow every link
      const areaDetailRes = await fetch(
        `${server.origin}/api/reports/rect-area`,
      );
      expect(areaDetailRes.status).toBe(200);
      const areaDetail = (await areaDetailRes.json()) as {
        id: string;
        links: {
          definition: string;
          calculate: string;
          calculateBatch: string;
          runs: string;
        };
      };
      expect(areaDetail.links).toEqual({
        definition: '/api/reports/rect-area/definition',
        calculate: '/api/reports/rect-area/calculate',
        calculateBatch: '/api/reports/rect-area/calculate/batch',
        runs: '/api/reports/rect-area/runs',
      });

      // Leaf report definition, calculate, run creation, HTML, evidence, and summary
      const areaDefRes = await fetch(
        `${server.origin}${areaDetail.links.definition}`,
      );
      expect(areaDefRes.status).toBe(200);
      const areaDef = CalculationDefinitionSchema.parse(
        await areaDefRes.json(),
      );
      expect(areaDef.inputs.map((i) => i.name)).toEqual(['width', 'height']);

      const calcRes = await fetch(
        `${server.origin}${areaDetail.links.calculate}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{"inputs":{"width":5,"height":4}}',
        },
      );
      expect(calcRes.status).toBe(200);
      expect(await calcRes.json()).toEqual({ area: 20 });

      const runRes = await fetch(`${server.origin}${areaDetail.links.runs}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{"inputs":{"width":5,"height":4}}',
      });
      expect(runRes.status).toBe(201);
      const runSummary = (await runRes.json()) as {
        id: string;
        outputs: Record<string, number>;
        html: string;
        pdf: string;
        evidence: string;
        steps: string;
      };
      expect(runSummary.outputs).toEqual({ area: 20 });
      expect(runSummary.html).toBe(
        `/api/reports/rect-area/runs/${runSummary.id}/report.html`,
      );
      expect(runSummary.pdf).toBe(
        `/api/reports/rect-area/runs/${runSummary.id}/report.pdf`,
      );
      expect(runSummary.evidence).toBe(
        `/api/reports/rect-area/runs/${runSummary.id}/evidence.json`,
      );
      expect(runSummary.steps).toBe(
        `/api/reports/rect-area/runs/${runSummary.id}/steps.json`,
      );

      const summaryRes = await fetch(
        `${server.origin}/api/reports/rect-area/runs/${runSummary.id}`,
      );
      expect(summaryRes.status).toBe(200);
      expect(await summaryRes.json()).toMatchObject({
        id: runSummary.id,
        html: runSummary.html,
        pdf: runSummary.pdf,
        evidence: runSummary.evidence,
        steps: runSummary.steps,
      });

      const htmlRes = await fetch(`${server.origin}${runSummary.html}`);
      expect(htmlRes.status).toBe(200);
      expect(htmlRes.headers.get('content-type')).toBe(
        'text/html; charset=utf-8',
      );
      expect(await htmlRes.text()).toContain('Rectangle area');

      const evidenceRes = await fetch(`${server.origin}${runSummary.evidence}`);
      expect(evidenceRes.status).toBe(200);
      expect(evidenceRes.headers.get('content-disposition')).toBe(
        'attachment; filename="calculation-evidence.json"',
      );
      const evidencePayload = (await evidenceRes.json()) as {
        runId: string;
        reference: { content: unknown } | null;
      };
      expect(evidencePayload.runId).toBe(runSummary.id);
      expect(evidencePayload.reference?.content).toEqual({
        referenceVersion: '1',
        cases: [],
      });

      // Composed report works out of the box via startup _cso_bindings sync
      const volCalcRes = await fetch(
        `${server.origin}/api/reports/prism-volume/calculate`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{"inputs":{"width":2,"height":3,"length":5}}',
        },
      );
      expect(volCalcRes.status).toBe(200);
      expect(await volCalcRes.json()).toEqual({ volume: 30 });

      const volRunRes = await fetch(
        `${server.origin}/api/reports/prism-volume/runs`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{"inputs":{"width":2,"height":3,"length":5}}',
        },
      );
      expect(volRunRes.status).toBe(201);
      const volRun = (await volRunRes.json()) as {
        id: string;
        pdf: string;
        steps: string;
        evidence: string;
      };
      expect(volRun.steps).toBe(
        `/api/reports/prism-volume/runs/${volRun.id}/steps.json`,
      );
      const volStepsRes = await fetch(`${server.origin}${volRun.steps}`);
      expect(volStepsRes.status).toBe(200);
      const volSteps = RunStepsSchema.parse(await volStepsRes.json());
      expect(volSteps.runId).toBe(volRun.id);
      expect(volSteps.outputs).toMatchObject([{ name: 'volume', value: 30 }]);
      expect(volSteps.sections).toHaveLength(2);
      expect(
        volSteps.sections[0]?.items.some((item) => item.kind === 'section'),
      ).toBe(true);

      // Shared PDF lock serializes PDF rendering across reports with 429
      let finishFirstPdf:
        | ((
            result: Awaited<ReturnType<typeof pdfRenderer.renderPreparedPdf>>,
          ) => void)
        | undefined;
      vi.spyOn(pdfRenderer, 'renderPreparedPdf').mockImplementation(
        () =>
          new Promise((resolvePdf) => {
            finishFirstPdf = resolvePdf;
          }),
      );

      const firstPdfPromise = fetch(`${server.origin}${runSummary.pdf}`);
      await expect.poll(() => finishFirstPdf !== undefined).toBe(true);

      const concurrentOtherReportPdf = await fetch(
        `${server.origin}${volRun.pdf}`,
      );
      expect(concurrentOtherReportPdf.status).toBe(429);

      finishFirstPdf?.({
        pdf: Buffer.from('%PDF-1.4\n'),
        presentation: [],
      });
      const firstPdf = await firstPdfPromise;
      expect(firstPdf.status).toBe(200);
      expect(firstPdf.headers.get('content-type')).toBe('application/pdf');
      expect(firstPdf.headers.get('content-disposition')).toBe(
        'attachment; filename="calculation.pdf"',
      );
      expect(firstPdf.headers.get('x-cso-pdf-sha256')).toMatch(/^[\da-f]{64}$/);
    });

    test('evicts least-recently-used runtimes when global runtime cap is exceeded', async () => {
      const project = createSyntheticProject();
      const server = trackServer(
        await startManifestDevServer(
          {
            manifestPath: project.manifestPath,
            port: 0,
            watch: false,
          },
          { maximumRuntimes: 1 },
        ),
      );

      const firstRunRes = await fetch(
        `${server.origin}/api/reports/rect-area/runs`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{"inputs":{"width":2,"height":3}}',
        },
      );
      expect(firstRunRes.status).toBe(201);
      const firstRun = (await firstRunRes.json()) as { id: string };

      const secondDefRes = await fetch(
        `${server.origin}/api/reports/prism-volume/definition`,
      );
      expect(secondDefRes.status).toBe(200);

      // Accessing prism-volume with maximumRuntimes: 1 evicted rect-area's runtime
      const evictedRunRes = await fetch(
        `${server.origin}/api/reports/rect-area/runs/${firstRun.id}`,
      );
      expect(evictedRunRes.status).toBe(404);
    });

    test.skipIf(process.platform === 'win32')(
      'does not evict a runtime while an async Python request is in flight',
      async () => {
        const project = createSyntheticProject();
        const wrapperDir = makeTempDir('cso-dev-busy-evict-');
        const startedMarker = join(wrapperDir, 'rect-started');
        const releaseMarker = join(wrapperDir, 'rect-release');
        const wrapperPython = join(wrapperDir, 'gated-python');
        writeFileSync(
          wrapperPython,
          `#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const isRectExecute =
  args.includes('execute') && args.some((arg) => arg.endsWith('area.cso.py'));
if (isRectExecute) {
  writeFileSync(${JSON.stringify(startedMarker)}, 'started');
  const deadline = Date.now() + 10_000;
  while (!existsSync(${JSON.stringify(releaseMarker)}) && Date.now() < deadline) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
  }
}
const result = spawnSync(${JSON.stringify(pythonExecutable)}, args, {
  stdio: 'inherit',
});
process.exit(result.status ?? 1);
`,
          { mode: 0o755 },
        );

        const previousPython = process.env.PYTHON;
        process.env.PYTHON = wrapperPython;
        try {
          const server = trackServer(
            await startManifestDevServer(
              {
                manifestPath: project.manifestPath,
                port: 0,
                watch: false,
              },
              { maximumRuntimes: 1 },
            ),
          );

          const rectRunPromise = fetch(
            `${server.origin}/api/reports/rect-area/runs`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: '{"inputs":{"width":2,"height":3}}',
            },
          );

          const waitDeadline = Date.now() + 10_000;
          while (!existsSync(startedMarker) && Date.now() < waitDeadline) {
            await new Promise((done) => setTimeout(done, 20));
          }
          expect(existsSync(startedMarker)).toBe(true);

          // Opening prism-volume with maximumRuntimes: 1 triggers evictRuntimes(0, ...).
          // Because rect-area has an in-flight Python execution, it must not be evicted/killed.
          const prismDef = await fetch(
            `${server.origin}/api/reports/prism-volume/definition`,
          );
          expect(prismDef.status).toBe(200);

          writeFileSync(releaseMarker, 'go');
          const rectRun = await rectRunPromise;
          expect(rectRun.status).toBe(201);
          const payload = (await rectRun.json()) as {
            outputs: { area: number };
          };
          expect(payload.outputs.area).toBe(6);
        } finally {
          writeFileSync(releaseMarker, 'go');
          if (previousPython === undefined) delete process.env.PYTHON;
          else process.env.PYTHON = previousPython;
        }
      },
    );

    test('rejects late runtime creation with 503 when server closes during request body read', async () => {
      const project = createSyntheticProject();
      const server = trackServer(
        await startManifestDevServer({
          manifestPath: project.manifestPath,
          port: 0,
          watch: false,
        }),
      );

      const url = new URL(`${server.origin}/api/reports/rect-area/calculate`);
      const responseOutcome = await new Promise<
        { kind: 'status'; status: number } | { kind: 'error'; code?: string }
      >((resolveOutcome) => {
        const req = request(
          {
            hostname: url.hostname,
            port: url.port,
            path: url.pathname,
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Origin: server.origin,
            },
          },
          (res) => {
            res.resume();
            res.once('end', () =>
              resolveOutcome({ kind: 'status', status: res.statusCode ?? 0 }),
            );
          },
        );
        req.once('error', (err: NodeJS.ErrnoException) =>
          resolveOutcome({ kind: 'error', code: err.code }),
        );
        req.write('{"inputs":');
        setTimeout(() => {
          const closing = server.close();
          req.end('{"width":2,"height":3}}');
          void closing;
        }, 40);
      });

      if (responseOutcome.kind === 'status') {
        expect(responseOutcome.status).toBe(503);
      } else {
        expect(responseOutcome.code).toBeTruthy();
      }
    });

    test('cso calc check --manifest verifies all entries with bindings and reference support', async () => {
      const project = createSyntheticProject({ includeReference: true });
      let stdout = '';
      vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
        stdout += String(chunk);
        return true;
      });
      const exitCode = await calcCommand([
        'check',
        '--manifest',
        project.manifestPath,
        '--bindings',
        '--json',
      ]);
      expect(exitCode).toBe(0);
      const report = JSON.parse(stdout) as {
        ok: boolean;
        checked: number;
        results: { id: string; ok: boolean }[];
      };
      expect(report.ok).toBe(true);
      expect(report.checked).toBe(2);
      expect(report.results.map((r) => [r.id, r.ok])).toEqual([
        ['rect-area', true],
        ['prism-volume', true],
      ]);
    });

    test.skipIf(process.platform === 'win32')(
      'cso calc check with --pdf-dir (with or without --layout) executes Python and Chromium only once per target',
      async () => {
        const project = createSyntheticProject();
        const wrapperDir = makeTempDir('cso-calc-single-exec-');
        const logPath = join(wrapperDir, 'invocations.jsonl');
        const wrapperPython = join(wrapperDir, 'counting-python');
        writeFileSync(
          wrapperPython,
          `#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
const args = process.argv.slice(2);
const modIdx = args.indexOf('cso_python');
const command = modIdx >= 0 ? args[modIdx + 1] : null;
appendFileSync(${JSON.stringify(logPath)}, JSON.stringify({ command, args }) + '\\n');
const res = spawnSync(${JSON.stringify(pythonExecutable)}, args, { stdio: 'inherit' });
process.exit(res.status ?? 1);
`,
          { mode: 0o755 },
        );

        const renderPdfSpy = vi
          .spyOn(pdfRenderer, 'renderPreparedPdf')
          .mockResolvedValue({
            pdf: Buffer.from('%PDF-1.4\n'),
            presentation: [],
          });
        const inspectHtmlSpy = vi.spyOn(pdfRenderer, 'inspectPreparedHtml');

        const readCommands = () =>
          existsSync(logPath)
            ? readFileSync(logPath, 'utf8')
                .trim()
                .split('\n')
                .filter(Boolean)
                .map(
                  (line) => (JSON.parse(line) as { command: string }).command,
                )
            : [];

        const previousPython = process.env.PYTHON;
        process.env.PYTHON = wrapperPython;
        try {
          // 1. Single file with --layout --pdf-dir
          let stdout = '';
          const writeSpy = vi
            .spyOn(process.stdout, 'write')
            .mockImplementation((chunk) => {
              stdout += String(chunk);
              return true;
            });

          const pdfDir1 = join(wrapperDir, 'pdfs-layout');
          const code1 = await calcCommand([
            'check',
            project.areaPath,
            '--project-root',
            project.calcsDir,
            '--layout',
            '--pdf-dir',
            pdfDir1,
            '--json',
          ]);
          expect(code1).toBe(0);
          const payload1 = JSON.parse(stdout) as {
            ok: boolean;
            checked: number;
            results: { ok: boolean; pdf?: string }[];
          };
          expect(payload1.ok).toBe(true);
          expect(payload1.checked).toBe(1);
          expect(payload1.results[0]?.ok).toBe(true);
          expect(payload1.results[0]?.pdf).toBe(join(pdfDir1, 'area.pdf'));
          expect(existsSync(join(pdfDir1, 'area.pdf'))).toBe(true);
          expect(
            readCommands().filter((command) => command === 'execute'),
          ).toHaveLength(1);
          expect(renderPdfSpy).toHaveBeenCalledTimes(1);
          expect(inspectHtmlSpy).not.toHaveBeenCalled();

          // 2. Manifest (2 targets) with --bindings --pdf-dir (without --layout)
          writeFileSync(logPath, '');
          renderPdfSpy.mockClear();
          inspectHtmlSpy.mockClear();
          stdout = '';

          const pdfDir2 = join(wrapperDir, 'pdfs-manifest');
          const code2 = await calcCommand([
            'check',
            '--manifest',
            project.manifestPath,
            '--bindings',
            '--pdf-dir',
            pdfDir2,
            '--json',
          ]);
          expect(code2).toBe(0);
          const payload2 = JSON.parse(stdout) as {
            ok: boolean;
            checked: number;
            results: { id: string; ok: boolean; pdf?: string }[];
          };
          expect(payload2.ok).toBe(true);
          expect(payload2.checked).toBe(2);
          expect(payload2.results.map((r) => r.ok)).toEqual([true, true]);
          expect(existsSync(join(pdfDir2, 'rect-area.pdf'))).toBe(true);
          expect(existsSync(join(pdfDir2, 'prism-volume.pdf'))).toBe(true);
          expect(
            readCommands().filter((command) => command === 'execute'),
          ).toHaveLength(2);
          expect(renderPdfSpy).toHaveBeenCalledTimes(2);
          expect(inspectHtmlSpy).not.toHaveBeenCalled();

          // 3. Failing target with --layout --pdf-dir executes Python once, skips Chromium, and omits pdf path
          const brokenProject = createSyntheticProject({ includeBroken: true });
          writeFileSync(logPath, '');
          renderPdfSpy.mockClear();
          inspectHtmlSpy.mockClear();
          stdout = '';

          const pdfDir3 = join(wrapperDir, 'pdfs-broken');
          const code3 = await calcCommand([
            'check',
            '--manifest',
            brokenProject.manifestPath,
            '--bindings',
            '--layout',
            '--pdf-dir',
            pdfDir3,
            '--json',
          ]);
          expect(code3).toBe(1);
          const payload3 = JSON.parse(stdout) as {
            ok: boolean;
            results: {
              id: string;
              ok: boolean;
              pdf?: string;
              diagnostics: unknown[];
            }[];
          };
          expect(payload3.ok).toBe(false);
          const brokenResult = payload3.results.find(
            (r) => r.id === 'broken-report',
          );
          expect(brokenResult?.ok).toBe(false);
          expect(brokenResult?.pdf).toBeUndefined();
          expect(brokenResult?.diagnostics.length).toBeGreaterThan(0);
          expect(
            readCommands().filter((command) => command === 'execute'),
          ).toHaveLength(3);
          expect(renderPdfSpy).toHaveBeenCalledTimes(2);
          expect(inspectHtmlSpy).not.toHaveBeenCalled();

          writeSpy.mockRestore();
        } finally {
          if (previousPython === undefined) delete process.env.PYTHON;
          else process.env.PYTHON = previousPython;
        }
      },
    );

    test('caches definition in watched manifest mode (1 Python spawn per calculate/runs) and refreshes after source edits', async () => {
      const project = createSyntheticProject();
      const spy = vi.spyOn(pythonProcess, 'runPythonProcessAsync');
      const server = trackServer(
        await startManifestDevServer({
          manifestPath: project.manifestPath,
          port: 0,
          watch: true,
        }),
      );
      const sse = await openSseStream(server.origin);
      try {
        await sse.waitForChunk((text) => text.includes(': connected\n\n'));
        await new Promise((resolveDelay) => setTimeout(resolveDelay, 50));

        const commandsSinceLastClear = () => {
          const cmds = spy.mock.calls.map(([req]) => req.command);
          spy.mockClear();
          return cmds;
        };
        spy.mockClear();

        // First definition populates the per-runtime cache.
        const def1 = await fetch(
          `${server.origin}/api/reports/rect-area/definition`,
        );
        expect(def1.status).toBe(200);
        expect(commandsSinceLastClear()).toEqual(['describe']);

        // Second definition hits the cache without spawning Python.
        const def2 = await fetch(
          `${server.origin}/api/reports/rect-area/definition`,
        );
        expect(def2.status).toBe(200);
        expect(commandsSinceLastClear()).toEqual([]);

        // POST /calculate spawns only execute (1 Python process, not 2).
        const calcRes = await fetch(
          `${server.origin}/api/reports/rect-area/calculate`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: '{"inputs":{"width":5,"height":4}}',
          },
        );
        expect(calcRes.status).toBe(200);
        expect(await calcRes.json()).toEqual({ area: 20 });
        expect(commandsSinceLastClear()).toEqual(['execute']);

        // POST /runs also spawns only execute (1 Python process, not 2).
        const runRes = await fetch(
          `${server.origin}/api/reports/rect-area/runs`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: '{"inputs":{"width":5,"height":4}}',
          },
        );
        expect(runRes.status).toBe(201);
        expect(commandsSinceLastClear()).toEqual(['execute']);

        // Editing the source evicts the runtime via the watcher and serves fresh definition & results.
        writeFileSync(
          project.areaPath,
          leafCalculation.replace('= 2.0,', '= 7.0,'),
        );
        await sse.waitForChunk(
          (text) =>
            text.includes('event: reload\n') &&
            text.includes('"reason":"source-changed"'),
        );
        spy.mockClear();

        const refreshedDefRes = await fetch(
          `${server.origin}/api/reports/rect-area/definition`,
        );
        expect(refreshedDefRes.status).toBe(200);
        const refreshedDef = CalculationDefinitionSchema.parse(
          await refreshedDefRes.json(),
        );
        expect(refreshedDef.inputs[0]?.default).toBe(7);
        expect(commandsSinceLastClear()).toEqual(['describe']);

        const refreshedCalcRes = await fetch(
          `${server.origin}/api/reports/rect-area/calculate`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: '{"inputs":{}}',
          },
        );
        expect(refreshedCalcRes.status).toBe(200);
        expect(await refreshedCalcRes.json()).toEqual({ area: 21 });
        expect(commandsSinceLastClear()).toEqual(['execute']);
      } finally {
        sse.close();
      }
    });

    test('keeps --no-watch manifest mode and single-file dev server describing fresh on source edits', async () => {
      const project = createSyntheticProject();
      const spy = vi.spyOn(pythonProcess, 'runPythonProcessAsync');

      // 1. Unwatched manifest mode (--no-watch)
      const manifestServer = trackServer(
        await startManifestDevServer({
          manifestPath: project.manifestPath,
          port: 0,
          watch: false,
        }),
      );
      const initialDef = await fetch(
        `${manifestServer.origin}/api/reports/rect-area/definition`,
      );
      expect(initialDef.status).toBe(200);
      writeFileSync(
        project.areaPath,
        leafCalculation.replace('= 2.0,', '= 9.0,'),
      );
      spy.mockClear();
      const unwatchedCalc = await fetch(
        `${manifestServer.origin}/api/reports/rect-area/calculate`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{"inputs":{}}',
        },
      );
      expect(unwatchedCalc.status).toBe(200);
      expect(await unwatchedCalc.json()).toEqual({ area: 27 });
      expect(spy.mock.calls.map(([req]) => req.command)).toEqual([
        'describe',
        'execute',
      ]);

      // 2. Single-file dev server
      const singleServer = trackServer(
        await startDevServer({
          sourcePath: project.areaPath,
          functionName: 'calculate',
          port: 0,
        }),
      );
      writeFileSync(
        project.areaPath,
        leafCalculation.replace('= 2.0,', '= 8.0,'),
      );
      spy.mockClear();
      const singleCalc = await fetch(`${singleServer.origin}/api/calculate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{"inputs":{}}',
      });
      expect(singleCalc.status).toBe(200);
      expect(await singleCalc.json()).toEqual({ area: 24 });
      expect(spy.mock.calls.map(([req]) => req.command)).toEqual([
        'describe',
        'execute',
      ]);
    });

    test('invalidates cached definition on 409 source-drift mismatch so retry recovers immediately', async () => {
      const project = createSyntheticProject();
      const spy = vi.spyOn(pythonProcess, 'runPythonProcessAsync');
      const runtime = createDevRuntime(
        {
          sourcePath: project.areaPath,
          functionName: 'calculate',
        },
        undefined,
        { skipInitialDescribe: true, cacheDefinition: true },
      );
      try {
        const def1 = await runtime.definition();
        expect(def1.inputs[0]?.default).toBe(2);
        expect(spy.mock.calls.map(([req]) => req.command)).toEqual([
          'describe',
        ]);
        spy.mockClear();

        // Repeated call hits the cached definition.
        expect((await runtime.definition()).inputs[0]?.default).toBe(2);
        expect(spy).not.toHaveBeenCalled();

        // Mutate source on disk before any watcher eviction occurs.
        writeFileSync(
          project.areaPath,
          leafCalculation.replace('= 2.0,', '= 6.0,'),
        );

        await expect(
          runtime.calculate({
            definition: def1,
            inputs: { width: 2, height: 3 },
          }),
        ).rejects.toThrow('Calculation source changed during the request');
        spy.mockClear();

        // Cached definition was invalidated on 409; next definition() describes fresh.
        const def2 = await runtime.definition();
        expect(def2.inputs[0]?.default).toBe(6);
        expect(spy.mock.calls.map(([req]) => req.command)).toEqual([
          'describe',
        ]);
        expect(
          await runtime.calculate({
            definition: def2,
            inputs: {},
          }),
        ).toEqual({ area: 18 });

        // Source edit changing input schema fails execution (exit 2) and must also clear cachedDefinition.
        writeFileSync(
          project.areaPath,
          leafCalculation.replaceAll('width', 'span'),
        );
        await expect(
          runtime.calculate({
            definition: def2,
            inputs: { width: 2, height: 3 },
          }),
        ).rejects.toThrow('Invalid calculation inputs');
        spy.mockClear();

        const def3 = await runtime.definition();
        expect(def3.inputs.map((item) => item.name)).toEqual([
          'span',
          'height',
        ]);
        expect(spy.mock.calls.map(([req]) => req.command)).toEqual([
          'describe',
        ]);
      } finally {
        await runtime.close();
      }
    });

    test('disables definition caching when a manifest report sits directly in non-recursively watched manifestRoot', async () => {
      const root = makeTempDir();
      const sourcePath = join(root, 'root_area.cso.py');
      const manifestPath = join(root, 'reports.json');
      writeFileSync(sourcePath, leafCalculation);
      writeFileSync(
        manifestPath,
        JSON.stringify(
          [
            {
              id: 'root-area',
              title: 'Root Area',
              source: 'root_area.cso.py',
              function: 'calculate',
            },
          ],
          null,
          2,
        ),
      );
      const spy = vi.spyOn(pythonProcess, 'runPythonProcessAsync');
      const server = trackServer(
        await startManifestDevServer({
          manifestPath,
          port: 0,
        }),
      );
      const firstDef = await fetch(
        `${server.origin}/api/reports/root-area/definition`,
      );
      expect(firstDef.status).toBe(200);
      spy.mockClear();

      const calcRes = await fetch(
        `${server.origin}/api/reports/root-area/calculate`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{"inputs":{"width":3,"height":4}}',
        },
      );
      expect(calcRes.status).toBe(200);
      expect(await calcRes.json()).toEqual({ area: 12 });
      expect(spy.mock.calls.map(([req]) => req.command)).toEqual([
        'describe',
        'execute',
      ]);
    });

    test('retire drains in-flight async requests without 503 while close aborts retired runtimes', async () => {
      const project = createSyntheticProject();
      const realRun = pythonProcess.runPythonProcessAsync;

      let gateResolve!: () => void;
      let gateStarted!: () => void;
      const gatePromise = new Promise<void>((resolve) => {
        gateResolve = resolve;
      });
      const startedPromise = new Promise<void>((resolve) => {
        gateStarted = resolve;
      });
      let gatedOnce = false;

      const spy = vi
        .spyOn(pythonProcess, 'runPythonProcessAsync')
        .mockImplementation(async (request) => {
          if (request.command === 'describe' && !gatedOnce) {
            gatedOnce = true;
            gateStarted();
            await gatePromise;
          }
          return realRun(request);
        });

      const runtime = createDevRuntime(
        {
          sourcePath: project.areaPath,
          functionName: 'calculate',
        },
        undefined,
        { skipInitialDescribe: true, cacheDefinition: true },
      );

      const defPromise = runtime.definition();
      await startedPromise;

      // Retiring while describe is in flight must not kill the request with 503.
      const retireDone = runtime.retire();
      gateResolve();
      const def = await defPromise;
      expect(
        await runtime.calculate({
          definition: def,
          inputs: { width: 3, height: 5 },
        }),
      ).toEqual({ area: 15 });
      await retireDone;

      // Once drained, the retired runtime is closed to any further calls.
      await expect(runtime.definition()).rejects.toThrow(
        'Server is shutting down',
      );
      spy.mockRestore();

      // Verify close() still immediately aborts an in-flight retiring runtime.
      let abortStarted!: () => void;
      const abortStartedPromise = new Promise<void>((resolve) => {
        abortStarted = resolve;
      });
      const abortSpy = vi
        .spyOn(pythonProcess, 'runPythonProcessAsync')
        .mockImplementation(
          (request) =>
            new Promise((resolve) => {
              abortStarted();
              request.signal?.addEventListener(
                'abort',
                () =>
                  resolve({
                    pid: 0,
                    stdout: Buffer.alloc(0),
                    stderr: Buffer.alloc(0),
                    status: null,
                    signal: 'SIGKILL',
                  }),
                { once: true },
              );
            }),
        );
      const runtime2 = createDevRuntime(
        {
          sourcePath: project.areaPath,
          functionName: 'calculate',
        },
        undefined,
        { skipInitialDescribe: true },
      );
      const inFlight = runtime2.definition();
      await abortStartedPromise;
      const retiring = runtime2.retire();
      await runtime2.close();
      await expect(inFlight).rejects.toThrow('Server is shutting down');
      await retiring;
      abortSpy.mockRestore();
    });
  },
);
