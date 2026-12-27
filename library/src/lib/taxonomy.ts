export type StandardEcosystem = 'eurocode' | 'us';

export interface StandardTaxonomySpec {
  readonly id: string;
  readonly ecosystem: StandardEcosystem;
  readonly baseJurisdiction: string;
  readonly codeLabel: string;
}

export const STANDARD_TAXONOMY: Readonly<Record<string, StandardTaxonomySpec>> =
  {
    en1990: {
      id: 'en1990',
      ecosystem: 'eurocode',
      baseJurisdiction: 'cen',
      codeLabel: 'EN 1990',
    },
    en1991: {
      id: 'en1991',
      ecosystem: 'eurocode',
      baseJurisdiction: 'cen',
      codeLabel: 'EN 1991',
    },
    en1992: {
      id: 'en1992',
      ecosystem: 'eurocode',
      baseJurisdiction: 'cen',
      codeLabel: 'EN 1992',
    },
    en1993: {
      id: 'en1993',
      ecosystem: 'eurocode',
      baseJurisdiction: 'cen',
      codeLabel: 'EN 1993',
    },
    en1994: {
      id: 'en1994',
      ecosystem: 'eurocode',
      baseJurisdiction: 'cen',
      codeLabel: 'EN 1994',
    },
    en1995: {
      id: 'en1995',
      ecosystem: 'eurocode',
      baseJurisdiction: 'cen',
      codeLabel: 'EN 1995',
    },
    en1996: {
      id: 'en1996',
      ecosystem: 'eurocode',
      baseJurisdiction: 'cen',
      codeLabel: 'EN 1996',
    },
    en1997: {
      id: 'en1997',
      ecosystem: 'eurocode',
      baseJurisdiction: 'cen',
      codeLabel: 'EN 1997',
    },
    en1998: {
      id: 'en1998',
      ecosystem: 'eurocode',
      baseJurisdiction: 'cen',
      codeLabel: 'EN 1998',
    },
    en1999: {
      id: 'en1999',
      ecosystem: 'eurocode',
      baseJurisdiction: 'cen',
      codeLabel: 'EN 1999',
    },
    asce7: {
      id: 'asce7',
      ecosystem: 'us',
      baseJurisdiction: 'us',
      codeLabel: 'ASCE 7',
    },
    aisc360: {
      id: 'aisc360',
      ecosystem: 'us',
      baseJurisdiction: 'us',
      codeLabel: 'AISC 360',
    },
    aci318: {
      id: 'aci318',
      ecosystem: 'us',
      baseJurisdiction: 'us',
      codeLabel: 'ACI 318',
    },
  };

export type ParsedLibrarySource =
  | {
      readonly kind: 'standards';
      readonly standard: string;
      readonly edition: string;
      readonly jurisdiction: string;
      readonly layer: 'assemblies';
      readonly profileDir: string;
      readonly stem: string;
      readonly slug: string;
    }
  | {
      readonly kind: 'standards';
      readonly standard: string;
      readonly edition: string;
      readonly jurisdiction: string;
      readonly layer: 'clauses';
      readonly topic?: string;
      readonly stem: string;
      readonly slug: string;
    }
  | {
      readonly kind: 'core';
      readonly domain: 'geometry';
      readonly category: 'sections';
      readonly shapeDir: string;
      readonly stem: string;
      readonly slug: string;
    }
  | {
      readonly kind: 'core';
      readonly domain: 'geometry';
      readonly category: 'primitives';
      readonly stem: string;
      readonly slug: string;
    }
  | {
      readonly kind: 'invalid';
      readonly normalized: string;
    };

const STANDARDS_ASSEMBLY_RE =
  /^(?:(?:library\/)?calculations\/)?standards\/([^/]+)\/([^/]+)\/([^/]+)\/assemblies\/([^/]+)\/([^/]+)\.cso\.py$/u;
const STANDARDS_CLAUSE_RE =
  /^(?:(?:library\/)?calculations\/)?standards\/([^/]+)\/([^/]+)\/([^/]+)\/clauses\/(?:([^/]+)\/)?([^/]+)\.cso\.py$/u;
const CORE_SECTION_RE =
  /^(?:(?:library\/)?calculations\/)?core\/geometry\/sections\/([^/]+)\/([^/]+)\.cso\.py$/u;
const CORE_PRIMITIVE_RE =
  /^(?:(?:library\/)?calculations\/)?core\/geometry\/primitives\/([^/]+)\.cso\.py$/u;

export function toKebabTaxonomySlug(segment: string): string {
  return segment.replaceAll('_', '-').toLowerCase();
}

/**
 * Pure Layout A source parser shared across route derivation, architecture
 * contract validation, sidebar navigation, search, and change-history UIs.
 */
export function parseLibrarySource(source: string): ParsedLibrarySource {
  const normalized = source.replaceAll('\\', '/').trim();

  const assembly = STANDARDS_ASSEMBLY_RE.exec(normalized);
  if (assembly) {
    return {
      kind: 'standards',
      standard: assembly[1],
      edition: assembly[2],
      jurisdiction: assembly[3],
      layer: 'assemblies',
      profileDir: assembly[4],
      stem: assembly[5],
      slug: toKebabTaxonomySlug(assembly[5]),
    };
  }

  const clause = STANDARDS_CLAUSE_RE.exec(normalized);
  if (clause) {
    return {
      kind: 'standards',
      standard: clause[1],
      edition: clause[2],
      jurisdiction: clause[3],
      layer: 'clauses',
      ...(clause[4] ? { topic: clause[4] } : {}),
      stem: clause[5],
      slug: toKebabTaxonomySlug(clause[5]),
    };
  }

  const section = CORE_SECTION_RE.exec(normalized);
  if (section && section[2] === 'calculate') {
    return {
      kind: 'core',
      domain: 'geometry',
      category: 'sections',
      shapeDir: section[1],
      stem: section[2],
      slug: toKebabTaxonomySlug(section[1]),
    };
  }

  const primitive = CORE_PRIMITIVE_RE.exec(normalized);
  if (primitive) {
    return {
      kind: 'core',
      domain: 'geometry',
      category: 'primitives',
      stem: primitive[1],
      slug: toKebabTaxonomySlug(primitive[1]),
    };
  }

  return { kind: 'invalid', normalized };
}

export type SteelProfileKey =
  | 'hot-rolled-i'
  | 'welded-i'
  | 'pfc'
  | 'shs'
  | 'rhs'
  | 'chs'
  | 'ehs'
  | 'equal-angle'
  | 'unequal-angle'
  | 'b2b-equal-angle'
  | 'b2b-unequal-angle'
  | 'tee-from-i';

export interface SteelProfileSpec {
  readonly key: SteelProfileKey;
  readonly dirName: string;
  readonly label: string;
  readonly fullLabel: string;
  readonly order: number;
  readonly geometryInputKeys: readonly string[];
  readonly hasManufacturingProcess?: boolean;
}

export const STEEL_PROFILES: readonly SteelProfileSpec[] = [
  {
    key: 'hot-rolled-i',
    dirName: 'hot_rolled_i',
    label: 'Hot-rolled I & H',
    fullLabel: 'Hot-rolled I- and H-sections',
    order: 10,
    geometryInputKeys: [
      'section_depth',
      'section_width',
      'web_thickness',
      'flange_thickness',
      'root_radius',
    ],
  },
  {
    key: 'welded-i',
    dirName: 'welded_i',
    label: 'Welded I',
    fullLabel: 'Welded I-sections',
    order: 20,
    geometryInputKeys: [
      'section_depth',
      'section_width',
      'web_thickness',
      'flange_thickness',
      'weld_throat',
    ],
  },
  {
    key: 'pfc',
    dirName: 'pfc',
    label: 'Channel (PFC)',
    fullLabel: 'Parallel flange channels (PFC)',
    order: 30,
    geometryInputKeys: [
      'section_depth',
      'section_width',
      'web_thickness',
      'flange_thickness',
      'root_radius',
    ],
  },
  {
    key: 'shs',
    dirName: 'shs',
    label: 'SHS (square)',
    fullLabel: 'Square hollow sections (SHS)',
    order: 40,
    geometryInputKeys: ['section_depth', 'wall_thickness'],
    hasManufacturingProcess: true,
  },
  {
    key: 'rhs',
    dirName: 'rhs',
    label: 'RHS (rect.)',
    fullLabel: 'Rectangular hollow sections (RHS)',
    order: 50,
    geometryInputKeys: ['section_depth', 'section_width', 'wall_thickness'],
    hasManufacturingProcess: true,
  },
  {
    key: 'chs',
    dirName: 'chs',
    label: 'CHS (circular)',
    fullLabel: 'Circular hollow sections (CHS)',
    order: 60,
    geometryInputKeys: ['outside_diameter', 'wall_thickness'],
    hasManufacturingProcess: true,
  },
  {
    key: 'ehs',
    dirName: 'ehs',
    label: 'EHS (elliptical)',
    fullLabel: 'Elliptical hollow sections (EHS)',
    order: 70,
    geometryInputKeys: [
      'major_outer_diameter',
      'minor_outer_diameter',
      'wall_thickness',
    ],
    hasManufacturingProcess: true,
  },
  {
    key: 'equal-angle',
    dirName: 'equal_leg_angle',
    label: 'Equal angle',
    fullLabel: 'Equal-leg angles',
    order: 80,
    geometryInputKeys: [
      'side_length',
      'thickness',
      'root_radius',
      'toe_radius',
    ],
  },
  {
    key: 'unequal-angle',
    dirName: 'unequal_angle',
    label: 'Unequal angle',
    fullLabel: 'Unequal-leg angles',
    order: 90,
    geometryInputKeys: [
      'long_leg',
      'short_leg',
      'thickness',
      'root_radius',
      'toe_radius',
    ],
  },
  {
    key: 'b2b-equal-angle',
    dirName: 'back_to_back_equal_angles',
    label: 'Double equal L',
    fullLabel: 'Back-to-back equal angles',
    order: 100,
    geometryInputKeys: [
      'side_length',
      'thickness',
      'root_radius',
      'toe_radius',
      'angle_spacing',
    ],
  },
  {
    key: 'b2b-unequal-angle',
    dirName: 'back_to_back_unequal_angles',
    label: 'Double unequal L',
    fullLabel: 'Back-to-back unequal angles',
    order: 110,
    geometryInputKeys: [
      'long_leg',
      'short_leg',
      'thickness',
      'root_radius',
      'toe_radius',
      'angle_spacing',
      'angle_orientation',
    ],
  },
  {
    key: 'tee-from-i',
    dirName: 'tee_split_from_i',
    label: 'Tee (from I/H)',
    fullLabel: 'Tees split from I- or H-sections',
    order: 120,
    geometryInputKeys: [
      'section_breadth',
      'section_depth',
      'web_thickness',
      'flange_thickness',
      'root_radius',
    ],
  },
];

export const STEEL_PROFILE_BY_KEY: ReadonlyMap<
  SteelProfileKey,
  SteelProfileSpec
> = new Map(STEEL_PROFILES.map((profile) => [profile.key, profile]));

export const STEEL_PROFILE_BY_DIR: ReadonlyMap<string, SteelProfileSpec> =
  new Map(STEEL_PROFILES.map((profile) => [profile.dirName, profile]));

export type WorkflowStageKey =
  | 'section'
  | 'resistance'
  | 'interaction'
  | 'check'
  | 'detailing'
  | 'fire'
  | 'reference';

export const STAGE_HEADERS_BY_ECOSYSTEM: Readonly<
  Record<StandardEcosystem, Readonly<Partial<Record<WorkflowStageKey, string>>>>
> = {
  eurocode: {
    section: 'Section',
    resistance: 'Resistances',
    interaction: 'Resistances',
    check: 'Design Checks',
  },
  us: {
    section: 'Section',
    resistance: 'Strengths',
    interaction: 'Strengths',
    check: 'Design Checks',
  },
};

export interface AssemblyStemSpec {
  readonly stem: string;
  readonly stage: WorkflowStageKey;
  readonly order: number;
  readonly separatorBefore?: boolean;
}

export const ASSEMBLY_STEM_REGISTRY: Readonly<
  Record<string, AssemblyStemSpec>
> = {
  properties: { stem: 'properties', stage: 'section', order: 10 },
  effective_compression: {
    stem: 'effective_compression',
    stage: 'section',
    order: 20,
  },
  effective_bending: {
    stem: 'effective_bending',
    stage: 'section',
    order: 30,
  },
  compression: { stem: 'compression', stage: 'resistance', order: 40 },
  compression_web_connected: {
    stem: 'compression_web_connected',
    stage: 'resistance',
    order: 42,
  },
  compression_one_leg: {
    stem: 'compression_one_leg',
    stage: 'resistance',
    order: 44,
  },
  bending_ltb: { stem: 'bending_ltb', stage: 'resistance', order: 50 },
  bending: { stem: 'bending', stage: 'resistance', order: 50 },
  shear_web: { stem: 'shear_web', stage: 'resistance', order: 60 },
  tension: { stem: 'tension', stage: 'resistance', order: 70 },
  interaction: { stem: 'interaction', stage: 'interaction', order: 80 },
  beam_check: { stem: 'beam_check', stage: 'check', order: 90 },
  beam_column_check: { stem: 'beam_column_check', stage: 'check', order: 92 },
  detailing_fire: {
    stem: 'detailing_fire',
    stage: 'detailing',
    order: 100,
    separatorBefore: true,
  },
  summary: {
    stem: 'summary',
    stage: 'reference',
    order: 110,
    separatorBefore: true,
  },
};

export function resolveAssemblyStageDisplay(
  standard: string,
  stem: string,
): {
  readonly order: number;
  readonly stage: WorkflowStageKey;
  readonly subGroup?: string;
  readonly separatorBefore?: boolean;
} {
  const spec = ASSEMBLY_STEM_REGISTRY[stem];
  if (!spec) {
    throw new Error(
      `Unregistered assembly stem "${stem}" (register it in ASSEMBLY_STEM_REGISTRY in library/src/lib/taxonomy.ts)`,
    );
  }
  const ecosystem: StandardEcosystem =
    STANDARD_TAXONOMY[standard]?.ecosystem ?? 'eurocode';
  const subGroup = STAGE_HEADERS_BY_ECOSYSTEM[ecosystem][spec.stage];
  return {
    order: spec.order,
    stage: spec.stage,
    ...(subGroup ? { subGroup } : {}),
    ...(spec.separatorBefore ? { separatorBefore: true } : {}),
  };
}

export interface ClauseBucketSpec {
  readonly key: string;
  readonly label: string;
  readonly order: number;
  readonly isConnection: boolean;
}

export const CLAUSE_TOPIC_REGISTRY: Readonly<Record<string, ClauseBucketSpec>> =
  {
    connections: {
      key: 'ec3-1-8',
      label: 'Connections · 1-8',
      order: 10,
      isConnection: true,
    },
    material: {
      key: 'ec3-materials',
      label: 'Materials',
      order: 10,
      isConnection: false,
    },
    tolerances: {
      key: 'ec3-tolerances',
      label: 'Product tolerances',
      order: 15,
      isConnection: false,
    },
    buckling: {
      key: 'ec3-1-1',
      label: 'EN 1993-1-1 · Members',
      order: 20,
      isConnection: false,
    },
    resistance: {
      key: 'ec3-1-1',
      label: 'EN 1993-1-1 · Members',
      order: 20,
      isConnection: false,
    },
    plates: {
      key: 'ec3-1-5',
      label: 'EN 1993-1-5 · Plates & Webs',
      order: 30,
      isConnection: false,
    },
    fire: {
      key: 'ec3-1-2',
      label: 'EN 1993-1-2 · Fire',
      order: 40,
      isConnection: false,
    },
  };

export const NATIONAL_ANNEX_CLAUSE_BUCKETS: Readonly<
  Record<string, ClauseBucketSpec>
> = {
  uk: {
    key: 'na-uk',
    label: 'UK National Annex',
    order: 5,
    isConnection: false,
  },
  de: {
    key: 'na-de',
    label: 'DE National Annex',
    order: 5,
    isConnection: false,
  },
};

export function resolveClauseBucket(
  parsed: Extract<ParsedLibrarySource, { readonly layer: 'clauses' }>,
  standards?: readonly string[],
): ClauseBucketSpec {
  const baseJurisdiction =
    STANDARD_TAXONOMY[parsed.standard]?.baseJurisdiction ?? 'cen';
  if (parsed.jurisdiction !== baseJurisdiction) {
    const naBucket = NATIONAL_ANNEX_CLAUSE_BUCKETS[parsed.jurisdiction];
    if (naBucket) return naBucket;
    const code = parsed.jurisdiction.replace(/_na$/u, '').toUpperCase();
    return {
      key: `na-${parsed.jurisdiction}`,
      label: `${code} National Annex`,
      order: 5,
      isConnection: false,
    };
  }

  // EN 1993-1-8 connection clauses (including clauses/material/weld_correlation.cso.py)
  if (
    parsed.topic === 'connections' ||
    standards?.some((std) => std.includes('1993-1-8'))
  ) {
    return CLAUSE_TOPIC_REGISTRY.connections;
  }

  // EN 1993-1-5 plates & webs (including clauses/resistance/web_transverse_force.cso.py)
  if (
    parsed.topic === 'plates' ||
    (standards !== undefined &&
      standards.length > 0 &&
      standards.every((std) => std.includes('1993-1-5')))
  ) {
    return CLAUSE_TOPIC_REGISTRY.plates;
  }

  if (parsed.topic && Object.hasOwn(CLAUSE_TOPIC_REGISTRY, parsed.topic)) {
    return CLAUSE_TOPIC_REGISTRY[parsed.topic];
  }

  throw new Error(
    `Unregistered clause topic "${parsed.topic ?? '(root)'}" for ${parsed.standard}/${parsed.jurisdiction}/${parsed.stem}`,
  );
}

export type GeometryCategoryKey =
  | 'geo-solid'
  | 'geo-hollow'
  | 'geo-open'
  | 'geo-helpers';

export interface GeometryCategorySpec {
  readonly key: GeometryCategoryKey;
  readonly label: string;
  readonly icon: string;
  readonly order: number;
}

export const GEOMETRY_CATEGORIES: Readonly<
  Record<GeometryCategoryKey, GeometryCategorySpec>
> = {
  'geo-solid': {
    key: 'geo-solid',
    label: 'Solid Shapes',
    icon: 'solid',
    order: 10,
  },
  'geo-hollow': {
    key: 'geo-hollow',
    label: 'Hollow Sections',
    icon: 'rhs',
    order: 20,
  },
  'geo-open': {
    key: 'geo-open',
    label: 'Open Profiles',
    icon: 'hot-rolled-i',
    order: 30,
  },
  'geo-helpers': {
    key: 'geo-helpers',
    label: 'Geometry Helpers',
    icon: 'clause',
    order: 40,
  },
};

export const GEOMETRY_SECTION_CATEGORY_BY_DIR: Readonly<
  Record<string, { readonly category: GeometryCategoryKey; readonly icon?: string }>
> = {
  square: { category: 'geo-solid' },
  rectangle: { category: 'geo-solid' },
  circle: { category: 'geo-solid' },
  ellipse: { category: 'geo-solid' },
  square_hollow: { category: 'geo-hollow', icon: 'shs' },
  rectangle_hollow: { category: 'geo-hollow', icon: 'rhs' },
  hollow_circle: { category: 'geo-hollow', icon: 'chs' },
  hollow_ellipse: { category: 'geo-hollow', icon: 'ehs' },
  i_beam: { category: 'geo-open' },
  tapered_i_beam: { category: 'geo-open' },
  unequal_i_beam: { category: 'geo-open' },
  unequal_tapered_i_beam: { category: 'geo-open' },
  square_channel: { category: 'geo-open' },
  tapered_channel: { category: 'geo-open' },
  square_tee_beam: { category: 'geo-open' },
  tapered_tee_beam: { category: 'geo-open' },
  rectangle_angle: { category: 'geo-open' },
  zed_beam: { category: 'geo-open' },
  cross: { category: 'geo-open' },
};

export function resolveGeometryCategory(
  parsed: Extract<ParsedLibrarySource, { readonly kind: 'core' }>,
): GeometryCategorySpec {
  if (parsed.category === 'primitives') {
    return GEOMETRY_CATEGORIES['geo-helpers'];
  }
  const entry = GEOMETRY_SECTION_CATEGORY_BY_DIR[parsed.shapeDir];
  if (!entry) {
    throw new Error(
      `Unregistered geometry section directory "${parsed.shapeDir}" (register it in GEOMETRY_SECTION_CATEGORY_BY_DIR in library/src/lib/taxonomy.ts)`,
    );
  }
  const base = GEOMETRY_CATEGORIES[entry.category];
  return entry.icon ? { ...base, icon: entry.icon } : base;
}

/**
 * Derive a clean human-readable scope path for a report from its Layout A source
 * (used in search subtext, breadcrumbs, and /changes pages without leaking raw IDs).
 */
export function formatReportScopePath(report: {
  readonly source?: string;
  readonly standards?: readonly string[];
  readonly group?: string;
}): string {
  if (!report.source) {
    return report.group ?? 'Calculations';
  }
  const parsed = parseLibrarySource(report.source);
  if (parsed.kind === 'core') {
    try {
      const cat = resolveGeometryCategory(parsed);
      const catLabel = cat.key === 'geo-helpers' ? 'Helpers' : cat.label;
      return `2D Geometry · ${catLabel}`;
    } catch {
      return report.group ?? '2D Geometry';
    }
  }
  if (parsed.kind === 'standards') {
    const jurCode = parsed.jurisdiction.replace(/_na$/u, '').toUpperCase();
    const primaryStandard =
      report.standards?.[0] ??
      STANDARD_TAXONOMY[parsed.standard]?.codeLabel ??
      parsed.standard.toUpperCase();
    if (parsed.layer === 'assemblies') {
      const profile = STEEL_PROFILE_BY_DIR.get(parsed.profileDir);
      const scope = profile?.label ?? toKebabTaxonomySlug(parsed.profileDir);
      return `${scope} · ${jurCode} · ${primaryStandard}`;
    }
    try {
      const bucket = resolveClauseBucket(parsed, report.standards);
      const scope =
        bucket.key === 'ec3-1-8'
          ? 'Connections'
          : bucket.key === 'ec3-1-1'
            ? 'Members'
            : bucket.key === 'ec3-1-5'
              ? 'Plates & Webs'
              : bucket.key === 'ec3-1-2'
                ? 'Fire'
                : bucket.key.startsWith('na-')
                  ? 'National Annex'
                  : bucket.label;
      return `${scope} · ${jurCode} · ${primaryStandard}`;
    } catch {
      return report.group ?? `${jurCode} · ${primaryStandard}`;
    }
  }
  return report.group ?? 'Calculations';
}
