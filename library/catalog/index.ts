import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EQUAL_ANGLE_SECTIONS, UNEQUAL_ANGLE_SECTIONS } from './data/angles.ts';
import { ISO_BOLT_SECTIONS } from './data/bolts.ts';
import { PFC_SECTIONS } from './data/channels.ts';
import {
  CHS_CF_SECTIONS,
  CHS_HF_SECTIONS,
  EHS_HF_SECTIONS,
  RHS_CF_SECTIONS,
  RHS_HF_SECTIONS,
  SHS_CF_SECTIONS,
  SHS_HF_SECTIONS,
} from './data/hollow.ts';
import {
  HEA_SECTIONS,
  HEB_SECTIONS,
  IPE_SECTIONS,
  TEE_UB_SECTIONS,
  TEE_UC_SECTIONS,
  UB_SECTIONS,
  UBP_SECTIONS,
  UC_SECTIONS,
} from './data/rolled-i.ts';
import {
  type RawSectionRecord,
  type ReportSourceRef,
  SECTION_SERIES_IDS,
  type SectionCatalogEntry,
  type SectionProfile,
  type SectionSeriesId,
  SectionSeriesIdSchema,
  type SectionSeriesMetadata,
  type SectionSeriesSummary,
} from './schema.ts';

export * from './schema.ts';

const LIBRARY_ROOT = fileURLToPath(new URL('..', import.meta.url));

interface SeriesDefinition extends SectionSeriesMetadata {
  readonly records: readonly RawSectionRecord[];
}

const SERIES_DEFINITIONS: Readonly<Record<SectionSeriesId, SeriesDefinition>> =
  {
    ub: {
      id: 'ub',
      name: 'Universal Beams (UB)',
      description:
        'Hot-rolled parallel-flange Universal Beams (127x76 through 1016x305 nominal serial sizes).',
      profile: 'hot_rolled_i',
      standard: 'BS EN 10365 / BS 4-1',
      inputKeys: [
        'section_depth',
        'section_width',
        'web_thickness',
        'flange_thickness',
        'root_radius',
      ],
      records: UB_SECTIONS,
    },
    uc: {
      id: 'uc',
      name: 'Universal Columns (UC)',
      description:
        'Hot-rolled wide-flange Universal Columns (152x152 through 356x406 nominal serial sizes).',
      profile: 'hot_rolled_i',
      standard: 'BS EN 10365 / BS 4-1',
      inputKeys: [
        'section_depth',
        'section_width',
        'web_thickness',
        'flange_thickness',
        'root_radius',
      ],
      records: UC_SECTIONS,
    },
    ubp: {
      id: 'ubp',
      name: 'Universal Bearing Piles (UBP)',
      description:
        'Hot-rolled Universal Bearing Piles with equal web and flange thicknesses (203x203 through 356x368).',
      profile: 'hot_rolled_i',
      standard: 'BS EN 10365 / BS 4-1',
      inputKeys: [
        'section_depth',
        'section_width',
        'web_thickness',
        'flange_thickness',
        'root_radius',
      ],
      records: UBP_SECTIONS,
    },
    ipe: {
      id: 'ipe',
      name: 'European I-Beams (IPE)',
      description:
        'Standard European medium-flange parallel I-beams (IPE 80 through IPE 600).',
      profile: 'hot_rolled_i',
      standard: 'BS EN 10365',
      inputKeys: [
        'section_depth',
        'section_width',
        'web_thickness',
        'flange_thickness',
        'root_radius',
      ],
      records: IPE_SECTIONS,
    },
    hea: {
      id: 'hea',
      name: 'European Wide-Flange Beams (HEA)',
      description:
        'Standard European light wide-flange H-sections (HEA 100 through HEA 600).',
      profile: 'hot_rolled_i',
      standard: 'BS EN 10365',
      inputKeys: [
        'section_depth',
        'section_width',
        'web_thickness',
        'flange_thickness',
        'root_radius',
      ],
      records: HEA_SECTIONS,
    },
    heb: {
      id: 'heb',
      name: 'European Wide-Flange Beams (HEB)',
      description:
        'Standard European medium wide-flange H-sections (HEB 100 through HEB 600).',
      profile: 'hot_rolled_i',
      standard: 'BS EN 10365',
      inputKeys: [
        'section_depth',
        'section_width',
        'web_thickness',
        'flange_thickness',
        'root_radius',
      ],
      records: HEB_SECTIONS,
    },
    pfc: {
      id: 'pfc',
      name: 'Parallel Flange Channels (PFC)',
      description:
        'Hot-rolled parallel flange steel channels (100x50 through 430x100).',
      profile: 'pfc',
      standard: 'BS EN 10365 / BS 4-1',
      inputKeys: [
        'section_depth',
        'section_width',
        'web_thickness',
        'flange_thickness',
        'root_radius',
      ],
      records: PFC_SECTIONS,
    },
    equal_angle: {
      id: 'equal_angle',
      name: 'Equal Leg Angles',
      description:
        'Hot-rolled equal leg steel angles with root fillet and toe rounding (20x20 through 200x200).',
      profile: 'equal_leg_angle',
      standard: 'BS EN 10056-1',
      inputKeys: ['side_length', 'thickness', 'root_radius', 'toe_radius'],
      records: EQUAL_ANGLE_SECTIONS,
    },
    unequal_angle: {
      id: 'unequal_angle',
      name: 'Unequal Leg Angles',
      description:
        'Hot-rolled unequal leg steel angles with root fillet and toe rounding (60x30 through 200x150).',
      profile: 'unequal_angle',
      standard: 'BS EN 10056-1',
      inputKeys: [
        'long_leg',
        'short_leg',
        'thickness',
        'root_radius',
        'toe_radius',
      ],
      records: UNEQUAL_ANGLE_SECTIONS,
    },
    tee_ub: {
      id: 'tee_ub',
      name: 'Structural Tees Split from UB',
      description:
        'Structural tees cut symmetrically from Universal Beams (section_depth = h / 2).',
      profile: 'tee_split_from_i',
      standard: 'BS 4-1',
      inputKeys: [
        'section_breadth',
        'section_depth',
        'web_thickness',
        'flange_thickness',
        'root_radius',
      ],
      records: TEE_UB_SECTIONS,
    },
    tee_uc: {
      id: 'tee_uc',
      name: 'Structural Tees Split from UC',
      description:
        'Structural tees cut symmetrically from Universal Columns (section_depth = h / 2).',
      profile: 'tee_split_from_i',
      standard: 'BS 4-1',
      inputKeys: [
        'section_breadth',
        'section_depth',
        'web_thickness',
        'flange_thickness',
        'root_radius',
      ],
      records: TEE_UC_SECTIONS,
    },
    chs_hf: {
      id: 'chs_hf',
      name: 'Hot-Finished Circular Hollow Sections (CHS)',
      description:
        'Hot-finished circular hollow sections (EN 10210-2, manufacturing_process = 1).',
      profile: 'chs',
      standard: 'BS EN 10210-2',
      inputKeys: [
        'outside_diameter',
        'wall_thickness',
        'manufacturing_process',
      ],
      notes:
        'For en1993-chs (pure geometric properties), omit manufacturing_process and pass outside_diameter and wall_thickness only.',
      records: CHS_HF_SECTIONS,
    },
    chs_cf: {
      id: 'chs_cf',
      name: 'Cold-Formed Circular Hollow Sections (CHS)',
      description:
        'Cold-formed welded circular hollow sections (EN 10219-2, manufacturing_process = 2).',
      profile: 'chs',
      standard: 'BS EN 10219-2',
      inputKeys: [
        'outside_diameter',
        'wall_thickness',
        'manufacturing_process',
      ],
      notes:
        'For en1993-chs (pure geometric properties), omit manufacturing_process and pass outside_diameter and wall_thickness only.',
      records: CHS_CF_SECTIONS,
    },
    shs_hf: {
      id: 'shs_hf',
      name: 'Hot-Finished Square Hollow Sections (SHS)',
      description:
        'Hot-finished square hollow sections (EN 10210-2, manufacturing_process = 1).',
      profile: 'shs',
      standard: 'BS EN 10210-2',
      inputKeys: ['section_depth', 'wall_thickness', 'manufacturing_process'],
      records: SHS_HF_SECTIONS,
    },
    shs_cf: {
      id: 'shs_cf',
      name: 'Cold-Formed Square Hollow Sections (SHS)',
      description:
        'Cold-formed welded square hollow sections (EN 10219-2, manufacturing_process = 2).',
      profile: 'shs',
      standard: 'BS EN 10219-2',
      inputKeys: ['section_depth', 'wall_thickness', 'manufacturing_process'],
      records: SHS_CF_SECTIONS,
    },
    rhs_hf: {
      id: 'rhs_hf',
      name: 'Hot-Finished Rectangular Hollow Sections (RHS)',
      description:
        'Hot-finished rectangular hollow sections (EN 10210-2, manufacturing_process = 1).',
      profile: 'rhs',
      standard: 'BS EN 10210-2',
      inputKeys: [
        'section_depth',
        'section_width',
        'wall_thickness',
        'manufacturing_process',
      ],
      records: RHS_HF_SECTIONS,
    },
    rhs_cf: {
      id: 'rhs_cf',
      name: 'Cold-Formed Rectangular Hollow Sections (RHS)',
      description:
        'Cold-formed welded rectangular hollow sections (EN 10219-2, manufacturing_process = 2).',
      profile: 'rhs',
      standard: 'BS EN 10219-2',
      inputKeys: [
        'section_depth',
        'section_width',
        'wall_thickness',
        'manufacturing_process',
      ],
      records: RHS_CF_SECTIONS,
    },
    ehs_hf: {
      id: 'ehs_hf',
      name: 'Hot-Finished Elliptical Hollow Sections (EHS)',
      description:
        'Hot-finished elliptical hollow sections (EN 10210-2, 150x75 through 500x250).',
      profile: 'ehs',
      standard: 'BS EN 10210-2',
      inputKeys: [
        'major_outer_diameter',
        'minor_outer_diameter',
        'wall_thickness',
      ],
      records: EHS_HF_SECTIONS,
    },
    iso_bolts: {
      id: 'iso_bolts',
      name: 'ISO Metric Structural Bolts (M12–M36)',
      description:
        'Coarse-pitch ISO metric structural bolt geometry presets with standard EN 1090-2 normal clearance holes.',
      profile: 'bolts',
      standard: 'ISO 4014 / ISO 4017 / ISO 898-1 / EN 1090-2',
      inputKeys: [
        'bolt_diameter',
        'tensile_stress_area',
        'hole_diameter',
        'mean_head_diameter',
      ],
      notes:
        'Pass all four inputs to en1993-bolt-nonpreloaded (with compliant Table 3.3 e_1, e_2, p_1, p_2 spacing for >= M27); pass tensile_stress_area only to en1993-bolt-preloaded.',
      records: ISO_BOLT_SECTIONS,
    },
  };

let cachedDefaultReports: readonly ReportSourceRef[] | undefined;

function loadDefaultReports(): readonly ReportSourceRef[] {
  if (cachedDefaultReports) return cachedDefaultReports;
  const raw = JSON.parse(
    readFileSync(join(LIBRARY_ROOT, 'reports.json'), 'utf8'),
  ) as readonly ReportSourceRef[];
  cachedDefaultReports = raw;
  return raw;
}

export function resolveCompatibleReportIds(
  profile: SectionProfile,
  reports?: readonly ReportSourceRef[],
): readonly string[] {
  const list = reports ?? loadDefaultReports();
  if (profile === 'bolts') {
    return list
      .filter((item) =>
        item.source?.startsWith('calculations/shared/en1993/connections/bolt_'),
      )
      .map((item) => item.id);
  }
  const prefix = `calculations/steel/en1993/${profile}/`;
  return list
    .filter((item) => item.source?.startsWith(prefix))
    .map((item) => item.id);
}

export function isSectionSeriesId(value: string): value is SectionSeriesId {
  return SectionSeriesIdSchema.safeParse(value).success;
}

export function listSectionSeries(
  reports?: readonly ReportSourceRef[],
): readonly SectionSeriesSummary[] {
  const list = reports ?? loadDefaultReports();
  return SECTION_SERIES_IDS.map((seriesId) => {
    const def = SERIES_DEFINITIONS[seriesId];
    return {
      id: def.id,
      name: def.name,
      description: def.description,
      profile: def.profile,
      standard: def.standard,
      inputKeys: [...def.inputKeys],
      ...(def.notes ? { notes: def.notes } : {}),
      count: def.records.length,
      compatibleReportIds: [...resolveCompatibleReportIds(def.profile, list)],
    };
  });
}

export function getSectionSeriesSummary(
  seriesId: SectionSeriesId,
  reports?: readonly ReportSourceRef[],
): SectionSeriesSummary {
  const list = reports ?? loadDefaultReports();
  const def = SERIES_DEFINITIONS[seriesId];
  return {
    id: def.id,
    name: def.name,
    description: def.description,
    profile: def.profile,
    standard: def.standard,
    inputKeys: [...def.inputKeys],
    ...(def.notes ? { notes: def.notes } : {}),
    count: def.records.length,
    compatibleReportIds: [...resolveCompatibleReportIds(def.profile, list)],
  };
}

export function getSeriesSections(
  seriesId: SectionSeriesId,
  reports?: readonly ReportSourceRef[],
): readonly SectionCatalogEntry[] {
  const list = reports ?? loadDefaultReports();
  const def = SERIES_DEFINITIONS[seriesId];
  const compatibleReportIds = [
    ...resolveCompatibleReportIds(def.profile, list),
  ];
  return def.records.map((record) => ({
    id: record.id,
    designation: record.designation,
    series: def.id,
    profile: def.profile,
    standard: def.standard,
    inputs: { ...record.inputs },
    compatibleReportIds,
  }));
}

export function getSectionEntry(
  seriesId: SectionSeriesId,
  sectionId: string,
  reports?: readonly ReportSourceRef[],
): SectionCatalogEntry | undefined {
  const normalized = sectionId.trim().toLowerCase();
  const def = SERIES_DEFINITIONS[seriesId];
  const record = def.records.find(
    (item) => item.id.toLowerCase() === normalized,
  );
  if (!record) return undefined;
  const list = reports ?? loadDefaultReports();
  return {
    id: record.id,
    designation: record.designation,
    series: def.id,
    profile: def.profile,
    standard: def.standard,
    inputs: { ...record.inputs },
    compatibleReportIds: [...resolveCompatibleReportIds(def.profile, list)],
  };
}

export function getAllSections(
  reports?: readonly ReportSourceRef[],
): readonly SectionCatalogEntry[] {
  const list = reports ?? loadDefaultReports();
  const out: SectionCatalogEntry[] = [];
  for (const seriesId of SECTION_SERIES_IDS) {
    out.push(...getSeriesSections(seriesId, list));
  }
  return out;
}

export function getTotalSectionCount(): number {
  let total = 0;
  for (const seriesId of SECTION_SERIES_IDS) {
    total += SERIES_DEFINITIONS[seriesId].records.length;
  }
  return total;
}

export function primaryDepthMm(entry: SectionCatalogEntry): number | undefined {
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

export function primaryWidthMm(entry: SectionCatalogEntry): number | undefined {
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

export function primaryThicknessMm(
  entry: SectionCatalogEntry,
): number | undefined {
  const i = entry.inputs;
  return i.wall_thickness ?? i.thickness ?? i.flange_thickness;
}

export interface SectionSearchFilter {
  readonly series?: SectionSeriesId;
  readonly profile?: SectionProfile;
  readonly query?: string;
  readonly reportId?: string;
  readonly minDepth?: number;
  readonly maxDepth?: number;
  readonly minWidth?: number;
  readonly maxWidth?: number;
  readonly minThickness?: number;
  readonly maxThickness?: number;
  readonly limit?: number;
}

export function projectInputsForReport(
  entry: SectionCatalogEntry,
  reportId: string,
): Record<string, number> {
  if (reportId === 'en1993-chs') {
    return {
      outside_diameter: entry.inputs.outside_diameter,
      wall_thickness: entry.inputs.wall_thickness,
    };
  }
  if (reportId === 'en1993-bolt-preloaded') {
    return {
      tensile_stress_area: entry.inputs.tensile_stress_area,
    };
  }
  return { ...entry.inputs };
}

export function searchSections(
  filter: SectionSearchFilter,
  reports?: readonly ReportSourceRef[],
): {
  readonly total: number;
  readonly matched: number;
  readonly sections: readonly SectionCatalogEntry[];
} {
  const pool = filter.series
    ? getSeriesSections(filter.series, reports)
    : getAllSections(reports);

  const tokens = filter.query
    ? filter.query
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter((token) => token.length > 0)
    : [];

  const matched = pool.filter((entry) => {
    if (filter.profile && entry.profile !== filter.profile) return false;
    if (
      filter.reportId &&
      !entry.compatibleReportIds.includes(filter.reportId)
    ) {
      return false;
    }
    if (tokens.length > 0) {
      const haystack = [
        entry.id,
        entry.designation,
        entry.series,
        entry.profile,
        entry.standard,
      ]
        .join(' ')
        .toLowerCase();
      if (!tokens.every((token) => haystack.includes(token))) return false;
    }
    if (filter.minDepth !== undefined || filter.maxDepth !== undefined) {
      const depth = primaryDepthMm(entry);
      if (depth === undefined) return false;
      if (filter.minDepth !== undefined && depth < filter.minDepth)
        return false;
      if (filter.maxDepth !== undefined && depth > filter.maxDepth)
        return false;
    }
    if (filter.minWidth !== undefined || filter.maxWidth !== undefined) {
      const width = primaryWidthMm(entry);
      if (width === undefined) return false;
      if (filter.minWidth !== undefined && width < filter.minWidth)
        return false;
      if (filter.maxWidth !== undefined && width > filter.maxWidth)
        return false;
    }
    if (
      filter.minThickness !== undefined ||
      filter.maxThickness !== undefined
    ) {
      const thickness = primaryThicknessMm(entry);
      if (thickness === undefined) return false;
      if (filter.minThickness !== undefined && thickness < filter.minThickness)
        return false;
      if (filter.maxThickness !== undefined && thickness > filter.maxThickness)
        return false;
    }
    return true;
  });

  const sliced =
    filter.limit !== undefined ? matched.slice(0, filter.limit) : matched;
  const targetReportId = filter.reportId;
  const sections = targetReportId
    ? sliced.map((entry) => ({
        ...entry,
        inputs: projectInputsForReport(entry, targetReportId),
      }))
    : sliced;

  return {
    total: pool.length,
    matched: matched.length,
    sections,
  };
}
