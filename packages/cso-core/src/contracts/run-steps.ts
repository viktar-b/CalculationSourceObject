import { z } from 'zod';
import {
  HashSchema,
  ModuleIdSchema,
  NonemptyStringSchema,
  PythonIdentifierSchema,
} from './common.ts';
import {
  PreparedFunctionIdentitySchema,
  PreparedInheritedBoundSchema,
} from './document.ts';
import {
  InputBoundsSchema,
  addInputConstraintIssues,
  inputParameterShape,
} from './input-parameter.ts';
import {
  type NumericKind,
  NumericKindSchema,
  NumericValueSchema,
  contractNumericValueIssue,
} from './numbers.ts';
import { CheckSchema, InspectionCheckSchema } from './reports.ts';
import { PreparedOutcomeRowSchema } from './table-outcomes.ts';

export const RunStepApplicabilitySchema = z.strictObject({
  state: z.literal('not-applicable'),
  reasons: z.array(NonemptyStringSchema).min(1),
});
export type RunStepApplicability = z.infer<typeof RunStepApplicabilitySchema>;

export const RunStepCheckSchema = CheckSchema;
export type RunStepCheck = z.infer<typeof RunStepCheckSchema>;

export const RunStepsChecksSchema = z.strictObject({
  executionValidity: CheckSchema.optional(),
  inputConsistency: CheckSchema.optional(),
  constantConsistency: CheckSchema.optional(),
  formulaConsistency: CheckSchema.optional(),
  externalResultConsistency: CheckSchema.optional(),
  outputConsistency: CheckSchema.optional(),
  sourceToDocumentConsistency: CheckSchema,
  independentReferenceAgreement: CheckSchema,
  documentContent: CheckSchema.optional(),
  rendering: CheckSchema.optional(),
  visualInspection: InspectionCheckSchema.optional(),
});
export type RunStepsChecks = z.infer<typeof RunStepsChecksSchema>;

const addStepScalarValueIssues = (
  record: {
    readonly value: number | string | boolean | null;
    readonly numericKind?: NumericKind;
  },
  ctx: z.RefinementCtx,
): void => {
  if (typeof record.value === 'number') {
    const issue = contractNumericValueIssue({
      value: record.value,
      numericKind: record.numericKind,
    });
    if (issue) {
      ctx.addIssue({
        code: 'custom',
        path: ['value'],
        message: issue.message,
        params: { diagnosticCode: issue.code },
      });
    }
    return;
  }
  if (record.numericKind !== undefined) {
    ctx.addIssue({
      code: 'custom',
      path: ['numericKind'],
      message: 'Numeric kind requires a numeric value.',
      params: { diagnosticCode: 'NUMERIC_KIND_MISMATCH' },
    });
  }
};

export const RunStepInputSchema = NumericValueSchema.safeExtend({
  name: PythonIdentifierSchema,
  symbolId: NonemptyStringSchema.optional(),
  glyph: z.string().optional(),
  description: z.string().optional(),
  unit: z.string(),
  numericType: NumericKindSchema.optional(),
  source: z.enum(['entrySupplied', 'parsedDefault']).optional(),
  bounds: InputBoundsSchema.optional(),
  choices: inputParameterShape.choices,
}).superRefine((input, ctx) => {
  addInputConstraintIssues(
    {
      numericType: input.numericType,
      choices: input.choices,
      bounds: input.bounds,
    },
    ctx,
  );
});
export type RunStepInput = z.infer<typeof RunStepInputSchema>;

export const RunStepOutputSchema = NumericValueSchema.safeExtend({
  name: NonemptyStringSchema,
  symbolId: NonemptyStringSchema,
  glyph: z.string(),
  description: z.string(),
  unit: z.string(),
  isKeyOutput: z.literal(true).optional(),
  applicability: RunStepApplicabilitySchema.optional(),
});
export type RunStepOutput = z.infer<typeof RunStepOutputSchema>;

export const RunStepEngineeringCheckSchema = z.strictObject({
  id: NonemptyStringSchema,
  explanation: NonemptyStringSchema,
  predicateText: NonemptyStringSchema,
  value: z.boolean(),
  reasons: z.array(NonemptyStringSchema).min(1).optional(),
});
export type RunStepEngineeringCheck = z.infer<
  typeof RunStepEngineeringCheckSchema
>;

const RunStepMethodQuantitySchema = z.strictObject({
  selectionName: NonemptyStringSchema,
  role: z.enum(['input', 'intermediate', 'output']),
  glyph: NonemptyStringSchema,
  description: NonemptyStringSchema,
  unit: z.string(),
  formula: z.string(),
  symbolId: NonemptyStringSchema,
});

export type RunStepMethodContent =
  | {
      readonly kind: 'external';
      readonly binding: string;
      readonly declaration: {
        readonly moduleId: string;
        readonly name: string;
        readonly fingerprint: string;
      };
      readonly adapter: {
        readonly moduleId: string;
        readonly function: string;
        readonly sha256: string;
      };
      readonly inputs: {
        readonly name: string;
        readonly formulaText: string;
        readonly symbolId: string;
      }[];
      readonly outputs: {
        readonly name: string;
        readonly symbolId: string;
      }[];
    }
  | ({ readonly kind: 'quantity' } & z.infer<
      typeof RunStepMethodQuantitySchema
    >)
  | {
      readonly kind: 'text';
      readonly localId: string;
      readonly content: string;
    }
  | {
      readonly kind: 'boolean';
      readonly localId: string;
      readonly description: string;
      readonly predicateText: string;
      readonly predicateSymbolId?: string;
    }
  | {
      readonly kind: 'figure';
      readonly localId: string;
      readonly assetId: string;
      readonly caption: string;
      readonly alt: string;
    }
  | {
      readonly kind: 'call';
      readonly binding: string;
      readonly helperId: string;
      readonly inputs: {
        readonly name: string;
        readonly formulaText: string;
        readonly symbolId: string;
      }[];
      readonly outputs: string[];
    }
  | {
      readonly kind: 'section';
      readonly localId: string;
      readonly title: string;
      readonly content: RunStepMethodContent[];
    }
  | {
      readonly kind: 'check';
      readonly localId: string;
      readonly explanation: string;
      readonly predicateText: string;
      readonly predicateSymbolId: string;
    }
  | {
      readonly kind: 'applicability';
      readonly localId: string;
      readonly explanation: string;
      readonly predicateText: string;
      readonly predicateSymbolId: string;
    };

export type RunStepMethodHelper = {
  readonly id: string;
  readonly function: string;
  readonly functionIdentity: z.infer<typeof PreparedFunctionIdentitySchema>;
  readonly content: RunStepMethodContent[];
  readonly helpers: RunStepMethodHelper[];
};

const RunStepMethodContentSchema: z.ZodType<RunStepMethodContent> = z.lazy(() =>
  z.discriminatedUnion('kind', [
    z.strictObject({
      kind: z.literal('external'),
      binding: NonemptyStringSchema,
      declaration: z.strictObject({
        moduleId: ModuleIdSchema,
        name: PythonIdentifierSchema,
        fingerprint: HashSchema,
      }),
      adapter: z.strictObject({
        moduleId: ModuleIdSchema,
        function: PythonIdentifierSchema,
        sha256: HashSchema,
      }),
      inputs: z.array(
        z.strictObject({
          name: NonemptyStringSchema,
          formulaText: z.string(),
          symbolId: NonemptyStringSchema,
        }),
      ),
      outputs: z
        .array(
          z.strictObject({
            name: NonemptyStringSchema,
            symbolId: NonemptyStringSchema,
          }),
        )
        .min(1),
    }),
    RunStepMethodQuantitySchema.extend({ kind: z.literal('quantity') }),
    z.strictObject({
      kind: z.literal('text'),
      localId: NonemptyStringSchema,
      content: z.string(),
    }),
    z.strictObject({
      kind: z.literal('boolean'),
      localId: NonemptyStringSchema,
      description: NonemptyStringSchema,
      predicateText: NonemptyStringSchema,
      predicateSymbolId: NonemptyStringSchema.optional(),
    }),
    z.strictObject({
      kind: z.literal('figure'),
      localId: NonemptyStringSchema,
      assetId: NonemptyStringSchema,
      caption: NonemptyStringSchema,
      alt: NonemptyStringSchema,
    }),
    z.strictObject({
      kind: z.literal('call'),
      binding: NonemptyStringSchema,
      helperId: NonemptyStringSchema,
      inputs: z.array(
        z.strictObject({
          name: NonemptyStringSchema,
          formulaText: z.string(),
          symbolId: NonemptyStringSchema,
        }),
      ),
      outputs: z.array(NonemptyStringSchema).min(1),
    }),
    z.strictObject({
      kind: z.literal('section'),
      localId: NonemptyStringSchema,
      title: NonemptyStringSchema,
      content: z.array(RunStepMethodContentSchema),
    }),
    z.strictObject({
      kind: z.literal('check'),
      localId: NonemptyStringSchema,
      explanation: NonemptyStringSchema,
      predicateText: NonemptyStringSchema,
      predicateSymbolId: NonemptyStringSchema,
    }),
    z.strictObject({
      kind: z.literal('applicability'),
      localId: NonemptyStringSchema,
      explanation: NonemptyStringSchema,
      predicateText: NonemptyStringSchema,
      predicateSymbolId: NonemptyStringSchema,
    }),
  ]),
);

const RunStepMethodHelperSchema: z.ZodType<RunStepMethodHelper> = z.lazy(() =>
  z.strictObject({
    id: NonemptyStringSchema,
    function: NonemptyStringSchema,
    functionIdentity: PreparedFunctionIdentitySchema,
    content: z.array(RunStepMethodContentSchema).min(1),
    helpers: z.array(RunStepMethodHelperSchema),
  }),
);

const RunStepTableResultSchema = z.strictObject({
  heading: NonemptyStringSchema,
  callPath: NonemptyStringSchema.optional(),
  invocationId: NonemptyStringSchema,
  value: z.boolean(),
  reasons: z.array(NonemptyStringSchema).min(1).optional(),
});

const RunStepTableConditionSchema = z.strictObject({
  id: NonemptyStringSchema,
  explanation: NonemptyStringSchema,
  predicateText: NonemptyStringSchema,
  results: z.array(RunStepTableResultSchema).min(1),
});

export const RunStepItemSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('symbol'),
    symbolKind: z.enum([
      'input',
      'constant',
      'formula',
      'externalResult',
      'unsupported',
    ]),
    symbolId: NonemptyStringSchema,
    localId: NonemptyStringSchema.optional(),
    invocationId: NonemptyStringSchema.optional(),
    glyph: z.string(),
    description: z.string(),
    unit: z.string(),
    formula: z.string().nullable(),
    substituted: z.string().nullable(),
    dependsOn: z.array(NonemptyStringSchema),
    value: z.union([z.number(), z.string(), z.boolean(), z.null()]),
    numericKind: NumericKindSchema.optional(),
    outputName: NonemptyStringSchema.optional(),
    inOutputClosure: z.boolean(),
    bounds: InputBoundsSchema.optional(),
    choices: inputParameterShape.choices,
    comment: NonemptyStringSchema.optional(),
    applicability: RunStepApplicabilitySchema.optional(),
  }).superRefine((item, ctx) => {
    addStepScalarValueIssues(item, ctx);
    addInputConstraintIssues(
      { choices: item.choices, bounds: item.bounds },
      ctx,
    );
  }),
  z.strictObject({
    kind: z.literal('externalCall'),
    id: NonemptyStringSchema,
    callId: NonemptyStringSchema,
    title: NonemptyStringSchema,
    invocationId: NonemptyStringSchema.optional(),
    callBindingName: PythonIdentifierSchema,
    description: NonemptyStringSchema,
    declaration: z.strictObject({
      moduleId: ModuleIdSchema,
      name: PythonIdentifierSchema,
      fingerprint: HashSchema,
    }),
    adapter: z.strictObject({
      moduleId: ModuleIdSchema,
      function: PythonIdentifierSchema,
      sha256: HashSchema,
    }),
    inputs: z.array(
      NumericValueSchema.safeExtend({
        name: NonemptyStringSchema,
        symbolId: NonemptyStringSchema,
        glyph: z.string(),
        description: z.string(),
        unit: z.string(),
        numericType: NumericKindSchema,
        applicability: RunStepApplicabilitySchema.optional(),
      }),
    ),
    outputs: z
      .array(
        NumericValueSchema.safeExtend({
          name: NonemptyStringSchema,
          symbolId: NonemptyStringSchema,
          glyph: z.string(),
          description: z.string(),
          unit: z.string(),
          numericType: NumericKindSchema,
          outputName: NonemptyStringSchema.optional(),
          inOutputClosure: z.boolean(),
          referenceStatus: z.enum(['checked', 'uncovered', 'unknown']),
          applicability: RunStepApplicabilitySchema.optional(),
        }),
      )
      .min(1),
    warnings: z.array(z.string()),
    verification: z.strictObject({
      algorithmVerification: z.literal('excluded'),
      resultConsistency: z.enum([
        'passed',
        'failed',
        'not_applicable',
        'unknown',
      ]),
      referenceCoverage: z.enum([
        'complete',
        'partial',
        'pending',
        'not_applicable',
        'unknown',
      ]),
    }),
    qualifications: z
      .array(
        z.strictObject({
          symbolId: NonemptyStringSchema,
          state: z.literal('not-applicable'),
          reasons: z.array(NonemptyStringSchema).min(1),
        }),
      )
      .min(1)
      .optional(),
  }),
  z.strictObject({
    kind: z.literal('text'),
    id: NonemptyStringSchema,
    localId: NonemptyStringSchema.optional(),
    invocationId: NonemptyStringSchema.optional(),
    content: z.string(),
  }),
  z.strictObject({
    kind: z.literal('figure'),
    id: NonemptyStringSchema,
    localId: NonemptyStringSchema.optional(),
    invocationId: NonemptyStringSchema.optional(),
    assetId: NonemptyStringSchema,
    caption: z.string(),
    alt: z.string(),
    width: z.number().positive().optional(),
    asset: z
      .strictObject({
        moduleId: ModuleIdSchema,
        path: NonemptyStringSchema,
        mediaType: z.enum(['image/png', 'image/jpeg', 'image/svg+xml']),
        sha256: HashSchema,
      })
      .optional(),
  }),
  z.strictObject({
    kind: z.literal('symbolRef'),
    id: NonemptyStringSchema,
    symbolId: NonemptyStringSchema,
    localId: NonemptyStringSchema.optional(),
    invocationId: NonemptyStringSchema.optional(),
    glyph: z.string(),
    description: z.string(),
    unit: z.string(),
    value: z.union([z.number(), z.string(), z.boolean(), z.null()]),
    numericKind: NumericKindSchema.optional(),
    outputName: NonemptyStringSchema.optional(),
    inOutputClosure: z.boolean(),
    applicability: RunStepApplicabilitySchema.optional(),
  }).superRefine((item, ctx) => {
    addStepScalarValueIssues(item, ctx);
  }),
  z.strictObject({
    kind: z.literal('section'),
    sectionId: NonemptyStringSchema,
    title: z.string(),
    localId: NonemptyStringSchema.optional(),
    invocationId: NonemptyStringSchema.optional(),
  }),
  z.strictObject({
    kind: z.literal('method'),
    id: NonemptyStringSchema,
    title: NonemptyStringSchema,
    localId: NonemptyStringSchema.optional(),
    invocationId: NonemptyStringSchema.optional(),
    functionIdentity: PreparedFunctionIdentitySchema,
    quantities: z.array(RunStepMethodQuantitySchema).min(1),
    content: z.array(RunStepMethodContentSchema).min(1),
    helpers: z.array(RunStepMethodHelperSchema),
  }),
  z.strictObject({
    kind: z.literal('table'),
    id: NonemptyStringSchema,
    title: NonemptyStringSchema,
    localId: NonemptyStringSchema.optional(),
    invocationId: NonemptyStringSchema.optional(),
    methodId: NonemptyStringSchema,
    functionIdentity: PreparedFunctionIdentitySchema,
    casesAxis: z.enum(['columns', 'rows']),
    columnCap: z.number().int().positive().optional(),
    cases: z.array(
      z.strictObject({
        heading: NonemptyStringSchema,
        invocationId: NonemptyStringSchema,
      }),
    ),
    groups: z.array(
      z.strictObject({
        role: z.enum(['input', 'output']),
        label: z.enum(['Inputs', 'Outputs']),
        rows: z.array(
          z.strictObject({
            quantity: NonemptyStringSchema,
            role: z.enum(['input', 'output']),
            glyph: NonemptyStringSchema,
            description: NonemptyStringSchema,
            unit: z.string(),
            cells: z.array(
              NumericValueSchema.safeExtend({
                heading: NonemptyStringSchema,
                invocationId: NonemptyStringSchema,
                symbolId: NonemptyStringSchema,
                numericKind: NumericKindSchema,
                applicability: RunStepApplicabilitySchema.optional(),
              }),
            ),
          }),
        ),
      }),
    ),
    emptyState: z.literal('No cases evaluated').optional(),
    outcomeRows: z.array(PreparedOutcomeRowSchema).min(1).optional(),
    branchNotes: z
      .array(
        z.strictObject({
          heading: NonemptyStringSchema,
          callPath: NonemptyStringSchema.optional(),
          invocationId: NonemptyStringSchema,
          symbolId: NonemptyStringSchema,
          nodeKey: NonemptyStringSchema,
          label: NonemptyStringSchema,
          conditionHolds: z.boolean(),
        }),
      )
      .min(1)
      .optional(),
    engineeringChecks: z.array(RunStepTableConditionSchema).min(1).optional(),
    applicabilityNotes: z.array(RunStepTableConditionSchema).min(1).optional(),
    replacedSections: z.array(NonemptyStringSchema),
  }),
]);
export type RunStepItem = z.infer<typeof RunStepItemSchema>;

export const RunStepSectionSchema = z.strictObject({
  id: NonemptyStringSchema,
  title: z.string(),
  invocationId: NonemptyStringSchema.optional(),
  inheritedBounds: z.array(PreparedInheritedBoundSchema).min(1).optional(),
  engineeringChecks: z.array(RunStepEngineeringCheckSchema).min(1).optional(),
  applicabilityNotes: z.array(RunStepEngineeringCheckSchema).min(1).optional(),
  items: z.array(RunStepItemSchema),
});
export type RunStepSection = z.infer<typeof RunStepSectionSchema>;

export const RunStepsSchema = z.strictObject({
  runId: NonemptyStringSchema.optional(),
  title: z.string(),
  sourceClosureHash: HashSchema,
  checks: RunStepsChecksSchema.optional(),
  inputs: z.array(RunStepInputSchema),
  sections: z.array(RunStepSectionSchema),
  outputs: z.array(RunStepOutputSchema),
});
export type RunSteps = z.infer<typeof RunStepsSchema>;
