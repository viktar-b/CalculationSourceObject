import { z } from 'zod';
import { CalculationSourceSymbolSchema } from '../calculation-source/object-schema.ts';
import { deriveApplicability } from '../verification/applicability.ts';
import {
  AssetRecordSchema,
  collectCsoSymbols,
  ExecutionBindingSchema,
  exactCaptureHash,
  HashSchema,
  ModuleIdSchema,
  NonemptyStringSchema,
  PythonIdentifierSchema,
  sameExecutionBinding,
  SourceSpanSchema,
  sha256Bytes,
} from './common.ts';
import {
  type ExecutionPayload,
  ExecutionPayloadSchema,
  executionBindingFrom,
  type MethodContentItem,
  type MethodHelperRecord,
} from './execution.ts';
import { ExternalCallSchema, methodExternalCalls } from './external.ts';
import { addSymbolDisplayIssues, scopedGlyph } from './glyphs.ts';
import { InputBoundsSchema } from './input-parameter.ts';
import { NumericKindSchema, NumericValueSchema } from './numbers.ts';
import { VerificationReportSchema } from './reports.ts';

import { PreparedOutcomeRowSchema } from './table-outcomes.ts';
import { tableOutcomeRows } from '../verification/table-outcomes.ts';
import { methodInvocationBindings } from '../verification/method-bindings.ts';

type HistoricalJsonValue = z.infer<ReturnType<typeof z.json>>;

const HistoricalJsonValueSchema: z.ZodType<HistoricalJsonValue> = z.lazy(() =>
  z.union([
    z.null(),
    z.boolean(),
    z.number(),
    z.string(),
    z.array(HistoricalJsonValueSchema),
    HistoricalJsonObjectSchema,
  ]),
);

const HistoricalJsonObjectSchema = z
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
        message: 'Historical fields must be a JSON object',
        params: { diagnosticCode: 'INVALID_HISTORICAL_FIELDS' },
      });
      return z.NEVER;
    }
    return Object.entries(value);
  })
  .pipe(z.array(z.tuple([z.string(), HistoricalJsonValueSchema])))
  .transform(
    (entries): Record<string, HistoricalJsonValue> =>
      Object.fromEntries(entries),
  );

export const HistoricalReviewSchema = z.strictObject({
  scope: z.literal('historical'),
  originalSource: z.strictObject({
    id: NonemptyStringSchema,
    sha256: HashSchema,
    format: NonemptyStringSchema,
  }),
  attribution: NonemptyStringSchema,
  originalFields: HistoricalJsonObjectSchema,
});

export const LegacyAssetManifestSchema = z
  .strictObject({
    manifestVersion: z.literal('1'),
    entries: z.array(
      z.strictObject({
        originalFixtureSha256: HashSchema,
        figureId: NonemptyStringSchema,
        originalUrl: z.url(),
        localPath: NonemptyStringSchema,
        contentSha256: HashSchema,
        additions: z
          .strictObject({
            caption: z.string().optional(),
            alt: z.string().optional(),
          })
          .optional(),
      }),
    ),
  })
  .superRefine((manifest, ctx) => {
    const seen = new Set<string>();
    for (const [index, entry] of manifest.entries.entries()) {
      const key = JSON.stringify([entry.originalFixtureSha256, entry.figureId]);
      if (seen.has(key)) {
        ctx.addIssue({
          code: 'custom',
          params: { diagnosticCode: 'DUPLICATE_LEGACY_FIGURE' },
          message: 'A legacy fixture figure must have one asset mapping',
          path: ['entries', index, 'figureId'],
        });
      }
      seen.add(key);
    }
  });

const base64Pattern =
  /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

export const ResolvedAssetSchema = z
  .strictObject({ asset: AssetRecordSchema, dataUrl: NonemptyStringSchema })
  .superRefine((resolved, ctx) => {
    const prefix = `data:${resolved.asset.mediaType};base64,`;
    const encoded = resolved.dataUrl.slice(prefix.length);
    const validDataUrl =
      resolved.dataUrl.startsWith(prefix) &&
      encoded.length > 0 &&
      base64Pattern.test(encoded);
    if (!validDataUrl) {
      ctx.addIssue({
        code: 'custom',
        params: { diagnosticCode: 'INVALID_ASSET_DATA_URL' },
        message:
          'Resolved assets require base64 bytes with the declared media type',
        path: ['dataUrl'],
      });
      return;
    }
    const bytes = Uint8Array.from(atob(encoded), (character) =>
      character.charCodeAt(0),
    );
    if (sha256Bytes(bytes) !== resolved.asset.sha256) {
      ctx.addIssue({
        code: 'custom',
        params: { diagnosticCode: 'ASSET_HASH_MISMATCH' },
        message: 'Resolved asset bytes do not match their source asset hash',
        path: ['dataUrl'],
      });
    }
  });

// Prepared context is selected by the document preparer. Leaves point to retained
// current-source data, never to the position of a historical review.
const ContextPathSchema = z
  .string()
  .regex(
    /^\/(?:sourceMetadata(?:\/|$)|sections\/\d+\/(?:metadata|items\/\d+\/(?:(?:(?:content|helpers)\/\d+\/)*contextSource|symbol\/metadata))(?:\/|$)|detachedSymbols\/\d+\/(?:metadata|description|unit|comment)(?:\/|$))/,
  );
export type PreparedContextValue =
  | { kind: 'text'; path: string; value: string | number | boolean }
  | { kind: 'math'; path: string; value: string }
  | { kind: 'list'; items: PreparedContextValue[] }
  | {
      kind: 'record';
      entries: { label: string; value: PreparedContextValue }[];
    };
export const PreparedContextValueSchema: z.ZodType<PreparedContextValue> =
  z.lazy(() =>
    z.discriminatedUnion('kind', [
      z.strictObject({
        kind: z.literal('text'),
        path: ContextPathSchema,
        value: z.union([z.string(), z.number(), z.boolean()]),
      }),
      z.strictObject({
        kind: z.literal('math'),
        path: ContextPathSchema,
        value: z.string(),
      }),
      z.strictObject({
        kind: z.literal('list'),
        items: z.array(PreparedContextValueSchema).min(1),
      }),
      z.strictObject({
        kind: z.literal('record'),
        entries: z
          .array(
            z.strictObject({
              label: z.string(),
              value: PreparedContextValueSchema,
            }),
          )
          .min(1),
      }),
    ]),
  );
export const PreparedContextFieldSchema = z.strictObject({
  label: NonemptyStringSchema,
  path: ContextPathSchema,
  value: PreparedContextValueSchema,
});
const ContextSchema = z.array(PreparedContextFieldSchema);
const OperandContextSchema = z.array(
  z.strictObject({
    symbolId: NonemptyStringSchema,
    context: ContextSchema,
  }),
);

const placementFields = {
  context: ContextSchema,
  sourcePlacementId: NonemptyStringSchema,
  localId: NonemptyStringSchema.optional(),
  invocationId: NonemptyStringSchema.optional(),
  location: SourceSpanSchema.optional(),
};

const executionPlacementFields: ('localId' | 'invocationId' | 'location')[] = [
  'localId',
  'invocationId',
  'location',
];

const PreparedMethodQuantitySchema = z.strictObject({
  selectionName: NonemptyStringSchema,
  role: z.enum(['input', 'intermediate', 'output']),
  glyph: NonemptyStringSchema,
  description: NonemptyStringSchema,
  unit: z.string(),
  formulaText: z.string(),
  symbolId: NonemptyStringSchema,
});
export type PreparedMethodContent =
  | {
      kind: 'external';
      binding: string;
      declaration: z.infer<typeof ExternalCallSchema>['declaration'];
      adapter: z.infer<typeof ExternalCallSchema>['adapter'];
      inputs: { name: string; formulaText: string; symbolId: string }[];
      outputs: { name: string; symbolId: string }[];
    }
  | ({ kind: 'quantity' } & z.infer<typeof PreparedMethodQuantitySchema>)
  | { kind: 'text'; localId: string; content: string }
  | {
      kind: 'boolean';
      localId: string;
      description: string;
      predicateText: string;
      predicateSymbolId?: string;
    }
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
      inputs: { name: string; formulaText: string; symbolId: string }[];
      outputs: string[];
    }
  | {
      kind: 'section';
      localId: string;
      title: string;
      contextSource?: Record<string, HistoricalJsonValue>;
      context?: PreparedContextField[];
      content: PreparedMethodContent[];
    }
  | {
      kind: 'check';
      localId: string;
      explanation: string;
      predicateText: string;
      predicateSymbolId: string;
    }
  | {
      kind: 'applicability';
      localId: string;
      explanation: string;
      predicateText: string;
      predicateSymbolId: string;
    };
export const PreparedFunctionIdentitySchema = z.strictObject({
  moduleId: ModuleIdSchema,
  function: PythonIdentifierSchema,
  sourceHash: HashSchema,
  revision: HashSchema,
});
export type PreparedFunctionIdentity = z.infer<
  typeof PreparedFunctionIdentitySchema
>;

export const functionIdentityFrom = (
  captured: PreparedFunctionIdentity,
): PreparedFunctionIdentity => ({
  moduleId: captured.moduleId,
  function: captured.function,
  sourceHash: captured.sourceHash,
  revision: captured.revision,
});

export type PreparedMethodHelper = {
  id: string;
  function: string;
  functionIdentity: PreparedFunctionIdentity;
  content: PreparedMethodContent[];
  helpers: PreparedMethodHelper[];
  contextSource?: Record<string, HistoricalJsonValue>;
  context?: PreparedContextField[];
};
const PreparedMethodContentSchema: z.ZodType<PreparedMethodContent> = z.lazy(
  () =>
    z.discriminatedUnion('kind', [
      z.strictObject({
        kind: z.literal('external'),
        binding: NonemptyStringSchema,
        declaration: ExternalCallSchema.shape.declaration,
        adapter: ExternalCallSchema.shape.adapter,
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
      PreparedMethodQuantitySchema.extend({ kind: z.literal('quantity') }),
      z.strictObject({
        kind: z.literal('boolean'),
        localId: NonemptyStringSchema,
        description: NonemptyStringSchema,
        predicateText: NonemptyStringSchema,
        predicateSymbolId: NonemptyStringSchema.optional(),
      }),
      z.strictObject({
        kind: z.literal('text'),
        localId: NonemptyStringSchema,
        content: z.string(),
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
        contextSource: HistoricalJsonObjectSchema.optional(),
        context: ContextSchema.optional(),
        content: z.array(PreparedMethodContentSchema),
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
const PreparedMethodHelperSchema: z.ZodType<PreparedMethodHelper> = z.lazy(() =>
  z.strictObject({
    id: NonemptyStringSchema,
    function: NonemptyStringSchema,
    functionIdentity: PreparedFunctionIdentitySchema,
    content: z.array(PreparedMethodContentSchema).min(1),
    helpers: z.array(PreparedMethodHelperSchema),
    contextSource: HistoricalJsonObjectSchema.optional(),
    context: ContextSchema.optional(),
  }),
);
const ApplicabilityNoteSchema = z.strictObject({
  state: z.literal('not-applicable'),
  reasons: z.array(NonemptyStringSchema).min(1),
});
const PreparedTableCellSchema = NumericValueSchema.safeExtend({
  heading: NonemptyStringSchema,
  invocationId: NonemptyStringSchema,
  symbolId: NonemptyStringSchema,
  numericKind: NumericKindSchema,
  applicability: ApplicabilityNoteSchema.optional(),
});
const PreparedTableRowSchema = z.strictObject({
  quantity: NonemptyStringSchema,
  role: z.enum(['input', 'output']),
  glyph: NonemptyStringSchema,
  description: NonemptyStringSchema,
  unit: z.string(),
  cells: z.array(PreparedTableCellSchema),
});

export const PreparedDocumentItemSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('externalCall'),
    id: NonemptyStringSchema,
    title: NonemptyStringSchema,
    call: ExternalCallSchema,
    qualifications: z
      .array(
        z.strictObject({
          symbolId: NonemptyStringSchema,
          state: z.literal('not-applicable'),
          reasons: z.array(NonemptyStringSchema).min(1),
        }),
      )
      .optional(),
    contextSource: HistoricalJsonObjectSchema.optional(),
    ...placementFields,
  }),
  z.strictObject({
    kind: z.literal('section'),
    id: NonemptyStringSchema,
    contextSource: HistoricalJsonObjectSchema.optional(),
    ...placementFields,
  }),
  z.strictObject({
    kind: z.literal('symbol'),
    operands: OperandContextSchema,
    symbol: CalculationSourceSymbolSchema,
    applicability: ApplicabilityNoteSchema.optional(),
    contextSource: HistoricalJsonObjectSchema.optional(),
    ...placementFields,
  }),
  z.strictObject({
    kind: z.literal('symbolRef'),
    operands: OperandContextSchema,
    id: NonemptyStringSchema,
    applicability: ApplicabilityNoteSchema.optional(),
    contextSource: HistoricalJsonObjectSchema.optional(),
    ...placementFields,
  }),
  z.strictObject({
    kind: z.literal('text'),
    id: NonemptyStringSchema,
    text: z.strictObject({ content: z.string() }),
    contextSource: HistoricalJsonObjectSchema.optional(),
    ...placementFields,
  }),
  z.strictObject({
    kind: z.literal('figure'),
    id: NonemptyStringSchema,
    figure: z.strictObject({
      assetId: NonemptyStringSchema,
      caption: z.string(),
      alt: z.string(),
      width: z.number().positive().optional(),
    }),
    contextSource: HistoricalJsonObjectSchema.optional(),
    ...placementFields,
  }),
  z.strictObject({
    kind: z.literal('method'),
    id: NonemptyStringSchema,
    title: NonemptyStringSchema,
    functionIdentity: PreparedFunctionIdentitySchema,
    quantities: z.array(PreparedMethodQuantitySchema).min(1),
    content: z.array(PreparedMethodContentSchema).min(1),
    helpers: z.array(PreparedMethodHelperSchema),
    symbols: z.array(CalculationSourceSymbolSchema).min(1),
    contextSource: HistoricalJsonObjectSchema.optional(),
    ...placementFields,
  }),
  z.strictObject({
    kind: z.literal('table'),
    id: NonemptyStringSchema,
    title: NonemptyStringSchema,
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
        rows: z.array(PreparedTableRowSchema),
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
          quantitySymbolId: NonemptyStringSchema,
          branchSymbolId: NonemptyStringSchema,
          conditionSymbolId: NonemptyStringSchema,
        }),
      )
      .min(1)
      .optional(),
    symbols: z.array(CalculationSourceSymbolSchema).min(1).optional(),
    engineeringChecks: z
      .array(
        z.strictObject({
          id: NonemptyStringSchema,
          explanation: NonemptyStringSchema,
          predicateText: NonemptyStringSchema,
          results: z
            .array(
              z.strictObject({
                heading: NonemptyStringSchema,
                callPath: NonemptyStringSchema.optional(),
                invocationId: NonemptyStringSchema,
                value: z.boolean(),
                reasons: z.array(NonemptyStringSchema).min(1).optional(),
              }),
            )
            .min(1),
        }),
      )
      .min(1)
      .optional(),
    applicabilityNotes: z
      .array(
        z.strictObject({
          id: NonemptyStringSchema,
          explanation: NonemptyStringSchema,
          predicateText: NonemptyStringSchema,
          results: z
            .array(
              z.strictObject({
                heading: NonemptyStringSchema,
                callPath: NonemptyStringSchema.optional(),
                invocationId: NonemptyStringSchema,
                value: z.boolean(),
                reasons: z.array(NonemptyStringSchema).min(1).optional(),
              }),
            )
            .min(1),
        }),
      )
      .min(1)
      .optional(),
    replacedSections: z.array(NonemptyStringSchema),
    contextSource: HistoricalJsonObjectSchema.optional(),
    ...placementFields,
  }),
]);

export const PreparedInheritedBoundSchema = z.strictObject({
  parameterName: PythonIdentifierSchema,
  symbolId: NonemptyStringSchema,
  glyph: NonemptyStringSchema,
  unit: z.string(),
  bounds: InputBoundsSchema,
  value: z.number().optional(),
});

export const PreparedDocumentSectionSchema = z.strictObject({
  id: NonemptyStringSchema,
  title: z.string(),
  metadata: HistoricalJsonObjectSchema.optional(),
  engineeringChecks: z
    .array(
      z.strictObject({
        id: NonemptyStringSchema,
        explanation: NonemptyStringSchema,
        predicateText: NonemptyStringSchema,
        value: z.boolean(),
        reasons: z.array(NonemptyStringSchema).min(1).optional(),
      }),
    )
    .min(1)
    .optional(),
  inheritedBounds: z.array(PreparedInheritedBoundSchema).min(1).optional(),
  items: z.array(PreparedDocumentItemSchema),
  ...placementFields,
});

const preparedExternalContent = (
  content: readonly PreparedMethodContent[],
): boolean =>
  content.some(
    (item) =>
      item.kind === 'external' ||
      (item.kind === 'section' && preparedExternalContent(item.content)),
  );
const preparedExternalHelpers = (
  helpers: readonly PreparedMethodHelper[],
): boolean =>
  helpers.some(
    (helper) =>
      preparedExternalContent(helper.content) ||
      preparedExternalHelpers(helper.helpers),
  );
type ExternalEvidenceOwner = {
  id: string;
  content: readonly (PreparedMethodContent | MethodContentItem)[];
  helpers: readonly ExternalEvidenceOwner[];
};
const externalMethodEvidence = (owner: ExternalEvidenceOwner): unknown[] => {
  const walk = (content: ExternalEvidenceOwner['content']): unknown[] =>
    content.flatMap((item) =>
      item.kind === 'external'
        ? [
            {
              ownerId: owner.id,
              binding: item.binding,
              declaration: item.declaration,
              adapter: item.adapter,
              outputs: item.outputs.map((output) =>
                typeof output === 'string'
                  ? {
                      name: output,
                      symbolId: JSON.stringify([
                        owner.id,
                        item.binding,
                        'output',
                        output,
                      ]),
                    }
                  : output,
              ),
            },
          ]
        : item.kind === 'section'
          ? walk(item.content)
          : [],
    );
  return [
    ...walk(owner.content),
    ...owner.helpers.flatMap(externalMethodEvidence),
  ];
};

const methodInputTree = (
  owner: MethodHelperRecord,
  nodes: MethodHelperRecord['quantities'][number]['nodes'],
) => ({
  rootKey: nodes[0]?.key,
  nodes: nodes.map((node) => {
    const draft = node.draft === undefined ? {} : { draft: node.draft };
    if (node.mode === 'LITERAL')
      return {
        key: node.key,
        mode: node.mode,
        ...draft,
        literal: node.literal,
      };
    if (node.mode === 'FUNCTION')
      return {
        key: node.key,
        mode: node.mode,
        ...draft,
        funcSpec: node.funcSpec,
        funcArgs: node.funcArgs ?? [],
      };
    const variable =
      node.mode === 'GIVEN_PARAMETER'
        ? owner.quantities.find(
            (quantity) =>
              quantity.nodes[0]?.mode === 'GIVEN_PARAMETER' &&
              quantity.nodes[0].parameter === node.parameter,
          )?.variableName
        : node.ref?.name;
    const id =
      node.ref?.kind === 'output'
        ? JSON.stringify([owner.id, node.ref.call, 'output', node.ref.output])
        : JSON.stringify([owner.id, variable]);
    return { key: node.key, mode: 'SYMBOL', ...draft, symbol: { id } };
  }),
});

const externalMethodInputsMatch = (
  captured: MethodHelperRecord,
  prepared: Extract<PreparedDocumentItem, { kind: 'method' }>,
): boolean => {
  const symbols = new Map(
    prepared.symbols?.map((symbol) => [symbol.id, symbol]),
  );
  const preparedOwners = (
    candidate: typeof prepared | PreparedMethodHelper,
  ): (typeof prepared | PreparedMethodHelper)[] => [
    candidate,
    ...candidate.helpers.flatMap(preparedOwners),
  ];
  const owners = new Map(
    preparedOwners(prepared).map((owner) => [owner.id, owner]),
  );
  const leaves = (
    content: readonly PreparedMethodContent[],
  ): Extract<PreparedMethodContent, { kind: 'external' }>[] =>
    content.flatMap((item) =>
      item.kind === 'external'
        ? [item]
        : item.kind === 'section'
          ? leaves(item.content)
          : [],
    );
  const visit = (owner: MethodHelperRecord): boolean => {
    const target = owners.get(owner.id);
    for (const leaf of methodExternalCalls(owner.content)) {
      const actual =
        target &&
        leaves(target.content).find((item) => item.binding === leaf.binding);
      if (!actual) return false;
      for (const [name] of leaf.declaration.interface.inputs) {
        const input = leaf.inputs.find((input) => input.name === name);
        const fallback = leaf.declaration.interface.defaults.find(
          (input) => input.name === name,
        );
        const expectedTree = input
          ? methodInputTree(owner, input.nodes)
          : {
              rootKey: 'value',
              nodes: [
                {
                  key: 'value',
                  mode: 'LITERAL',
                  literal: {
                    kind: 'number',
                    value: fallback?.value,
                    numericKind: fallback?.numericKind,
                  },
                },
              ],
            };
        const symbolId = JSON.stringify([
          owner.id,
          leaf.binding,
          'input',
          name,
        ]);
        const supplied = actual.inputs.find((input) => input.name === name);
        if (
          supplied?.symbolId !== symbolId ||
          supplied.formulaText !==
            (input?.formulaText ?? String(fallback?.value ?? '')) ||
          exactCaptureHash(symbols.get(symbolId)?.valueTree) !==
            exactCaptureHash(expectedTree)
        )
          return false;
      }
    }
    return owner.helpers.every(visit);
  };
  return visit(captured);
};

export const PreparedDocumentSchema = z
  .strictObject({
    documentVersion: z.enum(['2', '4', '6'], {
      error:
        'Comparison reports require prepared document version 6. Reprepare from retained execution to recover captured function identities.',
    }),
    verification: VerificationReportSchema.optional(),
    context: ContextSchema,
    source: z.discriminatedUnion('kind', [
      ExecutionBindingSchema.safeExtend({ kind: z.literal('execution') }),
      z.strictObject({
        kind: z.literal('legacy'),
        fixtureId: NonemptyStringSchema,
        fixtureSha256: HashSchema,
      }),
    ]),
    title: z.string(),
    sourceMetadata: HistoricalJsonObjectSchema.optional(),
    rootSectionIds: z.array(NonemptyStringSchema).min(1),
    sections: z.array(PreparedDocumentSectionSchema).min(1),
    detachedSymbols: z.array(CalculationSourceSymbolSchema),
    outputSymbolIds: z.array(NonemptyStringSchema).optional(),
    keyOutputSymbolIds: z.array(NonemptyStringSchema).optional(),
    assets: z.array(ResolvedAssetSchema),
    historicalReviews: z.array(HistoricalReviewSchema),
  })
  .superRefine((document, ctx) => {
    const comparison = document.sections.some((section) =>
      section.items.some(
        (item) => item.kind === 'method' || item.kind === 'table',
      ),
    );
    const external = document.sections.some((section) =>
      section.items.some(
        (item) =>
          item.kind === 'externalCall' ||
          (item.kind === 'method' &&
            (preparedExternalContent(item.content) ||
              preparedExternalHelpers(item.helpers))),
      ),
    );
    if (
      external &&
      (document.source.kind !== 'execution' ||
        !document.source.captureHash ||
        !document.source.runId)
    )
      addIssue(
        ctx,
        'DOCUMENT_EXECUTION_BINDING_MISMATCH',
        'External documents require an exact capture binding',
        ['source'],
      );
    if (
      document.verification &&
      (document.source.kind !== 'execution' ||
        !document.verification.executionBinding ||
        !sameExecutionBinding(
          document.source,
          document.verification.executionBinding,
        ))
    )
      addIssue(
        ctx,
        'DOCUMENT_VERIFICATION_BINDING_MISMATCH',
        'Verification must belong to the document capture',
        ['verification'],
      );
    const version = comparison ? '6' : external ? '4' : '2';
    if (document.documentVersion !== version) {
      addIssue(
        ctx,
        'INCOMPATIBLE_CONTRACT',
        'Comparison reports require version 6; reprepare older reports from retained execution.',
        ['documentVersion'],
      );
    }
    validateFunctionReferences(document, ctx);
    validatePlacements(document, ctx);
    validateContentIds(document, ctx);
    validateAssets(document, ctx);
    validateNotation(document, ctx);
    validateSectionTree(document, ctx);
    validateSymbols(document, ctx);
    validateContext(document, ctx);
  });

const expectedTableBranchEntries = (
  execution: ExecutionPayload,
  table: NonNullable<ExecutionPayload['tables']>[number],
  method: NonNullable<ExecutionPayload['methods']>[number],
  includeUniform: boolean,
): string[] => {
  const outcomes = execution.branchOutcomes ?? [];
  const bound = table.cases.flatMap((caseItem) =>
    methodInvocationBindings(execution, method, caseItem.invocationId).flatMap(
      ({ plan, invocation, callPath }) =>
        outcomes
          .filter((branch) => branch.invocationId === invocation.id)
          .map((branch) => {
            const variableName =
              invocation.symbols.find(
                (symbol) => symbol.symbolId === branch.symbolId,
              )?.variableName ?? '';
            return {
              caseItem,
              plan,
              invocation,
              callPath,
              branch,
              variableName,
            };
          }),
    ),
  );
  let selected = bound;
  if (!includeUniform) {
    const groupKey = (item: (typeof bound)[number]) =>
      JSON.stringify([
        item.plan.id,
        item.callPath,
        item.variableName,
        item.branch.nodeKey,
      ]);
    const labels = new Map<string, Set<string>>();
    for (const item of bound) {
      const key = groupKey(item);
      const values = labels.get(key) ?? new Set<string>();
      values.add(item.branch.label);
      labels.set(key, values);
    }
    selected = bound.filter(
      (item) => (labels.get(groupKey(item))?.size ?? 0) > 1,
    );
  }
  return selected
    .map(({ caseItem, invocation, callPath, branch }) =>
      JSON.stringify([
        caseItem.heading,
        invocation.id,
        callPath.join(' / '),
        branch.symbolId,
        branch.nodeKey,
        branch.value,
        branch.label,
      ]),
    )
    .sort();
};

const expectedTableEngineeringChecks = (
  execution: ExecutionPayload,
  table: NonNullable<ExecutionPayload['tables']>[number],
  method: NonNullable<ExecutionPayload['methods']>[number],
  applicability: ReturnType<typeof deriveApplicability>,
) => {
  const bindings = table.cases.flatMap((caseItem) =>
    methodInvocationBindings(execution, method, caseItem.invocationId).map(
      (binding) => ({ ...binding, heading: caseItem.heading }),
    ),
  );
  const checkPlans = new Map(bindings.map(({ plan }) => [plan.id, plan]));
  return [...checkPlans.values()].flatMap((plan) =>
    (plan.checks ?? []).flatMap((check) => {
      const results = bindings
        .filter((binding) => binding.plan.id === plan.id)
        .flatMap(({ invocation, callPath, heading }) => {
          const outcome = (execution.checkOutcomes ?? []).find(
            (item) =>
              item.methodId === plan.id &&
              item.invocationId === invocation.id &&
              item.checkId === check.id,
          );
          if (!outcome) return [];
          const reasons = applicability.reasonsByCheck.get(
            `${invocation.id}|${check.id}`,
          );
          return [
            {
              heading,
              invocationId: invocation.id,
              value: outcome.value,
              ...(callPath.length > 0
                ? { callPath: callPath.join(' / ') }
                : {}),
              ...(reasons ? { reasons: [...reasons] } : {}),
            },
          ];
        });
      return results.length > 0
        ? [
            {
              id:
                plan.id === method.id
                  ? check.id
                  : JSON.stringify([plan.id, check.id]),
              explanation: check.explanation,
              predicateText: check.predicateText,
              results,
            },
          ]
        : [];
    }),
  );
};

const expectedTableApplicabilityNotes = (
  execution: ExecutionPayload,
  table: NonNullable<ExecutionPayload['tables']>[number],
  method: NonNullable<ExecutionPayload['methods']>[number],
) => {
  const applicabilityPlans = [
    method,
    ...method.helpers.flatMap(function walk(
      helper: (typeof method.helpers)[number],
    ): (typeof method.helpers)[number][] {
      return [helper, ...helper.helpers.flatMap(walk)];
    }),
  ];
  return applicabilityPlans.flatMap((plan) =>
    (plan.applicability ?? []).flatMap((condition) => {
      const results = table.cases.flatMap((caseItem) =>
        (execution.applicabilityOutcomes ?? [])
          .filter(
            (item) =>
              item.methodId === plan.id &&
              item.applicabilityId === condition.id &&
              (item.invocationId === caseItem.invocationId ||
                item.invocationId.startsWith(`${caseItem.invocationId}/`)),
          )
          .map((outcome) => ({
            heading: caseItem.heading,
            invocationId: outcome.invocationId,
            value: outcome.value,
            ...(outcome.value ? {} : { reasons: [condition.explanation] }),
          })),
      );
      return results.length > 0
        ? [
            {
              id: condition.id,
              explanation: condition.explanation,
              predicateText: condition.predicateText,
              results,
            },
          ]
        : [];
    }),
  );
};

export const BoundPreparedDocumentSchema = z
  .strictObject({
    execution: ExecutionPayloadSchema,
    document: PreparedDocumentSchema,
  })
  .superRefine(({ execution, document }, ctx) => {
    if (document.source.kind !== 'execution') {
      addIssue(
        ctx,
        'DOCUMENT_EXECUTION_BINDING_MISMATCH',
        'A legacy document cannot bind to a current execution',
        ['document', 'source'],
      );
      return;
    }
    const expected = ExecutionBindingSchema.safeParse(
      executionBindingFrom(execution),
    );
    const { kind: _, ...binding } = document.source;
    const actual = ExecutionBindingSchema.safeParse(binding);
    if (!expected.success) {
      addIssue(
        ctx,
        'DOCUMENT_EXECUTION_BINDING_MISMATCH',
        'Execution cannot produce a valid execution binding',
        ['execution'],
      );
    }
    if (!actual.success) {
      addIssue(
        ctx,
        'DOCUMENT_EXECUTION_BINDING_MISMATCH',
        'Prepared document source is not a valid execution binding',
        ['document', 'source'],
      );
    }
    if (!(expected.success && actual.success)) {
      return;
    }
    if (!sameExecutionBinding(expected.data, actual.data)) {
      addIssue(
        ctx,
        'DOCUMENT_EXECUTION_BINDING_MISMATCH',
        'Prepared content must bind to the supplied entry, source closure, function, and resolved inputs',
        ['document', 'source'],
      );
    }
    const methodIds = new Set(
      (execution.methods ?? []).map((method) => method.id),
    );
    const tableIds = new Set((execution.tables ?? []).map((table) => table.id));
    const externalIds = new Set<string>();
    const applicability = deriveApplicability(execution);
    if (document.verification?.externalReferenceCoverage) {
      const key = (item: {
        externalCallId: string;
        outputName: string;
        symbolId: string;
      }) =>
        JSON.stringify([item.externalCallId, item.outputName, item.symbolId]);
      const expectedSlots = new Set(
        (execution.externalCalls ?? []).flatMap((call) =>
          call.outputs.map((output) =>
            key({
              externalCallId: call.id,
              outputName: output.name,
              symbolId: output.symbolId,
            }),
          ),
        ),
      );
      const reported = [
        ...document.verification.externalReferenceCoverage.checked,
        ...document.verification.externalReferenceCoverage.uncovered,
      ].map(key);
      if (
        reported.length !== expectedSlots.size ||
        new Set(reported).size !== reported.length ||
        reported.some((slot) => !expectedSlots.has(slot))
      )
        addIssue(
          ctx,
          'DOCUMENT_VERIFICATION_COVERAGE_MISMATCH',
          'Independent external reference coverage must partition every captured output exactly once',
          ['document', 'verification', 'externalReferenceCoverage'],
        );
    }
    if (
      document.verification?.externalCoverage &&
      (document.verification.externalCoverage.calls !==
        (execution.externalCalls?.length ?? 0) ||
        document.verification.externalCoverage.results !==
          (execution.externalCalls ?? []).reduce(
            (total, call) => total + call.outputs.length,
            0,
          ))
    )
      addIssue(
        ctx,
        'DOCUMENT_VERIFICATION_COVERAGE_MISMATCH',
        'Verification coverage must count the supplied capture calls and results',
        ['document', 'verification', 'externalCoverage'],
      );
    const capturedSymbols = new Map(
      collectCsoSymbols(execution.cso).map((symbol) => [symbol.id, symbol]),
    );
    const preparedSymbols = new Map(
      [
        ...document.detachedSymbols,
        ...document.sections.flatMap((section) =>
          section.items.flatMap((item) =>
            item.kind === 'symbol' ? [item.symbol] : [],
          ),
        ),
      ].map((symbol) => [symbol.id, symbol]),
    );
    if (
      document.verification &&
      (!document.verification.executionBinding ||
        !sameExecutionBinding(
          document.verification.executionBinding,
          expected.data,
        ))
    ) {
      addIssue(
        ctx,
        'DOCUMENT_VERIFICATION_BINDING_MISMATCH',
        'Verification must belong to the exact captured execution',
        ['document', 'verification'],
      );
    }
    for (const [sectionIndex, section] of document.sections.entries()) {
      for (const [itemIndex, item] of section.items.entries()) {
        if (item.kind === 'table') {
          const table = execution.tables?.find((table) => table.id === item.id);
          const method = execution.methods?.find(
            (method) => method.id === table?.methodId,
          );
          if (item.outcomeRows) {
            const expectedRows = table
              ? tableOutcomeRows(execution, table)
              : [];
            if (
              exactCaptureHash(
                item.outcomeRows.filter((row) => row.kind !== 'branch'),
              ) !== exactCaptureHash(expectedRows)
            ) {
              addIssue(
                ctx,
                'DOCUMENT_OUTCOME_MISMATCH',
                'Table outcomes must preserve every selected Boolean and required engineering outcome',
                [
                  'document',
                  'sections',
                  sectionIndex,
                  'items',
                  itemIndex,
                  'outcomeRows',
                ],
              );
            }
            const expectedBranches =
              table && method
                ? expectedTableBranchEntries(execution, table, method, true)
                : [];
            const actualBranches = item.outcomeRows
              .flatMap((row) =>
                row.kind === 'branch'
                  ? row.cells.flatMap((cell) =>
                      cell.results.map((result) =>
                        JSON.stringify([
                          cell.heading,
                          result.invocationId,
                          result.callPath ?? '',
                          result.symbolId,
                          result.nodeKey,
                          result.conditionHolds,
                          result.value,
                        ]),
                      ),
                    )
                  : [],
              )
              .sort();
            if (
              exactCaptureHash(actualBranches) !==
              exactCaptureHash(expectedBranches)
            ) {
              addIssue(
                ctx,
                'DOCUMENT_OUTCOME_MISMATCH',
                'Selected-rule cells must preserve complete case and call evidence',
                [
                  'document',
                  'sections',
                  sectionIndex,
                  'items',
                  itemIndex,
                  'outcomeRows',
                ],
              );
            }
            for (const row of item.outcomeRows) {
              if (
                !table ||
                row.cells.length !== table.cases.length ||
                row.cells.some(
                  (cell, index) => cell.heading !== table.cases[index]?.heading,
                )
              ) {
                addIssue(
                  ctx,
                  'DOCUMENT_OUTCOME_MISMATCH',
                  'Outcome cells must align with the captured case order',
                  [
                    'document',
                    'sections',
                    sectionIndex,
                    'items',
                    itemIndex,
                    'outcomeRows',
                  ],
                );
              }
            }
          } else if (
            execution.cso.schemaVersion === '1.3.0' &&
            table &&
            tableOutcomeRows(execution, table).length > 0
          ) {
            addIssue(
              ctx,
              'DOCUMENT_OUTCOME_MISMATCH',
              'Selected Boolean rows cannot be omitted',
              ['document', 'sections', sectionIndex, 'items', itemIndex],
            );
          }
          if (!item.outcomeRows || item.branchNotes !== undefined) {
            const expectedVaryingBranches =
              table && method
                ? expectedTableBranchEntries(execution, table, method, false)
                : [];
            const actualBranchNotes = (item.branchNotes ?? [])
              .map((note) =>
                JSON.stringify([
                  note.heading,
                  note.invocationId,
                  note.callPath ?? '',
                  note.symbolId,
                  note.nodeKey,
                  note.conditionHolds,
                  note.label,
                ]),
              )
              .sort();
            if (
              exactCaptureHash(actualBranchNotes) !==
              exactCaptureHash(expectedVaryingBranches)
            ) {
              addIssue(
                ctx,
                'DOCUMENT_OUTCOME_MISMATCH',
                'Table branch notes must match the captured varying branch outcomes',
                [
                  'document',
                  'sections',
                  sectionIndex,
                  'items',
                  itemIndex,
                  'branchNotes',
                ],
              );
            }
          }
          if (!item.outcomeRows || item.engineeringChecks !== undefined) {
            const expectedChecks =
              table && method
                ? expectedTableEngineeringChecks(
                    execution,
                    table,
                    method,
                    applicability,
                  )
                : [];
            if (
              exactCaptureHash(item.engineeringChecks ?? []) !==
              exactCaptureHash(expectedChecks)
            ) {
              addIssue(
                ctx,
                'DOCUMENT_OUTCOME_MISMATCH',
                'Table engineering checks must match the captured check outcomes',
                [
                  'document',
                  'sections',
                  sectionIndex,
                  'items',
                  itemIndex,
                  'engineeringChecks',
                ],
              );
            }
          }
          if (!item.outcomeRows || item.applicabilityNotes !== undefined) {
            const expectedApplicability =
              table && method
                ? expectedTableApplicabilityNotes(execution, table, method)
                : [];
            if (
              exactCaptureHash(item.applicabilityNotes ?? []) !==
              exactCaptureHash(expectedApplicability)
            ) {
              addIssue(
                ctx,
                'DOCUMENT_OUTCOME_MISMATCH',
                'Table applicability notes must match the captured applicability outcomes',
                [
                  'document',
                  'sections',
                  sectionIndex,
                  'items',
                  itemIndex,
                  'applicabilityNotes',
                ],
              );
            }
          }
        }
        if (item.kind === 'method' || item.kind === 'table') {
          const capturedTable =
            item.kind === 'table'
              ? execution.tables?.find((table) => table.id === item.id)
              : undefined;
          const methodId =
            item.kind === 'method' ? item.id : capturedTable?.methodId;
          const capturedMethod = execution.methods?.find(
            (method) => method.id === methodId,
          );
          if (
            !capturedMethod ||
            (item.kind === 'table' &&
              item.methodId !== capturedTable?.methodId) ||
            exactCaptureHash(item.functionIdentity) !==
              exactCaptureHash(functionIdentityFrom(capturedMethod))
          ) {
            addIssue(
              ctx,
              'DOCUMENT_FUNCTION_IDENTITY_MISMATCH',
              'Reusable definitions and tables must identify their captured function and source revision',
              [
                'document',
                'sections',
                sectionIndex,
                'items',
                itemIndex,
                'functionIdentity',
              ],
            );
          }
          if (item.kind === 'method' && capturedMethod) {
            const validateHelpers = (
              prepared: readonly PreparedMethodHelper[],
              captured: readonly MethodHelperRecord[],
            ): void => {
              if (
                prepared.length !== captured.length ||
                new Set(prepared.map((helper) => helper.id)).size !==
                  prepared.length
              )
                addIssue(
                  ctx,
                  'DOCUMENT_FUNCTION_IDENTITY_MISMATCH',
                  'Retain each captured reusable helper definition exactly once',
                  [
                    'document',
                    'sections',
                    sectionIndex,
                    'items',
                    itemIndex,
                    'helpers',
                  ],
                );
              for (const helper of prepared) {
                const expected = captured.find(
                  (candidate) => candidate.id === helper.id,
                );
                if (
                  !expected ||
                  helper.function !== helper.functionIdentity.function ||
                  exactCaptureHash(helper.functionIdentity) !==
                    exactCaptureHash(functionIdentityFrom(expected))
                )
                  addIssue(
                    ctx,
                    'DOCUMENT_FUNCTION_IDENTITY_MISMATCH',
                    'Reusable helper identity must match captured evidence',
                    [
                      'document',
                      'sections',
                      sectionIndex,
                      'items',
                      itemIndex,
                      'helpers',
                    ],
                  );
                if (expected) validateHelpers(helper.helpers, expected.helpers);
              }
            };
            validateHelpers(item.helpers, capturedMethod.helpers);
          }
        }
        if (item.kind === 'method') {
          const method = execution.methods?.find(
            (method) => method.id === item.id,
          );
          if (
            method &&
            (exactCaptureHash(externalMethodEvidence(method)) !==
              exactCaptureHash(externalMethodEvidence(item)) ||
              !externalMethodInputsMatch(method, item))
          )
            addIssue(
              ctx,
              'DOCUMENT_EXTERNAL_CONTENT_MISMATCH',
              'Static external method leaves must preserve captured declaration, adapter and supplied input identities',
              ['document', 'sections', sectionIndex, 'items', itemIndex],
            );
        }
        if (item.kind === 'externalCall') {
          const call = execution.externalCalls?.find(
            (call) => call.id === item.call.id,
          );
          if (
            !call ||
            externalIds.has(call.id) ||
            exactCaptureHash(call) !== exactCaptureHash(item.call)
          )
            addIssue(
              ctx,
              'DOCUMENT_EXTERNAL_CONTENT_MISMATCH',
              'Retain exactly one complete block for each captured external call',
              ['document', 'sections', sectionIndex, 'items', itemIndex],
            );
          externalIds.add(item.call.id);
          const expectedQualifications = [
            ...new Set(
              [...item.call.inputs, ...item.call.outputs].map(
                (quantity) => quantity.symbolId,
              ),
            ),
          ].flatMap((symbolId) => {
            const reasons = applicability.reasonsBySymbolId.get(symbolId);
            return reasons?.length
              ? [{ symbolId, state: 'not-applicable', reasons: [...reasons] }]
              : [];
          });
          const groupedCase = execution.tables
            ?.flatMap((table) => table.cases)
            .find((caseItem) =>
              item.call.id.startsWith(`${caseItem.invocationId}/`),
            );
          const expectedTitle = groupedCase
            ? `${groupedCase.heading} / ${item.call.id
                .slice(groupedCase.invocationId.length + 1)
                .split('/')
                .join(' / ')}`
            : item.call.callBindingName;
          if (
            exactCaptureHash(item.qualifications ?? []) !==
              exactCaptureHash(expectedQualifications) ||
            item.title !== expectedTitle ||
            item.invocationId !== item.call.parentInvocationId ||
            item.localId !== item.call.callBindingName ||
            exactCaptureHash(item.location) !==
              exactCaptureHash(item.call.callSite)
          )
            addIssue(
              ctx,
              'DOCUMENT_EXTERNAL_CONTENT_MISMATCH',
              'External blocks must retain captured case/call context and derived qualifications',
              ['document', 'sections', sectionIndex, 'items', itemIndex],
            );
          for (const quantity of [...item.call.inputs, ...item.call.outputs]) {
            const expectedSymbol = capturedSymbols.get(quantity.symbolId);
            const actualSymbol = preparedSymbols.get(quantity.symbolId);
            if (
              !expectedSymbol ||
              !actualSymbol ||
              exactCaptureHash(expectedSymbol) !==
                exactCaptureHash(actualSymbol)
            )
              addIssue(
                ctx,
                'DOCUMENT_EXTERNAL_CONTENT_MISMATCH',
                'External quantities must preserve captured values and metadata',
                ['document', 'sections', sectionIndex, 'items', itemIndex],
              );
          }
        }
        if (
          (item.kind === 'method' && !methodIds.has(item.id)) ||
          (item.kind === 'table' && !tableIds.has(item.id))
        ) {
          addIssue(
            ctx,
            'DOCUMENT_EXECUTION_BINDING_MISMATCH',
            'Prepared comparison items must bind to captured method and table records',
            ['document', 'sections', sectionIndex, 'items', itemIndex, 'id'],
          );
        }
      }
    }
    if (externalIds.size !== (execution.externalCalls?.length ?? 0))
      addIssue(
        ctx,
        'DOCUMENT_EXTERNAL_CONTENT_MISMATCH',
        'Every external call must remain visible in the prepared document',
        ['document', 'sections'],
      );
  });

const addIssue = (
  ctx: z.RefinementCtx,
  code: string,
  message: string,
  path: (string | number)[],
  params: Readonly<Record<string, unknown>> = {},
) => {
  ctx.addIssue({
    code: 'custom',
    params: { diagnosticCode: code, ...params },
    message,
    path,
  });
};

const validatePlacements = (
  document: PreparedDocument,
  ctx: z.RefinementCtx,
) => {
  const seen = new Set<string>();
  const placements = document.sections.flatMap((section, sectionIndex) => [
    { placement: section, path: ['sections', sectionIndex] },
    ...section.items.map((item, itemIndex) => ({
      placement: item,
      path: ['sections', sectionIndex, 'items', itemIndex],
    })),
  ]);
  for (const { placement, path } of placements) {
    if (seen.has(placement.sourcePlacementId)) {
      addIssue(
        ctx,
        'DUPLICATE_SOURCE_PLACEMENT',
        'Source placement IDs must identify one displayed placement',
        [...path, 'sourcePlacementId'],
      );
    }
    seen.add(placement.sourcePlacementId);
    if (document.source.kind === 'execution') {
      for (const field of executionPlacementFields) {
        if (placement[field] === undefined) {
          addIssue(
            ctx,
            'MISSING_PLACEMENT_PROVENANCE',
            `Execution placements require ${field}`,
            [...path, field],
          );
        }
      }
      validatePlacementIdentity(placement, ctx, path);
    }
  }
};

const validateFunctionReferences = (
  document: PreparedDocument,
  ctx: z.RefinementCtx,
): void => {
  const validateHelpers = (helpers: readonly PreparedMethodHelper[]): void => {
    for (const helper of helpers) {
      if (helper.function !== helper.functionIdentity.function)
        addIssue(
          ctx,
          'DOCUMENT_FUNCTION_IDENTITY_MISMATCH',
          'Reusable helper names must agree with their canonical function identity',
          ['sections'],
        );
      validateHelpers(helper.helpers);
    }
  };
  const methods = document.sections.flatMap((section) =>
    section.items.flatMap((item) => (item.kind === 'method' ? [item] : [])),
  );
  for (const method of methods) validateHelpers(method.helpers);
  if (new Set(methods.map((method) => method.id)).size !== methods.length)
    addIssue(
      ctx,
      'DOCUMENT_FUNCTION_IDENTITY_MISMATCH',
      'Reusable definition identities must be unique',
      ['sections'],
    );
  for (const [sectionIndex, section] of document.sections.entries()) {
    for (const [itemIndex, item] of section.items.entries()) {
      if (item.kind !== 'table') continue;
      const definition = methods.find((method) => method.id === item.methodId);
      if (
        !definition ||
        exactCaptureHash(definition.functionIdentity) !==
          exactCaptureHash(item.functionIdentity)
      )
        addIssue(
          ctx,
          'DOCUMENT_FUNCTION_IDENTITY_MISMATCH',
          'Every table must reference a displayed reusable definition with the same function identity',
          ['sections', sectionIndex, 'items', itemIndex, 'methodId'],
        );
    }
  }
};

const validatePlacementIdentity = (
  placement: PreparedDocumentSection | PreparedDocumentItem,
  ctx: z.RefinementCtx,
  path: (string | number)[],
) => {
  if (placement.localId === undefined || placement.invocationId === undefined) {
    return;
  }
  const kind = 'kind' in placement ? placement.kind : 'section';
  const identityKind = kind === 'symbolRef' ? 'symbol' : kind;
  const id = 'symbol' in placement ? placement.symbol.id : placement.id;
  const expected = JSON.stringify([
    identityKind,
    placement.invocationId,
    placement.localId,
  ]);
  if (id !== expected) {
    addIssue(
      ctx,
      'DOCUMENT_IDENTITY_MISMATCH',
      'Namespaced identity must match its kind, invocationId, and localId',
      [...path, ...('symbol' in placement ? ['symbol', 'id'] : ['id'])],
    );
  }
};

const validateContentIds = (
  document: PreparedDocument,
  ctx: z.RefinementCtx,
) => {
  const placements = document.sections.flatMap((section, sectionIndex) =>
    section.items.map((placement, itemIndex) => ({
      placement,
      path: ['sections', sectionIndex, 'items', itemIndex],
    })),
  );
  const contentIds = new Set<string>();
  for (const { placement, path } of placements) {
    if (
      placement.kind !== 'text' &&
      placement.kind !== 'figure' &&
      placement.kind !== 'table'
    ) {
      continue;
    }
    const identity = JSON.stringify([placement.kind, placement.id]);
    if (contentIds.has(identity)) {
      addIssue(
        ctx,
        'DUPLICATE_DOCUMENT_CONTENT',
        'Authored text, figure, and table IDs must be unique within their kind',
        [...path, 'id'],
      );
    }
    contentIds.add(identity);
  }
};

const validateAssets = (document: PreparedDocument, ctx: z.RefinementCtx) => {
  const assetIds = new Set<string>();
  for (const [index, resolved] of document.assets.entries()) {
    if (assetIds.has(resolved.asset.id)) {
      addIssue(ctx, 'DUPLICATE_DOCUMENT_ASSET', 'Asset IDs must be unique', [
        'assets',
        index,
        'asset',
        'id',
      ]);
    }
    assetIds.add(resolved.asset.id);
  }
  const walkContent = (
    content: PreparedMethodContent[],
    path: (string | number)[],
  ): void => {
    for (const [index, item] of content.entries()) {
      if (item.kind === 'figure' && !assetIds.has(item.assetId)) {
        addIssue(
          ctx,
          'UNRESOLVED_DOCUMENT_ASSET',
          'Figure asset must resolve to captured bytes',
          [...path, index, 'assetId'],
        );
      }
      if (item.kind === 'section') {
        walkContent(item.content, [...path, index, 'content']);
      }
    }
  };
  const walkHelpers = (
    helpers: PreparedMethodHelper[],
    path: (string | number)[],
  ): void => {
    for (const [index, helper] of helpers.entries()) {
      walkContent(helper.content, [...path, index, 'content']);
      walkHelpers(helper.helpers, [...path, index, 'helpers']);
    }
  };
  for (const [sectionIndex, section] of document.sections.entries()) {
    for (const [itemIndex, item] of section.items.entries()) {
      if (item.kind === 'figure' && !assetIds.has(item.figure.assetId)) {
        addIssue(
          ctx,
          'UNRESOLVED_DOCUMENT_ASSET',
          'Figure asset must resolve to captured bytes',
          ['sections', sectionIndex, 'items', itemIndex, 'figure', 'assetId'],
        );
      }
      if (item.kind === 'method') {
        walkContent(item.content, [
          'sections',
          sectionIndex,
          'items',
          itemIndex,
          'content',
        ]);
        walkHelpers(item.helpers, [
          'sections',
          sectionIndex,
          'items',
          itemIndex,
          'helpers',
        ]);
      }
    }
  }
};

const methodNotationIds = (content: PreparedMethodContent[]): string[] =>
  content.flatMap((item) => {
    if (item.kind === 'quantity') return [item.symbolId];
    if (item.kind === 'call') return item.inputs.map((input) => input.symbolId);
    if (item.kind === 'external')
      return [...item.inputs, ...item.outputs].map(
        (quantity) => quantity.symbolId,
      );
    if (item.kind === 'boolean')
      return item.predicateSymbolId ? [item.predicateSymbolId] : [];
    if (item.kind === 'check' || item.kind === 'applicability') {
      return [item.predicateSymbolId];
    }
    if (item.kind === 'section') return methodNotationIds(item.content);
    return [];
  });
const helperNotationIds = (helpers: PreparedMethodHelper[]): string[] =>
  helpers.flatMap((helper) => [
    ...methodNotationIds(helper.content),
    ...helperNotationIds(helper.helpers),
  ]);

const validateNotation = (document: PreparedDocument, ctx: z.RefinementCtx) => {
  for (const [sectionIndex, section] of document.sections.entries()) {
    for (const [itemIndex, item] of section.items.entries()) {
      if (item.kind !== 'method' && item.kind !== 'table') continue;
      const ids =
        item.kind === 'method'
          ? [
              ...item.quantities.map((quantity) => quantity.symbolId),
              ...methodNotationIds(item.content),
              ...helperNotationIds(item.helpers),
            ]
          : [
              ...(item.branchNotes ?? []).flatMap((note) => [
                note.quantitySymbolId,
                note.branchSymbolId,
                note.conditionSymbolId,
              ]),
              ...(item.outcomeRows ?? []).flatMap((row) => [
                ...(row.predicateSymbolId ? [row.predicateSymbolId] : []),
                ...(row.kind === 'branch'
                  ? row.cells.flatMap((cell) =>
                      cell.results.flatMap((result) => [
                        result.quantitySymbolId,
                        result.branchSymbolId,
                        result.conditionSymbolId,
                      ]),
                    )
                  : []),
              ]),
            ];
      const declared = item.symbols ?? [];
      const symbols = new Set(declared.map((symbol) => symbol.id));
      if (item.kind === 'method') {
        const checkExternal = (
          content: readonly PreparedMethodContent[],
        ): void => {
          for (const leaf of content) {
            if (leaf.kind === 'section') checkExternal(leaf.content);
            if (leaf.kind !== 'external') continue;
            for (const [role, quantities, declaration] of [
              ['input', leaf.inputs, leaf.declaration.interface.inputs],
              ['output', leaf.outputs, leaf.declaration.interface.outputs],
            ] as const) {
              if (
                quantities.length !== declaration.length ||
                quantities.some(
                  (quantity, index) =>
                    quantity.name !== declaration[index]?.[0],
                )
              )
                addIssue(
                  ctx,
                  'DOCUMENT_EXTERNAL_CONTENT_MISMATCH',
                  'Static external leaves must retain every declared quantity in order',
                  ['sections', sectionIndex, 'items', itemIndex, 'content'],
                );
              for (const [index, quantity] of quantities.entries()) {
                const symbol = declared.find(
                  (symbol) => symbol.id === quantity.symbolId,
                );
                const metadata = declaration[index]?.[2];
                if (
                  !symbol ||
                  !metadata ||
                  symbol.description !== metadata.description ||
                  symbol.glyph !== scopedGlyph(metadata.glyph, leaf.binding) ||
                  symbol.unit !== metadata.unit ||
                  (symbol.comment ?? '') !== (metadata.comment ?? '')
                )
                  addIssue(
                    ctx,
                    'DOCUMENT_EXTERNAL_CONTENT_MISMATCH',
                    'Static external quantity notation must preserve declared metadata',
                    ['sections', sectionIndex, 'items', itemIndex, 'symbols'],
                  );
                if (
                  role === 'output' &&
                  symbol &&
                  (symbol.valueTree.result !== undefined ||
                    symbol.valueTree.nodes.length !== 1 ||
                    symbol.valueTree.nodes[0]?.literal?.kind !== 'empty')
                )
                  addIssue(
                    ctx,
                    'DOCUMENT_EXTERNAL_CONTENT_MISMATCH',
                    'Static external outputs must not invent numerical results',
                    ['sections', sectionIndex, 'items', itemIndex, 'symbols'],
                  );
              }
            }
          }
        };
        checkExternal(item.content);
        const visitHelpers = (
          helpers: readonly PreparedMethodHelper[],
        ): void => {
          for (const helper of helpers) {
            checkExternal(helper.content);
            visitHelpers(helper.helpers);
          }
        };
        visitHelpers(item.helpers);
      }
      if (symbols.size !== declared.length) {
        addIssue(
          ctx,
          'DUPLICATE_NOTATION_SYMBOL',
          'Method notation symbol IDs must be unique',
          ['sections', sectionIndex, 'items', itemIndex, 'symbols'],
        );
      }
      if (ids.some((id) => !symbols.has(id))) {
        addIssue(
          ctx,
          'UNRESOLVED_NOTATION_SYMBOL',
          'Method notation must resolve to the item symbols',
          ['sections', sectionIndex, 'items', itemIndex, 'symbols'],
        );
      }
    }
  }
};

const validateSectionTree = (
  document: PreparedDocument,
  ctx: z.RefinementCtx,
) => {
  const sections = new Map<
    string,
    { section: PreparedDocumentSection; index: number }
  >();
  for (const [index, section] of document.sections.entries()) {
    if (sections.has(section.id)) {
      addIssue(
        ctx,
        'DUPLICATE_DOCUMENT_SECTION',
        'Section IDs must be unique',
        ['sections', index, 'id'],
      );
    }
    sections.set(section.id, { section, index });
  }
  const placed = new Set<string>();
  const visit = (
    id: string,
    path: (string | number)[],
    ancestors: ReadonlySet<string>,
  ) => {
    if (ancestors.has(id)) {
      addIssue(
        ctx,
        'DOCUMENT_SECTION_CYCLE',
        'Section placement must not contain a cycle',
        path,
      );
      return;
    }
    if (placed.has(id)) {
      addIssue(
        ctx,
        'DUPLICATE_SECTION_PLACEMENT',
        'A section must have one parent placement',
        path,
      );
      return;
    }
    const target = sections.get(id);
    if (!target) {
      addIssue(
        ctx,
        'UNRESOLVED_DOCUMENT_SECTION',
        'Section placement must resolve',
        path,
      );
      return;
    }
    placed.add(id);
    const nextAncestors = new Set([...ancestors, id]);
    for (const [itemIndex, item] of target.section.items.entries()) {
      if (item.kind === 'section') {
        visit(
          item.id,
          ['sections', target.index, 'items', itemIndex, 'id'],
          nextAncestors,
        );
      }
    }
  };
  for (const [index, id] of document.rootSectionIds.entries()) {
    visit(id, ['rootSectionIds', index], new Set());
  }
  for (const [index, section] of document.sections.entries()) {
    if (!placed.has(section.id)) {
      addIssue(
        ctx,
        'UNPLACED_DOCUMENT_SECTION',
        'Prepared sections must be reachable from a root',
        ['sections', index, 'id'],
      );
    }
  }
};

const validateSymbols = (document: PreparedDocument, ctx: z.RefinementCtx) => {
  const definitions = [
    ...document.detachedSymbols.map((symbol, index) => ({
      symbol,
      path: ['detachedSymbols', index],
    })),
    ...document.sections.flatMap((section, sectionIndex) =>
      section.items.flatMap((item, itemIndex) =>
        item.kind === 'symbol'
          ? [
              {
                symbol: item.symbol,
                path: ['sections', sectionIndex, 'items', itemIndex, 'symbol'],
              },
            ]
          : [],
      ),
    ),
  ];
  const symbolIds = new Set<string>();
  addSymbolDisplayIssues(definitions, ctx);
  for (const { symbol, path } of definitions) {
    if (document.source.kind === 'execution') {
      validateSymbolIdentity(symbol, ctx, path);
    }
    if (symbolIds.has(symbol.id)) {
      addIssue(
        ctx,
        'DUPLICATE_DOCUMENT_SYMBOL',
        'A symbol has one definition; repeated placements use symbolRef',
        [...path, 'id'],
      );
    }
    symbolIds.add(symbol.id);
  }
  const references = [
    ...document.sections.flatMap((section, sectionIndex) =>
      section.items.flatMap((item, itemIndex) =>
        item.kind === 'symbolRef'
          ? [
              {
                id: item.id,
                path: ['sections', sectionIndex, 'items', itemIndex, 'id'],
              },
            ]
          : [],
      ),
    ),
    ...definitions.flatMap(({ symbol, path }) =>
      symbol.valueTree.nodes.flatMap((node, nodeIndex) =>
        node.mode === 'SYMBOL' && node.symbol
          ? [
              {
                id: node.symbol.id,
                path: [
                  ...path,
                  'valueTree',
                  'nodes',
                  nodeIndex,
                  'symbol',
                  'id',
                ],
              },
            ]
          : [],
      ),
    ),
  ];
  for (const { id, path } of references) {
    if (!symbolIds.has(id)) {
      addIssue(
        ctx,
        'UNRESOLVED_DOCUMENT_SYMBOL',
        'Symbol reference must resolve',
        path,
      );
    }
  }
  for (const [index, id] of (document.outputSymbolIds ?? []).entries()) {
    if (!symbolIds.has(id)) {
      addIssue(
        ctx,
        'UNRESOLVED_DOCUMENT_SYMBOL',
        'Output symbol ID must resolve',
        ['outputSymbolIds', index],
      );
    }
  }
  for (const [index, id] of (document.keyOutputSymbolIds ?? []).entries()) {
    if (!symbolIds.has(id)) {
      addIssue(
        ctx,
        'UNRESOLVED_DOCUMENT_SYMBOL',
        'Key output symbol ID must resolve',
        ['keyOutputSymbolIds', index],
      );
    }
  }
};

const invalidPointerEscape = /~(?:[^01]|$)/;
const pointerArrayIndex = /^(0|[1-9]\d*)$/;
const pointerChild = (value: unknown, key: string): unknown => {
  if (Array.isArray(value)) {
    return pointerArrayIndex.test(key) ? value[Number(key)] : undefined;
  }
  return value !== null && typeof value === 'object'
    ? Object.entries(value).find(([name]) => name === key)?.[1]
    : undefined;
};
const validateContext = (document: PreparedDocument, ctx: z.RefinementCtx) => {
  const resolve = (pointer: string): unknown => {
    let value: unknown = document;
    for (const encoded of pointer.slice(1).split('/')) {
      if (invalidPointerEscape.test(encoded)) {
        return undefined;
      }
      const key = encoded.replaceAll('~1', '/').replaceAll('~0', '~');
      value = pointerChild(value, key);
    }
    return value;
  };
  const checkValue = (
    value: PreparedContextValue,
    path: (string | number)[],
    sourceRoot: string,
  ) => {
    switch (value.kind) {
      case 'text':
      case 'math':
        if (
          (value.path !== sourceRoot &&
            !value.path.startsWith(`${sourceRoot}/`)) ||
          !Object.is(resolve(value.path), value.value)
        ) {
          addIssue(
            ctx,
            'DOCUMENT_CONTEXT_SOURCE_MISMATCH',
            'Displayed context must match its retained source value',
            [...path, 'path'],
          );
        }
        break;
      case 'list':
        value.items.forEach((item, index) => {
          checkValue(item, [...path, 'items', index], sourceRoot);
        });
        break;
      case 'record':
        value.entries.forEach((entry, index) => {
          checkValue(
            entry.value,
            [...path, 'entries', index, 'value'],
            sourceRoot,
          );
        });
        break;
      default: {
        const exhaustive: never = value;
        return exhaustive;
      }
    }
  };
  const check = (fields: PreparedContextField[], path: (string | number)[]) => {
    fields.forEach((field, index) => {
      if (resolve(field.path) === undefined) {
        addIssue(
          ctx,
          'DOCUMENT_CONTEXT_SOURCE_MISMATCH',
          'Context fields must identify retained current-source data',
          [...path, index, 'path'],
        );
      }
      checkValue(field.value, [...path, index, 'value'], field.path);
    });
  };
  const checkContent = (
    content: PreparedMethodContent[],
    path: (string | number)[],
  ): void => {
    content.forEach((item, index) => {
      if (item.kind !== 'section') return;
      check(item.context ?? [], [...path, index, 'context']);
      checkContent(item.content, [...path, index, 'content']);
    });
  };
  const checkHelpers = (
    helpers: PreparedMethodHelper[],
    path: (string | number)[],
  ): void => {
    helpers.forEach((helper, index) => {
      check(helper.context ?? [], [...path, index, 'context']);
      checkContent(helper.content, [...path, index, 'content']);
      checkHelpers(helper.helpers, [...path, index, 'helpers']);
    });
  };
  check(document.context, ['context']);
  const detachedIds = new Set(
    document.detachedSymbols.map((symbol) => symbol.id),
  );
  document.sections.forEach((section, sectionIndex) => {
    const path = ['sections', sectionIndex];
    check(section.context, [...path, 'context']);
    section.items.forEach((item, itemIndex) => {
      const itemPath = [...path, 'items', itemIndex];
      check(item.context, [...itemPath, 'context']);
      if (item.kind === 'method') {
        checkContent(item.content, [...itemPath, 'content']);
        checkHelpers(item.helpers, [...itemPath, 'helpers']);
      }
      if (item.kind !== 'symbol' && item.kind !== 'symbolRef') {
        return;
      }
      const seen = new Set<string>();
      item.operands.forEach((operand, index) => {
        if (!detachedIds.has(operand.symbolId) || seen.has(operand.symbolId)) {
          addIssue(
            ctx,
            'INVALID_DOCUMENT_OPERAND_CONTEXT',
            'Operand context must name distinct detached symbol definitions',
            [...itemPath, 'operands', index, 'symbolId'],
          );
        }
        seen.add(operand.symbolId);
        check(operand.context, [...itemPath, 'operands', index, 'context']);
      });
    });
  });
};

const invalidIdentityUnicodePattern = /[\uD800-\uDFFF]/u;
const SymbolIdentityPartSchema = NonemptyStringSchema.refine(
  (value) => !invalidIdentityUnicodePattern.test(value),
);
const SymbolIdentitySchema = z.tuple([
  z.literal('symbol'),
  SymbolIdentityPartSchema,
  SymbolIdentityPartSchema,
]);

const validateSymbolIdentity = (
  symbol: z.infer<typeof CalculationSourceSymbolSchema>,
  ctx: z.RefinementCtx,
  path: (string | number)[],
) => {
  let decoded: unknown;
  try {
    decoded = JSON.parse(symbol.id);
  } catch {
    addIssue(
      ctx,
      'DOCUMENT_IDENTITY_MISMATCH',
      'Execution symbol identity must use compact namespaced JSON',
      [...path, 'id'],
    );
    return;
  }
  const parsed = SymbolIdentitySchema.safeParse(decoded);
  if (!parsed.success || JSON.stringify(parsed.data) !== symbol.id) {
    addIssue(
      ctx,
      'DOCUMENT_IDENTITY_MISMATCH',
      'Execution symbol identity requires canonical kind, invocationId, and localId',
      [...path, 'id'],
    );
    return;
  }
  const [, invocationId, localId] = parsed.data;
  for (const [field, expected] of Object.entries({ invocationId, localId })) {
    if (
      symbol.metadata?.[field] !== undefined &&
      symbol.metadata[field] !== expected
    ) {
      addIssue(
        ctx,
        'DOCUMENT_IDENTITY_MISMATCH',
        'Symbol metadata must agree with its namespaced identity',
        [...path, 'metadata', field],
      );
    }
  }
};

export type HistoricalReview = z.infer<typeof HistoricalReviewSchema>;
export type LegacyAssetManifest = z.infer<typeof LegacyAssetManifestSchema>;
export type ResolvedAsset = z.infer<typeof ResolvedAssetSchema>;
export type PreparedDocumentItem = z.infer<typeof PreparedDocumentItemSchema>;
export type PreparedInheritedBound = z.infer<
  typeof PreparedInheritedBoundSchema
>;
export type PreparedDocumentSection = z.infer<
  typeof PreparedDocumentSectionSchema
>;
export type PreparedDocument = z.infer<typeof PreparedDocumentSchema>;
export type BoundPreparedDocument = z.infer<typeof BoundPreparedDocumentSchema>;

export type PreparedContextField = z.infer<typeof PreparedContextFieldSchema>;
