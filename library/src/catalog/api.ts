export type SectionCatalogId = 'en';

export type SectionRegion = 'eu' | 'uk';

export type UnitSystem = 'mm';

export type SectionSeriesId =
  | 'ipe'
  | 'hea'
  | 'heb'
  | 'hem'
  | 'upe'
  | 'ub'
  | 'uc'
  | 'ubp'
  | 'pfc'
  | 'tee-ub'
  | 'tee-uc'
  | 'chs-hf'
  | 'chs-cf'
  | 'shs-hf'
  | 'shs-cf'
  | 'rhs-hf'
  | 'rhs-cf'
  | 'ehs-hf'
  | 'equal-angle'
  | 'unequal-angle';

export type SectionShape =
  | 'hot_rolled_i'
  | 'pfc'
  | 'equal_leg_angle'
  | 'unequal_angle'
  | 'tee_split_from_i'
  | 'chs'
  | 'shs'
  | 'rhs'
  | 'ehs';

export interface SectionCatalogMetadataDto {
  readonly id: SectionCatalogId;
  readonly name: string;
  readonly description: string;
  readonly unitSystem: UnitSystem;
  readonly seriesCount: number;
  readonly sectionCount: number;
}

export interface SectionSeriesSummaryDto {
  readonly catalog: SectionCatalogId;
  readonly id: SectionSeriesId;
  readonly name: string;
  readonly description: string;
  readonly shape: SectionShape;
  readonly standard: string;
  readonly regions: readonly SectionRegion[];
  readonly unitSystem: UnitSystem;
  readonly inputKeys: readonly string[];
  readonly count: number;
  readonly compatibleReportIds: readonly string[];
}

export interface SectionCatalogEntryDto {
  readonly catalog: SectionCatalogId;
  readonly series: SectionSeriesId;
  readonly id: string;
  readonly designation: string;
  readonly shape: SectionShape;
  readonly standard: string;
  readonly unitSystem: UnitSystem;
  readonly inputs: Readonly<Record<string, number>>;
}

export interface SectionSeriesListResponse {
  readonly totalCatalogs?: number;
  readonly totalSeries: number;
  readonly totalSections: number;
  readonly catalogs?: readonly SectionCatalogMetadataDto[];
  readonly series: readonly SectionSeriesSummaryDto[];
}

export interface SectionSeriesDetailResponse {
  readonly series: SectionSeriesSummaryDto;
  readonly total: number;
  readonly matched: number;
  readonly returned: number;
  readonly sections: readonly SectionCatalogEntryDto[];
}

export const SERIES_SHORT_LABELS: Readonly<Record<SectionSeriesId, string>> = {
  ipe: 'IPE',
  hea: 'HEA',
  heb: 'HEB',
  hem: 'HEM',
  upe: 'UPE',
  ub: 'UB',
  uc: 'UC',
  ubp: 'UBP',
  pfc: 'PFC',
  'tee-ub': 'UB Tee',
  'tee-uc': 'UC Tee',
  'chs-hf': 'CHS (HF)',
  'chs-cf': 'CHS (CF)',
  'shs-hf': 'SHS (HF)',
  'shs-cf': 'SHS (CF)',
  'rhs-hf': 'RHS (HF)',
  'rhs-cf': 'RHS (CF)',
  'ehs-hf': 'EHS (HF)',
  'equal-angle': 'Equal L',
  'unequal-angle': 'Unequal L',
};

let seriesListPromise: Promise<readonly SectionSeriesSummaryDto[]> | undefined;
const seriesSectionsCache = new Map<
  SectionSeriesId,
  Promise<readonly SectionCatalogEntryDto[]>
>();

export function clearSectionCatalogCache(): void {
  seriesListPromise = undefined;
  seriesSectionsCache.clear();
}

export async function fetchSectionSeriesList(
  apiBaseUrl = '',
): Promise<readonly SectionSeriesSummaryDto[]> {
  if (!seriesListPromise) {
    const base = apiBaseUrl.replace(/\/+$/, '');
    seriesListPromise = fetch(`${base}/api/v1/sections`)
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(
            `Failed to load section series catalog (${response.status})`,
          );
        }
        const payload = (await response.json()) as SectionSeriesListResponse;
        return payload.series;
      })
      .catch((error: unknown) => {
        seriesListPromise = undefined;
        throw error;
      });
  }
  return seriesListPromise;
}

export async function fetchSeriesSections(
  seriesId: SectionSeriesId,
  apiBaseUrl = '',
): Promise<readonly SectionCatalogEntryDto[]> {
  const existing = seriesSectionsCache.get(seriesId);
  if (existing) return existing;
  const base = apiBaseUrl.replace(/\/+$/, '');
  const promise = fetch(
    `${base}/api/v1/sections/en/${encodeURIComponent(seriesId)}`,
  )
    .then(async (response) => {
      if (!response.ok) {
        throw new Error(
          `Failed to load sections for ${seriesId} (${response.status})`,
        );
      }
      const payload = (await response.json()) as SectionSeriesDetailResponse;
      return payload.sections;
    })
    .catch((error: unknown) => {
      seriesSectionsCache.delete(seriesId);
      throw error;
    });
  seriesSectionsCache.set(seriesId, promise);
  return promise;
}

export function findCompatibleSeries(
  seriesList: readonly SectionSeriesSummaryDto[],
  reportId: string,
): readonly SectionSeriesSummaryDto[] {
  return seriesList.filter((item) =>
    item.compatibleReportIds.includes(reportId),
  );
}

export function projectPresetInputsForCalculation(
  entry: Pick<SectionCatalogEntryDto, 'inputs'>,
  declaredInputNames?: Iterable<string>,
): Record<string, number> {
  if (!declaredInputNames) {
    return { ...entry.inputs };
  }
  const allowed =
    declaredInputNames instanceof Set
      ? declaredInputNames
      : new Set(declaredInputNames);
  const projected: Record<string, number> = {};
  for (const [key, value] of Object.entries(entry.inputs)) {
    if (allowed.has(key) && Number.isFinite(value)) {
      projected[key] = value;
    }
  }
  return projected;
}

export function filterCatalogEntries(
  entries: readonly SectionCatalogEntryDto[],
  query: string,
): readonly SectionCatalogEntryDto[] {
  const tokens = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((token) => token.length > 0);
  if (tokens.length === 0) return entries;
  return entries.filter((entry) => {
    const haystack = [
      entry.designation,
      entry.id,
      entry.series,
      SERIES_SHORT_LABELS[entry.series],
      entry.standard,
    ]
      .join(' ')
      .toLowerCase();
    return tokens.every((token) => haystack.includes(token));
  });
}

export function primarySectionDepthMm(
  entry: Pick<SectionCatalogEntryDto, 'inputs'>,
): number | undefined {
  const i = entry.inputs;
  return (
    i.section_depth ??
    i.outside_diameter ??
    i.major_outer_diameter ??
    i.side_length ??
    i.long_leg
  );
}

export function primarySectionWidthMm(
  entry: Pick<SectionCatalogEntryDto, 'inputs'> & {
    readonly shape?: SectionShape;
  },
): number | undefined {
  const i = entry.inputs;
  return (
    i.section_width ??
    i.section_breadth ??
    i.minor_outer_diameter ??
    i.side_length ??
    i.short_leg ??
    i.outside_diameter ??
    (entry.shape === 'shs' ? i.section_depth : undefined)
  );
}

export function formatSectionDimensionsSummary(
  entry: Pick<SectionCatalogEntryDto, 'inputs' | 'shape'>,
): string {
  const i = entry.inputs;
  switch (entry.shape) {
    case 'hot_rolled_i':
    case 'pfc':
      return `${i.section_depth}×${i.section_width} · tw ${i.web_thickness} · tf ${i.flange_thickness} mm`;
    case 'tee_split_from_i':
      return `${i.section_breadth}×${i.section_depth} · tw ${i.web_thickness} · tf ${i.flange_thickness} mm`;
    case 'chs':
      return `D ${i.outside_diameter} × t ${i.wall_thickness} mm`;
    case 'shs':
      return `${i.section_depth}×${i.section_depth} × t ${i.wall_thickness} mm`;
    case 'rhs':
      return `${i.section_depth}×${i.section_width} × t ${i.wall_thickness} mm`;
    case 'ehs':
      return `${i.major_outer_diameter}×${i.minor_outer_diameter} × t ${i.wall_thickness} mm`;
    case 'equal_leg_angle':
      return `${i.side_length}×${i.side_length} × t ${i.thickness} mm`;
    case 'unequal_angle':
      return `${i.long_leg}×${i.short_leg} × t ${i.thickness} mm`;
  }
}
