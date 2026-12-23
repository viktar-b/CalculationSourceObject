export type SectionSeriesId =
  | 'ub'
  | 'uc'
  | 'ubp'
  | 'ipe'
  | 'hea'
  | 'heb'
  | 'pfc'
  | 'equal_angle'
  | 'unequal_angle'
  | 'tee_ub'
  | 'tee_uc'
  | 'chs_hf'
  | 'chs_cf'
  | 'shs_hf'
  | 'shs_cf'
  | 'rhs_hf'
  | 'rhs_cf'
  | 'ehs_hf'
  | 'iso_bolts';

export type SectionProfile =
  | 'hot_rolled_i'
  | 'pfc'
  | 'equal_leg_angle'
  | 'unequal_angle'
  | 'tee_split_from_i'
  | 'chs'
  | 'shs'
  | 'rhs'
  | 'ehs'
  | 'bolts';

export interface SectionSeriesSummaryDto {
  readonly id: SectionSeriesId;
  readonly name: string;
  readonly description: string;
  readonly profile: SectionProfile;
  readonly standard: string;
  readonly inputKeys: readonly string[];
  readonly notes?: string;
  readonly count: number;
  readonly compatibleReportIds: readonly string[];
}

export interface SectionCatalogEntryDto {
  readonly id: string;
  readonly designation: string;
  readonly series: SectionSeriesId;
  readonly profile: SectionProfile;
  readonly standard: string;
  readonly inputs: Readonly<Record<string, number>>;
  readonly compatibleReportIds: readonly string[];
}

export interface SectionSeriesListResponse {
  readonly totalSeries: number;
  readonly totalSections: number;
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
  ub: 'UB',
  uc: 'UC',
  ubp: 'UBP',
  ipe: 'IPE',
  hea: 'HEA',
  heb: 'HEB',
  pfc: 'PFC',
  equal_angle: 'Equal L',
  unequal_angle: 'Unequal L',
  tee_ub: 'UB Tee',
  tee_uc: 'UC Tee',
  chs_hf: 'CHS (HF)',
  chs_cf: 'CHS (CF)',
  shs_hf: 'SHS (HF)',
  shs_cf: 'SHS (CF)',
  rhs_hf: 'RHS (HF)',
  rhs_cf: 'RHS (CF)',
  ehs_hf: 'EHS (HF)',
  iso_bolts: 'ISO Bolts',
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
    `${base}/api/v1/sections/${encodeURIComponent(seriesId)}`,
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
  entry: Pick<SectionCatalogEntryDto, 'inputs' | 'profile'>,
  reportId: string,
  declaredInputNames?: ReadonlySet<string>,
  currentValues?: Readonly<Record<string, string>>,
): Record<string, number> {
  const projected: Record<string, number> = {};

  if (reportId === 'en1993-chs') {
    if (entry.inputs.outside_diameter !== undefined) {
      projected.outside_diameter = entry.inputs.outside_diameter;
    }
    if (entry.inputs.wall_thickness !== undefined) {
      projected.wall_thickness = entry.inputs.wall_thickness;
    }
  } else if (reportId === 'en1993-bolt-preloaded') {
    if (entry.inputs.tensile_stress_area !== undefined) {
      projected.tensile_stress_area = entry.inputs.tensile_stress_area;
    }
  } else {
    Object.assign(projected, entry.inputs);
  }

  if (reportId === 'en1993-bolt-nonpreloaded') {
    const d0 = entry.inputs.hole_diameter;
    if (typeof d0 === 'number' && Number.isFinite(d0) && d0 > 0) {
      const parseCurrent = (key: string): number | undefined => {
        const raw = currentValues?.[key];
        if (raw === undefined || raw.trim() === '') return undefined;
        const parsed = Number(raw);
        return Number.isFinite(parsed) ? parsed : undefined;
      };
      const minE1 = 1.2 * d0;
      const minE2 = 1.2 * d0;
      const minP1 = 2.2 * d0;
      const minP2 = 2.4 * d0;
      const curE1 = parseCurrent('end_distance');
      const curE2 = parseCurrent('edge_distance');
      const curP1 = parseCurrent('spacing_parallel');
      const curP2 = parseCurrent('spacing_perpendicular');
      if (curE1 === undefined || curE1 < minE1) {
        projected.end_distance = Math.ceil(1.5 * d0);
      }
      if (curE2 === undefined || curE2 < minE2) {
        projected.edge_distance = Math.ceil(1.5 * d0);
      }
      if (curP1 === undefined || curP1 < minP1) {
        projected.spacing_parallel = Math.ceil(2.5 * d0);
      }
      if (curP2 === undefined || curP2 < minP2) {
        projected.spacing_perpendicular = Math.ceil(2.5 * d0);
      }
    }
  }

  if (!declaredInputNames) return projected;
  const filtered: Record<string, number> = {};
  for (const [key, value] of Object.entries(projected)) {
    if (declaredInputNames.has(key)) {
      filtered[key] = value;
    }
  }
  return filtered;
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
    i.long_leg ??
    i.bolt_diameter
  );
}

export function primarySectionWidthMm(
  entry: Pick<SectionCatalogEntryDto, 'inputs'>,
): number | undefined {
  const i = entry.inputs;
  return (
    i.section_width ??
    i.section_breadth ??
    i.minor_outer_diameter ??
    i.side_length ??
    i.short_leg ??
    i.outside_diameter
  );
}

export function formatSectionDimensionsSummary(
  entry: Pick<SectionCatalogEntryDto, 'inputs' | 'profile'>,
): string {
  const i = entry.inputs;
  switch (entry.profile) {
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
    case 'bolts': {
      const parts: string[] = [];
      if (i.bolt_diameter !== undefined) parts.push(`d ${i.bolt_diameter} mm`);
      if (i.tensile_stress_area !== undefined) {
        parts.push(`As ${i.tensile_stress_area} mm²`);
      }
      if (i.hole_diameter !== undefined) parts.push(`d0 ${i.hole_diameter} mm`);
      return parts.join(' · ');
    }
  }
}
