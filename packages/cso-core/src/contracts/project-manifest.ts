import { z } from 'zod';
import { NonemptyStringSchema, PythonIdentifierSchema } from './common.ts';

export const ReportIdSchema = z
  .string()
  .regex(/^[a-z][a-z0-9-]*$/, 'Invalid report ID');

export const ReportKindSchema = z.enum(['report', 'shared']);
export type ReportKind = z.infer<typeof ReportKindSchema>;

export function uniqueReportIds(
  reports: readonly { id: string }[],
  ctx: z.RefinementCtx,
) {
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

export const ReportManifestEntrySchema = z.strictObject({
  id: ReportIdSchema,
  title: NonemptyStringSchema,
  shortTitle: NonemptyStringSchema.optional(),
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
  group: NonemptyStringSchema.optional(),
  description: NonemptyStringSchema.optional(),
  standards: z.array(NonemptyStringSchema).min(1).optional(),
  tags: z.array(NonemptyStringSchema).min(1).optional(),
  kind: ReportKindSchema.optional(),
});
export type ReportManifestEntry = z.infer<typeof ReportManifestEntrySchema>;

export const ReportManifestSchema = z
  .tuple([ReportManifestEntrySchema], ReportManifestEntrySchema)
  .superRefine(uniqueReportIds);
export type ReportManifest = z.infer<typeof ReportManifestSchema>;

export const CatalogReportSummarySchema = z.strictObject({
  id: ReportIdSchema,
  title: NonemptyStringSchema,
  shortTitle: NonemptyStringSchema.optional(),
  source: NonemptyStringSchema.optional(),
  group: NonemptyStringSchema.optional(),
  description: NonemptyStringSchema.optional(),
  standards: z.array(NonemptyStringSchema).min(1).optional(),
  tags: z.array(NonemptyStringSchema).min(1).optional(),
  kind: ReportKindSchema.optional(),
});
export type CatalogReportSummary = z.infer<typeof CatalogReportSummarySchema>;

export const CatalogReportListSchema = z
  .array(CatalogReportSummarySchema)
  .superRefine(uniqueReportIds);
export type CatalogReportList = z.infer<typeof CatalogReportListSchema>;

export function toCatalogReportSummary(
  entry: ReportManifestEntry,
): CatalogReportSummary {
  return {
    id: entry.id,
    title: entry.title,
    ...(entry.shortTitle !== undefined ? { shortTitle: entry.shortTitle } : {}),
    source: entry.source,
    ...(entry.group !== undefined ? { group: entry.group } : {}),
    ...(entry.description !== undefined
      ? { description: entry.description }
      : {}),
    ...(entry.standards !== undefined
      ? { standards: [...entry.standards] }
      : {}),
    ...(entry.tags !== undefined ? { tags: [...entry.tags] } : {}),
    ...(entry.kind !== undefined ? { kind: entry.kind } : {}),
  };
}
