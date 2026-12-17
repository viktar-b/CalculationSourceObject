import { z } from 'zod';
import { parseNotation } from '../notation/parse.ts';
import { validateOperation } from '../verification/numeric.ts';
import { NonemptyStringSchema, PythonIdentifierSchema } from './common.ts';
import { addSymbolDisplayIssues } from './glyphs.ts';
import {
  isMatchingNumericDraft,
  NumericKindSchema,
  numericValueIssue,
} from './numbers.ts';

const quantity = {
  name: PythonIdentifierSchema,
  description: NonemptyStringSchema,
  comment: z.string().optional(),
  glyph: NonemptyStringSchema.refine(
    (glyph) => parseNotation(glyph).ok,
    'Invalid glyph notation',
  ),
  unit: z
    .string()
    .refine((unit) => !unit || parseNotation(unit).ok, 'Invalid unit notation'),
  numericType: NumericKindSchema,
};

const input = z
  .strictObject({
    ...quantity,
    default: z.number().optional(),
    defaultNumericKind: NumericKindSchema.optional(),
  })
  .superRefine((parameter, ctx) => {
    const kind = parameter.defaultNumericKind ?? parameter.numericType;
    if (parameter.default === undefined) {
      if (parameter.defaultNumericKind)
        ctx.addIssue({
          code: 'custom',
          message: 'Numeric kind requires a default value',
        });
      return;
    }
    const issue = numericValueIssue({
      value: parameter.default,
      numericKind: kind,
    });
    if (issue)
      ctx.addIssue({
        code: 'custom',
        path: ['default'],
        message: issue.message,
      });
    if (parameter.numericType === 'int' && kind !== 'int')
      ctx.addIssue({
        code: 'custom',
        path: ['defaultNumericKind'],
        message: 'An integer input requires an integer default',
      });
  });

const nodeKey = NonemptyStringSchema;
const node = z.discriminatedUnion('mode', [
  z
    .strictObject({
      key: nodeKey,
      mode: z.literal('LITERAL'),
      value: z.number(),
      numericKind: NumericKindSchema,
      draft: z.string().optional(),
    })
    .superRefine((literal, ctx) => {
      const issue = numericValueIssue(literal);
      if (issue)
        ctx.addIssue({
          code: 'custom',
          path: ['value'],
          message: issue.message,
        });
      if (
        literal.draft !== undefined &&
        !isMatchingNumericDraft(literal.draft, literal.value)
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['draft'],
          message: 'Literal display text must represent the stored value',
        });
      }
    }),
  z.strictObject({
    key: nodeKey,
    mode: z.literal('SYMBOL'),
    name: PythonIdentifierSchema,
  }),
  z
    .strictObject({
      key: nodeKey,
      mode: z.literal('FUNCTION'),
      functionId: z.enum([
        'fg.add',
        'fg.subtract',
        'fg.multiply',
        'fg.divide',
        'fg.pow',
        'fg.uminus',
      ]),
      args: z.array(nodeKey),
    })
    .superRefine((operation, ctx) => {
      const check = validateOperation(
        operation.functionId,
        operation.args.length,
      );
      if (!check.ok)
        ctx.addIssue({
          code: 'custom',
          path: ['args'],
          message: check.message,
        });
    }),
]);
const formula = z.strictObject({
  kind: z.literal('formula'),
  ...quantity,
  nodes: z.array(node).min(1),
  rootKey: nodeKey,
});
export type ArtifactFormula = z.infer<typeof formula>;
type ArtifactNode = ArtifactFormula['nodes'][number];

/** Order a formula tree's dependencies before their users, irrespective of serialization order. */
export function artifactNodeOrder(formula: ArtifactFormula): ArtifactNode[] {
  const byKey = new Map(formula.nodes.map((node) => [node.key, node]));
  if (byKey.size !== formula.nodes.length) throw Error('Duplicate node key');
  const visited = new Set<string>();
  const active = new Set<string>();
  const ordered: ArtifactNode[] = [];
  const stack = [{ key: formula.rootKey, exit: false }];
  while (stack.length) {
    const frame = stack.pop();
    if (!frame) continue;
    const node = byKey.get(frame.key);
    if (!node) throw Error(`Unknown formula node ${frame.key}`);
    if (frame.exit) {
      ordered.push(node);
      visited.add(node.key);
      active.delete(node.key);
      continue;
    }
    if (active.has(node.key)) throw Error(`Cycle at formula node ${node.key}`);
    if (visited.has(node.key))
      throw Error(`Formula node ${node.key} must have one parent`);
    active.add(node.key);
    stack.push({ key: node.key, exit: true });
    if (node.mode === 'FUNCTION') {
      for (const key of node.args) stack.push({ key, exit: false });
    }
  }
  if (ordered.length !== formula.nodes.length)
    throw Error('Formula contains an unreachable node');
  return ordered;
}

export const ArtifactPlanSchema = z
  .strictObject({
    version: z.literal(1),
    title: NonemptyStringSchema,
    sectionTitle: NonemptyStringSchema,
    inputs: z.array(input),
    items: z.array(
      z.discriminatedUnion('kind', [
        z.strictObject({
          kind: z.literal('text'),
          content: NonemptyStringSchema,
        }),
        formula,
      ]),
    ),
    outputs: z
      .array(
        z.strictObject({
          name: NonemptyStringSchema,
          symbol: PythonIdentifierSchema,
        }),
      )
      .min(1),
  })
  .superRefine((plan, ctx) => {
    const quantities = new Set<string>();
    const display: {
      symbol: { id: string; glyph: string };
      path: (string | number)[];
    }[] = [];
    function register(name: string, glyph: string, path: (string | number)[]) {
      if (quantities.has(name))
        ctx.addIssue({
          code: 'custom',
          path,
          message: `Duplicate quantity ${name}`,
        });
      quantities.add(name);
      display.push({ symbol: { id: name, glyph }, path });
    }
    for (const [index, parameter] of plan.inputs.entries())
      register(parameter.name, parameter.glyph, ['inputs', index]);
    for (const [index, item] of plan.items.entries()) {
      if (item.kind !== 'formula') continue;
      const path = ['items', index];
      for (const node of item.nodes) {
        if (node.mode === 'SYMBOL' && !quantities.has(node.name))
          ctx.addIssue({
            code: 'custom',
            path,
            message: `Unknown or forward quantity ${node.name}`,
          });
      }
      try {
        artifactNodeOrder(item);
      } catch (error) {
        ctx.addIssue({
          code: 'custom',
          path,
          message:
            error instanceof Error ? error.message : 'Invalid formula graph',
        });
      }
      register(item.name, item.glyph, path);
    }
    addSymbolDisplayIssues(display, ctx);
    const outputs = new Set<string>();
    for (const [index, output] of plan.outputs.entries()) {
      if (!quantities.has(output.symbol) || outputs.has(output.name))
        ctx.addIssue({
          code: 'custom',
          path: ['outputs', index],
          message: `Unknown quantity or duplicate output for ${output.name}`,
        });
      outputs.add(output.name);
    }
  });
export type ArtifactPlan = z.infer<typeof ArtifactPlanSchema>;

const reportIdentity = {
  id: z.string().regex(/^[a-z][a-z0-9-]*$/, 'Invalid report ID'),
  title: NonemptyStringSchema,
};

function uniqueReportIds(reports: { id: string }[], ctx: z.RefinementCtx) {
  const seen = new Set<string>();
  for (const [index, report] of reports.entries()) {
    if (seen.has(report.id)) {
      ctx.addIssue({
        code: 'custom',
        path: [index, 'id'],
        message: `Duplicate report ID ${report.id}`,
      });
    }
    seen.add(report.id);
  }
}

// The manifest names source files at build time. Only plans and display names
// are embedded in the HTML file.
const manifestEntry = z.strictObject({
  ...reportIdentity,
  source: z
    .string()
    .refine(
      (path) =>
        path.endsWith('.cso.py') &&
        !/^[a-z]:|^\/|\\/i.test(path) &&
        !path.split('/').includes('..'),
      'Use a project-relative .cso.py source path with forward slashes',
    ),
  function: PythonIdentifierSchema,
  projectRoot: z
    .string()
    .min(1)
    .refine(
      (path) =>
        !/^[a-z]:|^\/|\\/i.test(path) &&
        path.split('/').every((part) => part !== '' && part !== '..'),
      'Use a project-relative directory path with forward slashes',
    )
    .optional(),
  reference: z.string().optional(),
});
export const ArtifactManifestSchema = z
  .tuple([manifestEntry], manifestEntry)
  .superRefine(uniqueReportIds);

export const ArtifactReportSchema = z.strictObject({
  ...reportIdentity,
  plan: ArtifactPlanSchema,
});
export type ArtifactReport = z.infer<typeof ArtifactReportSchema>;

export const ArtifactCollectionSchema = z.strictObject({
  reports: z
    .tuple([ArtifactReportSchema], ArtifactReportSchema)
    .superRefine(uniqueReportIds),
});
export type ArtifactCollection = z.infer<typeof ArtifactCollectionSchema>;
