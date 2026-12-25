import { z } from 'zod';

export const SECTION_CATALOG_IDS = ['en'] as const;

export const SectionCatalogIdSchema = z.enum(SECTION_CATALOG_IDS);
export type SectionCatalogId = z.infer<typeof SectionCatalogIdSchema>;

export const SECTION_REGIONS = ['eu', 'uk'] as const;

export const SectionRegionSchema = z.enum(SECTION_REGIONS);
export type SectionRegion = z.infer<typeof SectionRegionSchema>;

export const UNIT_SYSTEMS = ['mm'] as const;

export const UnitSystemSchema = z.enum(UNIT_SYSTEMS);
export type UnitSystem = z.infer<typeof UnitSystemSchema>;

export const SECTION_SERIES_IDS = [
  'ipe',
  'hea',
  'heb',
  'hem',
  'upe',
  'ub',
  'uc',
  'ubp',
  'pfc',
  'tee-ub',
  'tee-uc',
  'chs-hf',
  'chs-cf',
  'shs-hf',
  'shs-cf',
  'rhs-hf',
  'rhs-cf',
  'ehs-hf',
  'equal-angle',
  'unequal-angle',
] as const;

export const SectionSeriesIdSchema = z.enum(SECTION_SERIES_IDS);
export type SectionSeriesId = z.infer<typeof SectionSeriesIdSchema>;

export const SECTION_SHAPES = [
  'hot_rolled_i',
  'pfc',
  'equal_leg_angle',
  'unequal_angle',
  'tee_split_from_i',
  'chs',
  'shs',
  'rhs',
  'ehs',
] as const;

export const SectionShapeSchema = z.enum(SECTION_SHAPES);
export type SectionShape = z.infer<typeof SectionShapeSchema>;

export const SectionInputsSchema = z.record(z.string(), z.number().finite());
export type SectionInputs = Readonly<Record<string, number>>;

export const SectionCatalogMetadataSchema = z.object({
  id: SectionCatalogIdSchema,
  name: z.string().min(1),
  description: z.string().min(1),
  unitSystem: UnitSystemSchema,
  seriesCount: z.number().int().positive(),
  sectionCount: z.number().int().positive(),
});

export type SectionCatalogMetadata = z.infer<
  typeof SectionCatalogMetadataSchema
>;

export const SectionSeriesMetadataSchema = z.object({
  catalog: SectionCatalogIdSchema,
  id: SectionSeriesIdSchema,
  name: z.string().min(1),
  description: z.string().min(1),
  shape: SectionShapeSchema,
  standard: z.string().min(1),
  regions: z.array(SectionRegionSchema).min(1),
  unitSystem: UnitSystemSchema,
  inputKeys: z.array(z.string().min(1)).min(1),
});

export type SectionSeriesMetadata = z.infer<typeof SectionSeriesMetadataSchema>;

export const SectionSeriesSummarySchema = SectionSeriesMetadataSchema.extend({
  count: z.number().int().positive(),
  compatibleReportIds: z.array(z.string().min(1)).min(1),
});

export type SectionSeriesSummary = z.infer<typeof SectionSeriesSummarySchema>;

export const SectionCatalogListEntrySchema = z.object({
  catalog: SectionCatalogIdSchema,
  series: SectionSeriesIdSchema,
  id: z.string().regex(/^[a-z0-9][a-z0-9._-]*$/u),
  designation: z.string().min(1),
  shape: SectionShapeSchema,
  standard: z.string().min(1),
  unitSystem: UnitSystemSchema,
  inputs: SectionInputsSchema,
});

export type SectionCatalogListEntry = z.infer<
  typeof SectionCatalogListEntrySchema
>;

export const SectionCatalogEntrySchema = SectionCatalogListEntrySchema.extend({
  compatibleReportIds: z.array(z.string().min(1)).min(1),
});

export type SectionCatalogEntry = z.infer<typeof SectionCatalogEntrySchema>;

export interface RawSectionRecord {
  readonly id: string;
  readonly designation: string;
  readonly inputs: SectionInputs;
}

export interface ReportSourceRef {
  readonly id: string;
  readonly source?: string;
}
