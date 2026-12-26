import type { CalculationDefinition } from '@cs-object/core';
import { afterEach, describe, expect, test } from 'vitest';
import {
  applyQueryInputOverrides,
  defaultInputValues,
  diffInputValuesFromDefaults,
} from '../src/workspace/inputs.ts';
import {
  areWorkspaceInputsAllDefault,
  buildWorkspaceDefinitionCacheKey,
  buildWorkspaceResolveRunUrl,
  buildWorkspaceRunCacheKey,
  clearWorkspaceCaches,
  createBoundedLruCache,
} from '../src/workspace/run-cache.ts';

const sampleDefinition: CalculationDefinition = {
  version: '1',
  fingerprint: 'f'.repeat(64),
  entryModuleId: 'sample.cso.py',
  entrySourceHash: 'a'.repeat(64),
  sourceManifest: [{ moduleId: 'sample.cso.py', sha256: 'a'.repeat(64) }],
  sourceClosureHash: 'b'.repeat(64),
  function: 'beam_check',
  inputs: [
    {
      name: 'section_depth',
      glyph: 'h',
      description: 'Depth',
      unit: 'mm',
      numericType: 'float',
      default: 400,
      defaultNumericKind: 'float',
    },
    {
      name: 'width',
      glyph: 'b',
      description: 'Width',
      unit: 'mm',
      numericType: 'float',
      default: 180,
      defaultNumericKind: 'float',
    },
    {
      name: 'gamma_m1',
      glyph: 'γ_M1',
      description: 'Partial factor',
      unit: '-',
      numericType: 'float',
      default: 1.0,
      defaultNumericKind: 'float',
    },
    {
      name: 'grade',
      glyph: 'f_y',
      description: 'Grade',
      unit: '-',
      numericType: 'int',
      default: 355,
      defaultNumericKind: 'int',
    },
  ],
  outputs: [
    {
      name: 'utilization',
      glyph: 'eta',
      description: 'Utilization',
      unit: '-',
      numericType: 'float',
    },
  ],
};

afterEach(() => {
  clearWorkspaceCaches();
});

describe('workspace run cache helpers', () => {
  test('evicts least-recently-used entries and supports prefix invalidation', () => {
    const lru = createBoundedLruCache<number>(2);
    lru.set('baseA::1', 1);
    lru.set('baseA::2', 2);
    expect(lru.get('baseA::1')).toBe(1);
    lru.set('baseB::3', 3);
    expect(lru.get('baseA::2')).toBeUndefined();
    expect(lru.get('baseA::1')).toBe(1);
    expect(lru.get('baseB::3')).toBe(3);

    lru.deleteByPrefix('baseA::');
    expect(lru.get('baseA::1')).toBeUndefined();
    expect(lru.get('baseB::3')).toBe(3);
  });

  test('normalizes equivalent float spellings, preserves ADR-0005 int vs float kind, and invalidates on sourceClosureHash change', () => {
    const keyA = buildWorkspaceRunCacheKey(
      'https://example.test/',
      'beam-check',
      sampleDefinition,
      {
        section_depth: '400.0',
        width: '180.0',
        gamma_m1: '1.0',
        grade: '355',
      },
    );
    const keyB = buildWorkspaceRunCacheKey(
      'https://example.test',
      'beam-check',
      sampleDefinition,
      {
        section_depth: '400.00',
        width: '1.8e2',
        gamma_m1: '1.00',
        grade: '355',
      },
    );
    expect(keyA).toBeDefined();
    expect(keyB).toBe(keyA);

    const keyIntToken = buildWorkspaceRunCacheKey(
      'https://example.test',
      'beam-check',
      sampleDefinition,
      {
        section_depth: '400',
        width: '180.0',
        gamma_m1: '1.0',
        grade: '355',
      },
    );
    expect(keyIntToken).not.toBe(keyA);

    const keyNewRevision = buildWorkspaceRunCacheKey(
      'https://example.test',
      'beam-check',
      { ...sampleDefinition, sourceClosureHash: 'c'.repeat(64) },
      {
        section_depth: '400.0',
        width: '180.0',
        gamma_m1: '1.0',
        grade: '355',
      },
    );
    expect(keyNewRevision).not.toBe(keyA);

    expect(
      buildWorkspaceDefinitionCacheKey('https://example.test/', 'beam'),
    ).toBe(buildWorkspaceDefinitionCacheKey('https://example.test', 'beam'));
  });

  test('detects all-default inputs and builds sorted canonical GET /runs/resolve URLs with length fallback', () => {
    const defaultValues = {
      section_depth: '400.0',
      width: '180.0',
      gamma_m1: '1.0',
      grade: '355',
    };
    expect(areWorkspaceInputsAllDefault(sampleDefinition, defaultValues)).toBe(
      true,
    );
    expect(
      buildWorkspaceResolveRunUrl(
        '',
        'beam-check',
        sampleDefinition,
        defaultValues,
      ),
    ).toBe('/api/reports/beam-check/runs/resolve');

    const editedValues = {
      section_depth: '454.00',
      width: '180.0',
      gamma_m1: '1.10',
      grade: '275',
    };
    expect(areWorkspaceInputsAllDefault(sampleDefinition, editedValues)).toBe(
      false,
    );
    expect(
      buildWorkspaceResolveRunUrl(
        '',
        'beam-check',
        sampleDefinition,
        editedValues,
      ),
    ).toBe(
      '/api/reports/beam-check/runs/resolve?gamma_m1=1.1&grade=275&section_depth=454.0',
    );

    // Oversized URL returns undefined so caller falls back cleanly to POST /runs.
    expect(
      buildWorkspaceResolveRunUrl(
        '',
        'beam-check',
        sampleDefinition,
        editedValues,
        30,
      ),
    ).toBeUndefined();
  });

  test('maintains exact ADR-0005 query-param serialization parity between WorkspaceRouter URLs and GET /runs/resolve', () => {
    const defaults = defaultInputValues(sampleDefinition.inputs);

    // 1. Applying browser query params ?section_depth=300&gamma_m1=1.1 yields identical canonical tokens
    const applied = applyQueryInputOverrides(
      sampleDefinition.inputs,
      defaults,
      new URLSearchParams('section_depth=300&gamma_m1=1.1'),
    );
    expect(applied.issues).toEqual([]);

    const routerDiff = diffInputValuesFromDefaults(
      sampleDefinition.inputs,
      applied.values,
    );
    const routerQuery = new URLSearchParams(routerDiff).toString();
    const resolveUrl = buildWorkspaceResolveRunUrl(
      '',
      'beam-check',
      sampleDefinition,
      applied.values,
    );
    expect(routerDiff).toEqual({
      gamma_m1: '1.1',
      section_depth: '300.0',
    });
    expect(Object.keys(routerDiff)).toEqual(['gamma_m1', 'section_depth']);
    expect(resolveUrl).toBe(
      `/api/reports/beam-check/runs/resolve?${routerQuery}`,
    );

    // 2. Explicit int token on float default (400 vs 400.0) is preserved in both router URL and /runs/resolve
    const intKindValues = { ...defaults, section_depth: '400' };
    const intDiff = diffInputValuesFromDefaults(
      sampleDefinition.inputs,
      intKindValues,
    );
    const intResolveUrl = buildWorkspaceResolveRunUrl(
      '',
      'beam-check',
      sampleDefinition,
      intKindValues,
    );
    expect(intDiff).toEqual({ section_depth: '400' });
    expect(intResolveUrl).toBe(
      `/api/reports/beam-check/runs/resolve?${new URLSearchParams(intDiff).toString()}`,
    );

    // 3. Signed negative zero and large exponent floats serialize identically across both
    const specialValues = {
      ...defaults,
      section_depth: '-0.0',
      width: '1e16',
    };
    const specialDiff = diffInputValuesFromDefaults(
      sampleDefinition.inputs,
      specialValues,
    );
    const specialResolveUrl = buildWorkspaceResolveRunUrl(
      '',
      'beam-check',
      sampleDefinition,
      specialValues,
    );
    expect(specialDiff).toEqual({
      section_depth: '-0.0',
      width: '1e+16',
    });
    expect(specialResolveUrl).toBe(
      `/api/reports/beam-check/runs/resolve?${new URLSearchParams(specialDiff).toString()}`,
    );
  });
});
