import type { CalculationDefinition } from '@cs-object/core';
import { describe, expect, test } from 'vitest';
import {
  API_SNIPPET_OPTIONS,
  buildApiSnippet,
  buildBatchCalculationRequestBody,
  buildCalculationRequestBody,
  reportApiPath,
} from '../src/workspace/api-snippets.ts';

const sampleDefinition: CalculationDefinition = {
  version: '1',
  function: 'calculate',
  fingerprint: 'a'.repeat(64),
  entryModuleId: 'area',
  entrySourceHash: 'a'.repeat(64),
  sourceManifest: [{ moduleId: 'area', sha256: 'a'.repeat(64) }],
  sourceClosureHash: 'b'.repeat(64),
  inputs: [
    {
      name: 'width',
      numericType: 'float',
      glyph: 'w',
      description: 'Width',
      unit: 'm',
      default: 2,
      defaultNumericKind: 'float',
    },
    {
      name: 'count',
      numericType: 'int',
      glyph: 'n',
      description: 'Count',
      unit: '',
      default: 1,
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
  ],
};

describe('api-snippets', () => {
  test('exposes Outputs (/calculate) first, Run + evidence (/runs) second, and Batch (/calculate/batch) third', () => {
    expect(API_SNIPPET_OPTIONS.map((option) => option.mode)).toEqual([
      'calculate',
      'runs',
      'batch',
    ]);
    expect(API_SNIPPET_OPTIONS[0]).toMatchObject({
      mode: 'calculate',
      label: 'Outputs',
      endpoint: 'POST /calculate',
    });
    expect(API_SNIPPET_OPTIONS[1]).toMatchObject({
      mode: 'runs',
      label: 'Run + evidence',
      endpoint: 'POST /runs',
    });
    expect(API_SNIPPET_OPTIONS[2]).toMatchObject({
      mode: 'batch',
      label: 'Batch',
      endpoint: 'POST /calculate/batch',
    });
  });

  test('builds POST .../calculate curl snippet with preserved numeric tokens and syntax fragments', () => {
    const preview = buildApiSnippet({
      mode: 'calculate',
      origin: 'http://127.0.0.1:4173',
      reportId: 'rectangle-area',
      definition: sampleDefinition,
      values: { width: '-0', count: '-0' },
    });

    expect(preview.kind).toBe('ready');
    if (preview.kind !== 'ready') throw new Error('Expected ready preview');

    expect(preview.mode).toBe('calculate');
    expect(preview.method).toBe('POST');
    expect(preview.endpoint).toBe('POST /calculate');
    expect(preview.path).toBe('/api/reports/rectangle-area/calculate');
    expect(preview.url).toBe(
      'http://127.0.0.1:4173/api/reports/rectangle-area/calculate',
    );
    expect(preview.definitionUrl).toBe(
      'http://127.0.0.1:4173/api/reports/rectangle-area/definition',
    );
    expect(preview.discoveryUrl).toBe('http://127.0.0.1:4173/api');
    expect(preview.command).toBe(
      [
        'curl -sS --fail-with-body \\',
        '  http://127.0.0.1:4173/api/reports/rectangle-area/calculate \\',
        "  -H 'Content-Type: application/json' \\",
        `  -d '{"inputs":{"width":-0.0,"count":0}}'`,
      ].join('\n'),
    );
    expect(preview.fragments.map((fragment) => fragment.text).join('')).toBe(
      preview.command,
    );
    expect(preview.fragments.length).toBeGreaterThan(4);
    expect(preview.fragments.find((f) => f.kind === 'url')?.text).toBe(
      'http://127.0.0.1:4173/api/reports/rectangle-area/calculate',
    );
  });

  test('builds POST .../runs curl snippet for full verified runs and evidence links', () => {
    const preview = buildApiSnippet({
      mode: 'runs',
      origin: 'http://127.0.0.1:4173',
      reportId: 'rectangle-area',
      definition: sampleDefinition,
      values: { width: '9007199254740992.0', count: '3' },
    });

    expect(preview.kind).toBe('ready');
    if (preview.kind !== 'ready') throw new Error('Expected ready preview');

    expect(preview.mode).toBe('runs');
    expect(preview.endpoint).toBe('POST /runs');
    expect(preview.path).toBe('/api/reports/rectangle-area/runs');
    expect(preview.url).toBe(
      'http://127.0.0.1:4173/api/reports/rectangle-area/runs',
    );
    expect(preview.definitionUrl).toBe(
      'http://127.0.0.1:4173/api/reports/rectangle-area/definition',
    );
    expect(preview.discoveryUrl).toBe('http://127.0.0.1:4173/api');
    expect(preview.description).toMatch(/HTML|PDF|evidence/i);
    expect(preview.command).toBe(
      [
        'curl -sS --fail-with-body \\',
        '  http://127.0.0.1:4173/api/reports/rectangle-area/runs \\',
        "  -H 'Content-Type: application/json' \\",
        `  -d '{"inputs":{"width":9007199254740992.0,"count":3}}'`,
      ].join('\n'),
    );
  });

  test('uses explicit baseUrl without prepending origin and strips trailing slashes', () => {
    const preview = buildApiSnippet({
      mode: 'calculate',
      baseUrl: 'https://calc.local/proxy///',
      origin: 'http://127.0.0.1:4173',
      reportId: 'rect-area',
      definition: sampleDefinition,
      values: { width: '4.5', count: '2' },
    });

    expect(preview.kind).toBe('ready');
    if (preview.kind !== 'ready') throw new Error('Expected ready preview');
    expect(preview.url).toBe(
      'https://calc.local/proxy/api/reports/rect-area/calculate',
    );
    expect(preview.definitionUrl).toBe(
      'https://calc.local/proxy/api/reports/rect-area/definition',
    );
    expect(preview.discoveryUrl).toBe('https://calc.local/proxy/api');
  });

  test('returns unavailable preview when report/definition is missing or inputs are invalid', () => {
    const unloaded = buildApiSnippet({
      mode: 'runs',
      origin: 'http://127.0.0.1:4173',
      values: {},
    });
    expect(unloaded).toMatchObject({
      kind: 'unavailable',
      mode: 'runs',
      endpoint: 'POST /runs',
      message: 'Load a report to show the command.',
      discoveryUrl: 'http://127.0.0.1:4173/api',
    });
    expect(unloaded.definitionUrl).toBeUndefined();

    const invalidInt = buildApiSnippet({
      mode: 'calculate',
      origin: 'http://127.0.0.1:4173',
      reportId: 'rectangle-area',
      definition: sampleDefinition,
      values: { width: '2.0', count: '1.5' },
    });
    expect(invalidInt).toMatchObject({
      kind: 'unavailable',
      mode: 'calculate',
      endpoint: 'POST /calculate',
      message: 'Enter valid input values to show the command.',
      definitionUrl:
        'http://127.0.0.1:4173/api/reports/rectangle-area/definition',
      discoveryUrl: 'http://127.0.0.1:4173/api',
    });
  });

  test('preserves origin for root-relative baseUrl and normalizes trailing slashes', () => {
    const preview = buildApiSnippet({
      mode: 'runs',
      baseUrl: '/proxy///',
      origin: 'http://127.0.0.1:4173/',
      reportId: 'rect area',
      definition: sampleDefinition,
      values: { width: '4.5', count: '2' },
    });

    expect(preview.kind).toBe('ready');
    if (preview.kind !== 'ready') throw new Error('Expected ready preview');
    expect(preview.url).toBe(
      'http://127.0.0.1:4173/proxy/api/reports/rect%20area/runs',
    );
    expect(preview.definitionUrl).toBe(
      'http://127.0.0.1:4173/proxy/api/reports/rect%20area/definition',
    );
    expect(preview.discoveryUrl).toBe('http://127.0.0.1:4173/proxy/api');
    expect(preview.fragments.find((f) => f.kind === 'url')?.text).toBe(
      "'http://127.0.0.1:4173/proxy/api/reports/rect%20area/runs'",
    );
  });

  test('reportApiPath validates /api/ prefix, strips trailing base slashes, and buildCalculationRequestBody formats scientific and wide floats', () => {
    expect(reportApiPath('', 'rect-area', '/api/runs')).toBe(
      '/api/reports/rect-area/runs',
    );
    expect(reportApiPath('https://calc.local/proxy/', 'rect-area', '/api/runs')).toBe(
      'https://calc.local/proxy/api/reports/rect-area/runs',
    );
    expect(() => reportApiPath('', 'rect-area', '/other')).toThrow(
      'Unexpected calculation API path',
    );
    expect(
      buildCalculationRequestBody(sampleDefinition, {
        width: '200e9',
        count: '2',
      }),
    ).toBe('{"inputs":{"width":200e9,"count":2}}');
    expect(
      buildBatchCalculationRequestBody(sampleDefinition, {
        width: '200e9',
        count: '2',
      }),
    ).toBe('{"columns":["width","count"],"rows":[[200e9,2]]}');
  });

  test('builds POST .../calculate/batch curl snippet with columnar rows and preserved numeric tokens', () => {
    const preview = buildApiSnippet({
      mode: 'batch',
      origin: 'http://127.0.0.1:4173',
      reportId: 'rectangle-area',
      definition: sampleDefinition,
      values: { width: '-0', count: '-0' },
    });

    expect(preview.kind).toBe('ready');
    if (preview.kind !== 'ready') throw new Error('Expected ready preview');

    expect(preview.mode).toBe('batch');
    expect(preview.method).toBe('POST');
    expect(preview.endpoint).toBe('POST /calculate/batch');
    expect(preview.path).toBe('/api/reports/rectangle-area/calculate/batch');
    expect(preview.url).toBe(
      'http://127.0.0.1:4173/api/reports/rectangle-area/calculate/batch',
    );
    expect(preview.definitionUrl).toBe(
      'http://127.0.0.1:4173/api/reports/rectangle-area/definition',
    );
    expect(preview.discoveryUrl).toBe('http://127.0.0.1:4173/api');
    expect(preview.description).toMatch(/batch|rows/i);
    expect(preview.command).toBe(
      [
        'curl -sS --fail-with-body \\',
        '  http://127.0.0.1:4173/api/reports/rectangle-area/calculate/batch \\',
        "  -H 'Content-Type: application/json' \\",
        `  -d '{"columns":["width","count"],"rows":[[-0.0,0]]}'`,
      ].join('\n'),
    );
    expect(preview.fragments.map((fragment) => fragment.text).join('')).toBe(
      preview.command,
    );
  });
});
