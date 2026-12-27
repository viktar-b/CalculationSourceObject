import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { HttpError } from '../src/dev-errors.ts';
import { sendHttpError } from '../src/dev-http.ts';
import { createDevRuntime, type DevRuntime } from '../src/dev-runtime.ts';
import { startDevServer } from '../src/dev-server.ts';
import {
  buildApiDirectory,
  buildTargetLinks,
  DEV_API_VERSION,
  handleDevTargetRoute,
  reportTargetBasePath,
} from '../src/dev-target-routes.ts';

const pythonExecutable = process.env.PYTHON?.trim() || 'python3';
const hasCsoPython =
  spawnSync(pythonExecutable, ['-I', '-m', 'cso_python', '--help'], {
    stdio: 'ignore',
  }).status === 0;

const servers: { close: () => Promise<void> }[] = [];
const cleanupDirs: string[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) {
    await server.close();
  }
  for (const dir of cleanupDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function createStubRuntime() {
  const runId = '11111111-2222-3333-4444-555555555555';
  const definition = {
    version: '1' as const,
    function: 'calculate',
    fingerprint: 'a'.repeat(64),
    entryModuleId: 'area',
    entrySourceHash: 'a'.repeat(64),
    sourceManifest: [{ moduleId: 'area', sha256: 'a'.repeat(64) }],
    sourceClosureHash: 'b'.repeat(64),
    inputs: [
      {
        name: 'width',
        numericType: 'float' as const,
        glyph: 'w',
        description: 'Width',
        unit: 'm',
        default: 2,
      },
    ],
    outputs: [
      {
        name: 'area',
        numericType: 'float' as const,
        glyph: 'A',
        description: 'Area',
        unit: 'm^2',
      },
    ],
  };
  const summaryPayload = {
    id: runId,
    outputs: { area: 12 },
    checks: {
      sourceToDocumentConsistency: { status: 'passed' as const },
      independentReferenceAgreement: { status: 'not_applicable' as const },
      documentContent: { status: 'passed' as const },
      rendering: { status: 'pending' as const },
      visualInspection: { status: 'pending' as const },
    },
  };
  const runtime = {
    definition: vi.fn(async () => definition),
    invalidateDefinition: vi.fn(),
    calculate: vi.fn(async () => ({ area: 12 })),
    calculateBatch: vi.fn(async () => ({
      columns: ['area'],
      rows: [[12]],
      errors: [],
      summary: {
        total: 1,
        succeeded: 1,
        failed: 0,
        sourceClosureHash: 'b'.repeat(64),
        verification: {
          status: 'passed' as const,
          numericPolicy: 'scale-aware-typed-v1' as const,
        },
        independentReferenceAgreement: {
          status: 'not_applicable' as const,
          matched: 0,
        },
      },
    })),
    createRun: vi.fn(async () => summaryPayload),
    summary: vi.fn(() => summaryPayload),
    html: vi.fn(() => Buffer.from('<!doctype html><p>Area</p>')),
    pdf: vi.fn(async () => ({
      bytes: Buffer.from('%PDF-1.4\n'),
      sha256: 'c'.repeat(64),
    })),
    evidence: vi.fn(() => Buffer.from(`{"runId":"${runId}"}`)),
    steps: vi.fn(() =>
      Buffer.from(
        `{"runId":"${runId}","title":"Area","sourceClosureHash":"${'b'.repeat(64)}","inputs":[],"sections":[],"outputs":[]}`,
      ),
    ),
    retainedBytes: vi.fn(() => 0),
    isRenderingPdf: vi.fn(() => false),
    isBusy: vi.fn(() => false),
    retire: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
  } satisfies Record<keyof DevRuntime, unknown>;
  return { runtime: runtime as unknown as DevRuntime, runId, definition };
}

async function startHarness(
  handler: (
    request: IncomingMessage,
    response: ServerResponse,
  ) => Promise<void>,
) {
  const server = createServer(async (request, response) => {
    try {
      await handler(request, response);
    } catch (error) {
      sendHttpError(response, error);
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Missing localhost address');
  }
  const wrapped = {
    origin: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
  servers.push(wrapped);
  return wrapped;
}

describe('dev-target-routes discovery and dispatch', () => {
  test('builds consistent single and manifest API directories and per-report links', () => {
    expect(buildApiDirectory('single')).toEqual({
      mode: 'single',
      apiVersion: DEV_API_VERSION,
      routes: {
        api: '/api',
        definition: '/api/definition',
        calculate: '/api/calculate',
        calculateBatch: '/api/calculate/batch',
        runs: '/api/runs',
        runsResolve: '/api/runs/resolve',
        run: '/api/runs/:runId',
        reportHtml: '/api/runs/:runId/report.html',
        reportPdf: '/api/runs/:runId/report.pdf',
        evidence: '/api/runs/:runId/evidence.json',
        steps: '/api/runs/:runId/steps.json',
      },
    });

    expect(buildApiDirectory('manifest')).toEqual({
      mode: 'manifest',
      apiVersion: DEV_API_VERSION,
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

    expect(buildTargetLinks(reportTargetBasePath('rect-area'))).toEqual({
      definition: '/api/reports/rect-area/definition',
      calculate: '/api/reports/rect-area/calculate',
      calculateBatch: '/api/reports/rect-area/calculate/batch',
      runs: '/api/reports/rect-area/runs',
    });
  });

  test('dispatches every target route, preserves flat calculate response, sets headers, and invokes afterMutate', async () => {
    const { runtime, runId } = createStubRuntime();
    const afterMutate = vi.fn();
    let cachedRuntime: DevRuntime | undefined = runtime;
    const getRuntime = vi.fn(() => runtime);
    const basePath = '/api/reports/rect-area';

    const harness = await startHarness(async (request, response) => {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1');
      if (url.pathname.startsWith(`${basePath}/`)) {
        const handled = await handleDevTargetRoute(
          request,
          response,
          url.pathname.slice(basePath.length + 1),
          {
            basePath,
            getRuntime,
            lookupRuntime: () => cachedRuntime,
            afterMutate,
          },
        );
        if (handled) return;
      }
      throw new HttpError(404, 'Not found');
    });

    const defRes = await fetch(`${harness.origin}${basePath}/definition`);
    expect(defRes.status).toBe(200);
    expect(await defRes.json()).toMatchObject({ entryModuleId: 'area' });

    const calcRes = await fetch(`${harness.origin}${basePath}/calculate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"inputs":{"width":4}}',
    });
    expect(calcRes.status).toBe(200);
    expect(await calcRes.json()).toEqual({ area: 12 });
    expect(afterMutate).not.toHaveBeenCalled();

    const batchRes = await fetch(
      `${harness.origin}${basePath}/calculate/batch`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{"columns":["width"],"rows":[[4]]}',
      },
    );
    expect(batchRes.status).toBe(200);
    expect(await batchRes.json()).toMatchObject({
      columns: ['area'],
      rows: [[12]],
      errors: [],
      summary: { total: 1, succeeded: 1, failed: 0 },
    });
    expect(afterMutate).not.toHaveBeenCalled();

    const runRes = await fetch(`${harness.origin}${basePath}/runs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"inputs":{"width":4}}',
    });
    expect(runRes.status).toBe(201);
    expect(await runRes.json()).toMatchObject({
      id: runId,
      outputs: { area: 12 },
      html: `${basePath}/runs/${runId}/report.html`,
      pdf: `${basePath}/runs/${runId}/report.pdf`,
      evidence: `${basePath}/runs/${runId}/evidence.json`,
      steps: `${basePath}/runs/${runId}/steps.json`,
    });
    expect(afterMutate).toHaveBeenCalledTimes(1);

    const summaryRes = await fetch(
      `${harness.origin}${basePath}/runs/${runId}`,
    );
    expect(summaryRes.status).toBe(200);
    expect(await summaryRes.json()).toMatchObject({
      id: runId,
      html: `${basePath}/runs/${runId}/report.html`,
      pdf: `${basePath}/runs/${runId}/report.pdf`,
      evidence: `${basePath}/runs/${runId}/evidence.json`,
      steps: `${basePath}/runs/${runId}/steps.json`,
    });

    const htmlRes = await fetch(
      `${harness.origin}${basePath}/runs/${runId}/report.html`,
    );
    expect(htmlRes.status).toBe(200);
    expect(htmlRes.headers.get('content-type')).toBe(
      'text/html; charset=utf-8',
    );
    expect(await htmlRes.text()).toContain('Area');

    const pdfRes = await fetch(
      `${harness.origin}${basePath}/runs/${runId}/report.pdf`,
    );
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get('content-type')).toBe('application/pdf');
    expect(pdfRes.headers.get('content-disposition')).toBe(
      'attachment; filename="calculation.pdf"',
    );
    expect(pdfRes.headers.get('x-cso-pdf-sha256')).toBe('c'.repeat(64));
    expect(afterMutate).toHaveBeenCalledTimes(2);

    const evidenceRes = await fetch(
      `${harness.origin}${basePath}/runs/${runId}/evidence.json`,
    );
    expect(evidenceRes.status).toBe(200);
    expect(evidenceRes.headers.get('content-disposition')).toBe(
      'attachment; filename="calculation-evidence.json"',
    );
    expect(await evidenceRes.json()).toEqual({ runId });

    const stepsRes = await fetch(
      `${harness.origin}${basePath}/runs/${runId}/steps.json`,
    );
    expect(stepsRes.status).toBe(200);
    expect(stepsRes.headers.get('content-type')).toBe('application/json');
    expect(stepsRes.headers.get('content-disposition')).toBeNull();
    expect(await stepsRes.json()).toMatchObject({ runId, title: 'Area' });

    // report.md is deliberately omitted in v1
    const reportMdRes = await fetch(
      `${harness.origin}${basePath}/runs/${runId}/report.md`,
    );
    expect(reportMdRes.status).toBe(404);

    // Unknown subpath returns 404
    const unknownRes = await fetch(`${harness.origin}${basePath}/openapi.json`);
    expect(unknownRes.status).toBe(404);

    // lookupRuntime returning undefined produces 404 without calling getRuntime
    const callsBeforeEviction = getRuntime.mock.calls.length;
    cachedRuntime = undefined;
    const evictedRes = await fetch(
      `${harness.origin}${basePath}/runs/${runId}`,
    );
    expect(evictedRes.status).toBe(404);
    expect(getRuntime).toHaveBeenCalledTimes(callsBeforeEviction);
    expect(await evictedRes.json()).toMatchObject({
      error: 'Run expired or does not exist; calculate again',
    });
  });

  test.skipIf(!hasCsoPython)(
    'serves GET /api in single-file mode and follows every discovered route',
    async () => {
      const dir = mkdtempSync(join(tmpdir(), 'cso-single-discovery-'));
      cleanupDirs.push(dir);
      const sourcePath = join(dir, 'area.cso.py');
      writeFileSync(
        sourcePath,
        `from typing import Annotated
from cso_python import calculation, section, symbol

@calculation(id="area", title="Rectangle area")
@section(title="Rectangle", root=True)
def calculate(
    width: Annotated[float, symbol(glyph="w_{rect}", description="Width", unit="m")] = 2.0,
    height: Annotated[float, symbol(glyph="h_{rect}", description="Height", unit="m")] = 3.0,
):
    area: Annotated[float, symbol(glyph="A_{rect}", description="Area", unit="m^2")] = width * height
    return {"area": area}
`,
      );
      const server = await startDevServer({
        sourcePath,
        functionName: 'calculate',
        port: 0,
      });
      servers.push(server);

      const apiRes = await fetch(`${server.origin}/api`);
      expect(apiRes.status).toBe(200);
      expect(apiRes.headers.get('link')).toBeNull();
      const directory = (await apiRes.json()) as {
        mode: string;
        apiVersion: number;
        routes: Record<string, string>;
      };
      expect(directory).toEqual(buildApiDirectory('single'));

      expect((await fetch(`${server.origin}/api/openapi.json`)).status).toBe(
        404,
      );
      expect(
        (
          await fetch(`${server.origin}/api`, {
            headers: { Origin: 'https://evil.example' },
          })
        ).status,
      ).toBe(403);

      const defRes = await fetch(
        `${server.origin}${directory.routes.definition}`,
      );
      expect(defRes.status).toBe(200);

      const calcRes = await fetch(
        `${server.origin}${directory.routes.calculate}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{"inputs":{"width":5,"height":4}}',
        },
      );
      expect(calcRes.status).toBe(200);
      expect(await calcRes.json()).toEqual({ area: 20 });

      const runRes = await fetch(`${server.origin}${directory.routes.runs}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{"inputs":{"width":5,"height":4}}',
      });
      expect(runRes.status).toBe(201);
      const run = (await runRes.json()) as {
        id: string;
        html: string;
        pdf: string;
        evidence: string;
        steps: string;
      };
      expect(run.html).toBe(`/api/runs/${run.id}/report.html`);
      expect(run.pdf).toBe(`/api/runs/${run.id}/report.pdf`);
      expect(run.evidence).toBe(`/api/runs/${run.id}/evidence.json`);
      expect(run.steps).toBe(`/api/runs/${run.id}/steps.json`);
      expect((await fetch(`${server.origin}${run.html}`)).status).toBe(200);
      const evidenceRes = await fetch(`${server.origin}${run.evidence}`);
      expect(evidenceRes.status).toBe(200);
      const evidenceBytes = (await evidenceRes.arrayBuffer()).byteLength;
      const stepsRes = await fetch(`${server.origin}${run.steps}`);
      expect(stepsRes.status).toBe(200);
      const stepsText = await stepsRes.text();
      expect(Buffer.byteLength(stepsText)).toBeLessThan(evidenceBytes);
      const stepsJson = JSON.parse(stepsText) as {
        runId: string;
        title: string;
        inputs: { name: string; value: number }[];
        outputs: { name: string; value: number }[];
        sections: {
          items: {
            kind: string;
            formula?: string | null;
            substituted?: string | null;
          }[];
        }[];
      };
      expect(stepsJson.runId).toBe(run.id);
      expect(stepsJson.title).toBe('Rectangle area');
      expect(stepsJson.inputs.map((i) => [i.name, i.value])).toEqual([
        ['width', 5],
        ['height', 4],
      ]);
      expect(stepsJson.outputs).toMatchObject([{ name: 'area', value: 20 }]);
      const areaStep = stepsJson.sections[0]?.items.find(
        (item) => item.kind === 'symbol' && item.formula !== null,
      );
      expect(areaStep).toMatchObject({
        formula: 'w_{rect} * h_{rect}',
        substituted: '5 * 4',
      });

      const runtime = createDevRuntime({
        sourcePath,
        functionName: 'calculate',
      });
      try {
        const def = await runtime.definition();
        const created = await runtime.createRun({
          definition: def,
          inputs: { width: 5, height: 4 },
        });
        const beforeBytes = runtime.retainedBytes();
        const rawSteps = runtime.steps(created.id);
        expect(rawSteps.byteLength).toBeGreaterThan(0);
        expect(runtime.retainedBytes()).toBe(beforeBytes);
      } finally {
        await runtime.close();
      }
    },
  );
});
