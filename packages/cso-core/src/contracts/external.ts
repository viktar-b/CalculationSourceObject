import { z } from 'zod';
import {
  HashSchema,
  ModuleIdSchema,
  PythonIdentifierSchema,
  SourceSpanSchema,
} from './common.ts';
import { NumericKindSchema, NumericValueSchema } from './numbers.ts';

const ExternalQuantitySchema = NumericValueSchema.safeExtend({
  name: z.string().min(1),
  symbolId: z.string().min(1),
  numericType: NumericKindSchema,
});
const MetadataSchema = z.strictObject({
  glyph: z.string().min(1),
  description: z.string().min(1),
  unit: z.string(),
  comment: z.string().optional(),
  notation_scope: z.string().min(1).optional(),
});
const DeclaredInputsSchema = z.array(
  z.tuple([PythonIdentifierSchema, NumericKindSchema, MetadataSchema]),
);
const DeclaredOutputsSchema = z.array(
  z.tuple([z.string().min(1), NumericKindSchema, MetadataSchema]),
);
const ExternalInterfaceSchema = z
  .strictObject({
    path: ModuleIdSchema,
    function: PythonIdentifierSchema,
    description: z.string().refine((value) => value.trim().length > 0),
    inputs: DeclaredInputsSchema,
    outputs: DeclaredOutputsSchema.min(1),
    defaults: z.array(
      NumericValueSchema.safeExtend({ name: PythonIdentifierSchema }),
    ),
  })
  .superRefine((declaration, ctx) => {
    const inputNames = declaration.inputs.map((input) => input[0]);
    const outputNames = declaration.outputs.map((output) => output[0]);
    const defaultNames = declaration.defaults.map((input) => input.name);
    if (
      new Set(inputNames).size !== inputNames.length ||
      new Set(outputNames).size !== outputNames.length ||
      new Set(defaultNames).size !== defaultNames.length
    )
      ctx.addIssue({
        code: 'custom',
        message:
          'External declarations require unique input, output and default names',
        params: { diagnosticCode: 'INVALID_EXTERNAL_DECLARATION' },
      });
    for (const [index, value] of declaration.defaults.entries()) {
      const input = declaration.inputs.find((input) => input[0] === value.name);
      if (
        !input ||
        value.numericKind === undefined ||
        (input[1] === 'int' && value.numericKind !== 'int')
      )
        ctx.addIssue({
          code: 'custom',
          path: ['defaults', index],
          message:
            'External defaults must match a declared input and native numeric kind',
          params: { diagnosticCode: 'INVALID_EXTERNAL_DECLARATION' },
        });
    }
  });

export const ExternalCallSchema = z.strictObject({
  id: z.string().min(1),
  parentInvocationId: z.string().min(1),
  callBindingName: PythonIdentifierSchema,
  callSite: SourceSpanSchema,
  declaration: z.strictObject({
    moduleId: ModuleIdSchema,
    name: PythonIdentifierSchema,
    fingerprint: HashSchema,
    location: SourceSpanSchema,
    interface: ExternalInterfaceSchema,
  }),
  adapter: z.strictObject({
    moduleId: ModuleIdSchema,
    sha256: HashSchema,
    function: PythonIdentifierSchema,
  }),
  description: z.string().refine((value) => value.trim().length > 0),
  inputs: z.array(ExternalQuantitySchema),
  outputs: z.array(ExternalQuantitySchema).min(1),
  warnings: z.array(z.string()),
});
export type ExternalCall = z.infer<typeof ExternalCallSchema>;

export const ExternalEnvironmentSchema = z.strictObject({
  pythonVersion: z.string().min(1),
  pythonImplementation: z.string().min(1),
  distributions: z.array(z.tuple([z.string().min(1), z.string().min(1)])),
});
