import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  EQUAL_ANGLE_SECTIONS,
  UNEQUAL_ANGLE_SECTIONS,
} from './data/en/angles.ts';
import { PFC_SECTIONS, UPE_SECTIONS } from './data/en/channels.ts';
import {
  CHS_CF_SECTIONS,
  CHS_HF_SECTIONS,
  EHS_HF_SECTIONS,
  RHS_CF_SECTIONS,
  RHS_HF_SECTIONS,
  SHS_CF_SECTIONS,
  SHS_HF_SECTIONS,
} from './data/en/hollow.ts';
import {
  HEA_SECTIONS,
  HEB_SECTIONS,
  HEM_SECTIONS,
  IPE_SECTIONS,
  TEE_UB_SECTIONS,
  TEE_UC_SECTIONS,
  UB_SECTIONS,
  UBP_SECTIONS,
  UC_SECTIONS,
} from './data/en/rolled-i.ts';
import {
  type RawSectionRecord,
  type ReportSourceRef,
  SECTION_CATALOG_IDS,
  SECTION_SERIES_IDS,
  type SectionCatalogEntry,
  type SectionCatalogId,
  SectionCatalogIdSchema,
  type SectionCatalogListEntry,
  type SectionCatalogMetadata,
  type SectionRegion,
  SectionRegionSchema,
  type SectionSeriesId,
  SectionSeriesIdSchema,
  type SectionSeriesMetadata,
  type SectionSeriesSummary,
  type SectionShape,
  SectionShapeSchema,
  type UnitSystem,
} from './schema.ts';

export * from './schema.ts';

const LIBRARY_ROOT = fileURLToPath(new URL('..', import.meta.url));

interface CatalogDefinition {
  readonly id: SectionCatalogId;
  readonly name: string;
  readonly description: string;
  readonly unitSystem: UnitSystem;
  readonly compatibleReportSourcePattern: RegExp;
}

const CATALOG_DEFINITIONS: Readonly<
  Record<SectionCatalogId, CatalogDefinition>
> = {
  en: {
    id: 'en',
    name: 'European Structural Steel Sections (EN)',
    description:
      'Clean-room nominal geometric designations for European (EN) structural steel cross-sections (EN 10365, EN 10210-2, EN 10219-2, and EN 10056-1).',
    unitSystem: 'mm',
    compatibleReportSourcePattern:
      /^calculations\/standards\/en1993\/[^/]+\/[^/]+\/assemblies\/([^/]+)\//u,
  },
};

interface SeriesDefinition extends SectionSeriesMetadata {
  readonly records: readonly RawSectionRecord[];
}

const SERIES_DEFINITIONS: Readonly<Record<SectionSeriesId, SeriesDefinition>> =
  {
    ipe: {
      catalog: 'en',
      id: 'ipe',
      name: 'European I-Beams (IPE)',
      description:
        'Standard European medium-flange parallel I-beams (IPE 80 through IPE 600).',
      shape: 'hot_rolled_i',
      standard: 'EN 10365',
      regions: ['eu'],
      unitSystem: 'mm',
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
      catalog: 'en',
      id: 'hea',
      name: 'European Wide-Flange Beams (HEA)',
      description:
        'Standard European light wide-flange H-sections (HEA 100 through HEA 600).',
      shape: 'hot_rolled_i',
      standard: 'EN 10365',
      regions: ['eu'],
      unitSystem: 'mm',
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
      catalog: 'en',
      id: 'heb',
      name: 'European Wide-Flange Beams (HEB)',
      description:
        'Standard European medium wide-flange H-sections (HEB 100 through HEB 600).',
      shape: 'hot_rolled_i',
      standard: 'EN 10365',
      regions: ['eu'],
      unitSystem: 'mm',
      inputKeys: [
        'section_depth',
        'section_width',
        'web_thickness',
        'flange_thickness',
        'root_radius',
      ],
      records: HEB_SECTIONS,
    },
    hem: {
      catalog: 'en',
      id: 'hem',
      name: 'European Heavy Wide-Flange Beams (HEM)',
      description:
        'Standard European heavy wide-flange H-sections (HEM 100 through HEM 600).',
      shape: 'hot_rolled_i',
      standard: 'EN 10365',
      regions: ['eu'],
      unitSystem: 'mm',
      inputKeys: [
        'section_depth',
        'section_width',
        'web_thickness',
        'flange_thickness',
        'root_radius',
      ],
      records: HEM_SECTIONS,
    },
    upe: {
      catalog: 'en',
      id: 'upe',
      name: 'European Parallel Flange Channels (UPE)',
      description:
        'Standard European parallel flange steel channels (UPE 80 through UPE 400).',
      shape: 'pfc',
      standard: 'EN 10365',
      regions: ['eu'],
      unitSystem: 'mm',
      inputKeys: [
        'section_depth',
        'section_width',
        'web_thickness',
        'flange_thickness',
        'root_radius',
      ],
      records: UPE_SECTIONS,
    },
    ub: {
      catalog: 'en',
      id: 'ub',
      name: 'Universal Beams (UB)',
      description:
        'Hot-rolled parallel-flange Universal Beams in EN 10365 (127x76 through 1016x305 nominal serial sizes).',
      shape: 'hot_rolled_i',
      standard: 'EN 10365',
      regions: ['uk', 'eu'],
      unitSystem: 'mm',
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
      catalog: 'en',
      id: 'uc',
      name: 'Universal Columns (UC)',
      description:
        'Hot-rolled wide-flange Universal Columns in EN 10365 (152x152 through 356x406 nominal serial sizes).',
      shape: 'hot_rolled_i',
      standard: 'EN 10365',
      regions: ['uk', 'eu'],
      unitSystem: 'mm',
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
      catalog: 'en',
      id: 'ubp',
      name: 'Universal Bearing Piles (UBP)',
      description:
        'Hot-rolled Universal Bearing Piles in EN 10365 with equal web and flange thicknesses (203x203 through 356x368).',
      shape: 'hot_rolled_i',
      standard: 'EN 10365',
      regions: ['uk', 'eu'],
      unitSystem: 'mm',
      inputKeys: [
        'section_depth',
        'section_width',
        'web_thickness',
        'flange_thickness',
        'root_radius',
      ],
      records: UBP_SECTIONS,
    },
    pfc: {
      catalog: 'en',
      id: 'pfc',
      name: 'Parallel Flange Channels (PFC)',
      description:
        'Hot-rolled parallel flange steel channels in EN 10365 (100x50 through 430x100).',
      shape: 'pfc',
      standard: 'EN 10365',
      regions: ['uk', 'eu'],
      unitSystem: 'mm',
      inputKeys: [
        'section_depth',
        'section_width',
        'web_thickness',
        'flange_thickness',
        'root_radius',
      ],
      records: PFC_SECTIONS,
    },
    'tee-ub': {
      catalog: 'en',
      id: 'tee-ub',
      name: 'Structural Tees Split from UB',
      description:
        'Structural tees cut symmetrically from Universal Beams (section_depth = h / 2).',
      shape: 'tee_split_from_i',
      standard: 'EN 10365 (split from UB)',
      regions: ['uk', 'eu'],
      unitSystem: 'mm',
      inputKeys: [
        'section_breadth',
        'section_depth',
        'web_thickness',
        'flange_thickness',
        'root_radius',
      ],
      records: TEE_UB_SECTIONS,
    },
    'tee-uc': {
      catalog: 'en',
      id: 'tee-uc',
      name: 'Structural Tees Split from UC',
      description:
        'Structural tees cut symmetrically from Universal Columns (section_depth = h / 2).',
      shape: 'tee_split_from_i',
      standard: 'EN 10365 (split from UC)',
      regions: ['uk', 'eu'],
      unitSystem: 'mm',
      inputKeys: [
        'section_breadth',
        'section_depth',
        'web_thickness',
        'flange_thickness',
        'root_radius',
      ],
      records: TEE_UC_SECTIONS,
    },
    'chs-hf': {
      catalog: 'en',
      id: 'chs-hf',
      name: 'Hot-Finished Circular Hollow Sections (CHS)',
      description:
        'Hot-finished circular hollow sections (EN 10210-2, manufacturing_process = 1).',
      shape: 'chs',
      standard: 'EN 10210-2',
      regions: ['eu', 'uk'],
      unitSystem: 'mm',
      inputKeys: [
        'outside_diameter',
        'wall_thickness',
        'manufacturing_process',
      ],
      records: CHS_HF_SECTIONS,
    },
    'chs-cf': {
      catalog: 'en',
      id: 'chs-cf',
      name: 'Cold-Formed Circular Hollow Sections (CHS)',
      description:
        'Cold-formed welded circular hollow sections (EN 10219-2, manufacturing_process = 2).',
      shape: 'chs',
      standard: 'EN 10219-2',
      regions: ['eu', 'uk'],
      unitSystem: 'mm',
      inputKeys: [
        'outside_diameter',
        'wall_thickness',
        'manufacturing_process',
      ],
      records: CHS_CF_SECTIONS,
    },
    'shs-hf': {
      catalog: 'en',
      id: 'shs-hf',
      name: 'Hot-Finished Square Hollow Sections (SHS)',
      description:
        'Hot-finished square hollow sections (EN 10210-2, manufacturing_process = 1).',
      shape: 'shs',
      standard: 'EN 10210-2',
      regions: ['eu', 'uk'],
      unitSystem: 'mm',
      inputKeys: ['section_depth', 'wall_thickness', 'manufacturing_process'],
      records: SHS_HF_SECTIONS,
    },
    'shs-cf': {
      catalog: 'en',
      id: 'shs-cf',
      name: 'Cold-Formed Square Hollow Sections (SHS)',
      description:
        'Cold-formed welded square hollow sections (EN 10219-2, manufacturing_process = 2).',
      shape: 'shs',
      standard: 'EN 10219-2',
      regions: ['eu', 'uk'],
      unitSystem: 'mm',
      inputKeys: ['section_depth', 'wall_thickness', 'manufacturing_process'],
      records: SHS_CF_SECTIONS,
    },
    'rhs-hf': {
      catalog: 'en',
      id: 'rhs-hf',
      name: 'Hot-Finished Rectangular Hollow Sections (RHS)',
      description:
        'Hot-finished rectangular hollow sections (EN 10210-2, manufacturing_process = 1).',
      shape: 'rhs',
      standard: 'EN 10210-2',
      regions: ['eu', 'uk'],
      unitSystem: 'mm',
      inputKeys: [
        'section_depth',
        'section_width',
        'wall_thickness',
        'manufacturing_process',
      ],
      records: RHS_HF_SECTIONS,
    },
    'rhs-cf': {
      catalog: 'en',
      id: 'rhs-cf',
      name: 'Cold-Formed Rectangular Hollow Sections (RHS)',
      description:
        'Cold-formed welded rectangular hollow sections (EN 10219-2, manufacturing_process = 2).',
      shape: 'rhs',
      standard: 'EN 10219-2',
      regions: ['eu', 'uk'],
      unitSystem: 'mm',
      inputKeys: [
        'section_depth',
        'section_width',
        'wall_thickness',
        'manufacturing_process',
      ],
      records: RHS_CF_SECTIONS,
    },
    'ehs-hf': {
      catalog: 'en',
      id: 'ehs-hf',
      name: 'Hot-Finished Elliptical Hollow Sections (EHS)',
      description:
        'Hot-finished elliptical hollow sections (EN 10210-2, 150x75 through 500x250).',
      shape: 'ehs',
      standard: 'EN 10210-2',
      regions: ['eu', 'uk'],
      unitSystem: 'mm',
      inputKeys: [
        'major_outer_diameter',
        'minor_outer_diameter',
        'wall_thickness',
      ],
      records: EHS_HF_SECTIONS,
    },
    'equal-angle': {
      catalog: 'en',
      id: 'equal-angle',
      name: 'Equal Leg Angles',
      description:
        'Hot-rolled equal leg steel angles with root fillet and toe rounding (20x20 through 200x200).',
      shape: 'equal_leg_angle',
      standard: 'EN 10056-1',
      regions: ['eu', 'uk'],
      unitSystem: 'mm',
      inputKeys: ['side_length', 'thickness', 'root_radius', 'toe_radius'],
      records: EQUAL_ANGLE_SECTIONS,
    },
    'unequal-angle': {
      catalog: 'en',
      id: 'unequal-angle',
      name: 'Unequal Leg Angles',
      description:
        'Hot-rolled unequal leg steel angles with root fillet and toe rounding (60x30 through 200x150).',
      shape: 'unequal_angle',
      standard: 'EN 10056-1',
      regions: ['eu', 'uk'],
      unitSystem: 'mm',
      inputKeys: [
        'long_leg',
        'short_leg',
        'thickness',
        'root_radius',
        'toe_radius',
      ],
      records: UNEQUAL_ANGLE_SECTIONS,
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

export function isSectionCatalogId(value: string): value is SectionCatalogId {
  return SectionCatalogIdSchema.safeParse(value).success;
}

export function isSectionSeriesId(value: string): value is SectionSeriesId {
  return SectionSeriesIdSchema.safeParse(value).success;
}

export function isSectionRegion(value: string): value is SectionRegion {
  return SectionRegionSchema.safeParse(value).success;
}

export function isSectionShape(value: string): value is SectionShape {
  return SectionShapeSchema.safeParse(value).success;
}

export function resolveCompatibleReportIds(
  catalog: SectionCatalogId,
  shape: SectionShape,
  reports?: readonly ReportSourceRef[],
): readonly string[] {
  const list = reports ?? loadDefaultReports();
  const pattern = CATALOG_DEFINITIONS[catalog].compatibleReportSourcePattern;
  return list
    .filter((item) => {
      if (item.source === undefined) return false;
      const match = pattern.exec(item.source);
      return match?.[1] === shape;
    })
    .map((item) => item.id);
}

export function getSectionCatalogMetadata(
  catalogId: SectionCatalogId,
): SectionCatalogMetadata {
  const def = CATALOG_DEFINITIONS[catalogId];
  let seriesCount = 0;
  let sectionCount = 0;
  for (const seriesId of SECTION_SERIES_IDS) {
    const seriesDef = SERIES_DEFINITIONS[seriesId];
    if (seriesDef.catalog === catalogId) {
      seriesCount += 1;
      sectionCount += seriesDef.records.length;
    }
  }
  return {
    id: def.id,
    name: def.name,
    description: def.description,
    unitSystem: def.unitSystem,
    seriesCount,
    sectionCount,
  };
}

export function listSectionCatalogs(): readonly SectionCatalogMetadata[] {
  return SECTION_CATALOG_IDS.map((catalogId) =>
    getSectionCatalogMetadata(catalogId),
  );
}

export interface SectionSeriesFilter {
  readonly catalog?: SectionCatalogId;
  readonly region?: SectionRegion;
  readonly shape?: SectionShape;
}

function toSeriesSummary(
  def: SeriesDefinition,
  reports: readonly ReportSourceRef[],
): SectionSeriesSummary {
  return {
    catalog: def.catalog,
    id: def.id,
    name: def.name,
    description: def.description,
    shape: def.shape,
    standard: def.standard,
    regions: [...def.regions],
    unitSystem: def.unitSystem,
    inputKeys: [...def.inputKeys],
    count: def.records.length,
    compatibleReportIds: [
      ...resolveCompatibleReportIds(def.catalog, def.shape, reports),
    ],
  };
}

export function listSectionSeries(
  reports?: readonly ReportSourceRef[],
  filter?: SectionSeriesFilter,
): readonly SectionSeriesSummary[] {
  const list = reports ?? loadDefaultReports();
  const out: SectionSeriesSummary[] = [];
  for (const seriesId of SECTION_SERIES_IDS) {
    const def = SERIES_DEFINITIONS[seriesId];
    if (filter?.catalog && def.catalog !== filter.catalog) continue;
    if (filter?.region && !def.regions.includes(filter.region)) continue;
    if (filter?.shape && def.shape !== filter.shape) continue;
    out.push(toSeriesSummary(def, list));
  }
  return out;
}

export function getSectionSeriesSummary(
  catalogId: SectionCatalogId,
  seriesId: SectionSeriesId,
  reports?: readonly ReportSourceRef[],
): SectionSeriesSummary | undefined {
  const def = SERIES_DEFINITIONS[seriesId];
  if (def.catalog !== catalogId) return undefined;
  const list = reports ?? loadDefaultReports();
  return toSeriesSummary(def, list);
}

function toListEntry(
  def: SeriesDefinition,
  record: RawSectionRecord,
): SectionCatalogListEntry {
  return {
    catalog: def.catalog,
    series: def.id,
    id: record.id,
    designation: record.designation,
    shape: def.shape,
    standard: def.standard,
    unitSystem: def.unitSystem,
    inputs: { ...record.inputs },
  };
}

export function getSeriesSectionList(
  catalogId: SectionCatalogId,
  seriesId: SectionSeriesId,
): readonly SectionCatalogListEntry[] {
  const def = SERIES_DEFINITIONS[seriesId];
  if (def.catalog !== catalogId) return [];
  return def.records.map((record) => toListEntry(def, record));
}

export function getSeriesSections(
  catalogId: SectionCatalogId,
  seriesId: SectionSeriesId,
  reports?: readonly ReportSourceRef[],
): readonly SectionCatalogEntry[] {
  const def = SERIES_DEFINITIONS[seriesId];
  if (def.catalog !== catalogId) return [];
  const list = reports ?? loadDefaultReports();
  const compatibleReportIds = [
    ...resolveCompatibleReportIds(def.catalog, def.shape, list),
  ];
  return def.records.map((record) => ({
    ...toListEntry(def, record),
    compatibleReportIds,
  }));
}

export function getSectionEntry(
  catalogId: SectionCatalogId,
  seriesId: SectionSeriesId,
  sectionId: string,
  reports?: readonly ReportSourceRef[],
): SectionCatalogEntry | undefined {
  const def = SERIES_DEFINITIONS[seriesId];
  if (def.catalog !== catalogId) return undefined;
  const normalized = sectionId.trim().toLowerCase();
  const record = def.records.find(
    (item) => item.id.toLowerCase() === normalized,
  );
  if (!record) return undefined;
  const list = reports ?? loadDefaultReports();
  return {
    ...toListEntry(def, record),
    compatibleReportIds: [
      ...resolveCompatibleReportIds(def.catalog, def.shape, list),
    ],
  };
}

export function getAllSectionListEntries(): readonly SectionCatalogListEntry[] {
  const out: SectionCatalogListEntry[] = [];
  for (const seriesId of SECTION_SERIES_IDS) {
    const def = SERIES_DEFINITIONS[seriesId];
    for (const record of def.records) {
      out.push(toListEntry(def, record));
    }
  }
  return out;
}

export function getAllSections(
  reports?: readonly ReportSourceRef[],
): readonly SectionCatalogEntry[] {
  const list = reports ?? loadDefaultReports();
  const out: SectionCatalogEntry[] = [];
  for (const seriesId of SECTION_SERIES_IDS) {
    const def = SERIES_DEFINITIONS[seriesId];
    out.push(...getSeriesSections(def.catalog, def.id, list));
  }
  return out;
}

export function getTotalSectionCount(catalogId?: SectionCatalogId): number {
  let total = 0;
  for (const seriesId of SECTION_SERIES_IDS) {
    const def = SERIES_DEFINITIONS[seriesId];
    if (catalogId && def.catalog !== catalogId) continue;
    total += def.records.length;
  }
  return total;
}

export function primaryDepthMm(
  entry: Pick<SectionCatalogListEntry, 'inputs'>,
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

export function primaryWidthMm(
  entry: Pick<SectionCatalogListEntry, 'shape' | 'inputs'>,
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

export function primaryThicknessMm(
  entry: Pick<SectionCatalogListEntry, 'inputs'>,
): number | undefined {
  const i = entry.inputs;
  return i.wall_thickness ?? i.thickness ?? i.flange_thickness;
}

export function projectInputsForReport(
  entry: Pick<SectionCatalogListEntry, 'inputs'>,
  declaredInputNames: Iterable<string>,
): Record<string, number> {
  const allowed =
    declaredInputNames instanceof Set
      ? declaredInputNames
      : new Set(declaredInputNames);
  const projected: Record<string, number> = {};
  for (const [key, value] of Object.entries(entry.inputs)) {
    if (allowed.has(key)) {
      projected[key] = value;
    }
  }
  return projected;
}

function tokenizeQuery(query?: string): readonly string[] {
  if (!query) return [];
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((token) => token.length > 0);
}

function matchesTokens(
  entry: SectionCatalogListEntry,
  tokens: readonly string[],
): boolean {
  if (tokens.length === 0) return true;
  const haystack = [
    entry.catalog,
    entry.id,
    entry.designation,
    entry.series,
    entry.shape,
    entry.standard,
  ]
    .join(' ')
    .toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

export interface SeriesListFilter {
  readonly query?: string;
  readonly limit?: number;
  readonly declaredInputNames?: Iterable<string>;
}

export function searchSeriesSectionList(
  catalogId: SectionCatalogId,
  seriesId: SectionSeriesId,
  filter: SeriesListFilter = {},
): {
  readonly total: number;
  readonly matched: number;
  readonly sections: readonly SectionCatalogListEntry[];
} {
  const pool = getSeriesSectionList(catalogId, seriesId);
  const tokens = tokenizeQuery(filter.query);
  const matched =
    tokens.length > 0
      ? pool.filter((entry) => matchesTokens(entry, tokens))
      : pool;
  const sliced =
    filter.limit !== undefined ? matched.slice(0, filter.limit) : matched;
  const allowedNames = filter.declaredInputNames
    ? new Set(filter.declaredInputNames)
    : undefined;
  const sections = allowedNames
    ? sliced.map((entry) => ({
        ...entry,
        inputs: projectInputsForReport(entry, allowedNames),
      }))
    : sliced;
  return {
    total: pool.length,
    matched: matched.length,
    sections,
  };
}

export interface SectionSearchFilter {
  readonly catalog?: SectionCatalogId;
  readonly series?: SectionSeriesId;
  readonly region?: SectionRegion;
  readonly shape?: SectionShape;
  readonly query?: string;
  readonly reportId?: string;
  readonly declaredInputNames?: Iterable<string>;
  readonly minDepth?: number;
  readonly maxDepth?: number;
  readonly minWidth?: number;
  readonly maxWidth?: number;
  readonly minThickness?: number;
  readonly maxThickness?: number;
  readonly limit?: number;
}

export function searchSections(
  filter: SectionSearchFilter,
  reports?: readonly ReportSourceRef[],
): {
  readonly total: number;
  readonly matched: number;
  readonly sections: readonly SectionCatalogEntry[];
} {
  const list = reports ?? loadDefaultReports();
  let pool: readonly SectionCatalogEntry[];
  if (filter.series) {
    const def = SERIES_DEFINITIONS[filter.series];
    if (filter.catalog && def.catalog !== filter.catalog) {
      pool = [];
    } else {
      pool = getSeriesSections(def.catalog, def.id, list);
    }
  } else if (filter.catalog) {
    const entries: SectionCatalogEntry[] = [];
    for (const seriesId of SECTION_SERIES_IDS) {
      const def = SERIES_DEFINITIONS[seriesId];
      if (def.catalog === filter.catalog) {
        entries.push(...getSeriesSections(def.catalog, def.id, list));
      }
    }
    pool = entries;
  } else {
    pool = getAllSections(list);
  }

  const tokens = tokenizeQuery(filter.query);

  const matched = pool.filter((entry) => {
    if (filter.region) {
      const def = SERIES_DEFINITIONS[entry.series];
      if (!def.regions.includes(filter.region)) return false;
    }
    if (filter.shape && entry.shape !== filter.shape) return false;
    if (
      filter.reportId &&
      !entry.compatibleReportIds.includes(filter.reportId)
    ) {
      return false;
    }
    if (!matchesTokens(entry, tokens)) return false;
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
  const allowedNames = filter.declaredInputNames
    ? new Set(filter.declaredInputNames)
    : undefined;
  const sections = allowedNames
    ? sliced.map((entry) => ({
        ...entry,
        inputs: projectInputsForReport(entry, allowedNames),
      }))
    : sliced;

  return {
    total: pool.length,
    matched: matched.length,
    sections,
  };
}
