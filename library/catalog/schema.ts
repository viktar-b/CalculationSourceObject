import { z } from 'zod';

export const SECTION_SERIES_IDS = [
  'ub',
  'uc',
  'ubp',
  'ipe',
  'hea',
  'heb',
  'pfc',
  'equal_angle',
  'unequal_angle',
  'tee_ub',
  'tee_uc',
  'chs_hf',
  'chs_cf',
  'shs_hf',
  'shs_cf',
  'rhs_hf',
  'rhs_cf',
  'ehs_hf',
  'iso_bolts',
] as const;

export const SectionSeriesIdSchema = z.enum(SECTION_SERIES_IDS);
export type SectionSeriesId = z.infer<typeof SectionSeriesIdSchema>;

export const SECTION_PROFILES = [
  'hot_rolled_i',
  'pfc',
  'equal_leg_angle',
  'unequal_angle',
  'tee_split_from_i',
  'chs',
  'shs',
  'rhs',
  'ehs',
  'bolts',
] as const;

export const SectionProfileSchema = z.enum(SECTION_PROFILES);
export type SectionProfile = z.infer<typeof SectionProfileSchema>;

export const SectionInputsSchema = z.record(z.string(), z.number().finite());
export type SectionInputs = Readonly<Record<string, number>>;

export const SectionEntrySchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9._-]*$/u),
  designation: z.string().min(1),
  series: SectionSeriesIdSchema,
  profile: SectionProfileSchema,
  standard: z.string().min(1),
  inputs: SectionInputsSchema,
  compatibleReportIds: z.array(z.string().min(1)).min(1),
});

export type SectionCatalogEntry = z.infer<typeof SectionEntrySchema>;

export const SectionSeriesMetadataSchema = z.object({
  id: SectionSeriesIdSchema,
  name: z.string().min(1),
  description: z.string().min(1),
  profile: SectionProfileSchema,
  standard: z.string().min(1),
  inputKeys: z.array(z.string().min(1)).min(1),
  notes: z.string().optional(),
});

export type SectionSeriesMetadata = z.infer<typeof SectionSeriesMetadataSchema>;

export const SectionSeriesSummarySchema = SectionSeriesMetadataSchema.extend({
  count: z.number().int().positive(),
  compatibleReportIds: z.array(z.string().min(1)).min(1),
});

export type SectionSeriesSummary = z.infer<typeof SectionSeriesSummarySchema>;

export interface RawSectionRecord {
  readonly id: string;
  readonly designation: string;
  readonly inputs: SectionInputs;
}

export interface ReportSourceRef {
  readonly id: string;
  readonly source?: string;
}
