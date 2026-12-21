import { z } from 'zod';
import { CalculationSourceLiteralSchema } from '../calculation-source/object-schema.ts';
import { NonemptyStringSchema, ResolvedInputEvidenceSchema } from './common.ts';
import {
  ApplicabilityOutcomeSchema,
  BooleanOutcomeSchema,
  BranchOutcomeSchema,
  CheckOutcomeSchema,
  IdentityStringSchema,
  InputBindingSchema,
  OperationObservationSchema,
} from './execution-schema.ts';
import {
  contractNumericValueIssue,
  type NumericKind,
  NumericKindSchema,
  NumericValueSchema,
} from './numbers.ts';

export const BatchRowEntryDeltaSchema = ResolvedInputEvidenceSchema;

export const BatchRowInvocationDeltaSchema =
  ResolvedInputEvidenceSchema.safeExtend({
    id: IdentityStringSchema,
    inputBindings: z.array(InputBindingSchema).optional(),
  });

export const BatchRowObservationDeltaSchema = NumericValueSchema.safeExtend({
  symbolId: IdentityStringSchema,
});

export const BatchRowOutputDeltaSchema = NumericValueSchema.safeExtend({
  invocationId: IdentityStringSchema,
  name: NonemptyStringSchema,
});

export const BatchRowExternalQuantityDeltaSchema =
  NumericValueSchema.safeExtend({
    name: NonemptyStringSchema,
    symbolId: IdentityStringSchema.optional(),
    numericType: NumericKindSchema.optional(),
  });

export const BatchRowExternalCallDeltaSchema = z.strictObject({
  id: IdentityStringSchema,
  inputs: z.array(BatchRowExternalQuantityDeltaSchema),
  outputs: z.array(BatchRowExternalQuantityDeltaSchema).min(1),
  warnings: z.array(z.string()),
});

export const BatchRowSymbolResultDeltaSchema = z.strictObject({
  symbolId: IdentityStringSchema,
  result: CalculationSourceLiteralSchema.nullable(),
});

export const BatchRowNodeResultDeltaSchema = z.strictObject({
  symbolId: IdentityStringSchema,
  nodeKey: NonemptyStringSchema,
  result: CalculationSourceLiteralSchema.nullable(),
});

export const BatchRowSymbolLiteralDeltaSchema = z.strictObject({
  symbolId: IdentityStringSchema,
  literal: CalculationSourceLiteralSchema.nullable(),
});

/**
 * Per-row numerical and outcome delta verified against a prepared static
 * `ExecutionPayload` graph via `prepareExecutionVerifier(...).verifyRow(...)`.
 */
export const BatchRowDeltaSchema = z.strictObject({
  entry: BatchRowEntryDeltaSchema.optional(),
  invocations: z.array(BatchRowInvocationDeltaSchema).min(1),
  observations: z.array(BatchRowObservationDeltaSchema),
  operationObservations: z.array(OperationObservationSchema).optional(),
  outputs: z.array(BatchRowOutputDeltaSchema).optional(),
  externalCalls: z.array(BatchRowExternalCallDeltaSchema).optional(),
  runId: z.string().uuid().optional(),
  branchOutcomes: z.array(BranchOutcomeSchema).min(1).optional(),
  booleanOutcomes: z.array(BooleanOutcomeSchema).min(1).optional(),
  checkOutcomes: z.array(CheckOutcomeSchema).min(1).optional(),
  applicabilityOutcomes: z.array(ApplicabilityOutcomeSchema).min(1).optional(),
  symbolResults: z.array(BatchRowSymbolResultDeltaSchema).optional(),
  nodeResults: z.array(BatchRowNodeResultDeltaSchema).optional(),
  symbolLiterals: z.array(BatchRowSymbolLiteralDeltaSchema).optional(),
});

export type BatchRowEntryDelta = z.infer<typeof BatchRowEntryDeltaSchema>;
export type BatchRowInvocationDelta = z.infer<
  typeof BatchRowInvocationDeltaSchema
>;
export type BatchRowObservationDelta = z.infer<
  typeof BatchRowObservationDeltaSchema
>;
export type BatchRowOutputDelta = z.infer<typeof BatchRowOutputDeltaSchema>;
export type BatchRowExternalQuantityDelta = z.infer<
  typeof BatchRowExternalQuantityDeltaSchema
>;
export type BatchRowExternalCallDelta = z.infer<
  typeof BatchRowExternalCallDeltaSchema
>;
export type BatchRowSymbolResultDelta = z.infer<
  typeof BatchRowSymbolResultDeltaSchema
>;
export type BatchRowNodeResultDelta = z.infer<
  typeof BatchRowNodeResultDeltaSchema
>;
export type BatchRowSymbolLiteralDelta = z.infer<
  typeof BatchRowSymbolLiteralDeltaSchema
>;
export type BatchRowDelta = z.infer<typeof BatchRowDeltaSchema>;

const PackedKindStringSchema = z.string().regex(/^[if]*$/);

const validatePackedVector = (
  values: readonly number[],
  kinds: string,
  valuesPath: readonly (string | number)[],
  kindsPath: readonly (string | number)[],
  ctx: z.RefinementCtx,
): void => {
  if (values.length !== kinds.length) {
    ctx.addIssue({
      code: 'custom',
      path: [...kindsPath],
      message: 'Packed numeric kind string length must match value array length',
      params: { diagnosticCode: 'INVALID_PACKED_DELTA' },
    });
    return;
  }
  for (let index = 0; index < values.length; index += 1) {
    const ch = kinds.charCodeAt(index);
    const numericKind: NumericKind = ch === 0x69 ? 'int' : 'float';
    const issue = contractNumericValueIssue({
      value: values[index],
      numericKind,
    });
    if (issue) {
      ctx.addIssue({
        code: 'custom',
        path: [...valuesPath, index],
        message: issue.message,
        params: { diagnosticCode: issue.code },
      });
    }
  }
};

export const PackedExternalCallDeltaSchema = z
  .tuple([
    z.array(z.number()),
    PackedKindStringSchema,
    z.array(z.number()).min(1),
    PackedKindStringSchema,
    z.array(z.string()),
  ])
  .superRefine(([inValues, inKinds, outValues, outKinds], ctx) => {
    validatePackedVector(inValues, inKinds, [0], [1], ctx);
    validatePackedVector(outValues, outKinds, [2], [3], ctx);
  });

/**
 * Positional packed row delta wire format verified against a prepared static
 * `ExecutionPayload` graph via `prepareExecutionVerifier(...).verifyPackedRow(...)`.
 * Array ordering derives from `baseExecution` (`invocations`, each invocation's
 * `Object.keys(resolvedInputs)`, `observations`, `authoring.outputs`, and
 * `externalCalls`).
 */
export const PackedBatchRowDeltaSchema = z
  .strictObject({
    iv: z.array(z.array(z.number())).min(1),
    ik: z.array(PackedKindStringSchema).min(1),
    ov: z.array(z.number()),
    ok: PackedKindStringSchema,
    uv: z.array(z.number()).optional(),
    uk: PackedKindStringSchema.optional(),
    rb: z.array(InputBindingSchema).optional(),
    ex: z.array(PackedExternalCallDeltaSchema).optional(),
    rid: z.string().uuid().optional(),
    br: z.array(BranchOutcomeSchema).min(1).optional(),
    bl: z.array(BooleanOutcomeSchema).min(1).optional(),
    ck: z.array(CheckOutcomeSchema).min(1).optional(),
    ap: z.array(ApplicabilityOutcomeSchema).min(1).optional(),
  })
  .superRefine((packed, ctx) => {
    if (packed.iv.length !== packed.ik.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['ik'],
        message: 'Packed invocation kind list length must match invocation value list length',
        params: { diagnosticCode: 'INVALID_PACKED_DELTA' },
      });
    } else {
      for (let k = 0; k < packed.iv.length; k += 1) {
        validatePackedVector(
          packed.iv[k],
          packed.ik[k],
          ['iv', k],
          ['ik', k],
          ctx,
        );
      }
    }
    validatePackedVector(packed.ov, packed.ok, ['ov'], ['ok'], ctx);
    if ((packed.uv === undefined) !== (packed.uk === undefined)) {
      ctx.addIssue({
        code: 'custom',
        path: [packed.uv === undefined ? 'uv' : 'uk'],
        message: 'Packed output values and kinds must be provided together',
        params: { diagnosticCode: 'INVALID_PACKED_DELTA' },
      });
    } else if (packed.uv !== undefined && packed.uk !== undefined) {
      validatePackedVector(packed.uv, packed.uk, ['uv'], ['uk'], ctx);
    }
    if ((packed.ex === undefined) !== (packed.rid === undefined)) {
      ctx.addIssue({
        code: 'custom',
        path: [packed.ex === undefined ? 'ex' : 'rid'],
        message: 'Packed external calls and runId must be provided together',
        params: { diagnosticCode: 'INVALID_PACKED_DELTA' },
      });
    }
  });

export type PackedExternalCallDelta = z.infer<
  typeof PackedExternalCallDeltaSchema
>;
export type PackedBatchRowDelta = z.infer<typeof PackedBatchRowDeltaSchema>;
