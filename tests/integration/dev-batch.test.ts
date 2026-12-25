import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import {
  NUMERIC_POLICY_ID,
  parseExecutionResponse,
  referenceSourceBindingFrom,
} from '@cs-object/core';
import { afterEach, describe, expect, test } from 'vitest';
import { startManifestDevServer } from '../../packages/cso-cli/src/dev-manifest.ts';
import { startDevServer } from '../../packages/cso-cli/src/dev-server.ts';
import { resolvePython } from '../../scripts/resolve-python.ts';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const pythonExecutable = resolvePython(repoRoot);

const cleanupDirs: string[] = [];
const cleanupServers: { close: () => Promise<void> }[] = [];

afterEach(async () => {
  for (const server of cleanupServers.splice(0)) {
    await server.close();
  }
  for (const dir of cleanupDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  cleanupDirs.push(dir);
  return dir;
}

function generateBindings(rootDir: string): void {
  const res = spawnSync(
    pythonExecutable,
    ['-I', '-X', 'utf8', '-m', 'cso_python', 'bindings', rootDir],
    { encoding: 'utf8' },
  );
  if (res.status !== 0) {
    throw new Error(
      `cso_python bindings failed (${res.status}): ${res.stderr || res.stdout}`,
    );
  }
}

function runSingleExecute(
  sourcePath: string,
  fnName: string,
  inputsJson: string,
  projectRoot?: string,
) {
  const res = spawnSync(
    pythonExecutable,
    [
      '-I',
      '-X',
      'utf8',
      '-m',
      'cso_python',
      'execute',
      sourcePath,
      '--function',
      fnName,
      ...(projectRoot ? ['--project-root', projectRoot] : []),
      '--inputs-json',
      inputsJson,
      '--supported-execution-protocol',
      '4',
      '--supported-execution-protocol',
      '5',
    ],
    { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
  );
  if (res.status !== 0) {
    throw new Error(`execute failed: ${res.stderr || res.stdout}`);
  }
  const parsed = parseExecutionResponse(JSON.parse(res.stdout));
  if (!parsed.success || !parsed.data.ok) {
    throw new Error('Expected ok execution response');
  }
  return parsed.data.execution;
}

describe('POST .../calculate/batch integration', () => {
  test('matches single-row POST /calculate bit-for-bit across signed zero, int, defaults, bounds/choices, and preconditions', async () => {
    const dir = makeTempDir('cso-batch-parity-');
    const sourcePath = join(dir, 'parity.cso.py');
    writeFileSync(
      sourcePath,
      `from typing import Annotated, Literal
from cso_python import bounds, calculation, section, symbol

@calculation(id="parity", title="Batch parity")
@section(title="Parity", root=True)
def calculate(
    x: Annotated[float, bounds(ge=-100.0, le=100.0), symbol(glyph="x", description="X", unit="m")],
    y: Annotated[float, symbol(glyph="y", description="Y", unit="m")] = 2,
    z: Annotated[float, symbol(glyph="z", description="Z", unit="m")] = -0.0,
    n: Annotated[int, symbol(glyph="n", description="Count", unit="")] = 3,
    grade: Annotated[Literal[235, 355], symbol(glyph="g", description="Grade", unit="MPa")] = 355,
):
    assert x != 13.0, "x cannot be 13"
    total: Annotated[float, symbol(glyph="T", description="Total", unit="m")] = x + y + z + n
    signed_prod: Annotated[float, symbol(glyph="P", description="Product", unit="m^2")] = x * z
    scaled: Annotated[float, symbol(glyph="S", description="Scaled", unit="MPa")] = total * grade
    return {"total": total, "signed_prod": signed_prod, "scaled": scaled}
`,
    );

    const server = await startDevServer({
      sourcePath,
      functionName: 'calculate',
      port: 0,
    });
    cleanupServers.push(server);

    const validPayloads = [
      '{"x":4.0}',
      '{"x":-0.0}',
      '{"x":5,"y":2.5,"n":4,"grade":235}',
      '{"x":0.0,"z":-0.0,"n":-0}',
      '{"x":10.0}',
    ];
    const singleResults: {
      total: number;
      signed_prod: number;
      scaled: number;
    }[] = [];
    for (const inputsJson of validPayloads) {
      const res = await fetch(`${server.origin}/api/calculate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: `{"inputs":${inputsJson}}`,
      });
      expect(res.status, await res.clone().text()).toBe(200);
      singleResults.push(
        (await res.json()) as {
          total: number;
          signed_prod: number;
          scaled: number;
        },
      );
    }

    // Mix valid rows with bounds error, choice error, and precondition error
    const batchBody = `{"rows":[${validPayloads[0]},{"x":-200.0},${validPayloads[1]},{"x":5.0,"grade":275},{"x":13.0},${validPayloads[2]},${validPayloads[3]},${validPayloads[4]}]}`;
    const batchRes = await fetch(`${server.origin}/api/calculate/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: batchBody,
    });
    expect(batchRes.status, await batchRes.clone().text()).toBe(200);
    const batchText = await batchRes.text();
    // Preserves -0.0 in HTTP JSON response
    expect(batchText).toContain('-0.0');
    const batch = JSON.parse(batchText) as {
      columns: string[];
      rows: (number[] | null)[];
      errors: { row: number; code: string; stage: string }[];
      summary: {
        total: number;
        succeeded: number;
        failed: number;
        verification: { status: string; numericPolicy: string };
        independentReferenceAgreement: { status: string; matched: number };
      };
    };

    expect(batch.columns).toEqual(['total', 'signed_prod', 'scaled']);
    expect(batch.summary).toMatchObject({
      total: 8,
      succeeded: 5,
      failed: 3,
      verification: { status: 'passed', numericPolicy: NUMERIC_POLICY_ID },
      independentReferenceAgreement: { status: 'not_applicable', matched: 0 },
    });
    expect(batch.errors.map((e) => [e.row, e.code, e.stage])).toEqual([
      [1, 'INPUT_OUT_OF_RANGE', 'usage'],
      [3, 'INPUT_CHOICE_INVALID', 'usage'],
      [4, 'INPUT_PRECONDITION_FAILED', 'execution'],
    ]);

    const expectedIndices = [0, 2, 5, 6, 7];
    for (let i = 0; i < expectedIndices.length; i += 1) {
      const row = batch.rows[expectedIndices[i]];
      const single = singleResults[i];
      expect(row).not.toBeNull();
      if (!row) continue;
      expect(Object.is(row[0], single.total)).toBe(true);
      expect(Object.is(row[1], single.signed_prod)).toBe(true);
      expect(Object.is(row[2], single.scaled)).toBe(true);
    }

    // Under fail-fast, runtime precondition returns 422 (matching single-row POST /calculate)
    const ffPrecond = await fetch(`${server.origin}/api/calculate/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"onError":"fail-fast","rows":[{"x":4.0},{"x":13.0}]}',
    });
    expect(ffPrecond.status).toBe(422);

    // Under fail-fast, pre-validation bounds error returns 400
    const ffBounds = await fetch(`${server.origin}/api/calculate/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"onError":"fail-fast","rows":[{"x":4.0},{"x":-200.0}]}',
    });
    expect(ffBounds.status).toBe(400);
  });

  test('verifies external functions with fresh ADR-0012 adapter state per row', async () => {
    const dir = makeTempDir('cso-batch-external-');
    writeFileSync(
      join(dir, 'methods.py'),
      `from typing import Annotated, TypeAlias
from cso_python import external_function, symbol

Length: TypeAlias = Annotated[float, symbol(glyph="L", description="Length", unit="m")]
Area: TypeAlias = Annotated[float, symbol(glyph="A", description="Area", unit="m^2")]
Count: TypeAlias = Annotated[int, symbol(glyph="n", description="Calls", unit="")]

square = external_function(
    path="adapter.py",
    function="square",
    inputs={"length": Length},
    outputs={"area": Area, "count": Count},
    description="Square length with counter.",
)
`,
    );
    writeFileSync(
      join(dir, 'adapter.py'),
      `calls = 0

def square(*, length):
    global calls
    calls += 1
    if length < 0:
        raise ValueError("negative length")
    return {"area": length * length, "count": calls}
`,
    );
    const sourcePath = join(dir, 'root.cso.py');
    writeFileSync(
      sourcePath,
      `from typing import Annotated
from cso_python import calculation, section, symbol
from methods import Length
from _cso_bindings._external.methods import square

@calculation(id="ext_batch", title="External batch")
@section(title="External", root=True)
def calculate(length: Length = 3.0):
    first = square(length=length)
    doubled: Annotated[float, symbol(glyph="D", description="Doubled", unit="m^2")] = first["area"] * 2.0
    return {"doubled": doubled, "count": first["count"]}
`,
    );
    generateBindings(dir);

    const server = await startDevServer({
      sourcePath,
      functionName: 'calculate',
      port: 0,
    });
    cleanupServers.push(server);

    const res = await fetch(`${server.origin}/api/calculate/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"columns":["length"],"rows":[[3.0],[-1.0],[5.0],[4.0]]}',
    });
    expect(res.status, await res.clone().text()).toBe(200);
    const payload = (await res.json()) as {
      columns: string[];
      rows: (number[] | null)[];
      errors: { row: number; code: string }[];
      summary: {
        succeeded: number;
        failed: number;
        verification: { status: string };
      };
    };
    expect(payload.columns).toEqual(['doubled', 'count']);
    // ADR-0012: adapter counter resets to 1 on every row!
    expect(payload.rows).toEqual([[18, 1], null, [50, 1], [32, 1]]);
    expect(payload.errors).toMatchObject([
      { row: 1, code: 'EXTERNAL_EXECUTION_FAILED' },
    ]);
    expect(payload.summary).toMatchObject({
      succeeded: 3,
      failed: 1,
      verification: {
        status: 'passed',
        formulaConsistency: 'passed',
        externalCoverage: {
          calls: 1,
          results: 2,
          algorithmVerification: 'excluded',
        },
      },
    });

    // Side-by-side single-row POST /api/calculate parity on every succeeding row
    for (const [idx, length] of [
      [0, 3.0],
      [2, 5.0],
      [3, 4.0],
    ] as const) {
      const singleRes = await fetch(`${server.origin}/api/calculate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ inputs: { length } }),
      });
      expect(singleRes.status).toBe(200);
      const single = (await singleRes.json()) as Record<string, number>;
      expect(payload.rows[idx]).toEqual([single.doubled, single.count]);
    }
  });

  test('verifies protocol 3/5 methods, tables, checks, applicability, and boolean outcomes across rows', async () => {
    const dir = makeTempDir('cso-batch-proto5-');
    writeFileSync(
      join(dir, 'case.cso.py'),
      `from typing import Annotated, TypeAlias
from cso_python import applicable, boolean, calculation, check, section, symbol

Width: TypeAlias = Annotated[float, symbol(glyph="w_{case}", description="Case width", unit="m")]

@calculation(id="case", title="Case")
@section(title="Case", root=True)
def case(width: Width):
    applicable(id="wide-enough", targets=("result",), explanation="Width at least 2 m", predicate=width >= 2.0)
    result: Annotated[float, symbol(glyph="r_{case}", description="Case result", unit="m")] = width * 2.0 if width >= 5.0 else width + 1.0
    check(id="limit", targets=("result",), explanation="Result within 12 m", predicate=result <= 12.0)
    boolean(id="large", description="Large width", predicate=width >= 5.0)
    return {"result": result}
`,
    );
    const sourcePath = join(dir, 'compare.cso.py');
    writeFileSync(
      sourcePath,
      `from typing import Annotated
from cso_python import calculation, method, section, symbol, table
from _cso_bindings.case import case

@calculation(id="compare", title="Compare")
@section(title="Compare", root=True)
def compare(
    w: Annotated[float, symbol(glyph="w", description="Width", unit="m")] = 1.0,
):
    method(id="case", calculation=case, title="Case method")
    first = case(width=w)
    second = case(width=10.0)
    table(id="cases", method="case", title="Cases", cases={"Input": first, "Fixed": second})
    return {"result": first["result"]}
`,
    );
    generateBindings(dir);

    const server = await startDevServer({
      sourcePath,
      functionName: 'compare',
      port: 0,
    });
    cleanupServers.push(server);

    const res = await fetch(`${server.origin}/api/calculate/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"columns":["w"],"rows":[[1.0],[5.0],[7.0]]}',
    });
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await res.json()).toMatchObject({
      columns: ['result'],
      rows: [[2], [10], [14]],
      errors: [],
      summary: {
        total: 3,
        succeeded: 3,
        failed: 0,
        verification: { status: 'passed', numericPolicy: NUMERIC_POLICY_ID },
      },
    });

    // Standalone root-level check() and applicable() without method() wrapper
    const standaloneDir = makeTempDir('cso-batch-standalone-checks-');
    const standalonePath = join(standaloneDir, 'standalone.cso.py');
    writeFileSync(
      standalonePath,
      `from typing import Annotated
from cso_python import applicable, calculation, check, section, symbol

@calculation(id="standalone", title="Standalone")
@section(title="Standalone", root=True)
def calculate(
    x: Annotated[float, symbol(glyph="x", description="X", unit="m")],
):
    applicable(id="min-x", targets=("y",), explanation="x >= 2 m", predicate=x >= 2.0)
    y: Annotated[float, symbol(glyph="y", description="Y", unit="m")] = x * 2.0
    check(id="max-y", targets=("y",), explanation="y <= 10 m", predicate=y <= 10.0)
    return {"y": y}
`,
    );
    const standaloneServer = await startDevServer({
      sourcePath: standalonePath,
      functionName: 'calculate',
      port: 0,
    });
    cleanupServers.push(standaloneServer);
    const standaloneRes = await fetch(
      `${standaloneServer.origin}/api/calculate/batch`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{"columns":["x"],"rows":[[3.0],[1.0],[6.0]]}',
      },
    );
    expect(standaloneRes.status, await standaloneRes.clone().text()).toBe(200);
    expect(await standaloneRes.json()).toMatchObject({
      columns: ['y'],
      rows: [[6], [2], [12]],
      errors: [],
      summary: {
        total: 3,
        succeeded: 3,
        failed: 0,
        verification: { status: 'passed', numericPolicy: NUMERIC_POLICY_ID },
      },
    });
  });

  test('verifies --reference matching and fails closed with HTTP 422 on reference mismatch', async () => {
    const dir = makeTempDir('cso-batch-ref-');
    const sourcePath = join(dir, 'area.cso.py');
    writeFileSync(
      sourcePath,
      `from typing import Annotated
from cso_python import calculation, section, symbol

@calculation(id="area", title="Area")
@section(title="Area", root=True)
def calculate(
    w: Annotated[float, symbol(glyph="w", description="Width", unit="m")] = 2.0,
    h: Annotated[float, symbol(glyph="h", description="Height", unit="m")] = 3.0,
):
    area: Annotated[float, symbol(glyph="A", description="Area", unit="m^2")] = w * h
    return {"area": area}
`,
    );

    const exec0 = runSingleExecute(
      sourcePath,
      'calculate',
      '{"w":2.0,"h":3.0}',
    );
    const exec1 = runSingleExecute(
      sourcePath,
      'calculate',
      '{"w":4.0,"h":5.0}',
    );
    const areaSymbolId = exec0.authoring?.outputs.find(
      (o) => o.invocationId === 'root' && o.name === 'area',
    )?.symbolId;
    if (!areaSymbolId) throw new Error('Missing area symbolId');

    const referencePath = join(dir, 'reference.json');
    const writeRef = (secondExpected: number) => {
      writeFileSync(
        referencePath,
        JSON.stringify({
          referenceVersion: '1',
          cases: [
            {
              id: 'case-1',
              revision: 'ref-case-1',
              basis: {
                method: 'hand-check',
                derivation: '2 m * 3 m = 6 m^2',
                sourceDescription: 'Unit test independent hand calculation',
              },
              binding: referenceSourceBindingFrom(exec0),
              expected: [{ symbolId: areaSymbolId, value: 6.0, unit: 'm^2' }],
            },
            {
              id: 'case-2',
              revision: 'ref-case-2',
              basis: {
                method: 'hand-check',
                derivation: '4 m * 5 m = 20 m^2',
                sourceDescription: 'Unit test independent hand calculation',
              },
              binding: referenceSourceBindingFrom(exec1),
              expected: [
                { symbolId: areaSymbolId, value: secondExpected, unit: 'm^2' },
              ],
            },
          ],
        }),
      );
    };

    writeRef(20.0);
    const server = await startDevServer({
      sourcePath,
      functionName: 'calculate',
      referencePath,
      port: 0,
    });
    cleanupServers.push(server);

    // 3 rows: row 0 matches ref-case-1, row 1 has no ref, row 2 matches ref-case-2 -> matched: 2
    const passRes = await fetch(`${server.origin}/api/calculate/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"columns":["w","h"],"rows":[[2.0,3.0],[7.0,8.0],[4.0,5.0]]}',
    });
    expect(passRes.status, await passRes.clone().text()).toBe(200);
    expect(await passRes.json()).toMatchObject({
      columns: ['area'],
      rows: [[6], [56], [20]],
      errors: [],
      summary: {
        total: 3,
        succeeded: 3,
        failed: 0,
        verification: { status: 'passed', numericPolicy: NUMERIC_POLICY_ID },
        independentReferenceAgreement: { status: 'passed', matched: 2 },
      },
    });

    // Tamper ref-case-2 expectation -> batch MUST fail closed with 422 and zero partial results!
    writeRef(999.0);
    const failRes = await fetch(`${server.origin}/api/calculate/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"columns":["w","h"],"rows":[[2.0,3.0],[4.0,5.0]]}',
    });
    expect(failRes.status).toBe(422);
    const failBody = (await failRes.json()) as {
      error: string;
      rows?: unknown;
      diagnostics: { code: string }[];
    };
    expect(failBody.rows).toBeUndefined();
    expect(
      failBody.diagnostics.some((d) => d.code === 'REFERENCE_FORMULA_MISMATCH'),
    ).toBe(true);
  });

  test('supports manifest mode POST /api/reports/:id/calculate/batch and client disconnect kills Python worker', async () => {
    const dir = makeTempDir('cso-batch-manifest-');
    writeFileSync(
      join(dir, 'area.cso.py'),
      `from typing import Annotated
from cso_python import calculation, section, symbol

@calculation(id="area", title="Area")
@section(title="Area", root=True)
def calculate(
    w: Annotated[float, symbol(glyph="w", description="Width", unit="m")] = 2.0,
    h: Annotated[float, symbol(glyph="h", description="Height", unit="m")] = 3.0,
):
    area: Annotated[float, symbol(glyph="A", description="Area", unit="m^2")] = w * h
    return {"area": area}
`,
    );
    writeFileSync(
      join(dir, 'methods.py'),
      `from typing import Annotated, TypeAlias
from cso_python import external_function, symbol

Val: TypeAlias = Annotated[float, symbol(glyph="v", description="Val", unit="")]
slow = external_function(
    path="slow_adapter.py",
    function="slow",
    inputs={"x": Val},
    outputs={"y": Val},
    description="Slow adapter for disconnect test.",
)
`,
    );
    const startedMarker = join(dir, 'slow-started');
    writeFileSync(
      join(dir, 'slow_adapter.py'),
      `import time
from pathlib import Path

def slow(*, x):
    Path(${JSON.stringify(startedMarker)}).write_text("started", encoding="utf-8")
    time.sleep(30)
    return x + 1.0
`,
    );
    writeFileSync(
      join(dir, 'slow.cso.py'),
      `from cso_python import calculation, section
from methods import Val
from _cso_bindings._external.methods import slow

@calculation(id="slow", title="Slow")
@section(title="Slow", root=True)
def calculate(x: Val = 1.0):
    res = slow(x=x)
    return {"y": res["y"]}
`,
    );
    generateBindings(dir);
    const manifestPath = join(dir, 'reports.json');
    writeFileSync(
      manifestPath,
      JSON.stringify([
        {
          id: 'rect-area',
          title: 'Area',
          source: 'area.cso.py',
          function: 'calculate',
        },
        {
          id: 'slow-calc',
          title: 'Slow',
          source: 'slow.cso.py',
          function: 'calculate',
        },
      ]),
    );

    const server = await startManifestDevServer({
      manifestPath,
      port: 0,
      watch: false,
    });
    cleanupServers.push(server);

    const detail = (await (
      await fetch(`${server.origin}/api/reports/rect-area`)
    ).json()) as { links: { calculateBatch: string } };
    expect(detail.links.calculateBatch).toBe(
      '/api/reports/rect-area/calculate/batch',
    );

    const res = await fetch(`${server.origin}${detail.links.calculateBatch}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"columns":["w","h"],"rows":[[2,3],[4,5]]}',
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      columns: ['area'],
      rows: [[6], [20]],
      summary: { total: 2, succeeded: 2, failed: 0 },
    });

    // Start slow batch on slow-calc, verify rect-area returns 429 (shared manifest batchLock),
    // then drop client socket and verify lock frees promptly (child SIGKILLed).
    const parsedUrl = new URL(server.origin);
    const slowReq = httpRequest({
      hostname: parsedUrl.hostname,
      port: Number(parsedUrl.port),
      path: '/api/reports/slow-calc/calculate/batch',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    slowReq.on('error', () => {});
    slowReq.end('{"columns":["x"],"rows":[[1.0]]}');

    const { existsSync } = await import('node:fs');
    await expect
      .poll(() => existsSync(startedMarker), { timeout: 10_000 })
      .toBe(true);

    const busyRes = await fetch(
      `${server.origin}/api/reports/rect-area/calculate/batch`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{"columns":["w","h"],"rows":[[2,3]]}',
      },
    );
    expect(busyRes.status).toBe(429);

    // Destroy client connection -> kills Python child -> batchLock releases within ~1s (NOT 30s!)
    slowReq.destroy();
    await expect
      .poll(
        async () =>
          (
            await fetch(
              `${server.origin}/api/reports/rect-area/calculate/batch`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: '{"columns":["w","h"],"rows":[[2,3]]}',
              },
            )
          ).status,
        { timeout: 5_000 },
      )
      .toBe(200);
  }, 30_000);

  test('verifies 1,000 rows of en1993-hot-formed-i-effective-bending with single-row parity', async () => {
    const workDir = makeTempDir('cso-batch-en1993-');
    const projectRoot = join(workDir, 'calculations');
    cpSync(join(repoRoot, 'library/calculations'), projectRoot, {
      recursive: true,
      filter: (src) =>
        !src.includes('_cso_bindings') && !src.includes('__pycache__'),
    });
    generateBindings(projectRoot);

    const sourcePath = join(
      projectRoot,
      'standards/en1993/gen1/cen/assemblies/hot_rolled_i/effective_bending.cso.py',
    );
    const server = await startDevServer({
      sourcePath,
      functionName: 'calculate',
      projectRoot,
      port: 0,
    });
    cleanupServers.push(server);

    const grades = [235, 275, 355, 420, 460] as const;
    const rows: [number, number, number, number, number, number, number][] = [];
    for (let i = 0; i < 1000; i += 1) {
      const depth = 300 + (i % 25) * 30;
      const width = 150 + (i % 10) * 18;
      const tw = 6.5 + (i % 8) * 2.0;
      const tf = 10.0 + (i % 12) * 2.5;
      const r = 12.0 + (i % 5) * 3.0;
      const grade = grades[i % grades.length];
      const part = grade >= 420 ? 3 : 2;
      rows.push([depth, width, tw, tf, r, grade, part]);
    }

    const started = performance.now();
    const batchRes = await fetch(`${server.origin}/api/calculate/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        columns: [
          'section_depth',
          'section_width',
          'web_thickness',
          'flange_thickness',
          'root_radius',
          'steel_grade',
          'en10025_part',
        ],
        rows,
      }),
    });
    const elapsedMs = performance.now() - started;

    expect(batchRes.status, await batchRes.clone().text()).toBe(200);
    const payload = (await batchRes.json()) as {
      columns: string[];
      rows: (number[] | null)[];
      errors: unknown[];
      summary: {
        total: number;
        succeeded: number;
        failed: number;
        verification: { status: string; numericPolicy: string };
      };
    };

    expect(payload.summary).toMatchObject({
      total: 1000,
      succeeded: 1000,
      failed: 0,
      verification: { status: 'passed', numericPolicy: NUMERIC_POLICY_ID },
    });
    expect(payload.errors).toEqual([]);
    expect(payload.rows).toHaveLength(1000);
    // Contention-safe ceiling inside parallel vitest; standalone benchmark enforces < 3,000 ms
    expect(elapsedMs).toBeLessThan(15_000);

    // Spot-check bit-for-bit parity against single-row POST /api/calculate
    for (const sampleIndex of [0, 333, 999]) {
      const [h, b, tw, tf, r, grade, part] = rows[sampleIndex];
      const singleRes = await fetch(`${server.origin}/api/calculate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          inputs: {
            section_depth: h,
            section_width: b,
            web_thickness: tw,
            flange_thickness: tf,
            root_radius: r,
            steel_grade: grade,
            en10025_part: part,
          },
        }),
      });
      expect(singleRes.status).toBe(200);
      const singleOutputs = (await singleRes.json()) as Record<string, number>;
      const batchRow = payload.rows[sampleIndex];
      expect(batchRow).not.toBeNull();
      if (!batchRow) continue;
      for (let col = 0; col < payload.columns.length; col += 1) {
        const colName = payload.columns[col];
        expect(Object.is(batchRow[col], singleOutputs[colName])).toBe(true);
      }
    }
  }, 60_000);
});
