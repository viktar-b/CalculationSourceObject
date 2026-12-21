import { z } from 'zod';
import {
  CalculationSourceObjectSchema,
  CalculationSourceSectionSchema,
} from '../calculation-source/object-schema.ts';
import { AuthoringEvidenceSchema } from './authoring.ts';
import {
  AssetRecordSchema,
  HashSchema,
  ModuleIdSchema,
  NodeAddressSchema,
  NonemptyStringSchema,
  PythonIdentifierSchema,
  ResolvedInputEvidenceSchema,
  SourceManifestSchema,
  SourceSpanSchema,
  VersionsSchema,
} from './common.ts';
import { ExternalCallSchema, ExternalEnvironmentSchema } from './external.ts';
import {
  isMatchingNumericDraft,
  NumericKindSchema,
  NumericValueSchema,
} from './numbers.ts';

const invalidUnicodePattern = /[\uD800-\uDFFF]/u;
export const IdentityStringSchema = NonemptyStringSchema.refine(
  (value) => !invalidUnicodePattern.test(value),
  {
    message: 'Identity must contain Unicode scalar values',
    params: { diagnosticCode: 'INVALID_UNICODE' },
  },
);
const ParameterNameSchema = PythonIdentifierSchema;
const LiteralSourceSchema = NumericValueSchema.safeExtend({
  location: SourceSpanSchema,
});

export const GivenSourceSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('parameter'),
      parameterName: ParameterNameSchema,
    })
    .strict(),
  LiteralSourceSchema.safeExtend({ kind: z.literal('literal') }),
]);

const definitionIdentity = {
  symbolId: IdentityStringSchema,
  localId: IdentityStringSchema,
  variableName: ParameterNameSchema,
  definitionLocation: SourceSpanSchema,
};
export const SymbolDefinitionSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    ...definitionIdentity,
    kind: z.literal('externalResult'),
    externalCallId: IdentityStringSchema,
    outputName: NonemptyStringSchema,
  }),
  z
    .object({
      ...definitionIdentity,
      kind: z.literal('input'),
      givenSource: GivenSourceSchema,
    })
    .strict(),
  z
    .object({
      ...definitionIdentity,
      kind: z.literal('constant'),
      literal: LiteralSourceSchema,
    })
    .strict(),
  z
    .object({
      ...definitionIdentity,
      kind: z.literal('formula'),
      address: NodeAddressSchema,
    })
    .strict(),
  z
    .object({
      ...definitionIdentity,
      kind: z.literal('unsupported'),
      reason: NonemptyStringSchema,
    })
    .strict(),
]);

const bindingIdentity = {
  parameterName: ParameterNameSchema,
  parameterLocation: SourceSpanSchema,
};
const EntrySuppliedBindingSchema = NumericValueSchema.safeExtend({
  ...bindingIdentity,
  kind: z.literal('entrySupplied'),
});
const ParsedDefaultBindingSchema = NumericValueSchema.safeExtend({
  ...bindingIdentity,
  kind: z.literal('parsedDefault'),
  defaultLocation: SourceSpanSchema,
});
const CallerLiteralBindingSchema = NumericValueSchema.safeExtend({
  ...bindingIdentity,
  kind: z.literal('callerLiteral'),
  callerLocation: SourceSpanSchema,
});
const CallerSymbolBindingSchema = z
  .object({
    ...bindingIdentity,
    kind: z.literal('callerSymbol'),
    source: NodeAddressSchema,
    callerLocation: SourceSpanSchema,
  })
  .strict();
export const InputBindingSchema = z.discriminatedUnion('kind', [
  EntrySuppliedBindingSchema,
  ParsedDefaultBindingSchema,
  CallerLiteralBindingSchema,
  CallerSymbolBindingSchema,
]);
const SymbolicFormulaNodeSchema = z
  .strictObject({
    key: NonemptyStringSchema,
    location: SourceSpanSchema,
    mode: z.enum(['LITERAL', 'SYMBOL', 'FUNCTION', 'GIVEN_PARAMETER']),
    draft: z.string().optional(),
    literal: NumericValueSchema.safeExtend({
      kind: z.literal('number'),
      numericKind: NumericKindSchema,
    }).optional(),
    ref: z
      .strictObject({
        kind: z.enum(['name', 'output']),
        name: z.string().optional(),
        call: z.string().optional(),
        output: z.string().optional(),
      })
      .optional(),
    parameterName: z.string().optional(),
    parameter: z.string().optional(),
    funcSpec: z.strictObject({ id: NonemptyStringSchema }).optional(),
    funcArgs: z.array(z.strictObject({ key: NonemptyStringSchema })).optional(),
  })
  .superRefine((node, ctx) => {
    if (
      node.mode === 'LITERAL' &&
      node.draft !== undefined &&
      (node.literal === undefined ||
        !isMatchingNumericDraft(node.draft, node.literal.value))
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['draft'],
        message: 'Literal display text must represent the stored value',
        params: { diagnosticCode: 'LITERAL_DRAFT_MISMATCH' },
      });
    }
  });
export type EngineeringCheck = {
  id: string;
  targets: string[];
  explanation: string;
  predicateText: string;
  nodes: z.infer<typeof SymbolicFormulaNodeSchema>[];
};
export type StandaloneEngineeringCheck = EngineeringCheck & {
  sectionId?: string;
};
const EngineeringCheckSchema = z.strictObject({
  id: NonemptyStringSchema,
  targets: z.array(PythonIdentifierSchema).min(1),
  explanation: NonemptyStringSchema,
  predicateText: NonemptyStringSchema,
  nodes: z.array(SymbolicFormulaNodeSchema).min(1),
});
const StandaloneEngineeringCheckSchema = EngineeringCheckSchema.safeExtend({
  sectionId: IdentityStringSchema.optional(),
}).strict();
export const ConstantBindingSchema = z.strictObject({
  localName: PythonIdentifierSchema,
  symbolId: IdentityStringSchema,
  bindingLocation: SourceSpanSchema,
});
export type ConstantBinding = z.infer<typeof ConstantBindingSchema>;

const invocationFields = {
  moduleId: ModuleIdSchema,
  function: PythonIdentifierSchema,
  symbols: z.array(SymbolDefinitionSchema),
  constantBindings: z.array(ConstantBindingSchema).min(1).optional(),
  checks: z.array(StandaloneEngineeringCheckSchema).min(1).optional(),
  applicability: z.array(StandaloneEngineeringCheckSchema).min(1).optional(),
};
const RootInvocationSchema = ResolvedInputEvidenceSchema.safeExtend({
  ...invocationFields,
  id: z.literal('root'),
  inputBindings: z.array(
    z.discriminatedUnion('kind', [
      EntrySuppliedBindingSchema,
      ParsedDefaultBindingSchema,
    ]),
  ),
}).strict();
const ChildInvocationSchema = ResolvedInputEvidenceSchema.safeExtend({
  ...invocationFields,
  id: IdentityStringSchema.refine((id) => id !== 'root', {
    message: 'A child invocation cannot be root',
  }),
  parentInvocationId: IdentityStringSchema,
  callBindingName: PythonIdentifierSchema,
  callSite: SourceSpanSchema,
  inputBindings: z.array(
    z.discriminatedUnion('kind', [
      ParsedDefaultBindingSchema,
      CallerLiteralBindingSchema,
      CallerSymbolBindingSchema,
    ]),
  ),
}).strict();
export const InvocationSchema = z.union([
  RootInvocationSchema,
  ChildInvocationSchema,
]);
export const SymbolObservationSchema = NumericValueSchema.safeExtend({
  symbolId: IdentityStringSchema,
  invocationId: IdentityStringSchema,
  kind: z.enum([
    'input',
    'constant',
    'formula',
    'unsupported',
    'externalResult',
  ]),
  definitionLocation: SourceSpanSchema,
});
export const OperationObservationSchema = NumericValueSchema.safeExtend({
  address: NodeAddressSchema,
  invocationId: IdentityStringSchema,
  location: SourceSpanSchema,
});

const MethodQuantitySchema = z.strictObject({
  variableName: PythonIdentifierSchema,
  localId: NonemptyStringSchema,
  kind: z.enum(['input', 'constant', 'formula', 'unsupported']),
  role: z.enum(['input', 'intermediate', 'output']),
  selectionName: NonemptyStringSchema,
  glyph: NonemptyStringSchema,
  description: NonemptyStringSchema,
  unit: z.string(),
  formulaText: z.string(),
  nodes: z.array(SymbolicFormulaNodeSchema),
});
export type MethodQuantity = z.infer<typeof MethodQuantitySchema>;
const MethodExternalSchema = z.strictObject({
  kind: z.literal('external'),
  binding: PythonIdentifierSchema,
  callSite: SourceSpanSchema,
  declaration: ExternalCallSchema.shape.declaration,
  declarationSourceHash: HashSchema,
  adapter: ExternalCallSchema.shape.adapter,
  inputs: z.array(
    z.strictObject({
      name: PythonIdentifierSchema,
      formulaText: z.string(),
      nodes: z.array(SymbolicFormulaNodeSchema).min(1),
    }),
  ),
  outputs: z.array(NonemptyStringSchema).min(1),
});
export type MethodContentItem =
  | z.infer<typeof MethodExternalSchema>
  | { kind: 'quantity'; variableName: string }
  | { kind: 'text'; localId: string; content: string }
  | {
      kind: 'figure';
      localId: string;
      assetId: string;
      caption: string;
      alt: string;
    }
  | {
      kind: 'call';
      binding: string;
      helperId: string;
      inputs: {
        name: string;
        formulaText: string;
        nodes: z.infer<typeof SymbolicFormulaNodeSchema>[];
      }[];
      outputs: string[];
    }
  | {
      kind: 'section';
      localId: string;
      title: string;
      metadata?: Record<string, unknown>;
      content: MethodContentItem[];
    }
  | { kind: 'check'; localId: string }
  | { kind: 'applicability'; localId: string }
  | { kind: 'boolean'; localId: string };
const BooleanDeclarationSchema = z.strictObject({
  id: NonemptyStringSchema,
  description: NonemptyStringSchema,
  predicateText: NonemptyStringSchema,
  expression: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('literal'), value: z.boolean() }),
    z.strictObject({
      kind: z.literal('predicate'),
      nodes: z.array(SymbolicFormulaNodeSchema).min(1),
    }),
  ]),
});
export type BooleanDeclaration = z.infer<typeof BooleanDeclarationSchema>;
export type MethodHelperRecord = {
  id: string;
  moduleId: string;
  function: string;
  sourceHash: string;
  revision: string;
  parameterNames: string[];
  outputNames: string[];
  quantities: MethodQuantity[];
  content: MethodContentItem[];
  helpers: MethodHelperRecord[];
  metadata?: Record<string, unknown>;
  booleans?: BooleanDeclaration[];
  checks?: EngineeringCheck[];
  applicability?: EngineeringCheck[];
};
const MethodContentSchema: z.ZodType<MethodContentItem> = z.lazy(() =>
  z.discriminatedUnion('kind', [
    MethodExternalSchema,
    z.strictObject({
      kind: z.literal('quantity'),
      variableName: PythonIdentifierSchema,
    }),
    z.strictObject({
      kind: z.literal('text'),
      localId: NonemptyStringSchema,
      content: z.string(),
    }),
    z.strictObject({
      kind: z.literal('figure'),
      localId: NonemptyStringSchema,
      assetId: IdentityStringSchema,
      caption: NonemptyStringSchema,
      alt: NonemptyStringSchema,
    }),
    z.strictObject({
      kind: z.literal('call'),
      binding: PythonIdentifierSchema,
      helperId: IdentityStringSchema,
      inputs: z.array(
        z.strictObject({
          name: PythonIdentifierSchema,
          formulaText: z.string(),
          nodes: z.array(SymbolicFormulaNodeSchema).min(1),
        }),
      ),
      outputs: z.array(NonemptyStringSchema).min(1),
    }),
    z.strictObject({
      kind: z.literal('section'),
      localId: NonemptyStringSchema,
      title: NonemptyStringSchema,
      metadata: CalculationSourceSectionSchema.shape.metadata,
      content: z.array(MethodContentSchema),
    }),
    z.strictObject({
      kind: z.literal('boolean'),
      localId: NonemptyStringSchema,
    }),
    z.strictObject({
      kind: z.literal('check'),
      localId: NonemptyStringSchema,
    }),
    z.strictObject({
      kind: z.literal('applicability'),
      localId: NonemptyStringSchema,
    }),
  ]),
);
const MethodHelperSchema: z.ZodType<MethodHelperRecord> = z.lazy(() =>
  z.strictObject({
    id: IdentityStringSchema,
    moduleId: ModuleIdSchema,
    function: PythonIdentifierSchema,
    sourceHash: HashSchema,
    revision: HashSchema,
    parameterNames: z.array(PythonIdentifierSchema),
    outputNames: z.array(NonemptyStringSchema).min(1),
    quantities: z.array(MethodQuantitySchema).min(1),
    content: z.array(MethodContentSchema).min(1),
    helpers: z.array(MethodHelperSchema),
    metadata: CalculationSourceSectionSchema.shape.metadata,
    booleans: z.array(BooleanDeclarationSchema).min(1).optional(),
    checks: z.array(EngineeringCheckSchema).min(1).optional(),
    applicability: z.array(EngineeringCheckSchema).min(1).optional(),
  }),
);
const MethodPlanSchema = z.strictObject({
  id: IdentityStringSchema,
  localId: NonemptyStringSchema,
  invocationId: IdentityStringSchema,
  title: NonemptyStringSchema,
  moduleId: ModuleIdSchema,
  function: PythonIdentifierSchema,
  sourceHash: HashSchema,
  interfaceFingerprint: HashSchema,
  revision: HashSchema,
  parameterNames: z.array(PythonIdentifierSchema),
  outputNames: z.array(NonemptyStringSchema),
  quantities: z.array(MethodQuantitySchema).min(1),
  content: z.array(MethodContentSchema).min(1),
  helpers: z.array(MethodHelperSchema),
  metadata: CalculationSourceSectionSchema.shape.metadata,
  booleans: z.array(BooleanDeclarationSchema).min(1).optional(),
  checks: z.array(EngineeringCheckSchema).min(1).optional(),
  applicability: z.array(EngineeringCheckSchema).min(1).optional(),
  location: SourceSpanSchema,
});
const BoundCellSchema = z.strictObject({
  caseInvocationId: IdentityStringSchema,
  heading: NonemptyStringSchema,
  quantity: NonemptyStringSchema,
  role: z.enum(['input', 'output']),
  symbolId: IdentityStringSchema,
  unit: z.string(),
});
const LogicalTableSchema = z.strictObject({
  id: IdentityStringSchema,
  localId: NonemptyStringSchema,
  invocationId: IdentityStringSchema,
  title: NonemptyStringSchema,
  methodId: IdentityStringSchema,
  casesAxis: z.enum(['columns', 'rows']),
  columnCap: z.number().int().positive().optional(),
  inputs: z.array(NonemptyStringSchema),
  outputs: z.array(NonemptyStringSchema),
  booleans: z.array(NonemptyStringSchema).optional(),
  cases: z.array(
    z.strictObject({
      heading: NonemptyStringSchema,
      invocationId: IdentityStringSchema,
      sectionId: IdentityStringSchema,
    }),
  ),
  cells: z.array(BoundCellSchema),
  location: SourceSpanSchema,
});
export const BranchOutcomeSchema = z.strictObject({
  invocationId: IdentityStringSchema,
  symbolId: IdentityStringSchema,
  nodeKey: NonemptyStringSchema,
  value: z.boolean(),
  usedKeys: z.array(NonemptyStringSchema).min(1),
  label: NonemptyStringSchema,
});
export const BooleanOutcomeSchema = z.strictObject({
  methodId: IdentityStringSchema,
  invocationId: IdentityStringSchema,
  booleanId: NonemptyStringSchema,
  value: z.boolean(),
  usedKeys: z.array(NonemptyStringSchema),
});
export const CheckOutcomeSchema = z.strictObject({
  methodId: IdentityStringSchema.optional(),
  invocationId: IdentityStringSchema,
  checkId: NonemptyStringSchema,
  value: z.boolean(),
  usedKeys: z.array(NonemptyStringSchema).min(1),
});
export const ApplicabilityOutcomeSchema = z.strictObject({
  methodId: IdentityStringSchema.optional(),
  invocationId: IdentityStringSchema,
  applicabilityId: NonemptyStringSchema,
  value: z.boolean(),
  usedKeys: z.array(NonemptyStringSchema).min(1),
});

export const ExecutionPayloadBaseSchema = z
  .object({
    cso: CalculationSourceObjectSchema,
    authoring: AuthoringEvidenceSchema.optional(),
    entry: ResolvedInputEvidenceSchema.safeExtend({
      moduleId: ModuleIdSchema,
      function: PythonIdentifierSchema,
      sourceHash: HashSchema,
      invocationId: z.literal('root'),
    }).strict(),
    sourceManifest: SourceManifestSchema,
    sourceClosureHash: HashSchema,
    invocations: z.array(InvocationSchema).min(1),
    observations: z.array(SymbolObservationSchema),
    operationObservations: z.array(OperationObservationSchema).optional(),
    methods: z.array(MethodPlanSchema).min(1).optional(),
    tables: z.array(LogicalTableSchema).min(1).optional(),
    branchOutcomes: z.array(BranchOutcomeSchema).min(1).optional(),
    booleanOutcomes: z.array(BooleanOutcomeSchema).min(1).optional(),
    checkOutcomes: z.array(CheckOutcomeSchema).min(1).optional(),
    applicabilityOutcomes: z
      .array(ApplicabilityOutcomeSchema)
      .min(1)
      .optional(),
    assets: z.array(AssetRecordSchema),
    externalCalls: z.array(ExternalCallSchema).optional(),
    runId: z.string().uuid().optional(),
    environment: ExternalEnvironmentSchema.optional(),
    versions: VersionsSchema,
  })
  .strict();

export type GivenSource = z.infer<typeof GivenSourceSchema>;
export type InputBinding = z.infer<typeof InputBindingSchema>;
export type Invocation = z.infer<typeof InvocationSchema>;
export type SymbolDefinition = z.infer<typeof SymbolDefinitionSchema>;
export type SymbolObservation = z.infer<typeof SymbolObservationSchema>;
export type OperationObservation = z.infer<typeof OperationObservationSchema>;
export type ExecutionPayload = z.infer<typeof ExecutionPayloadBaseSchema>;
