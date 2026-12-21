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
import { NumericKindSchema, NumericValueSchema } from './numbers.ts';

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
