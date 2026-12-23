import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  type BatchRowDelta,
  type CalculationDefinition,
  type ExecutionResponse,
  NUMERIC_POLICY_ID,
  namespacedId,
  type PackedBatchRowDelta,
  sourceClosureHash,
} from '@cs-object/core';
import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  type BatchWorkerSpawner,
  executeDevBatch,
  serializeBatchStdinPayload,
} from '../src/dev-batch.ts';
import { HttpError } from '../src/dev-errors.ts';
import {
  BATCH_MAX_BODY_BYTES,
  parseDevBatchRequest,
  readBody,
  sendHttpError,
} from '../src/dev-http.ts';
import { startManifestDevServer } from '../src/dev-manifest.ts';
import { createConcurrencyLock, createDevRuntime } from '../src/dev-runtime.ts';
import { startDevServer } from '../src/dev-server.ts';
import { handleDevTargetRoute } from '../src/dev-target-routes.ts';
import { stringifyJson } from '../src/json.ts';
import { runPythonNdjsonStream } from '../src/python-process.ts';

const MODULE_ID = 'square.cso.py';
const SOURCE_HASH = 'a'.repeat(64);
const SOURCE_MANIFEST = [{ moduleId: MODULE_ID, sha256: SOURCE_HASH }];
const CLOSURE_HASH = sourceClosureHash(SOURCE_MANIFEST);
const X_SYMBOL_ID = namespacedId('symbol', 'root', 'x');
const AREA_SYMBOL_ID = namespacedId('symbol', 'root', 'area');
const PERIM_SYMBOL_ID = namespacedId('symbol', 'root', 'perimeter');
const SECTION_ID = namespacedId('section', 'root', 'square');

const span = (line: number) => ({
  moduleId: MODULE_ID,
  start: { line, column: 0 },
  end: { line, column: 10 },
});

const sampleDefinition: CalculationDefinition = {
  version: '1',
  function: 'square',
  fingerprint: 'f'.repeat(64),
  entryModuleId: MODULE_ID,
  entrySourceHash: SOURCE_HASH,
  sourceManifest: SOURCE_MANIFEST,
  sourceClosureHash: CLOSURE_HASH,
  inputs: [
    {
      name: 'x',
      numericType: 'float',
      glyph: 'x',
      description: 'Side length',
      unit: 'm',
      bounds: { gt: 0, le: 100 },
    },
    {
      name: 'grade',
      numericType: 'int',
      glyph: 'g',
      description: 'Grade',
      unit: 'MPa',
      default: 355,
      defaultNumericKind: 'int',
      choices: [{ value: 235 }, { value: 355 }, { value: 460 }],
    },
    {
      name: 'factor',
      numericType: 'float',
      glyph: 'k',
      description: 'Factor',
      unit: '',
      default: 2,
      defaultNumericKind: 'int',
    },
  ],
  outputs: [
    {
      name: 'area',
      numericType: 'float',
      glyph: 'A',
      description: 'Area',
      unit: 'm^2',
    },
    {
      name: 'perimeter',
      numericType: 'float',
      glyph: 'P',
      description: 'Perimeter',
      unit: 'm',
    },
  ],
};

const simpleDefinition: CalculationDefinition = {
  ...sampleDefinition,
  inputs: [
    {
      name: 'x',
      numericType: 'float',
      glyph: 'x',
      description: 'Side length',
      unit: 'm',
    },
  ],
};

function makeBaseExecutionResponse(x: number): ExecutionResponse {
  const area = x * x;
  const perimeter = 4 * x;
  return {
    protocolVersion: '2',
    ok: true,
    diagnostics: [],
    execution: {
      cso: {
        schemaVersion: '1.0.0',
        title: 'Square',
        source: { id: 'square', metadata: {} },
        rootSectionIds: [SECTION_ID],
        sections: [
          {
            id: SECTION_ID,
            title: 'Square',
            items: [
              {
                kind: 'symbol',
                symbol: {
                  id: X_SYMBOL_ID,
                  glyph: 'x',
                  unit: 'm',
                  valueTree: {
                    rootKey: 'n1',
                    result: { kind: 'number', value: x, numericKind: 'float' },
                    nodes: [
                      {
                        key: 'n1',
                        mode: 'LITERAL',
                        literal: {
                          kind: 'number',
                          value: x,
                          numericKind: 'float',
                        },
                      },
                    ],
                  },
                },
              },
              {
                kind: 'symbol',
                symbol: {
                  id: AREA_SYMBOL_ID,
                  glyph: 'A',
                  unit: 'm^2',
                  valueTree: {
                    rootKey: 'n2',
                    result: {
                      kind: 'number',
                      value: area,
                      numericKind: 'float',
                    },
                    nodes: [
                      {
                        key: 'n1',
                        mode: 'SYMBOL',
                        symbol: { id: X_SYMBOL_ID },
                      },
                      {
                        key: 'n2',
                        mode: 'FUNCTION',
                        funcSpec: { id: 'fg.multiply' },
                        funcArgs: [{ key: 'n1' }, { key: 'n1' }],
                      },
                    ],
                  },
                },
              },
              {
                kind: 'symbol',
                symbol: {
                  id: PERIM_SYMBOL_ID,
                  glyph: 'P',
                  unit: 'm',
                  valueTree: {
                    rootKey: 'n3',
                    result: {
                      kind: 'number',
                      value: perimeter,
                      numericKind: 'float',
                    },
                    nodes: [
                      {
                        key: 'n1',
                        mode: 'LITERAL',
                        literal: {
                          kind: 'number',
                          value: 4,
                          numericKind: 'int',
                        },
                      },
                      {
                        key: 'n2',
                        mode: 'SYMBOL',
                        symbol: { id: X_SYMBOL_ID },
                      },
                      {
                        key: 'n3',
                        mode: 'FUNCTION',
                        funcSpec: { id: 'fg.multiply' },
                        funcArgs: [{ key: 'n1' }, { key: 'n2' }],
                      },
                    ],
                  },
                },
              },
            ],
          },
        ],
      },
      authoring: {
        version: '2',
        parameters: [
          {
            invocationId: 'root',
            parameterName: 'x',
            symbolId: X_SYMBOL_ID,
            numericType: 'float',
            unit: 'm',
            location: span(2),
            origin: { kind: 'local' },
          },
        ],
        uses: [],
        outputDeclarations: [
          {
            invocationId: 'root',
            name: 'area',
            symbolId: AREA_SYMBOL_ID,
            source: { kind: 'symbol', symbolId: AREA_SYMBOL_ID },
            location: span(10),
          },
          {
            invocationId: 'root',
            name: 'perimeter',
            symbolId: PERIM_SYMBOL_ID,
            source: { kind: 'symbol', symbolId: PERIM_SYMBOL_ID },
            location: span(11),
          },
        ],
        outputs: [
          {
            invocationId: 'root',
            name: 'area',
            symbolId: AREA_SYMBOL_ID,
            source: { kind: 'symbol', symbolId: AREA_SYMBOL_ID },
            location: span(10),
            value: area,
            numericKind: 'float',
          },
          {
            invocationId: 'root',
            name: 'perimeter',
            symbolId: PERIM_SYMBOL_ID,
            source: { kind: 'symbol', symbolId: PERIM_SYMBOL_ID },
            location: span(11),
            value: perimeter,
            numericKind: 'float',
          },
        ],
      },
      entry: {
        moduleId: MODULE_ID,
        function: 'square',
        sourceHash: SOURCE_HASH,
        invocationId: 'root',
        resolvedInputs: { x },
        resolvedInputKinds: { x: 'float' },
      },
      sourceManifest: SOURCE_MANIFEST,
      sourceClosureHash: CLOSURE_HASH,
      invocations: [
        {
          id: 'root',
          moduleId: MODULE_ID,
          function: 'square',
          resolvedInputs: { x },
          resolvedInputKinds: { x: 'float' },
          inputBindings: [
            {
              kind: 'entrySupplied',
              parameterName: 'x',
              parameterLocation: span(2),
              value: x,
              numericKind: 'float',
            },
          ],
          symbols: [
            {
              symbolId: X_SYMBOL_ID,
              localId: 'x',
              variableName: 'x',
              definitionLocation: span(2),
              kind: 'input',
              givenSource: { kind: 'parameter', parameterName: 'x' },
            },
            {
              symbolId: AREA_SYMBOL_ID,
              localId: 'area',
              variableName: 'area',
              definitionLocation: span(5),
              kind: 'formula',
              address: { symbolId: AREA_SYMBOL_ID, nodeKey: 'n2' },
            },
            {
              symbolId: PERIM_SYMBOL_ID,
              localId: 'perimeter',
              variableName: 'perimeter',
              definitionLocation: span(6),
              kind: 'formula',
              address: { symbolId: PERIM_SYMBOL_ID, nodeKey: 'n3' },
            },
          ],
        },
      ],
      observations: [
        {
          symbolId: X_SYMBOL_ID,
          invocationId: 'root',
          kind: 'input',
          definitionLocation: span(2),
          value: x,
          numericKind: 'float',
        },
        {
          symbolId: AREA_SYMBOL_ID,
          invocationId: 'root',
          kind: 'formula',
          definitionLocation: span(5),
          value: area,
          numericKind: 'float',
        },
        {
          symbolId: PERIM_SYMBOL_ID,
          invocationId: 'root',
          kind: 'formula',
          definitionLocation: span(6),
          value: perimeter,
          numericKind: 'float',
        },
      ],
      assets: [],
      versions: {
        pythonPackage: '1.2.0',
        pythonInterpreter: '/usr/bin/python3',
        pythonVersion: '3.12.0',
      },
    },
  };
}

function makeDelta(
  x: number,
  overrides?: { area?: number; outputArea?: number },
): BatchRowDelta {
  const area = overrides?.area ?? x * x;
  const outputArea = overrides?.outputArea ?? area;
  const perimeter = 4 * x;
  return {
    entry: { resolvedInputs: { x }, resolvedInputKinds: { x: 'float' } },
    invocations: [
      {
        id: 'root',
        resolvedInputs: { x },
        resolvedInputKinds: { x: 'float' },
      },
    ],
    observations: [
      { symbolId: X_SYMBOL_ID, value: x, numericKind: 'float' },
      { symbolId: AREA_SYMBOL_ID, value: area, numericKind: 'float' },
      { symbolId: PERIM_SYMBOL_ID, value: perimeter, numericKind: 'float' },
    ],
    outputs: [
      {
        invocationId: 'root',
        name: 'area',
        value: outputArea,
        numericKind: 'float',
      },
      {
        invocationId: 'root',
        name: 'perimeter',
        value: perimeter,
        numericKind: 'float',
      },
    ],
  };
}

function makePackedDelta(
  x: number,
  overrides?: {
    area?: number;
    outputArea?: number;
    ik?: string[];
    ok?: string;
    uk?: string;
    rb?: PackedBatchRowDelta['rb'];
  },
): PackedBatchRowDelta {
  const area = overrides?.area ?? x * x;
  const outputArea = overrides?.outputArea ?? area;
  const perimeter = 4 * x;
  return {
    iv: [[x]],
    ik: overrides?.ik ?? ['f'],
    ov: [x, area, perimeter],
    ok: overrides?.ok ?? 'fff',
    uv: [outputArea, perimeter],
    uk: overrides?.uk ?? 'ff',
    ...(overrides?.rb === undefined ? {} : { rb: overrides.rb }),
  };
}

function fakeWorkerFromFrames(
  frames: readonly unknown[],
  exit: { status?: number | null; error?: Error } = {},
): BatchWorkerSpawner {
  return async (request) => {
    for (const frame of frames) {
      if (request.signal.aborted) break;
      request.onLine(typeof frame === 'string' ? frame : stringifyJson(frame));
    }
    return {
      pid: 999,
      stderr: Buffer.alloc(0),
      status: request.signal.aborted ? null : (exit.status ?? 0),
      signal: request.signal.aborted ? 'SIGKILL' : null,
      ...(exit.error ? { error: exit.error } : {}),
    };
  };
}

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

describe('parseDevBatchRequest', () => {
  test('parses columnar and row-object requests, fixed, outputs, tokens, and leaves omitted defaults unset', () => {
    const columnar = parseDevBatchRequest(
      Buffer.from(
        '{"columns":["x"],"fixed":{"grade":235},"outputs":["perimeter"],"rows":[[2.0],[1e1]]}',
      ),
      sampleDefinition,
    );
    expect(columnar).toEqual({
      totalRows: 2,
      outputColumns: ['perimeter'],
      onError: 'collect',
      prevalidationErrors: [],
      validRows: [
        {
          row: 0,
          inputs: { grade: 235, x: 2 },
          inputTokens: { grade: '235', x: '2.0' },
        },
        {
          row: 1,
          inputs: { grade: 235, x: 10 },
          inputTokens: { grade: '235', x: '1e1' },
        },
      ],
    });
    // Omitted default `factor` is NOT merged in Node
    expect(Object.hasOwn(columnar.validRows[0].inputs, 'factor')).toBe(false);

    const rowObjects = parseDevBatchRequest(
      '{"fixed":{"factor":-0.0},"rows":[{"x":4.5},{"x":5,"grade":460}]}',
      sampleDefinition,
    );
    expect(rowObjects.outputColumns).toEqual(['area', 'perimeter']);
    expect(rowObjects.validRows).toHaveLength(2);
    expect(Object.is(rowObjects.validRows[0].inputs.factor, -0)).toBe(true);
    expect(rowObjects.validRows[0].inputTokens).toEqual({
      factor: '-0.0',
      x: '4.5',
    });
    expect(Object.hasOwn(rowObjects.validRows[0].inputs, 'grade')).toBe(false);
    expect(rowObjects.validRows[1].inputTokens).toEqual({
      factor: '-0.0',
      x: '5',
      grade: '460',
    });

    // Empty rows works with or without columns
    expect(parseDevBatchRequest('{"rows":[]}', sampleDefinition)).toMatchObject(
      {
        totalRows: 0,
        validRows: [],
        prevalidationErrors: [],
        outputColumns: ['area', 'perimeter'],
      },
    );
    expect(
      parseDevBatchRequest('{"columns":["x"],"rows":[]}', sampleDefinition),
    ).toMatchObject({ totalRows: 0, validRows: [] });
  });

  test('collects per-row bounds/choice errors under collect and throws 400 under fail-fast', () => {
    const body = '{"columns":["x","grade"],"rows":[[-1,355],[4,275],[5,355]]}';
    const collected = parseDevBatchRequest(body, sampleDefinition);
    expect(collected.validRows).toHaveLength(1);
    expect(collected.validRows[0].row).toBe(2);
    expect(collected.prevalidationErrors).toMatchObject([
      { row: 0, stage: 'usage', code: 'INPUT_OUT_OF_RANGE' },
      { row: 1, stage: 'usage', code: 'INPUT_CHOICE_INVALID' },
    ]);

    expect(() =>
      parseDevBatchRequest(
        '{"columns":["x","grade"],"onError":"fail-fast","rows":[[-1,355],[5,355]]}',
        sampleDefinition,
      ),
    ).toThrow(HttpError);
  });

  test.each([
    ['invalid JSON', '{not json'],
    ['duplicate top-level key', '{"rows":[],"rows":[]}'],
    ['duplicate row key', '{"rows":[{"x":1,"x":2}]}'],
    ['unknown top-level key', '{"rows":[],"extra":1}'],
    ['missing rows', '{"columns":["x"]}'],
    ['non-array rows', '{"rows":{}}'],
    ['columns missing for array rows', '{"rows":[[1]]}'],
    ['columns provided for object rows', '{"columns":["x"],"rows":[{"x":1}]}'],
    ['unknown column', '{"columns":["unknown"],"rows":[[1]]}'],
    ['duplicate column', '{"columns":["x","x"],"rows":[[1,2]]}'],
    ['fixed-column overlap', '{"columns":["x"],"fixed":{"x":1},"rows":[[2]]}'],
    ['fixed-row-object overlap', '{"fixed":{"x":1},"rows":[{"x":2}]}'],
    ['row length mismatch', '{"columns":["x"],"rows":[[1,2]]}'],
    ['mixed row shapes', '{"columns":["x"],"rows":[[1],{"x":2}]}'],
    ['empty outputs', '{"rows":[],"outputs":[]}'],
    ['unknown output', '{"rows":[],"outputs":["missing"]}'],
    ['duplicate output', '{"rows":[],"outputs":["area","area"]}'],
    ['invalid onError', '{"rows":[],"onError":"ignore"}'],
    ['float token for int', '{"columns":["x","grade"],"rows":[[2,355.0]]}'],
    ['unsafe bare int', '{"columns":["x"],"rows":[[9007199254740993]]}'],
    ['null cell', '{"columns":["x"],"rows":[[null]]}'],
    ['bool cell', '{"columns":["x"],"rows":[[true]]}'],
    ['string cell', '{"columns":["x"],"rows":[["5"]]}'],
    ['missing required param columnar', '{"columns":["grade"],"rows":[[355]]}'],
    ['missing required param object', '{"rows":[{"grade":355}]}'],
    [
      'empty rows with explicit columns missing required',
      '{"columns":["grade"],"rows":[]}',
    ],
    [
      'empty rows with invalid fixed bounds under fail-fast',
      '{"fixed":{"x":-10},"onError":"fail-fast","rows":[]}',
    ],
    ['prototype top-level key __proto__', '{"__proto__":{},"rows":[]}'],
    ['prototype top-level key constructor', '{"constructor":1,"rows":[]}'],
    ['prototype fixed key toString', '{"fixed":{"toString":1},"rows":[]}'],
    [
      'prototype column name hasOwnProperty',
      '{"columns":["hasOwnProperty"],"rows":[[1]]}',
    ],
    ['prototype output name __proto__', '{"outputs":["__proto__"],"rows":[]}'],
    ['prototype row key __proto__', '{"rows":[{"x":1,"__proto__":2}]}'],
  ])('rejects structural error (%s) with HTTP 400', (_label, payload) => {
    try {
      parseDevBatchRequest(payload, sampleDefinition);
      expect.unreachable('Expected HttpError(400)');
    } catch (error) {
      expect(error).toBeInstanceOf(HttpError);
      expect((error as HttpError).status).toBe(400);
    }
  });

  test('rejects more than 10,000 rows with HTTP 400', () => {
    const rows = Array.from({ length: 10_001 }, () => [1]);
    const payload = JSON.stringify({ columns: ['x'], rows });
    try {
      parseDevBatchRequest(payload, simpleDefinition);
      expect.unreachable('Expected HttpError(400)');
    } catch (error) {
      expect(error).toBeInstanceOf(HttpError);
      expect((error as HttpError).status).toBe(400);
    }
  });

  test('supports optional stricter maxRows override for hosted deployments', () => {
    const okPayload = JSON.stringify({
      columns: ['x'],
      rows: Array.from({ length: 100 }, () => [1]),
    });
    const parsed = parseDevBatchRequest(okPayload, simpleDefinition, {
      maxRows: 100,
    });
    expect(parsed.totalRows).toBe(100);

    const tooManyPayload = JSON.stringify({
      columns: ['x'],
      rows: Array.from({ length: 101 }, () => [1]),
    });
    try {
      parseDevBatchRequest(tooManyPayload, simpleDefinition, { maxRows: 100 });
      expect.unreachable('Expected HttpError(400)');
    } catch (error) {
      expect(error).toBeInstanceOf(HttpError);
      expect((error as HttpError).status).toBe(400);
      expect((error as HttpError).message).toContain('100');
    }
  });
});

describe('readBody limit parameterization', () => {
  test('enforces 64 KiB default and 4 MiB batch body limits with HTTP 413', async () => {
    const server = createServer(async (req, res) => {
      try {
        const isBatch = req.url === '/batch';
        const text = await readBody(
          req,
          isBatch ? { maxBytes: BATCH_MAX_BODY_BYTES } : {},
        );
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ bytes: Buffer.byteLength(text) }));
      } catch (error) {
        sendHttpError(res, error);
      }
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('No address');
    const origin = `http://127.0.0.1:${addr.port}`;
    cleanupServers.push({
      close: () =>
        new Promise<void>((resolve) => {
          server.closeAllConnections();
          server.close(() => resolve());
        }),
    });

    const body100k = ' '.repeat(100 * 1024);
    expect(
      (await fetch(`${origin}/single`, { method: 'POST', body: body100k }))
        .status,
    ).toBe(413);
    const batch100k = await fetch(`${origin}/batch`, {
      method: 'POST',
      body: body100k,
    });
    expect(batch100k.status).toBe(200);
    expect(await batch100k.json()).toEqual({ bytes: 100 * 1024 });

    const over4MiB = Buffer.alloc(BATCH_MAX_BODY_BYTES + 1, 0x20);
    const batchTooLarge = await fetch(`${origin}/batch`, {
      method: 'POST',
      body: over4MiB,
    });
    expect(batchTooLarge.status).toBe(413);
  });
});

describe('executeDevBatch with fake NDJSON worker', () => {
  test('skips spawning Python for empty rows or when all rows fail pre-validation', async () => {
    const spawner = vi.fn<BatchWorkerSpawner>();
    const emptyReq = parseDevBatchRequest('{"rows":[]}', sampleDefinition);
    const emptyRes = await executeDevBatch({
      sourcePath: MODULE_ID,
      functionName: 'square',
      definition: sampleDefinition,
      request: emptyReq,
      spawnBatchWorker: spawner,
    });
    expect(spawner).not.toHaveBeenCalled();
    expect(emptyRes).toEqual({
      columns: ['area', 'perimeter'],
      rows: [],
      errors: [],
      summary: {
        total: 0,
        succeeded: 0,
        failed: 0,
        sourceClosureHash: CLOSURE_HASH,
        verification: {
          status: 'not_applicable',
          numericPolicy: NUMERIC_POLICY_ID,
        },
        independentReferenceAgreement: {
          status: 'not_applicable',
          matched: 0,
        },
      },
    });

    const allFailedReq = parseDevBatchRequest(
      '{"columns":["x"],"rows":[[-5],[0]]}',
      sampleDefinition,
    );
    const allFailedRes = await executeDevBatch({
      sourcePath: MODULE_ID,
      functionName: 'square',
      definition: sampleDefinition,
      request: allFailedReq,
      spawnBatchWorker: spawner,
    });
    expect(spawner).not.toHaveBeenCalled();
    expect(allFailedRes.rows).toEqual([null, null]);
    expect(allFailedRes.errors).toHaveLength(2);
    expect(allFailedRes.summary).toEqual({
      total: 2,
      succeeded: 0,
      failed: 2,
      sourceClosureHash: CLOSURE_HASH,
      verification: {
        status: 'not_applicable',
        numericPolicy: NUMERIC_POLICY_ID,
      },
      independentReferenceAgreement: {
        status: 'not_applicable',
        matched: 0,
      },
    });
  });

  test('verifies valid base + delta stream and merges pre-validation and runtime collectable row_errors', async () => {
    const req = parseDevBatchRequest(
      '{"columns":["x"],"outputs":["perimeter","area"],"rows":[[2.0],[3.0],[4.0]]}',
      simpleDefinition,
    );
    const result = await executeDevBatch({
      sourcePath: MODULE_ID,
      functionName: 'square',
      definition: simpleDefinition,
      request: req,
      spawnBatchWorker: fakeWorkerFromFrames([
        { kind: 'header', sourceClosureHash: CLOSURE_HASH },
        { kind: 'base', row: 0, response: makeBaseExecutionResponse(2) },
        {
          kind: 'row_error',
          row: 1,
          diagnostics: [
            {
              code: 'INPUT_PRECONDITION_FAILED',
              stage: 'execution',
              message: 'x cannot be 3',
            },
          ],
        },
        { kind: 'delta', row: 2, delta: makeDelta(4) },
        { kind: 'done', unchanged: true },
      ]),
    });
    expect(result).toEqual({
      columns: ['perimeter', 'area'],
      rows: [[8, 4], null, [16, 16]],
      errors: [
        {
          row: 1,
          stage: 'execution',
          code: 'INPUT_PRECONDITION_FAILED',
          message: 'x cannot be 3',
          diagnostics: [
            {
              code: 'INPUT_PRECONDITION_FAILED',
              stage: 'execution',
              message: 'x cannot be 3',
            },
          ],
        },
      ],
      summary: {
        total: 3,
        succeeded: 2,
        failed: 1,
        sourceClosureHash: CLOSURE_HASH,
        verification: {
          status: 'passed',
          numericPolicy: NUMERIC_POLICY_ID,
        },
        independentReferenceAgreement: {
          status: 'not_applicable',
          matched: 0,
        },
      },
    });
  });

  test('fails closed with HTTP 422 (zero partial results) on tampered observation or output delta', async () => {
    const req = parseDevBatchRequest(
      '{"columns":["x"],"rows":[[2.0],[3.0]]}',
      simpleDefinition,
    );
    for (const tampered of [
      makeDelta(3, { area: 999 }),
      makeDelta(3, { outputArea: 999 }),
    ]) {
      await expect(
        executeDevBatch({
          sourcePath: MODULE_ID,
          functionName: 'square',
          definition: simpleDefinition,
          request: req,
          spawnBatchWorker: fakeWorkerFromFrames([
            { kind: 'header', sourceClosureHash: CLOSURE_HASH },
            { kind: 'base', row: 0, response: makeBaseExecutionResponse(2) },
            { kind: 'delta', row: 1, delta: tampered },
            { kind: 'done', unchanged: true },
          ]),
        }),
      ).rejects.toMatchObject({ status: 422 });
    }
  });

  test('fails closed with HTTP 422 on uncollectable row_error, missing row, duplicate row, or delta before base', async () => {
    const req = parseDevBatchRequest(
      '{"columns":["x"],"rows":[[2.0],[3.0]]}',
      simpleDefinition,
    );
    const badStreams: unknown[][] = [
      // Uncollectable contract/internal error
      [
        { kind: 'header', sourceClosureHash: CLOSURE_HASH },
        {
          kind: 'row_error',
          row: 0,
          diagnostics: [
            {
              code: 'MISSING_OBSERVATION',
              stage: 'execution',
              message: 'missing',
            },
          ],
        },
        { kind: 'base', row: 1, response: makeBaseExecutionResponse(3) },
        { kind: 'done', unchanged: true },
      ],
      // Missing row 1
      [
        { kind: 'header', sourceClosureHash: CLOSURE_HASH },
        { kind: 'base', row: 0, response: makeBaseExecutionResponse(2) },
        { kind: 'done', unchanged: true },
      ],
      // Duplicate row 0
      [
        { kind: 'header', sourceClosureHash: CLOSURE_HASH },
        { kind: 'base', row: 0, response: makeBaseExecutionResponse(2) },
        { kind: 'delta', row: 0, delta: makeDelta(2) },
        { kind: 'done', unchanged: true },
      ],
      // Delta before base
      [
        { kind: 'header', sourceClosureHash: CLOSURE_HASH },
        { kind: 'delta', row: 0, delta: makeDelta(2) },
        { kind: 'done', unchanged: true },
      ],
      // Missing done trailer
      [
        { kind: 'header', sourceClosureHash: CLOSURE_HASH },
        { kind: 'base', row: 0, response: makeBaseExecutionResponse(2) },
        { kind: 'delta', row: 1, delta: makeDelta(3) },
      ],
      // Frame after done
      [
        { kind: 'header', sourceClosureHash: CLOSURE_HASH },
        { kind: 'base', row: 0, response: makeBaseExecutionResponse(2) },
        { kind: 'delta', row: 1, delta: makeDelta(3) },
        { kind: 'done', unchanged: true },
        { kind: 'done', unchanged: true },
      ],
      // Duplicate header
      [
        { kind: 'header', sourceClosureHash: CLOSURE_HASH },
        { kind: 'header', sourceClosureHash: CLOSURE_HASH },
        { kind: 'base', row: 0, response: makeBaseExecutionResponse(2) },
        { kind: 'delta', row: 1, delta: makeDelta(3) },
        { kind: 'done', unchanged: true },
      ],
      // Duplicate base
      [
        { kind: 'header', sourceClosureHash: CLOSURE_HASH },
        { kind: 'base', row: 0, response: makeBaseExecutionResponse(2) },
        { kind: 'base', row: 1, response: makeBaseExecutionResponse(3) },
        { kind: 'done', unchanged: true },
      ],
    ];
    for (const frames of badStreams) {
      await expect(
        executeDevBatch({
          sourcePath: MODULE_ID,
          functionName: 'square',
          definition: simpleDefinition,
          request: req,
          spawnBatchWorker: fakeWorkerFromFrames(frames),
        }),
      ).rejects.toMatchObject({ status: 422 });
    }

    // Non-zero exit after valid frames fails closed with 422
    await expect(
      executeDevBatch({
        sourcePath: MODULE_ID,
        functionName: 'square',
        definition: simpleDefinition,
        request: req,
        spawnBatchWorker: fakeWorkerFromFrames(
          [
            { kind: 'header', sourceClosureHash: CLOSURE_HASH },
            { kind: 'base', row: 0, response: makeBaseExecutionResponse(2) },
            { kind: 'delta', row: 1, delta: makeDelta(3) },
            { kind: 'done', unchanged: true },
          ],
          { status: 1 },
        ),
      }),
    ).rejects.toMatchObject({ status: 422 });

    // Malformed NDJSON and blank lines fail closed with 422
    for (const rawLines of [['{not-json'], ['']]) {
      await expect(
        executeDevBatch({
          sourcePath: MODULE_ID,
          functionName: 'square',
          definition: simpleDefinition,
          request: req,
          spawnBatchWorker: async (workerReq) => {
            for (const line of rawLines) workerReq.onLine(line);
            return {
              pid: 1,
              stderr: Buffer.alloc(0),
              status: 0,
              signal: null,
            };
          },
        }),
      ).rejects.toMatchObject({ status: 422 });
    }
  });

  test('fails closed with HTTP 422 when base or delta evaluates different inputs, sign, or numericKind than dispatched', async () => {
    const req = parseDevBatchRequest(
      '{"columns":["x"],"rows":[[2.0],[3.0]]}',
      simpleDefinition,
    );
    // 1. Swapped/wrong resolvedInputs on delta (row 1 dispatched 3.0, worker returns self-consistent 5.0)
    await expect(
      executeDevBatch({
        sourcePath: MODULE_ID,
        functionName: 'square',
        definition: simpleDefinition,
        request: req,
        spawnBatchWorker: fakeWorkerFromFrames([
          { kind: 'header', sourceClosureHash: CLOSURE_HASH },
          { kind: 'base', row: 0, response: makeBaseExecutionResponse(2) },
          { kind: 'delta', row: 1, delta: makeDelta(5) },
          { kind: 'done', unchanged: true },
        ]),
      }),
    ).rejects.toMatchObject({ status: 422 });

    // 2. Swapped/wrong resolvedInputs on base (row 0 dispatched 2.0, worker returns self-consistent 9.0)
    await expect(
      executeDevBatch({
        sourcePath: MODULE_ID,
        functionName: 'square',
        definition: simpleDefinition,
        request: req,
        spawnBatchWorker: fakeWorkerFromFrames([
          { kind: 'header', sourceClosureHash: CLOSURE_HASH },
          { kind: 'base', row: 0, response: makeBaseExecutionResponse(9) },
          { kind: 'delta', row: 1, delta: makeDelta(3) },
          { kind: 'done', unchanged: true },
        ]),
      }),
    ).rejects.toMatchObject({ status: 422 });

    // 3. Lost -0.0 sign (+0 returned when -0.0 was dispatched)
    const negZeroReq = parseDevBatchRequest(
      '{"columns":["x"],"rows":[[-0.0]]}',
      simpleDefinition,
    );
    await expect(
      executeDevBatch({
        sourcePath: MODULE_ID,
        functionName: 'square',
        definition: simpleDefinition,
        request: negZeroReq,
        spawnBatchWorker: fakeWorkerFromFrames([
          { kind: 'header', sourceClosureHash: CLOSURE_HASH },
          { kind: 'base', row: 0, response: makeBaseExecutionResponse(0) },
          { kind: 'done', unchanged: true },
        ]),
      }),
    ).rejects.toMatchObject({ status: 422 });

    // 4. Wrong numericKind ('float' returned when int token '2' was dispatched)
    const intTokenReq = parseDevBatchRequest(
      '{"columns":["x"],"rows":[[2]]}',
      simpleDefinition,
    );
    await expect(
      executeDevBatch({
        sourcePath: MODULE_ID,
        functionName: 'square',
        definition: simpleDefinition,
        request: intTokenReq,
        spawnBatchWorker: fakeWorkerFromFrames([
          { kind: 'header', sourceClosureHash: CLOSURE_HASH },
          { kind: 'base', row: 0, response: makeBaseExecutionResponse(2) },
          { kind: 'done', unchanged: true },
        ]),
      }),
    ).rejects.toMatchObject({ status: 422 });

    // 5. Omitting resolvedInputKinds on base + delta cannot downgrade exact integer verification
    const intTwoRowsReq = parseDevBatchRequest(
      '{"columns":["x"],"rows":[[2],[3]]}',
      simpleDefinition,
    );
    const baseWithoutKinds = structuredClone(makeBaseExecutionResponse(2));
    if (baseWithoutKinds.ok) {
      delete baseWithoutKinds.execution.entry.resolvedInputKinds;
      delete baseWithoutKinds.execution.invocations[0].resolvedInputKinds;
      const rootBinding =
        baseWithoutKinds.execution.invocations[0].inputBindings[0];
      if (rootBinding && rootBinding.kind === 'entrySupplied') {
        rootBinding.numericKind = 'int';
      }
      for (const obs of baseWithoutKinds.execution.observations) {
        obs.numericKind = 'int';
      }
      if (baseWithoutKinds.execution.authoring) {
        for (const out of baseWithoutKinds.execution.authoring.outputs) {
          out.numericKind = 'int';
        }
      }
      for (const sec of baseWithoutKinds.execution.cso.sections) {
        for (const item of sec.items) {
          if (item.kind !== 'symbol') continue;
          if (item.symbol.valueTree.result?.kind === 'number') {
            item.symbol.valueTree.result.numericKind = 'int';
          }
          for (const node of item.symbol.valueTree.nodes) {
            if (node.mode === 'LITERAL' && node.literal?.kind === 'number') {
              node.literal.numericKind = 'int';
            }
          }
        }
      }
    }
    const deltaWithoutKinds: BatchRowDelta = {
      invocations: [{ id: 'root', resolvedInputs: { x: 3 } }],
      observations: [
        { symbolId: X_SYMBOL_ID, value: 3, numericKind: 'int' },
        {
          symbolId: AREA_SYMBOL_ID,
          value: 9.000000000001,
          numericKind: 'float',
        },
        { symbolId: PERIM_SYMBOL_ID, value: 12, numericKind: 'int' },
      ],
      outputs: [
        {
          invocationId: 'root',
          name: 'area',
          value: 9.000000000001,
          numericKind: 'float',
        },
        {
          invocationId: 'root',
          name: 'perimeter',
          value: 12,
          numericKind: 'int',
        },
      ],
    };
    await expect(
      executeDevBatch({
        sourcePath: MODULE_ID,
        functionName: 'square',
        definition: simpleDefinition,
        request: intTwoRowsReq,
        spawnBatchWorker: fakeWorkerFromFrames([
          { kind: 'header', sourceClosureHash: CLOSURE_HASH },
          { kind: 'base', row: 0, response: baseWithoutKinds },
          { kind: 'delta', row: 1, delta: deltaWithoutKinds },
          { kind: 'done', unchanged: true },
        ]),
      }),
    ).rejects.toMatchObject({ status: 422 });

    // 6. Omitting resolvedInputKinds on delta alone (when base has kinds) also fails closed with 422
    const deltaOmitKindsOnly: BatchRowDelta = {
      invocations: [{ id: 'root', resolvedInputs: { x: 3 } }],
      observations: [
        { symbolId: X_SYMBOL_ID, value: 3, numericKind: 'float' },
        { symbolId: AREA_SYMBOL_ID, value: 9, numericKind: 'float' },
        { symbolId: PERIM_SYMBOL_ID, value: 12, numericKind: 'float' },
      ],
      outputs: [
        { invocationId: 'root', name: 'area', value: 9, numericKind: 'float' },
        {
          invocationId: 'root',
          name: 'perimeter',
          value: 12,
          numericKind: 'float',
        },
      ],
    };
    await expect(
      executeDevBatch({
        sourcePath: MODULE_ID,
        functionName: 'square',
        definition: simpleDefinition,
        request: req,
        spawnBatchWorker: fakeWorkerFromFrames([
          { kind: 'header', sourceClosureHash: CLOSURE_HASH },
          { kind: 'base', row: 0, response: makeBaseExecutionResponse(2) },
          { kind: 'delta', row: 1, delta: deltaOmitKindsOnly },
          { kind: 'done', unchanged: true },
        ]),
      }),
    ).rejects.toMatchObject({ status: 422 });

    // 7. Delta omitting root inputBindings when supplied-parameter subset changed from base fails closed with 422
    const optionalDef: CalculationDefinition = {
      ...simpleDefinition,
      inputs: [
        {
          name: 'x',
          numericType: 'float',
          glyph: 'x',
          description: 'Side length',
          unit: 'm',
          default: 2.0,
          defaultNumericKind: 'float',
        },
      ],
    };
    const subsetTransitionReq = parseDevBatchRequest(
      '{"rows":[{"x":2.0},{}]}',
      optionalDef,
    );
    await expect(
      executeDevBatch({
        sourcePath: MODULE_ID,
        functionName: 'square',
        definition: optionalDef,
        request: subsetTransitionReq,
        spawnBatchWorker: fakeWorkerFromFrames([
          { kind: 'header', sourceClosureHash: CLOSURE_HASH },
          { kind: 'base', row: 0, response: makeBaseExecutionResponse(2) },
          { kind: 'delta', row: 1, delta: makeDelta(2) },
          { kind: 'done', unchanged: true },
        ]),
      }),
    ).rejects.toMatchObject({ status: 422 });
  });

  test('verifies valid packed_delta stream, projects reordered outputs, handles rb subset transitions, and fails closed (422) on tampered/mismatched packed frames', async () => {
    // 1. Valid base + row_error + packed_delta with reordered outputs
    const req = parseDevBatchRequest(
      '{"columns":["x"],"outputs":["perimeter","area"],"rows":[[2.0],[3.0],[4.0]]}',
      simpleDefinition,
    );
    const result = await executeDevBatch({
      sourcePath: MODULE_ID,
      functionName: 'square',
      definition: simpleDefinition,
      request: req,
      spawnBatchWorker: fakeWorkerFromFrames([
        { kind: 'header', sourceClosureHash: CLOSURE_HASH },
        { kind: 'base', row: 0, response: makeBaseExecutionResponse(2) },
        {
          kind: 'row_error',
          row: 1,
          diagnostics: [
            {
              code: 'INPUT_PRECONDITION_FAILED',
              stage: 'execution',
              message: 'x cannot be 3',
            },
          ],
        },
        { kind: 'packed_delta', row: 2, delta: makePackedDelta(4) },
        { kind: 'done', unchanged: true },
      ]),
    });
    expect(result).toEqual({
      columns: ['perimeter', 'area'],
      rows: [[8, 4], null, [16, 16]],
      errors: [
        {
          row: 1,
          stage: 'execution',
          code: 'INPUT_PRECONDITION_FAILED',
          message: 'x cannot be 3',
          diagnostics: [
            {
              code: 'INPUT_PRECONDITION_FAILED',
              stage: 'execution',
              message: 'x cannot be 3',
            },
          ],
        },
      ],
      summary: {
        total: 3,
        succeeded: 2,
        failed: 1,
        sourceClosureHash: CLOSURE_HASH,
        verification: {
          status: 'passed',
          numericPolicy: NUMERIC_POLICY_ID,
        },
        independentReferenceAgreement: {
          status: 'not_applicable',
          matched: 0,
        },
      },
    });

    // 2. Tampered observation, output, kind, length, extra key, dispatched-input mismatch -> HTTP 422
    const twoRowReq = parseDevBatchRequest(
      '{"columns":["x"],"rows":[[2.0],[3.0]]}',
      simpleDefinition,
    );
    const badPackedDeltas: unknown[] = [
      makePackedDelta(3, { area: 999 }),
      makePackedDelta(3, { outputArea: 999 }),
      makePackedDelta(3, { ok: 'fif' }),
      makePackedDelta(3, { ik: ['i'] }), // wrong kind vs dispatched float '3.0'
      makePackedDelta(5), // self-consistent x=5 when x=3.0 was dispatched
      { ...makePackedDelta(3), ov: [3, 9] }, // wrong array length
      { ...makePackedDelta(3), extra: 1 }, // unrecognized key
      { ...makePackedDelta(3), uk: 'fx' }, // invalid kind char
    ];
    for (const badDelta of badPackedDeltas) {
      await expect(
        executeDevBatch({
          sourcePath: MODULE_ID,
          functionName: 'square',
          definition: simpleDefinition,
          request: twoRowReq,
          spawnBatchWorker: fakeWorkerFromFrames([
            { kind: 'header', sourceClosureHash: CLOSURE_HASH },
            { kind: 'base', row: 0, response: makeBaseExecutionResponse(2) },
            { kind: 'packed_delta', row: 1, delta: badDelta },
            { kind: 'done', unchanged: true },
          ]),
        }),
      ).rejects.toMatchObject({ status: 422 });
    }

    // 3. Lost -0.0 sign (+0 returned when -0.0 dispatched on packed_delta) -> HTTP 422
    const negZeroTwoRows = parseDevBatchRequest(
      '{"columns":["x"],"rows":[[2.0],[-0.0]]}',
      simpleDefinition,
    );
    await expect(
      executeDevBatch({
        sourcePath: MODULE_ID,
        functionName: 'square',
        definition: simpleDefinition,
        request: negZeroTwoRows,
        spawnBatchWorker: fakeWorkerFromFrames([
          { kind: 'header', sourceClosureHash: CLOSURE_HASH },
          { kind: 'base', row: 0, response: makeBaseExecutionResponse(2) },
          { kind: 'packed_delta', row: 1, delta: makePackedDelta(0) },
          { kind: 'done', unchanged: true },
        ]),
      }),
    ).rejects.toMatchObject({ status: 422 });

    // 4. packed_delta before base or duplicate row -> HTTP 422
    for (const badStream of [
      [
        { kind: 'header', sourceClosureHash: CLOSURE_HASH },
        { kind: 'packed_delta', row: 0, delta: makePackedDelta(2) },
        { kind: 'done', unchanged: true },
      ],
      [
        { kind: 'header', sourceClosureHash: CLOSURE_HASH },
        { kind: 'base', row: 0, response: makeBaseExecutionResponse(2) },
        { kind: 'packed_delta', row: 0, delta: makePackedDelta(2) },
        { kind: 'done', unchanged: true },
      ],
    ]) {
      await expect(
        executeDevBatch({
          sourcePath: MODULE_ID,
          functionName: 'square',
          definition: simpleDefinition,
          request: twoRowReq,
          spawnBatchWorker: fakeWorkerFromFrames(badStream),
        }),
      ).rejects.toMatchObject({ status: 422 });
    }

    // 5. Supplied-parameter subset transition on packed_delta: missing rb -> 422; valid rb -> 200
    const optionalDef: CalculationDefinition = {
      ...simpleDefinition,
      inputs: [
        {
          name: 'x',
          numericType: 'float',
          glyph: 'x',
          description: 'Side length',
          unit: 'm',
          default: 2.0,
          defaultNumericKind: 'float',
        },
      ],
    };
    const subsetTransitionReq = parseDevBatchRequest(
      '{"rows":[{"x":2.0},{}]}',
      optionalDef,
    );
    await expect(
      executeDevBatch({
        sourcePath: MODULE_ID,
        functionName: 'square',
        definition: optionalDef,
        request: subsetTransitionReq,
        spawnBatchWorker: fakeWorkerFromFrames([
          { kind: 'header', sourceClosureHash: CLOSURE_HASH },
          { kind: 'base', row: 0, response: makeBaseExecutionResponse(2) },
          { kind: 'packed_delta', row: 1, delta: makePackedDelta(2) },
          { kind: 'done', unchanged: true },
        ]),
      }),
    ).rejects.toMatchObject({ status: 422 });

    const subsetOk = await executeDevBatch({
      sourcePath: MODULE_ID,
      functionName: 'square',
      definition: optionalDef,
      request: subsetTransitionReq,
      spawnBatchWorker: fakeWorkerFromFrames([
        { kind: 'header', sourceClosureHash: CLOSURE_HASH },
        { kind: 'base', row: 0, response: makeBaseExecutionResponse(2) },
        {
          kind: 'packed_delta',
          row: 1,
          delta: makePackedDelta(2, {
            rb: [
              {
                kind: 'parsedDefault',
                parameterName: 'x',
                parameterLocation: span(2),
                defaultLocation: span(2),
                value: 2,
                numericKind: 'float',
              },
            ],
          }),
        },
        { kind: 'done', unchanged: true },
      ]),
    });
    expect(subsetOk.rows).toEqual([
      [4, 8],
      [4, 8],
    ]);
  });

  test('returns HTTP 409 and clears cached definition on header or trailer source drift', async () => {
    const req = parseDevBatchRequest(
      '{"columns":["x"],"rows":[[2.0]]}',
      simpleDefinition,
    );
    const clearHeader = vi.fn();
    await expect(
      executeDevBatch({
        sourcePath: MODULE_ID,
        functionName: 'square',
        definition: simpleDefinition,
        request: req,
        onClearCachedDefinition: clearHeader,
        spawnBatchWorker: fakeWorkerFromFrames([
          { kind: 'header', sourceClosureHash: '0'.repeat(64) },
          { kind: 'base', row: 0, response: makeBaseExecutionResponse(2) },
          { kind: 'done', unchanged: true },
        ]),
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(clearHeader).toHaveBeenCalledTimes(1);

    const clearTrailer = vi.fn();
    await expect(
      executeDevBatch({
        sourcePath: MODULE_ID,
        functionName: 'square',
        definition: simpleDefinition,
        request: req,
        onClearCachedDefinition: clearTrailer,
        spawnBatchWorker: fakeWorkerFromFrames([
          { kind: 'header', sourceClosureHash: CLOSURE_HASH },
          { kind: 'base', row: 0, response: makeBaseExecutionResponse(2) },
          { kind: 'done', unchanged: false },
        ]),
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(clearTrailer).toHaveBeenCalledTimes(1);
  });

  test('enforces concurrency lock (HTTP 429), isBusy(), and retire()/close() immediate abort', async () => {
    let releaseWorker!: () => void;
    let workerStarted!: () => void;
    let workerAborted = false;
    const startedPromise = new Promise<void>((resolve) => {
      workerStarted = resolve;
    });

    const blockingWorker: BatchWorkerSpawner = (request) =>
      new Promise((resolve) => {
        workerStarted();
        const onAbort = () => {
          workerAborted = true;
          resolve({
            pid: 123,
            stderr: Buffer.alloc(0),
            status: null,
            signal: 'SIGKILL',
            error: new Error('Aborted'),
          });
        };
        request.signal.addEventListener('abort', onAbort, { once: true });
        releaseWorker = () => {
          request.signal.removeEventListener('abort', onAbort);
          request.onLine(
            stringifyJson({ kind: 'header', sourceClosureHash: CLOSURE_HASH }),
          );
          request.onLine(
            stringifyJson({
              kind: 'base',
              row: 0,
              response: makeBaseExecutionResponse(2),
            }),
          );
          request.onLine(stringifyJson({ kind: 'done', unchanged: true }));
          resolve({
            pid: 123,
            stderr: Buffer.alloc(0),
            status: 0,
            signal: null,
          });
        };
      });

    const sharedLock = createConcurrencyLock();
    const runtimeA = createDevRuntime(
      { sourcePath: MODULE_ID, functionName: 'square' },
      undefined,
      { batchLock: sharedLock, spawnBatchWorker: blockingWorker },
    );
    const runtimeB = createDevRuntime(
      { sourcePath: MODULE_ID, functionName: 'square' },
      undefined,
      { batchLock: sharedLock, spawnBatchWorker: blockingWorker },
    );
    const req = parseDevBatchRequest(
      '{"columns":["x"],"rows":[[2.0]]}',
      simpleDefinition,
    );

    const first = runtimeA.calculateBatch({
      definition: simpleDefinition,
      request: req,
    });
    await startedPromise;
    expect(runtimeA.isBusy()).toBe(true);

    // Concurrent batch on same runtime AND sibling runtime sharing batchLock both return 429
    await expect(
      runtimeA.calculateBatch({ definition: simpleDefinition, request: req }),
    ).rejects.toMatchObject({ status: 429 });
    await expect(
      runtimeB.calculateBatch({ definition: simpleDefinition, request: req }),
    ).rejects.toMatchObject({ status: 429 });

    // Retiring runtimeA immediately aborts the active batch worker
    const retiring = runtimeA.retire();
    await expect(first).rejects.toMatchObject({ status: 409 });
    await retiring;
    expect(workerAborted).toBe(true);
    expect(runtimeA.isBusy()).toBe(false);

    // Lock is released so runtimeB can now run and finish cleanly
    workerAborted = false;
    const second = runtimeB.calculateBatch({
      definition: simpleDefinition,
      request: req,
    });
    await new Promise<void>((r) => setImmediate(r));
    releaseWorker();
    const result = await second;
    expect(result.rows).toEqual([[4, 8]]);
    await runtimeB.close();
  });

  test('client disconnect aborts active batch worker via response close before finish', async () => {
    let workerSignal: AbortSignal | undefined;
    let workerStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      workerStarted = resolve;
    });

    const runtime = createDevRuntime(
      { sourcePath: MODULE_ID, functionName: 'square' },
      undefined,
      {
        spawnBatchWorker: (request) =>
          new Promise((resolve) => {
            workerSignal = request.signal;
            workerStarted();
            request.signal.addEventListener(
              'abort',
              () =>
                resolve({
                  pid: 1,
                  stderr: Buffer.alloc(0),
                  status: null,
                  signal: 'SIGKILL',
                  error: new Error('Client disconnected'),
                }),
              { once: true },
            );
          }),
      },
    );
    const stubRuntime = {
      ...runtime,
      definition: vi.fn(async () => simpleDefinition),
    };

    const server = createServer(async (request, response) => {
      try {
        const url = new URL(request.url ?? '/', 'http://127.0.0.1');
        const handled = await handleDevTargetRoute(
          request,
          response,
          url.pathname.slice('/api/'.length),
          {
            basePath: '/api',
            getRuntime: () => stubRuntime,
            lookupRuntime: () => stubRuntime,
          },
        );
        if (!handled) throw new HttpError(404, 'Not found');
      } catch (error) {
        sendHttpError(response, error);
      }
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('No address');
    cleanupServers.push({
      close: async () => {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
        await runtime.close();
      },
    });

    const req = httpRequest({
      hostname: '127.0.0.1',
      port: addr.port,
      path: '/api/calculate/batch',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    req.on('error', () => {});
    req.end('{"columns":["x"],"rows":[[2.0]]}');

    await started;
    expect(workerSignal?.aborted).toBe(false);
    req.destroy();
    await expect.poll(() => workerSignal?.aborted).toBe(true);
    await expect.poll(() => runtime.isBusy()).toBe(false);
  });

  test('serializeBatchStdinPayload preserves raw numeric tokens including -0.0 and wide floats', () => {
    const payload = serializeBatchStdinPayload(
      [
        {
          row: 0,
          inputs: { x: -0, y: 9007199254740992 },
          inputTokens: { x: '-0.0', y: '9007199254740992.0' },
        },
      ],
      'collect',
    );
    expect(payload).toBe(
      '{"rows":[{"row":0,"inputs":{"x":-0.0,"y":9007199254740992.0},"inputTokens":{"x":"-0.0","y":"9007199254740992.0"}}],"onError":"collect"}',
    );
  });
});

describe.skipIf(process.platform === 'win32')(
  'runPythonNdjsonStream process controls & concurrency',
  () => {
    test('enforces timeout (ETIMEDOUT + SIGKILL), AbortSignal kill, and EPIPE safety on early child exit', async () => {
      const dir = mkdtempSync(join(tmpdir(), 'cso-ndjson-stream-'));
      cleanupDirs.push(dir);
      const blocked = join(dir, 'blocked');
      const earlyExit = join(dir, 'early-exit');
      writeFileSync(
        blocked,
        '#!/usr/bin/env node\nsetInterval(() => {}, 60000);\n',
        { mode: 0o755 },
      );
      writeFileSync(
        earlyExit,
        '#!/usr/bin/env node\nprocess.stdout.write("{\\"kind\\":\\"error\\",\\"diagnostics\\":[{\\"code\\":\\"FAIL\\",\\"stage\\":\\"execution\\",\\"message\\":\\"early\\"}]}\\n");\nprocess.exit(1);\n',
        { mode: 0o755 },
      );
      const previous = process.env.PYTHON;
      try {
        process.env.PYTHON = blocked;
        const timedOut = await runPythonNdjsonStream({
          command: 'execute-batch',
          args: [],
          stdinPayload: '{}',
          timeout: 100,
          onLine: () => {},
        });
        expect(timedOut.error?.message).toContain('ETIMEDOUT');

        const controller = new AbortController();
        setTimeout(() => controller.abort(new Error('Cancelled')), 50);
        const aborted = await runPythonNdjsonStream({
          command: 'execute-batch',
          args: [],
          stdinPayload: '{}',
          timeout: 10_000,
          signal: controller.signal,
          onLine: () => {},
        });
        expect(aborted.error?.message).toBe('Cancelled');

        // Large stdin payload written to a child that exits immediately must not crash with EPIPE
        process.env.PYTHON = earlyExit;
        const lines: string[] = [];
        const early = await runPythonNdjsonStream({
          command: 'execute-batch',
          args: [],
          stdinPayload: ' '.repeat(256 * 1024),
          timeout: 5_000,
          onLine: (line) => lines.push(line),
        });
        expect(early.status).toBe(1);
        expect(early.error).toBeUndefined();
        expect(lines).toHaveLength(1);

        // maxLineBytes enforcement (ENOBUFS), split multi-byte UTF-8, invalid UTF-8, sync onLine throw, maxStderrBytes truncation
        const customEmitter = join(dir, 'custom-emitter');
        writeFileSync(
          customEmitter,
          `#!/usr/bin/env node
const mode = process.argv[process.argv.length - 1];
if (mode === 'oversize') {
  process.stdout.write('x'.repeat(200) + '\\n');
} else if (mode === 'split-utf8') {
  const buf = Buffer.from('{"text":"αβγ—🚀"}\\n', 'utf8');
  process.stdout.write(buf.subarray(0, 10));
  setTimeout(() => process.stdout.write(buf.subarray(10)), 15);
} else if (mode === 'bad-utf8') {
  process.stdout.write(Buffer.from([0xff, 0xfe, 0x0a]));
} else if (mode === 'stderr-cap') {
  process.stderr.write('E'.repeat(500));
  process.stdout.write('ok\\n');
}
`,
          { mode: 0o755 },
        );
        process.env.PYTHON = customEmitter;

        const tooLong = await runPythonNdjsonStream({
          command: 'execute-batch',
          args: ['oversize'],
          stdinPayload: '{}',
          timeout: 5_000,
          maxLineBytes: 64,
          onLine: () => {},
        });
        expect((tooLong.error as NodeJS.ErrnoException | undefined)?.code).toBe(
          'ENOBUFS',
        );

        const utf8Lines: string[] = [];
        const splitUtf8 = await runPythonNdjsonStream({
          command: 'execute-batch',
          args: ['split-utf8'],
          stdinPayload: '{}',
          timeout: 5_000,
          onLine: (line) => utf8Lines.push(line),
        });
        expect(splitUtf8.error).toBeUndefined();
        expect(utf8Lines).toEqual(['{"text":"αβγ—🚀"}']);

        const badUtf8 = await runPythonNdjsonStream({
          command: 'execute-batch',
          args: ['bad-utf8'],
          stdinPayload: '{}',
          timeout: 5_000,
          onLine: () => {},
        });
        expect((badUtf8.error as NodeJS.ErrnoException | undefined)?.code).toBe(
          'ERR_ENCODING_INVALID_ENCODED_DATA',
        );

        const thrown = await runPythonNdjsonStream({
          command: 'execute-batch',
          args: ['split-utf8'],
          stdinPayload: '{}',
          timeout: 5_000,
          onLine: () => {
            throw new Error('callback boom');
          },
        });
        expect(thrown.error?.message).toBe('callback boom');

        const cappedStderr = await runPythonNdjsonStream({
          command: 'execute-batch',
          args: ['stderr-cap'],
          stdinPayload: '{}',
          timeout: 5_000,
          maxStderrBytes: 32,
          onLine: () => {},
        });
        expect(cappedStderr.error).toBeUndefined();
        expect(cappedStderr.stderr.length).toBe(32);
      } finally {
        if (previous === undefined) delete process.env.PYTHON;
        else process.env.PYTHON = previous;
      }
    });

    test('concurrent HTTP requests stay responsive while batch worker executes', async () => {
      const dir = mkdtempSync(join(tmpdir(), 'cso-batch-nonblocking-'));
      cleanupDirs.push(dir);
      const sourcePath = join(dir, 'square.cso.py');
      const startedFile = join(dir, 'batch-started');
      const releaseFile = join(dir, 'batch-release');
      const stubPython = join(dir, 'gated-python');
      writeFileSync(sourcePath, '# stub\n');
      const defResponse = {
        ok: true,
        definition: simpleDefinition,
        diagnostics: [],
      };
      const baseLine = stringifyJson({
        kind: 'base',
        row: 0,
        response: makeBaseExecutionResponse(2),
      });
      writeFileSync(
        stubPython,
        `#!/usr/bin/env node
import { existsSync, writeFileSync } from 'node:fs';
const cmdIndex = process.argv.indexOf('cso_python') + 1;
const command = process.argv[cmdIndex];
if (command === 'bindings') {
  process.exit(0);
}
if (command === 'describe') {
  process.stdout.write(${JSON.stringify(JSON.stringify(defResponse))});
  process.exit(0);
}
if (command === 'execute-batch') {
  process.stdin.resume();
  process.stdin.on('end', () => {
    writeFileSync(${JSON.stringify(startedFile)}, 'started');
    process.stdout.write(${JSON.stringify(`${stringifyJson({ kind: 'header', sourceClosureHash: CLOSURE_HASH })}\n`)});
    const timer = setInterval(() => {
      if (existsSync(${JSON.stringify(releaseFile)})) {
        clearInterval(timer);
        process.stdout.write(${JSON.stringify(`${baseLine}\n`)});
        process.stdout.write(${JSON.stringify(`${stringifyJson({ kind: 'done', unchanged: true })}\n`)});
        process.exit(0);
      }
    }, 10);
    setTimeout(() => process.exit(1), 10000).unref();
  });
}
`,
        { mode: 0o755 },
      );
      const previous = process.env.PYTHON;
      process.env.PYTHON = stubPython;
      const server = await startDevServer({
        sourcePath,
        functionName: 'square',
        port: 0,
      });
      cleanupServers.push(server);
      try {
        const batchPromise = fetch(`${server.origin}/api/calculate/batch`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{"columns":["x"],"rows":[[2.0]]}',
        });
        await expect.poll(() => existsSync(startedFile)).toBe(true);

        // Concurrent GET requests must complete immediately while batch is blocked
        const [apiRes, pageRes] = await Promise.all([
          fetch(`${server.origin}/api`),
          fetch(`${server.origin}/`),
        ]);
        expect(apiRes.status).toBe(200);
        expect(pageRes.status).toBe(200);

        // Concurrent second batch returns 429
        const busyRes = await fetch(`${server.origin}/api/calculate/batch`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{"columns":["x"],"rows":[[3.0]]}',
        });
        expect(busyRes.status).toBe(429);

        writeFileSync(releaseFile, 'go');
        const batchRes = await batchPromise;
        expect(batchRes.status).toBe(200);
        expect(await batchRes.json()).toMatchObject({
          columns: ['area', 'perimeter'],
          rows: [[4, 8]],
          errors: [],
          summary: { total: 1, succeeded: 1, failed: 0 },
        });
      } finally {
        writeFileSync(releaseFile, 'go');
        if (previous === undefined) delete process.env.PYTHON;
        else process.env.PYTHON = previous;
      }
    });

    test('enforces HTTP executionTimeoutMs (422), allows --timeout 0, and protects active batch from manifest LRU eviction', async () => {
      const dir = mkdtempSync(join(tmpdir(), 'cso-batch-timeout-evict-'));
      cleanupDirs.push(dir);
      const sourceA = join(dir, 'a.cso.py');
      const sourceB = join(dir, 'b.cso.py');
      const manifestPath = join(dir, 'reports.json');
      const startedFile = join(dir, 'batch-started');
      const releaseFile = join(dir, 'batch-release');
      const stubPython = join(dir, 'timeout-evict-python');
      writeFileSync(sourceA, '# stub a\n');
      writeFileSync(sourceB, '# stub b\n');
      writeFileSync(
        manifestPath,
        JSON.stringify([
          {
            id: 'calc-a',
            title: 'Calc A',
            source: 'a.cso.py',
            function: 'square',
          },
          {
            id: 'calc-b',
            title: 'Calc B',
            source: 'b.cso.py',
            function: 'square',
          },
        ]),
      );
      const defResponse = {
        ok: true,
        definition: simpleDefinition,
        diagnostics: [],
      };
      const baseLine = stringifyJson({
        kind: 'base',
        row: 0,
        response: makeBaseExecutionResponse(2),
      });
      writeFileSync(
        stubPython,
        `#!/usr/bin/env node
import { existsSync, writeFileSync } from 'node:fs';
const cmdIndex = process.argv.indexOf('cso_python') + 1;
const command = process.argv[cmdIndex];
if (command === 'bindings') {
  process.exit(0);
}
if (command === 'describe') {
  process.stdout.write(${JSON.stringify(JSON.stringify(defResponse))});
  process.exit(0);
}
if (command === 'execute-batch') {
  process.stdin.resume();
  process.stdin.on('end', () => {
    writeFileSync(${JSON.stringify(startedFile)}, 'started');
    process.stdout.write(${JSON.stringify(`${stringifyJson({ kind: 'header', sourceClosureHash: CLOSURE_HASH })}\n`)});
    const timer = setInterval(() => {
      if (existsSync(${JSON.stringify(releaseFile)})) {
        clearInterval(timer);
        process.stdout.write(${JSON.stringify(`${baseLine}\n`)});
        process.stdout.write(${JSON.stringify(`${stringifyJson({ kind: 'done', unchanged: true })}\n`)});
        process.exit(0);
      }
    }, 10);
    setTimeout(() => process.exit(1), 10000).unref();
  });
}
`,
        { mode: 0o755 },
      );
      const previous = process.env.PYTHON;
      process.env.PYTHON = stubPython;
      try {
        // 1. Short executionTimeoutMs aborts batch with HTTP 422
        const timeoutServer = await startDevServer({
          sourcePath: sourceA,
          functionName: 'square',
          executionTimeoutMs: 120,
          port: 0,
        });
        cleanupServers.push(timeoutServer);
        const timeoutRes = await fetch(
          `${timeoutServer.origin}/api/calculate/batch`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: '{"columns":["x"],"rows":[[2.0]]}',
          },
        );
        expect(timeoutRes.status).toBe(422);
        expect(await timeoutRes.text()).toContain('ETIMEDOUT');

        // 2. executionTimeoutMs: 0 disables deadline AND manifest maximumRuntimes: 1 does not evict active batch
        rmSync(startedFile, { force: true });
        const manifestServer = await startManifestDevServer(
          {
            manifestPath,
            executionTimeoutMs: 0,
            watch: false,
            port: 0,
          },
          { maximumRuntimes: 1 },
        );
        cleanupServers.push(manifestServer);
        const batchPromise = fetch(
          `${manifestServer.origin}/api/reports/calc-a/calculate/batch`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: '{"columns":["x"],"rows":[[2.0]]}',
          },
        );
        await expect.poll(() => existsSync(startedFile)).toBe(true);

        // Accessing calc-b while maximumRuntimes=1 must NOT evict active calc-a batch
        const defB = await fetch(
          `${manifestServer.origin}/api/reports/calc-b/definition`,
        );
        expect(defB.status).toBe(200);

        writeFileSync(releaseFile, 'go');
        const batchRes = await batchPromise;
        expect(batchRes.status).toBe(200);
        expect(await batchRes.json()).toMatchObject({
          columns: ['area', 'perimeter'],
          rows: [[4, 8]],
        });
      } finally {
        writeFileSync(releaseFile, 'go');
        if (previous === undefined) delete process.env.PYTHON;
        else process.env.PYTHON = previous;
      }
    });
  },
);
