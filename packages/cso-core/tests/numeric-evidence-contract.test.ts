import { describe, expect, it } from 'vitest';
import { CalculationSourceLiteralSchema } from '../src/calculation-source/object-schema.ts';
import {
  ExecutionBindingSchema,
  ProvenanceSchema,
  ResolvedInputEvidenceSchema,
  ResolvedInputsSchema,
  executionBindingKey,
  sameExecutionBinding,
} from '../src/contracts/common.ts';
import { PreparedDocumentItemSchema } from '../src/contracts/document.ts';
import {
  NumericValueSchema,
  numericValueIssue,
} from '../src/contracts/numbers.ts';
import { ReferenceFileSchema } from '../src/contracts/reference.ts';
import { SheetLiteralSchema } from '../src/sheet-model/schema.ts';

const binding = {
  entryModuleId: 'quantity.cso.py',
  entrySourceHash: 'a'.repeat(64),
  sourceClosureHash: 'b'.repeat(64),
  function: 'calculate',
  resolvedInputs: { quantity: 2 },
};

describe('numeric evidence at public contract seams', () => {
  it.each([
    { name: 'calculation-source', schema: CalculationSourceLiteralSchema },
    { name: 'sheet-model', schema: SheetLiteralSchema },
  ])(
    '$name validates numeric kinds on literals and cached results',
    ({ schema }) => {
      for (const literal of [
        { kind: 'number', value: 1.5, numericKind: 'int' },
        { kind: 'number', value: 1e20, numericKind: 'int' },
        { kind: 'number', value: 1e20 },
      ]) {
        expect(schema.safeParse(literal).success).toBe(false);
      }
      expect(
        schema.parse({ kind: 'number', value: 1e20, numericKind: 'float' }),
      ).toEqual({ kind: 'number', value: 1e20, numericKind: 'float' });
      expect(schema.safeParse({ kind: 'number', value: 2 }).success).toBe(true);
    },
  );

  it('rejects rounded untyped reference inputs before reference matching', () => {
    const roundedInput = JSON.parse('{"quantity":9007199254740993}');
    expect(roundedInput.quantity).toBe(9007199254740992);
    const reference = {
      referenceVersion: '1',
      cases: [
        {
          id: 'quantity',
          revision: '1',
          basis: {
            method: 'Arithmetic',
            derivation: 'q / q = 1',
            sourceDescription: 'Synthetic case',
          },
          binding: { ...binding, resolvedInputs: roundedInput },
          expected: [],
        },
      ],
    };
    expect(ReferenceFileSchema.safeParse(reference).success).toBe(false);
    expect(ResolvedInputsSchema.safeParse(roundedInput).success).toBe(false);
  });

  it('retains large float evidence through JSON and independent bindings', () => {
    const evidence = {
      resolvedInputs: { quantity: 1e20 },
      resolvedInputKinds: { quantity: 'float' },
    };
    const typed = JSON.parse(JSON.stringify({ ...binding, ...evidence }));
    expect(ExecutionBindingSchema.parse(typed)).toEqual(typed);
    expect(ProvenanceSchema.parse(evidence)).toEqual(evidence);
    expect(
      ExecutionBindingSchema.safeParse({
        ...binding,
        resolvedInputs: evidence.resolvedInputs,
      }).success,
    ).toBe(false);
    expect(
      ProvenanceSchema.safeParse({ resolvedInputs: evidence.resolvedInputs })
        .success,
    ).toBe(false);
  });

  it('rejects invalid or orphaned kind evidence', () => {
    for (const evidence of [
      {
        resolvedInputs: { quantity: 1.5 },
        resolvedInputKinds: { quantity: 'int' },
      },
      {
        resolvedInputs: { quantity: 1e20 },
        resolvedInputKinds: { quantity: 'int' },
      },
      { resolvedInputs: { quantity: 1e20 }, resolvedInputKinds: {} },
      {
        resolvedInputs: { quantity: 2 },
        resolvedInputKinds: { missing: 'float' },
      },
    ]) {
      expect(
        ExecutionBindingSchema.safeParse({ ...binding, ...evidence }).success,
      ).toBe(false);
    }
    expect(
      ProvenanceSchema.safeParse({ resolvedInputKinds: { quantity: 'float' } })
        .success,
    ).toBe(false);
  });

  it('keeps numeric identity independent of kind while preserving signed zero', () => {
    const legacy = ExecutionBindingSchema.parse(binding);
    for (const numericKind of ['int', 'float']) {
      const typed = ExecutionBindingSchema.parse({
        ...binding,
        resolvedInputKinds: { quantity: numericKind },
      });
      expect(executionBindingKey(typed)).toBe(executionBindingKey(legacy));
    }
    const negative = ExecutionBindingSchema.parse({
      ...binding,
      resolvedInputs: { quantity: -0 },
      resolvedInputKinds: { quantity: 'float' },
    });
    expect(Object.is(negative.resolvedInputs.quantity, -0)).toBe(true);
    expect(executionBindingKey(negative)).not.toBe(
      executionBindingKey({ ...negative, resolvedInputs: { quantity: 0 } }),
    );
  });

  it('compares captured resolvedInputKinds in sameExecutionBinding independent of key order', () => {
    const legacy = ExecutionBindingSchema.parse(binding);
    const asFloat = ExecutionBindingSchema.parse({
      ...binding,
      resolvedInputKinds: { quantity: 'float' },
    });
    const asInt = ExecutionBindingSchema.parse({
      ...binding,
      resolvedInputKinds: { quantity: 'int' },
    });
    expect(sameExecutionBinding(legacy, legacy)).toBe(true);
    expect(sameExecutionBinding(asFloat, asFloat)).toBe(true);
    expect(sameExecutionBinding(asFloat, asInt)).toBe(false);
    expect(sameExecutionBinding(asFloat, legacy)).toBe(false);
    expect(sameExecutionBinding(legacy, asInt)).toBe(false);

    const multiA = ExecutionBindingSchema.parse(
      JSON.parse(
        JSON.stringify({
          ...binding,
          resolvedInputs: { __proto__: 1e20, constructor: 2 },
          resolvedInputKinds: { __proto__: 'float', constructor: 'int' },
        }),
      ),
    );
    const multiB = ExecutionBindingSchema.parse(
      JSON.parse(
        JSON.stringify({
          ...binding,
          resolvedInputs: { constructor: 2, __proto__: 1e20 },
          resolvedInputKinds: { constructor: 'int', __proto__: 'float' },
        }),
      ),
    );
    expect(sameExecutionBinding(multiA, multiB)).toBe(true);

    const emptyUndefined = ExecutionBindingSchema.parse({
      ...binding,
      resolvedInputs: {},
    });
    const emptyMap = ExecutionBindingSchema.parse({
      ...binding,
      resolvedInputs: {},
      resolvedInputKinds: {},
    });
    expect(sameExecutionBinding(emptyUndefined, emptyMap)).toBe(true);
  });

  it('preserves prototype-looking parameter names in both maps', () => {
    const evidence = JSON.parse(
      '{"resolvedInputs":{"__proto__":1e20,"constructor":2},"resolvedInputKinds":{"__proto__":"float","constructor":"int"}}',
    );
    expect(ExecutionBindingSchema.parse({ ...binding, ...evidence })).toEqual({
      ...binding,
      ...evidence,
    });
  });

  it('rejects negative-zero integers at contract seams without changing numericValueIssue', () => {
    expect(numericValueIssue({ value: -0, numericKind: 'int' })).toBeUndefined();
    const rejected = NumericValueSchema.safeParse({
      value: -0,
      numericKind: 'int',
    });
    expect(rejected.success).toBe(false);
    if (!rejected.success) {
      expect(rejected.error.issues).toEqual([
        expect.objectContaining({
          code: 'custom',
          path: ['value'],
          params: { diagnosticCode: 'NUMERIC_KIND_MISMATCH' },
        }),
      ]);
    }
    for (const valid of [
      { value: -0, numericKind: 'float' },
      { value: 0, numericKind: 'int' },
      { value: -0 },
    ]) {
      expect(NumericValueSchema.safeParse(valid).success).toBe(true);
    }
    for (const schema of [CalculationSourceLiteralSchema, SheetLiteralSchema]) {
      expect(
        schema.safeParse({ kind: 'number', value: -0, numericKind: 'int' })
          .success,
      ).toBe(false);
    }
    const negIntInputs = {
      resolvedInputs: { quantity: -0 },
      resolvedInputKinds: { quantity: 'int' },
    };
    expect(ResolvedInputEvidenceSchema.safeParse(negIntInputs).success).toBe(
      false,
    );
    expect(
      ExecutionBindingSchema.safeParse({ ...binding, ...negIntInputs }).success,
    ).toBe(false);
    expect(ProvenanceSchema.safeParse(negIntInputs).success).toBe(false);
  });

  it('validates prepared table cells through NumericValueSchema', () => {
    const hash = 'a'.repeat(64);
    const parseCell = (cell: Record<string, unknown>) =>
      PreparedDocumentItemSchema.safeParse({
        kind: 'table',
        id: 't1',
        title: 'T',
        methodId: 'm1',
        functionIdentity: {
          moduleId: 'm.cso.py',
          function: 'f',
          sourceHash: hash,
          revision: hash,
        },
        casesAxis: 'columns',
        cases: [{ heading: 'C', invocationId: 'root/c' }],
        groups: [
          {
            role: 'output',
            label: 'Outputs',
            rows: [
              {
                quantity: 'y',
                role: 'output',
                glyph: 'y',
                description: 'y',
                unit: '',
                cells: [
                  {
                    heading: 'C',
                    invocationId: 'root/c',
                    symbolId: 's',
                    ...cell,
                  },
                ],
              },
            ],
          },
        ],
        replacedSections: [],
        context: [],
        sourcePlacementId: 'p',
      });

    for (const invalid of [
      { value: 1.5, numericKind: 'int' },
      { value: 1e20, numericKind: 'int' },
      { value: -0, numericKind: 'int' },
      { value: Number.NaN, numericKind: 'float' },
      { value: 2 },
      { value: 2, numericKind: 'int', extra: true },
    ]) {
      expect(parseCell(invalid).success).toBe(false);
    }
    for (const valid of [
      { value: 2, numericKind: 'int' },
      { value: 1e20, numericKind: 'float' },
      { value: -0, numericKind: 'float' },
    ]) {
      expect(parseCell(valid).success).toBe(true);
    }
  });
});
