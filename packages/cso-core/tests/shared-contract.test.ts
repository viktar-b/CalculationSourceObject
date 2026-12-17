import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import {
  ComparisonSchema,
  ModuleIdSchema,
  NUMERIC_POLICY_ID,
  NodeAddressSchema,
  ProvenanceSchema,
  PythonIdentifierSchema,
  ResolvedInputsSchema,
  SourceSpanSchema,
  SupportedNumberSchema,
  ExecutionBindingSchema,
  executionBindingKey,
  namespacedId,
  serializeSourceManifest,
  sourceClosureHash,
} from '../src/contracts/common.ts';
import {
  ReferenceFileSchema,
  ReferenceToleranceSchema,
  referenceBindingKey,
} from '../src/contracts/reference.ts';

const hash = 'a'.repeat(64);
describe('shared contract boundaries', () => {
  it('binds each zero sign exactly, independently of input key order', () => {
    const binding = ExecutionBindingSchema.parse({
      entryModuleId: 'zero.cso.py',
      entrySourceHash: hash,
      sourceClosureHash: hash,
      function: 'calculate',
      resolvedInputs: { z: 0, a: -0, scale: 2 },
    });
    const reordered = {
      ...binding,
      resolvedInputs: { scale: 2, a: -0, z: 0 },
    };
    expect(Object.is(binding.resolvedInputs.a, -0)).toBe(true);
    expect(Object.is(binding.resolvedInputs.z, 0)).toBe(true);
    expect(executionBindingKey(binding)).toBe(referenceBindingKey(reordered));
    for (const resolvedInputs of [
      { z: 0, a: 0, scale: 2 },
      { z: -0, a: -0, scale: 2 },
      { z: -0, a: 0, scale: 2 },
      { z: 0, a: -0, scale: 3 },
    ]) {
      expect(executionBindingKey({ ...binding, resolvedInputs })).not.toBe(
        executionBindingKey(binding),
      );
    }
    const positive = { ...binding, resolvedInputs: { a: 0, z: 2 } };
    expect(executionBindingKey(positive)).toBe(
      JSON.stringify([
        'zero.cso.py',
        hash,
        hash,
        'calculate',
        [
          ['a', 0],
          ['z', 2],
        ],
      ]),
    );
  });

  it('allows both zero signs in one reference file and rejects same-sign duplicates', () => {
    const reference = (value: number, id: string) => ({
      id,
      revision: '1',
      basis: {
        method: 'Arithmetic',
        derivation: 'x * 2',
        sourceDescription: 'Synthetic case',
      },
      binding: {
        entryModuleId: 'zero.cso.py',
        entrySourceHash: hash,
        sourceClosureHash: hash,
        function: 'calculate',
        resolvedInputs: { x: value, factor: 2 },
      },
      expected: [],
    });
    const file = ReferenceFileSchema.parse({
      referenceVersion: '1',
      cases: [reference(0, 'positive'), reference(-0, 'negative')],
    });
    expect(file.cases).toHaveLength(2);
    for (const value of [0, -0]) {
      const duplicate = reference(value, 'duplicate');
      duplicate.binding.resolvedInputs = { factor: 2, x: value };
      const result = ReferenceFileSchema.safeParse({
        ...file,
        cases: [...file.cases, duplicate],
      });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              params: { diagnosticCode: 'DUPLICATE_REFERENCE_BINDING' },
            }),
          ]),
        );
      }
    }
  });

  it('keeps every valid Python parameter key, including inherited object names', () => {
    const raw = JSON.parse(
      '{"__proto__":2,"constructor":3,"toString":4,"材料":5}',
    );
    const parsed = ResolvedInputsSchema.parse(raw);
    expect(Object.keys(parsed)).toEqual(Object.keys(raw));
    expect(parsed).toEqual(raw);
    expect(Object.getPrototypeOf(parsed)).toBe(Object.prototype);
  });
  it('validates underscore Python identifiers without catastrophic backtracking', () => {
    for (const valid of [
      '_',
      '__',
      '_x',
      'x_',
      '__init__',
      'a_b_1',
      '材料_1',
      '_'.repeat(40),
    ]) {
      expect(PythonIdentifierSchema.safeParse(valid).success, valid).toBe(true);
    }
    for (const invalid of ['', '1_', 'a-b', 'a b', '_!', 'a_!', '_\ud800']) {
      expect(PythonIdentifierSchema.safeParse(invalid).success, invalid).toBe(
        false,
      );
    }
    const start = performance.now();
    expect(PythonIdentifierSchema.safeParse(`${'_'.repeat(40)}!`).success).toBe(
      false,
    );
    expect(performance.now() - start).toBeLessThan(100);
  });
  it.each([
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    Number.NaN,
  ])('rejects non-finite numeric evidence %s with field-level issues', (value) => {
    expect(SupportedNumberSchema.safeParse(value).success).toBe(false);
    const legacy = ComparisonSchema.safeParse({
      actual: value,
      expected: 1,
      absoluteError: 'overflow',
      absoluteTolerance: 1e-9,
      relativeTolerance: 1e-12,
    });
    expect(legacy.success).toBe(false);
    if (!legacy.success) {
      expect(legacy.error.issues).toEqual([
        expect.objectContaining({ code: 'invalid_type', path: ['actual'] }),
      ]);
    }
    const scaleAware = ComparisonSchema.safeParse({
      policy: NUMERIC_POLICY_ID,
      purpose: 'formula-evaluation',
      rule: 'relative-float',
      actual: value,
      expected: 1,
      absoluteError: 'overflow',
      absoluteTolerance: 0,
      relativeTolerance: 1e-12,
      scale: 1,
      effectiveTolerance: 1e-12,
    });
    expect(scaleAware.success).toBe(false);
    if (!scaleAware.success) {
      expect(scaleAware.error.issues).toEqual([
        expect.objectContaining({ code: 'invalid_type', path: ['actual'] }),
      ]);
    }
  });
  it('enforces safe-integer bounds on SupportedNumberSchema and int-typed comparisons without tripping error mismatch', () => {
    const unsafeInt = 9007199254740992;
    expect(SupportedNumberSchema.safeParse(unsafeInt).success).toBe(false);
    const asFloat = ComparisonSchema.safeParse({
      policy: NUMERIC_POLICY_ID,
      purpose: 'formula-evaluation',
      rule: 'relative-float',
      actual: unsafeInt,
      expected: 1,
      actualKind: 'float',
      expectedKind: 'int',
      absoluteError: unsafeInt - 1,
      absoluteTolerance: 0,
      relativeTolerance: 1e-12,
      scale: unsafeInt,
      effectiveTolerance: unsafeInt * 1e-12,
    });
    expect(asFloat.success).toBe(true);
    for (const [label, actual, expected, field] of [
      ['actual', unsafeInt, 1, 'actual'],
      ['expected', 1, unsafeInt, 'expected'],
    ] as const) {
      const asInt = ComparisonSchema.safeParse({
        policy: NUMERIC_POLICY_ID,
        purpose: 'formula-evaluation',
        rule: 'exact-integer',
        actual,
        expected,
        actualKind: 'int',
        expectedKind: 'int',
        absoluteError: unsafeInt - 1,
        absoluteTolerance: 0,
        relativeTolerance: 0,
        scale: unsafeInt,
        effectiveTolerance: 0,
      });
      expect(asInt.success, label).toBe(false);
      if (!asInt.success) {
        expect(asInt.error.issues).toEqual([
          expect.objectContaining({
            path: [field],
            params: { diagnosticCode: 'UNSUPPORTED_NUMERIC_RANGE' },
          }),
        ]);
      }
    }
    for (const [label, actual, expected, field] of [
      ['actual', 1.5, 1, 'actual'],
      ['expected', 1, 1.5, 'expected'],
    ] as const) {
      const fractionalInt = ComparisonSchema.safeParse({
        policy: NUMERIC_POLICY_ID,
        purpose: 'formula-evaluation',
        rule: 'exact-integer',
        actual,
        expected,
        actualKind: 'int',
        expectedKind: 'int',
        absoluteError: 0.5,
        absoluteTolerance: 0,
        relativeTolerance: 0,
        scale: 1.5,
        effectiveTolerance: 0,
      });
      expect(fractionalInt.success, label).toBe(false);
      if (!fractionalInt.success) {
        expect(fractionalInt.error.issues).toEqual([
          expect.objectContaining({
            path: [field],
            params: { diagnosticCode: 'NUMERIC_KIND_MISMATCH' },
          }),
        ]);
      }
    }
  });
  it('validates scale-aware comparison invariants and rejects illegal rule combinations', () => {
    const valid = {
      policy: NUMERIC_POLICY_ID,
      purpose: 'formula-evaluation',
      rule: 'relative-float',
      actual: 999,
      expected: 8,
      absoluteError: 991,
      absoluteTolerance: 0,
      relativeTolerance: 1e-12,
      scale: 999,
      effectiveTolerance: 999 * 1e-12,
    };
    expect(ComparisonSchema.parse(valid)).toEqual(valid);
    const expectCustomIssue = (
      input: unknown,
      path: string[],
      diagnosticCode: string,
    ) => {
      const result = ComparisonSchema.safeParse(input);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              code: 'custom',
              path,
              params: { diagnosticCode },
            }),
          ]),
        );
      }
    };
    expectCustomIssue(
      { ...valid, effectiveTolerance: 1e-9 },
      ['effectiveTolerance'],
      'COMPARISON_TOLERANCE_MISMATCH',
    );
    expectCustomIssue(
      { ...valid, actualKind: 'int', expectedKind: 'int' },
      ['rule'],
      'COMPARISON_TOLERANCE_MISMATCH',
    );
    expectCustomIssue(
      {
        ...valid,
        rule: 'exact-integer',
        actualKind: 'int',
        relativeTolerance: 0,
        effectiveTolerance: 0,
      },
      ['rule'],
      'NUMERIC_KIND_MISMATCH',
    );
    expectCustomIssue(
      { ...valid, rule: 'additive-scale' },
      ['scale'],
      'COMPARISON_TOLERANCE_MISMATCH',
    );
    expectCustomIssue(
      {
        ...valid,
        purpose: 'reference-agreement',
        rule: 'additive-scale',
        scale: 2000,
        effectiveTolerance: 2000 * 1e-12,
      },
      ['rule'],
      'COMPARISON_TOLERANCE_MISMATCH',
    );
    expectCustomIssue(
      {
        ...valid,
        purpose: 'exact-copy',
        rule: 'exact-copy',
        relativeTolerance: 1e-12,
      },
      ['relativeTolerance'],
      'COMPARISON_TOLERANCE_MISMATCH',
    );
    expectCustomIssue(
      {
        ...valid,
        purpose: 'exact-copy',
        rule: 'exact-copy',
        absoluteTolerance: 1e-9,
        relativeTolerance: 0,
        effectiveTolerance: 1e-9,
      },
      ['absoluteTolerance'],
      'COMPARISON_TOLERANCE_MISMATCH',
    );
    expectCustomIssue(
      {
        ...valid,
        rule: 'exact-copy',
        relativeTolerance: 0,
        effectiveTolerance: 0,
      },
      ['rule'],
      'COMPARISON_TOLERANCE_MISMATCH',
    );
    expectCustomIssue(
      {
        policy: undefined,
        actual: 999,
        expected: 8,
        absoluteError: 991,
        absoluteTolerance: 1e-9,
        relativeTolerance: 1e-12,
      },
      ['policy'],
      'COMPARISON_POLICY_INVALID',
    );
    const zeroValid = {
      policy: NUMERIC_POLICY_ID,
      purpose: 'exact-copy',
      rule: 'exact-copy',
      actual: -0,
      expected: 0,
      absoluteError: 0,
      absoluteTolerance: 0,
      relativeTolerance: 0,
      scale: 0,
      effectiveTolerance: 0,
    };
    const parsedZero = ComparisonSchema.parse(zeroValid);
    expect(Object.is(parsedZero.actual, -0)).toBe(true);
    for (const field of [
      'absoluteError',
      'absoluteTolerance',
      'relativeTolerance',
      'scale',
      'effectiveTolerance',
    ] as const) {
      expectCustomIssue(
        { ...zeroValid, [field]: -0 },
        [field],
        'NEGATIVE_ZERO_NOT_ALLOWED',
      );
    }
    const badType = ComparisonSchema.safeParse({ ...valid, actual: 'bad' });
    expect(badType.success).toBe(false);
    if (!badType.success) {
      expect(badType.error.issues).toEqual([
        expect.objectContaining({ code: 'invalid_type', path: ['actual'] }),
      ]);
    }
    expectCustomIssue(
      {
        ...valid,
        purpose: 'formula-evaluation',
        rule: 'explicit-reference-tolerance',
        absoluteTolerance: 1e-6,
        relativeTolerance: 0,
        effectiveTolerance: 1e-6,
      },
      ['rule'],
      'COMPARISON_TOLERANCE_MISMATCH',
    );
    expectCustomIssue(
      {
        ...valid,
        purpose: 'reference-agreement',
        rule: 'explicit-reference-tolerance',
        actualKind: 'int',
        expectedKind: 'int',
        absoluteTolerance: 1e-6,
        relativeTolerance: 0,
        effectiveTolerance: 1e-6,
      },
      ['rule'],
      'COMPARISON_TOLERANCE_MISMATCH',
    );
    expectCustomIssue(
      {
        ...valid,
        purpose: 'reference-agreement',
        rule: 'explicit-reference-tolerance',
        absoluteTolerance: 1e-6,
        relativeTolerance: 0,
        scale: 1000,
        effectiveTolerance: 1e-6,
      },
      ['scale'],
      'COMPARISON_TOLERANCE_MISMATCH',
    );
    expect(
      ComparisonSchema.safeParse({
        ...valid,
        purpose: 'reference-agreement',
        rule: 'explicit-reference-tolerance',
        absoluteTolerance: 1e-6,
        relativeTolerance: 0,
        effectiveTolerance: 1e-6,
      }).success,
    ).toBe(true);
  });
  it('validates ReferenceToleranceSchema and restricts tolerances to referenceVersion 3', () => {
    const emptyTol = ReferenceToleranceSchema.safeParse({});
    expect(emptyTol.success).toBe(false);
    if (!emptyTol.success) {
      expect(emptyTol.error.issues).toEqual([
        expect.objectContaining({
          code: 'custom',
          params: { diagnosticCode: 'REFERENCE_TOLERANCE_REQUIRED' },
        }),
      ]);
    }
    const negTol = ReferenceToleranceSchema.safeParse({ absolute: -1e-9 });
    expect(negTol.success).toBe(false);
    if (!negTol.success) {
      expect(negTol.error.issues).toEqual([
        expect.objectContaining({ code: 'too_small', path: ['absolute'] }),
      ]);
    }
    const infTol = ReferenceToleranceSchema.safeParse({
      relative: Number.POSITIVE_INFINITY,
    });
    expect(infTol.success).toBe(false);
    if (!infTol.success) {
      expect(infTol.error.issues).toEqual([
        expect.objectContaining({ code: 'invalid_type', path: ['relative'] }),
      ]);
    }
    for (const field of ['absolute', 'relative'] as const) {
      const negZeroTol = ReferenceToleranceSchema.safeParse({ [field]: -0 });
      expect(negZeroTol.success).toBe(false);
      if (!negZeroTol.success) {
        expect(negZeroTol.error.issues).toEqual([
          expect.objectContaining({
            code: 'custom',
            path: [field],
            params: { diagnosticCode: 'NEGATIVE_ZERO_NOT_ALLOWED' },
          }),
        ]);
      }
    }
    expect(ReferenceToleranceSchema.parse({ absolute: 0 })).toEqual({
      absolute: 0,
    });
    const baseCase = {
      id: 'case-1',
      revision: '1',
      basis: {
        method: 'Hand arithmetic',
        derivation: '1 * 2 = 2',
        sourceDescription: 'Synthetic',
      },
      binding: {
        entryModuleId: 'calc.cso.py',
        entrySourceHash: hash,
        sourceClosureHash: hash,
        function: 'calculate',
        resolvedInputs: { x: 1 },
      },
      expected: [{ symbolId: '["symbol","root","y"]', value: 2, unit: 'm' }],
    };
    const withCaseTolerance = { ...baseCase, tolerance: { relative: 1e-6 } };
    const withEntryTolerance = {
      ...baseCase,
      expected: [
        {
          symbolId: '["symbol","root","y"]',
          value: 2,
          unit: 'm',
          tolerance: { absolute: 1e-9 },
        },
      ],
    };
    for (const version of ['1', '2'] as const) {
      expect(
        ReferenceFileSchema.safeParse({
          referenceVersion: version,
          cases: [baseCase],
        }).success,
      ).toBe(true);
      for (const candidate of [
        withCaseTolerance,
        withEntryTolerance,
        { ...baseCase, tolerance: undefined },
        { ...baseCase, tolerance: null },
        { ...baseCase, tolerance: { absolute: 'bad' } },
      ]) {
        const parsed = ReferenceFileSchema.safeParse({
          referenceVersion: version,
          cases: [candidate],
        });
        expect(parsed.success, `v${version}`).toBe(false);
        if (!parsed.success) {
          expect(parsed.error.issues).toEqual([
            expect.objectContaining({
              code: 'unrecognized_keys',
              keys: ['tolerance'],
            }),
          ]);
        }
      }
    }
    const baseExternalCase = {
      kind: 'externalOutputs' as const,
      id: 'ext-1',
      revision: '1',
      basis: baseCase.basis,
      binding: {
        ...baseCase.binding,
        resolvedInputKinds: { x: 'int' as const },
        pythonInterpreter: '/usr/bin/python3',
        environment: {
          pythonVersion: '3.11.0',
          pythonImplementation: 'CPython',
          distributions: [],
        },
        calls: [],
      },
      expected: [
        {
          externalCallId: 'call-1',
          outputName: 'y',
          value: 2,
          numericKind: 'float' as const,
          unit: 'm',
        },
      ],
    };
    const extWithCaseTol = { ...baseExternalCase, tolerance: { absolute: 1e-4 } };
    const extWithEntryTol = {
      ...baseExternalCase,
      expected: [
        { ...baseExternalCase.expected[0], tolerance: { relative: 1e-5 } },
      ],
    };
    for (const candidate of [extWithCaseTol, extWithEntryTol]) {
      const v2Ext = ReferenceFileSchema.safeParse({
        referenceVersion: '2',
        cases: [candidate],
      });
      expect(v2Ext.success).toBe(false);
      if (!v2Ext.success) {
        expect(v2Ext.error.issues).toEqual([
          expect.objectContaining({
            code: 'unrecognized_keys',
            keys: ['tolerance'],
          }),
        ]);
      }
      expect(
        ReferenceFileSchema.safeParse({
          referenceVersion: '3',
          cases: [candidate],
        }).success,
      ).toBe(true);
    }
    expect(
      ReferenceFileSchema.safeParse({
        referenceVersion: '3',
        cases: [withCaseTolerance],
      }).success,
    ).toBe(true);
    expect(
      ReferenceFileSchema.safeParse({
        referenceVersion: '3',
        cases: [withEntryTolerance],
      }).success,
    ).toBe(true);
    const v2KindUndefDup = ReferenceFileSchema.safeParse({
      referenceVersion: '2',
      cases: [
        { ...baseCase, id: 'c1', kind: undefined },
        { ...baseCase, id: 'c2' },
      ],
    });
    expect(v2KindUndefDup.success).toBe(false);
    if (!v2KindUndefDup.success) {
      expect(v2KindUndefDup.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ code: 'unrecognized_keys', keys: ['kind'] }),
          expect.objectContaining({
            code: 'custom',
            params: { diagnosticCode: 'DUPLICATE_REFERENCE_BINDING' },
          }),
        ]),
      );
    }
  });
  it('validates derived absolute error without changing compared values', () => {
    const comparison = {
      actual: 999,
      expected: 8,
      absoluteError: 991,
      absoluteTolerance: 1e-9,
      relativeTolerance: 1e-12,
    };
    expect(ComparisonSchema.parse(comparison)).toEqual(comparison);
    const invalid = ComparisonSchema.safeParse({
      ...comparison,
      absoluteError: 0,
    });
    expect(invalid.success).toBe(false);
    if (!invalid.success)
      expect(invalid.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            params: { diagnosticCode: 'COMPARISON_ERROR_MISMATCH' },
          }),
        ]),
      );
    for (const [actual, expected] of [
      [-2, 3],
      [0.1, 0.3],
      [-Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER],
      [1e-300, 0],
      [-0, 0],
    ]) {
      expect(
        ComparisonSchema.parse({
          ...comparison,
          actual,
          expected,
          absoluteError: Math.abs(actual - expected),
        }).actual,
      ).toBe(actual);
    }
  });
  it('keeps supported signed and fractional values without coercion', () => {
    for (const value of [
      Number.MAX_SAFE_INTEGER,
      -Number.MAX_SAFE_INTEGER,
      0,
      -0,
      1e-300,
      0.1,
    ]) {
      expect(Object.is(SupportedNumberSchema.parse(value), value)).toBe(true);
    }
    expect(SupportedNumberSchema.safeParse('2').success).toBe(false);
  });
  it('rejects ambiguous addresses and reversed byte spans', () => {
    expect(NodeAddressSchema.safeParse({ nodeKey: 'n1' }).success).toBe(false);
    expect(
      SourceSpanSchema.safeParse({
        moduleId: 'a.cso.py',
        start: { line: 2, column: 4 },
        end: { line: 2, column: 3 },
      }).success,
    ).toBe(false);
    expect(
      SourceSpanSchema.safeParse({
        moduleId: 'a.cso.py',
        start: { line: 0, column: 0 },
        end: { line: 1, column: 0 },
      }).success,
    ).toBe(false);
  });
  it('rejects noncanonical or unencodable module identities', () => {
    for (const moduleId of [
      '/a.py',
      '../a.py',
      'a/./b.py',
      'a//b.py',
      'C:/a.py',
      'a\\b.py',
      'a/../b.py',
      'bad\ud800.py',
    ]) {
      expect(ModuleIdSchema.safeParse(moduleId).success).toBe(false);
    }
    expect(ModuleIdSchema.parse('材料/géométrie.cso.py')).toBe(
      '材料/géométrie.cso.py',
    );
    expect(() => namespacedId('symbol', 'root', '\ud800')).toThrow();
  });
  it('sorts module IDs by UTF-8 bytes, not UTF-16 or locale, without normalizing accents', () => {
    const manifest = ['\u{10000}.py', '\ue000.py', 'e\u0301.py', 'é.py'].map(
      (moduleId) => ({ moduleId, sha256: hash }),
    );
    const canonical = serializeSourceManifest(manifest);
    expect(
      JSON.parse(canonical).map(([moduleId]: [string, string]) => moduleId),
    ).toEqual(['e\u0301.py', 'é.py', '\ue000.py', '\u{10000}.py']);
    expect(sourceClosureHash(manifest)).toBe(
      createHash('sha256').update(canonical, 'utf8').digest('hex'),
    );
  });
  it('retains known interpreter information on partial failures', () => {
    expect(
      ProvenanceSchema.parse({
        versions: { pythonInterpreter: '/venv/bin/python' },
      }),
    ).toEqual({ versions: { pythonInterpreter: '/venv/bin/python' } });
  });
  it('returns parse failures instead of throwing for dirty nested manifest values', () => {
    for (const sourceManifest of [
      [
        { moduleId: 'a.py', sha256: hash },
        { moduleId: 'a.py', sha256: hash },
      ],
      [{ moduleId: '../a.py', sha256: hash }],
      [{ moduleId: 'a.py', sha256: 'invalid' }],
    ]) {
      expect(() =>
        ProvenanceSchema.safeParse({ sourceManifest, sourceClosureHash: hash }),
      ).not.toThrow();
      expect(
        ProvenanceSchema.safeParse({ sourceManifest, sourceClosureHash: hash })
          .success,
      ).toBe(false);
    }
  });
});
