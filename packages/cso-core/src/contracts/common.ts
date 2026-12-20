import { sha256 } from '@noble/hashes/sha2.js';
import { z } from 'zod';
import type {
  CalculationSourceObject,
  CalculationSourceSymbol,
} from '../calculation-source/object-schema.ts';
import {
  contractNumericValueIssue,
  NumericKindSchema,
  numericValueIssue,
  SupportedNumberSchema,
} from './numbers.ts';

export { SupportedNumberSchema } from './numbers.ts';

const invalidUnicodePattern = /[\uD800-\uDFFF]/u;
const absoluteSchemePattern = /^[A-Za-z][A-Za-z0-9+.-]*:/;
export const NonemptyStringSchema = z.string().min(1);
const UnicodeStringSchema = NonemptyStringSchema.refine(
  (value) => !invalidUnicodePattern.test(value),
  {
    message: 'Expected Unicode scalar values',
    params: { diagnosticCode: 'INVALID_UNICODE' },
  },
);
export const HashSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const ModuleIdSchema = UnicodeStringSchema.refine(
  (value) =>
    !(
      value.includes('\\') ||
      value.includes('\0') ||
      absoluteSchemePattern.test(value)
    ) &&
    value
      .split('/')
      .every((part) => part !== '' && part !== '.' && part !== '..'),
  {
    message: 'Expected a normalized entry-relative POSIX module path',
    params: { diagnosticCode: 'INVALID_MODULE_ID' },
  },
);
export const PythonIdentifierSchema = UnicodeStringSchema.regex(
  /^(?:_|\p{ID_Start})\p{ID_Continue}*$/u,
);
const parameterMapSchema = <T>(valueSchema: z.ZodType<T>) =>
  z
    .unknown()
    .transform((value, ctx) => {
      if (
        value === null ||
        typeof value !== 'object' ||
        Array.isArray(value) ||
        (Object.getPrototypeOf(value) !== Object.prototype &&
          Object.getPrototypeOf(value) !== null)
      ) {
        ctx.addIssue({
          code: 'custom',
          message: 'Expected a parameter object',
          params: { diagnosticCode: 'INVALID_RESOLVED_INPUTS' },
        });
        return z.NEVER;
      }
      return Object.entries(value);
    })
    .pipe(z.array(z.tuple([PythonIdentifierSchema, valueSchema])))
    .transform((entries): Record<string, T> => Object.fromEntries(entries));

export const ResolvedInputsSchema = parameterMapSchema(SupportedNumberSchema);
const FiniteInputsSchema = parameterMapSchema(z.number());
const InputKindsSchema = parameterMapSchema(NumericKindSchema);
const OptionalResolvedInputEvidenceSchema = z
  .strictObject({
    resolvedInputs: FiniteInputsSchema.optional(),
    resolvedInputKinds: InputKindsSchema.optional(),
  })
  .superRefine(({ resolvedInputs, resolvedInputKinds }, ctx) => {
    for (const name of Object.keys(resolvedInputKinds ?? {})) {
      if (!resolvedInputs || !Object.hasOwn(resolvedInputs, name)) {
        ctx.addIssue({
          code: 'custom',
          path: ['resolvedInputKinds', name],
          message: 'Numeric kind must name a resolved input',
          params: { diagnosticCode: 'ORPHAN_INPUT_NUMERIC_KIND' },
        });
      }
    }
    for (const [name, value] of Object.entries(resolvedInputs ?? {})) {
      const numericKind =
        resolvedInputKinds && Object.hasOwn(resolvedInputKinds, name)
          ? resolvedInputKinds[name]
          : undefined;
      const issue = contractNumericValueIssue({ value, numericKind });
      if (issue)
        ctx.addIssue({
          code: 'custom',
          path: ['resolvedInputs', name],
          message: issue.message,
          params: { diagnosticCode: issue.code },
        });
    }
  });

/** Extend this record, rather than spreading its fields and losing validation. */
export const ResolvedInputEvidenceSchema =
  OptionalResolvedInputEvidenceSchema.safeExtend({
    resolvedInputs: FiniteInputsSchema,
  });

export const resolvedInputKind = (
  record: z.infer<typeof OptionalResolvedInputEvidenceSchema>,
  name: string,
) =>
  record.resolvedInputKinds && Object.hasOwn(record.resolvedInputKinds, name)
    ? record.resolvedInputKinds[name]
    : undefined;
export const hasCompleteResolvedInputKinds = (
  record: z.infer<typeof ResolvedInputEvidenceSchema>,
): boolean =>
  record.resolvedInputKinds !== undefined &&
  Object.keys(record.resolvedInputs).every(
    (name) => resolvedInputKind(record, name) !== undefined,
  );
const PositionSchema = z.strictObject({
  line: z.number().int().min(1),
  column: z.number().int().min(0),
});
export const SourceSpanSchema = z
  .strictObject({
    moduleId: ModuleIdSchema,
    start: PositionSchema,
    end: PositionSchema,
  })
  .refine(
    ({ start, end }) =>
      end.line > start.line ||
      (end.line === start.line && end.column >= start.column),
    {
      message: 'Source span is reversed',
      params: { diagnosticCode: 'INVALID_SOURCE_SPAN' },
    },
  );
export const NodeAddressSchema = z.strictObject({
  symbolId: UnicodeStringSchema,
  nodeKey: NonemptyStringSchema,
});
export const SourceManifestEntrySchema = z.strictObject({
  moduleId: ModuleIdSchema,
  sha256: HashSchema,
});
export const SourceManifestSchema = z
  .array(SourceManifestEntrySchema)
  .min(1)
  .superRefine((manifest, ctx) => {
    const seen = new Set<string>();
    for (const [index, entry] of manifest.entries()) {
      if (seen.has(entry.moduleId)) {
        ctx.addIssue({
          code: 'custom',
          message: 'Duplicate module identity',
          path: [index, 'moduleId'],
          params: { diagnosticCode: 'DUPLICATE_MODULE_ID' },
        });
      }
      seen.add(entry.moduleId);
    }
  });
export const AssetRecordSchema = z.strictObject({
  id: UnicodeStringSchema,
  moduleId: ModuleIdSchema,
  path: UnicodeStringSchema.refine(
    (value) =>
      !(
        value.startsWith('/') ||
        value.includes('\\') ||
        value.includes('\0') ||
        absoluteSchemePattern.test(value)
      ),
    'Expected a module-relative asset path',
  ),
  mediaType: z.enum(['image/png', 'image/jpeg', 'image/svg+xml']),
  sha256: HashSchema,
});
export const VersionsSchema = z.strictObject({
  pythonPackage: NonemptyStringSchema,
  pythonInterpreter: NonemptyStringSchema,
  pythonVersion: NonemptyStringSchema,
});
export const NUMERIC_POLICY_ID = 'scale-aware-typed-v1' as const;
export const DEFAULT_RELATIVE_TOLERANCE = 1e-12 as const;

export const ComparisonPurposeSchema = z.enum([
  'exact-copy',
  'formula-evaluation',
  'reference-agreement',
]);
export type ComparisonPurpose = z.infer<typeof ComparisonPurposeSchema>;

export const ComparisonRuleSchema = z.enum([
  'exact-copy',
  'exact-integer',
  'relative-float',
  'additive-scale',
  'explicit-reference-tolerance',
]);
export type ComparisonRule = z.infer<typeof ComparisonRuleSchema>;

export const normalizeZero = (value: number): number =>
  value === 0 ? 0 : value;

export const NonNegativeNumberSchema = z
  .number()
  .nonnegative()
  .refine((value) => !Object.is(value, -0), {
    message: 'Expected a non-negative number without negative zero',
    params: { diagnosticCode: 'NEGATIVE_ZERO_NOT_ALLOWED' },
  });

export const derivedAbsoluteError = (
  actual: number,
  expected: number,
): number | 'overflow' => {
  if (!Number.isFinite(actual) || !Number.isFinite(expected)) return 'overflow';
  const difference = Math.abs(actual - expected);
  return Number.isFinite(difference) ? normalizeZero(difference) : 'overflow';
};

export const derivedEffectiveTolerance = (
  absoluteTolerance: number,
  relativeTolerance: number,
  scale: number,
): number | 'overflow' => {
  if (
    !Number.isFinite(absoluteTolerance) ||
    !Number.isFinite(relativeTolerance) ||
    !Number.isFinite(scale)
  ) {
    return 'overflow';
  }
  const effective = Math.max(absoluteTolerance, relativeTolerance * scale);
  return Number.isFinite(effective) ? normalizeZero(effective) : 'overflow';
};

const LegacyComparisonObjectSchema = z.strictObject({
  policy: z.undefined().optional(),
  actual: z.number(),
  expected: z.number(),
  absoluteError: z.union([NonNegativeNumberSchema, z.literal('overflow')]),
  absoluteTolerance: z.literal(1e-9),
  relativeTolerance: z.literal(1e-12),
  formulaValue: z.number().optional(),
  referenceRevision: NonemptyStringSchema.optional(),
});

const ScaleAwareComparisonObjectSchema = z.strictObject({
  policy: z.literal(NUMERIC_POLICY_ID),
  purpose: ComparisonPurposeSchema,
  rule: ComparisonRuleSchema,
  actual: z.number(),
  expected: z.number(),
  actualKind: NumericKindSchema.optional(),
  expectedKind: NumericKindSchema.optional(),
  absoluteError: z.union([NonNegativeNumberSchema, z.literal('overflow')]),
  absoluteTolerance: NonNegativeNumberSchema,
  relativeTolerance: NonNegativeNumberSchema,
  scale: NonNegativeNumberSchema,
  effectiveTolerance: z.union([NonNegativeNumberSchema, z.literal('overflow')]),
  formulaValue: z.number().optional(),
  observedValue: z.number().optional(),
  referenceRevision: NonemptyStringSchema.optional(),
});

export type ScaleAwareComparison = z.infer<
  typeof ScaleAwareComparisonObjectSchema
>;

export const ComparisonSchema = z
  .discriminatedUnion('policy', [
    LegacyComparisonObjectSchema,
    ScaleAwareComparisonObjectSchema,
  ])
  .superRefine((comparison, ctx) => {
    if (
      comparison.absoluteError !==
      derivedAbsoluteError(comparison.actual, comparison.expected)
    ) {
      ctx.addIssue({
        code: 'custom',
        message:
          'Absolute error must equal the absolute difference of the compared values',
        path: ['absoluteError'],
        params: { diagnosticCode: 'COMPARISON_ERROR_MISMATCH' },
      });
    }
    if (comparison.policy === undefined) {
      if (Object.hasOwn(comparison, 'policy')) {
        ctx.addIssue({
          code: 'custom',
          message: 'Legacy comparisons must omit the policy field',
          path: ['policy'],
          params: { diagnosticCode: 'COMPARISON_POLICY_INVALID' },
        });
      }
      return;
    }

    const addIssue = (
      path: string[],
      message: string,
      diagnosticCode = 'COMPARISON_TOLERANCE_MISMATCH',
    ) => {
      ctx.addIssue({
        code: 'custom',
        message,
        path,
        params: { diagnosticCode },
      });
    };

    for (const [field, value, numericKind] of [
      ['actual', comparison.actual, comparison.actualKind],
      ['expected', comparison.expected, comparison.expectedKind],
    ] as const) {
      if (numericKind === undefined) continue;
      const issue = numericValueIssue({ value, numericKind });
      if (issue) addIssue([field], issue.message, issue.code);
    }

    const expectedEffective = derivedEffectiveTolerance(
      comparison.absoluteTolerance,
      comparison.relativeTolerance,
      comparison.scale,
    );
    if (comparison.effectiveTolerance !== expectedEffective) {
      addIssue(
        ['effectiveTolerance'],
        'Effective tolerance must equal max(absoluteTolerance, relativeTolerance * scale)',
      );
    }

    const magnitude = normalizeZero(
      Math.max(Math.abs(comparison.actual), Math.abs(comparison.expected)),
    );
    const bothInt =
      comparison.actualKind === 'int' && comparison.expectedKind === 'int';
    const checkTolerances = (
      expectedAbsolute: number,
      expectedRelative: number,
      label: string,
    ) => {
      if (comparison.absoluteTolerance !== expectedAbsolute) {
        addIssue(
          ['absoluteTolerance'],
          `${label} comparison must use absoluteTolerance ${expectedAbsolute}`,
        );
      }
      if (comparison.relativeTolerance !== expectedRelative) {
        addIssue(
          ['relativeTolerance'],
          `${label} comparison must use relativeTolerance ${expectedRelative}`,
        );
      }
    };
    const checkMagnitudeScale = (label: string) => {
      if (comparison.scale !== magnitude) {
        addIssue(
          ['scale'],
          `${label} scale must equal max(abs(actual), abs(expected))`,
        );
      }
    };

    if (comparison.rule === 'exact-copy') {
      if (comparison.purpose !== 'exact-copy') {
        addIssue(['rule'], 'Exact copy comparison requires purpose exact-copy');
      }
    } else if (comparison.purpose === 'exact-copy') {
      addIssue(['rule'], 'Purpose exact-copy must use rule exact-copy');
    }

    switch (comparison.rule) {
      case 'exact-copy':
        checkTolerances(0, 0, 'Exact copy');
        checkMagnitudeScale('Exact copy');
        break;
      case 'exact-integer':
        if (!bothInt) {
          addIssue(
            ['rule'],
            'Exact integer comparison requires int numeric kinds on both values',
            'NUMERIC_KIND_MISMATCH',
          );
        }
        checkTolerances(0, 0, 'Exact integer');
        checkMagnitudeScale('Exact integer');
        break;
      case 'relative-float':
        if (bothInt) {
          addIssue(
            ['rule'],
            'Typed integer pairs must use exact-integer or exact-copy',
          );
        }
        checkTolerances(0, DEFAULT_RELATIVE_TOLERANCE, 'Relative float');
        checkMagnitudeScale('Relative float');
        break;
      case 'additive-scale':
        if (comparison.purpose !== 'formula-evaluation') {
          addIssue(
            ['rule'],
            'Additive scale comparison requires purpose formula-evaluation',
          );
        }
        if (bothInt) {
          addIssue(
            ['rule'],
            'Typed integer pairs must use exact-integer or exact-copy',
          );
        }
        checkTolerances(0, DEFAULT_RELATIVE_TOLERANCE, 'Additive scale');
        if (!(comparison.scale > magnitude)) {
          addIssue(
            ['scale'],
            'Additive scale must exceed max(abs(actual), abs(expected))',
          );
        }
        break;
      case 'explicit-reference-tolerance':
        if (comparison.purpose !== 'reference-agreement') {
          addIssue(
            ['rule'],
            'Explicit reference tolerance requires purpose reference-agreement',
          );
        }
        if (bothInt) {
          addIssue(
            ['rule'],
            'Typed integer pairs must use exact-integer or exact-copy',
          );
        }
        checkMagnitudeScale('Explicit reference tolerance');
        break;
      default: {
        const exhaustive: never = comparison.rule;
        void exhaustive;
      }
    }
  });
export const DiagnosticStageSchema = z.enum([
  'usage',
  'source',
  'execution',
  'contract',
  'verification',
  'reference',
  'document',
  'rendering',
  'write',
]);
export const CheckNameSchema = z.enum([
  'externalResultConsistency',
  'executionValidity',
  'inputConsistency',
  'constantConsistency',
  'formulaConsistency',
  'outputConsistency',
  'sourceToDocumentConsistency',
  'independentReferenceAgreement',
  'documentContent',
  'rendering',
  'visualInspection',
]);
export const DiagnosticSchema = z
  .strictObject({
    code: NonemptyStringSchema,
    message: NonemptyStringSchema,
    stage: DiagnosticStageSchema,
    check: CheckNameSchema.optional(),
    symbolId: UnicodeStringSchema.optional(),
    nodeKey: NonemptyStringSchema.optional(),
    invocationId: UnicodeStringSchema.optional(),
    location: SourceSpanSchema.optional(),
    relatedLocations: z.array(SourceSpanSchema).optional(),
    callChain: z.array(SourceSpanSchema).optional(),
    comparison: ComparisonSchema.optional(),
    layout: z
      .strictObject({
        media: z.enum(['screen', 'print']),
        sourcePlacementId: UnicodeStringSchema.optional(),
        selector: NonemptyStringSchema,
        left: z.number(),
        right: z.number(),
        containerLeft: z.number(),
        containerRight: z.number(),
        overflowPx: z.number().nonnegative(),
      })
      .refine(
        (bounds) =>
          bounds.overflowPx ===
          Math.max(
            0,
            bounds.containerLeft - bounds.left,
            bounds.right - bounds.containerRight,
          ),
        {
          message: 'Layout overflow must match its measured bounds',
          path: ['overflowPx'],
        },
      )
      .optional(),
    valueDisplay: z
      .strictObject({
        kind: z.enum(['python-int', 'python-float', 'unsupported']),
        text: NonemptyStringSchema,
      })
      .optional(),
  })
  .refine(
    (value) => value.nodeKey === undefined || value.symbolId !== undefined,
    {
      message: 'A node diagnostic needs its symbol identity',
      params: { diagnosticCode: 'UNQUALIFIED_NODE_ADDRESS' },
    },
  );
export const ProvenanceSchema = OptionalResolvedInputEvidenceSchema.safeExtend({
  captureHash: HashSchema.optional(),
  runId: z.string().uuid().optional(),
  entryModuleId: ModuleIdSchema.optional(),
  entrySourceHash: HashSchema.optional(),
  sourceClosureHash: HashSchema.optional(),
  function: PythonIdentifierSchema.optional(),
  sourceManifest: SourceManifestSchema.optional(),
  versions: VersionsSchema.partial().optional(),
  reference: z
    .strictObject({
      path: NonemptyStringSchema,
      sha256: HashSchema,
      revisions: z.array(NonemptyStringSchema),
    })
    .optional(),
}).superRefine((value, ctx) => {
  if (
    value.sourceManifest &&
    SourceManifestSchema.safeParse(value.sourceManifest).success &&
    value.sourceClosureHash &&
    sourceClosureHash(value.sourceManifest) !== value.sourceClosureHash
  ) {
    ctx.addIssue({
      code: 'custom',
      message: 'Source closure hash does not match manifest',
      path: ['sourceClosureHash'],
      params: { diagnosticCode: 'SOURCE_CLOSURE_MISMATCH' },
    });
  }
  if (value.sourceManifest && value.entryModuleId) {
    const entry = value.sourceManifest.find(
      (item) => item.moduleId === value.entryModuleId,
    );
    if (
      !entry ||
      (value.entrySourceHash && entry.sha256 !== value.entrySourceHash)
    ) {
      ctx.addIssue({
        code: 'custom',
        message: 'Entry does not match source manifest',
        path: ['entryModuleId'],
        params: { diagnosticCode: 'ENTRY_MANIFEST_MISMATCH' },
      });
    }
  }
});

export const sha256Bytes = (bytes: Uint8Array): string =>
  Array.from(sha256(bytes), (byte) => byte.toString(16).padStart(2, '0')).join(
    '',
  );
const encoder = new TextEncoder();
export const compareUtf8 = (left: string, right: string): number => {
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  for (let index = 0; index < Math.min(a.length, b.length); index++) {
    const difference = a[index] - b[index];
    if (difference !== 0) {
      return difference;
    }
  }
  return a.length - b.length;
};
export const serializeSourceManifest = (
  manifest: readonly SourceManifestEntry[],
): string =>
  JSON.stringify(
    [...SourceManifestSchema.parse(manifest)]
      .sort((a, b) => compareUtf8(a.moduleId, b.moduleId))
      .map(({ moduleId, sha256: hash }) => [moduleId, hash]),
  );
export const sourceClosureHash = (
  manifest: readonly SourceManifestEntry[],
): string => sha256Bytes(encoder.encode(serializeSourceManifest(manifest)));
export const namespacedId = (
  kind: 'symbol' | 'section' | 'text' | 'figure' | 'method' | 'table',
  invocationId: string,
  localId: string,
): string =>
  JSON.stringify([
    kind,
    UnicodeStringSchema.parse(invocationId),
    UnicodeStringSchema.parse(localId),
  ]);

export const collectCsoSymbols = (
  cso: CalculationSourceObject,
): CalculationSourceSymbol[] => [
  ...cso.sections.flatMap((section) =>
    section.items.flatMap((item) =>
      item.kind === 'symbol' ? [item.symbol] : [],
    ),
  ),
  ...(cso.detachedItems ?? []).flatMap((item) =>
    item.kind === 'symbol' ? [item.symbol] : [],
  ),
];

export const contractIssuesToDiagnostics = (
  issues: readonly z.core.$ZodIssue[],
): Diagnostic[] =>
  issues.map((issue) => {
    const params = issue.code === 'custom' ? issue.params : undefined;
    return {
      code:
        typeof params?.diagnosticCode === 'string'
          ? params.diagnosticCode
          : `SCHEMA_${issue.code.toUpperCase()}`,
      message: `${issue.path.map(String).join('.') || '$'}: ${issue.message}`,
      stage: 'contract',
      ...(typeof params?.symbolId === 'string'
        ? { symbolId: params.symbolId }
        : {}),
      ...(typeof params?.nodeKey === 'string'
        ? { nodeKey: params.nodeKey }
        : {}),
      ...(typeof params?.invocationId === 'string'
        ? { invocationId: params.invocationId }
        : {}),
    };
  });
export type SourceManifestEntry = z.infer<typeof SourceManifestEntrySchema>;
export type SourceSpan = z.infer<typeof SourceSpanSchema>;
export type NodeAddress = z.infer<typeof NodeAddressSchema>;
export type AssetRecord = z.infer<typeof AssetRecordSchema>;
export type Diagnostic = z.infer<typeof DiagnosticSchema>;
export type Provenance = z.infer<typeof ProvenanceSchema>;
export type Versions = z.infer<typeof VersionsSchema>;
export type ResolvedInputs = z.infer<typeof ResolvedInputsSchema>;

export type Comparison = z.infer<typeof ComparisonSchema>;
export type DiagnosticStage = z.infer<typeof DiagnosticStageSchema>;
export type CheckName = z.infer<typeof CheckNameSchema>;
export type SourceManifest = z.infer<typeof SourceManifestSchema>;

export const ExecutionBindingSchema = ResolvedInputEvidenceSchema.safeExtend({
  entryModuleId: ModuleIdSchema,
  entrySourceHash: HashSchema,
  sourceClosureHash: HashSchema,
  function: PythonIdentifierSchema,
  captureHash: HashSchema.optional(),
  runId: z.string().uuid().optional(),
}).refine(
  (binding) =>
    (binding.captureHash === undefined) === (binding.runId === undefined),
  {
    message:
      'Exact capture bindings require both a capture hash and run identity',
  },
);
export type ExecutionBinding = z.infer<typeof ExecutionBindingSchema>;
/**
 * Numerical execution-binding identity key (kind-independent per ADR-0005 so
 * legacy and typed reference cases match equal numbers while keeping -0 and 0
 * distinct). Use `sameExecutionBinding` when captured `resolvedInputKinds`
 * must also agree (e.g., document and verification bindings).
 */
export const executionBindingKey = (binding: ExecutionBinding): string =>
  JSON.stringify([
    binding.entryModuleId,
    binding.entrySourceHash,
    binding.sourceClosureHash,
    binding.function,
    Object.entries(binding.resolvedInputs)
      .sort(([left], [right]) => compareUtf8(left, right))
      // Inputs are numbers, so a string marker cannot collide with an input.
      // JSON.stringify alone would erase the sign of negative zero.
      .map(([name, value]) => [name, Object.is(value, -0) ? '-0' : value]),
    ...(binding.captureHash === undefined
      ? []
      : [binding.captureHash, binding.runId]),
  ]);

const sameResolvedInputKinds = (
  left: ExecutionBinding['resolvedInputKinds'],
  right: ExecutionBinding['resolvedInputKinds'],
): boolean => {
  const leftEntries = Object.entries(left ?? {});
  const rightRecord = right ?? {};
  return (
    leftEntries.length === Object.keys(rightRecord).length &&
    leftEntries.every(
      ([name, kind]) =>
        Object.hasOwn(rightRecord, name) && rightRecord[name] === kind,
    )
  );
};

/** Exact binding equality including key-order-independent `resolvedInputKinds`. */
export const sameExecutionBinding = (
  left: ExecutionBinding,
  right: ExecutionBinding,
): boolean =>
  executionBindingKey(left) === executionBindingKey(right) &&
  sameResolvedInputKinds(left.resolvedInputKinds, right.resolvedInputKinds);

/** Canonical, kind-sensitive capture digest, including signed zero. */
export const exactCaptureHash = (value: unknown): string => {
  const encode = (item: unknown): unknown => {
    if (typeof item === 'number')
      return ['number', Object.is(item, -0) ? '-0' : String(item)];
    if (Array.isArray(item)) return ['array', item.map(encode)];
    if (item !== null && typeof item === 'object')
      return [
        'object',
        Object.entries(item)
          .sort(([left], [right]) => compareUtf8(left, right))
          .map(([key, entry]) => [key, encode(entry)]),
      ];
    return [typeof item, item];
  };
  return sha256Bytes(encoder.encode(JSON.stringify(encode(value))));
};
