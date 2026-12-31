import type { CalculationDefinition } from '@cs-object/core';
import type {
  SectionRegion,
  SectionSeriesId,
  SectionShape,
} from '../catalog/api.ts';

export const DESIGN_BASIS_IDS = ['cen', 'uk', 'de'] as const;
export type DesignBasisId = (typeof DESIGN_BASIS_IDS)[number];

export const DESIGN_BASIS_STORAGE_KEY = 'cso-library-design-basis';

export interface DesignBasisMeta {
  readonly id: DesignBasisId;
  readonly label: string;
  readonly selectLabel: string;
  readonly shortLabel: string;
  readonly description: string;
  readonly scalarNdps: Readonly<Record<string, number>>;
}

export const DESIGN_BASES: Readonly<Record<DesignBasisId, DesignBasisMeta>> = {
  cen: {
    id: 'cen',
    label: 'EN 1993 · CEN',
    selectLabel: 'CEN · Recommended',
    shortLabel: 'CEN',
    description:
      'CEN recommended Nationally Determined Parameters (γ_M0 = 1.0, γ_M1 = 1.0, γ_M2 = 1.25, η = 1.2).',
    scalarNdps: {
      gamma_m0: 1.0,
      gamma_m1: 1.0,
      gamma_m2: 1.25,
      eta: 1.2,
    },
  },
  uk: {
    id: 'uk',
    label: 'EN 1993 · UK NA',
    selectLabel: 'UK · BS EN 1993 NA',
    shortLabel: 'UK NA',
    description:
      'UK National Annex LTB overlays for hot-rolled I/H, welded I, PFC, and RHS (NA.2.15 / NA.2.17) and UK scalar NDPs (γ_M0 = 1.0, γ_M1 = 1.0, γ_M2 = 1.1, η = 1.0).',
    scalarNdps: {
      gamma_m0: 1.0,
      gamma_m1: 1.0,
      gamma_m2: 1.1,
      eta: 1.0,
    },
  },
  de: {
    id: 'de',
    label: 'EN 1993 · Germany (DIN NA)',
    selectLabel: 'DE · DIN EN 1993 NA',
    shortLabel: 'DE (DIN NA)',
    description:
      'German DIN National Annex scalar NDPs on CEN modules (γ_M0 = 1.0, γ_M1 = 1.1, γ_M2 = 1.25, η = 1.2).',
    scalarNdps: {
      gamma_m0: 1.0,
      gamma_m1: 1.1,
      gamma_m2: 1.25,
      eta: 1.2,
    },
  },
};

export const DESIGN_BASIS_ORDER: readonly DesignBasisId[] = ['cen', 'uk', 'de'];

export function isDesignBasisId(value: string): value is DesignBasisId {
  return value === 'cen' || value === 'uk' || value === 'de';
}

export const EN1993_CONNECTION_REPORT_IDS: ReadonlySet<string> = new Set([
  'en1993-weld-correlation',
  'en1993-bolt-nonpreloaded',
  'en1993-bolt-preloaded',
  'en1993-fillet-weld',
]);

/**
 * Scalar NDP parameters that vary across supported National Annexes (CEN / UK / DE).
 * `gamma_m0` is 1.0 across CEN, UK NA, and DE DIN NA, so only `gamma_m1`, `gamma_m2`,
 * and `eta` can produce a Class 1 regional numerical difference.
 */
export const SCALAR_NDP_TRACKED_KEYS = ['gamma_m1', 'gamma_m2', 'eta'] as const;
export type ScalarNdpKey = (typeof SCALAR_NDP_TRACKED_KEYS)[number];

/**
 * Exact set of tracked scalar NDP inputs declared by each CEN report's Python signature.
 * Verified against all `.cso.py` sources by the catalog contract test to prevent drift.
 */
export const CEN_REPORT_SCALAR_NDP_KEYS: Readonly<
  Record<string, readonly ScalarNdpKey[]>
> = {
  'en1993-back-to-back-equal-angles-capacity-compression': ['gamma_m1'],
  'en1993-back-to-back-equal-angles-tension': ['gamma_m2'],
  'en1993-back-to-back-unequal-angles-capacity-compression': ['gamma_m1'],
  'en1993-back-to-back-unequal-angles-tension': ['gamma_m2'],
  'en1993-bolt-nonpreloaded': ['gamma_m2'],
  'en1993-chs-beam-column-check': ['gamma_m1'],
  'en1993-chs-capacity-compression': ['gamma_m1'],
  'en1993-chs-interaction': ['gamma_m1'],
  'en1993-chs-tension': ['gamma_m2'],
  'en1993-ehs-capacity-compression': ['gamma_m1'],
  'en1993-ehs-tension': ['gamma_m2'],
  'en1993-equal-leg-angle-capacity-compression': ['gamma_m1'],
  'en1993-equal-leg-angle-compression-one-leg': ['gamma_m1'],
  'en1993-equal-leg-angle-tension': ['gamma_m2'],
  'en1993-fillet-weld': ['gamma_m2'],
  'en1993-flexural-buckling-member': ['gamma_m1'],
  'en1993-hot-formed-i-beam-check': ['gamma_m1', 'eta'],
  'en1993-hot-formed-i-beam-column-check': ['gamma_m1', 'eta'],
  'en1993-hot-formed-i-bending-ltb': ['gamma_m1'],
  'en1993-hot-formed-i-capacity-compression': ['gamma_m1'],
  'en1993-hot-formed-i-interaction': ['gamma_m1'],
  'en1993-hot-formed-i-shear-web': ['gamma_m1', 'eta'],
  'en1993-hot-formed-i-tension': ['gamma_m2'],
  'en1993-lateral-torsional-buckling': ['gamma_m1'],
  'en1993-pfc-beam-check': ['gamma_m1', 'eta'],
  'en1993-pfc-beam-column-check': ['gamma_m1', 'eta'],
  'en1993-pfc-bending-ltb': ['gamma_m1'],
  'en1993-pfc-capacity-compression': ['gamma_m1'],
  'en1993-pfc-compression-web-connected': ['gamma_m1'],
  'en1993-pfc-interaction': ['gamma_m1'],
  'en1993-pfc-shear-web': ['gamma_m1', 'eta'],
  'en1993-pfc-tension': ['gamma_m2'],
  'en1993-rhs-beam-check': ['gamma_m1', 'eta'],
  'en1993-rhs-beam-column-check': ['gamma_m1', 'eta'],
  'en1993-rhs-bending-ltb': ['gamma_m1'],
  'en1993-rhs-capacity-compression': ['gamma_m1'],
  'en1993-rhs-interaction': ['gamma_m1'],
  'en1993-rhs-shear': ['eta'],
  'en1993-rhs-tension': ['gamma_m2'],
  'en1993-shear-resistance': ['eta'],
  'en1993-shs-beam-check': ['eta'],
  'en1993-shs-beam-column-check': ['gamma_m1', 'eta'],
  'en1993-shs-capacity-compression': ['gamma_m1'],
  'en1993-shs-interaction': ['gamma_m1'],
  'en1993-shs-shear': ['eta'],
  'en1993-shs-tension': ['gamma_m2'],
  'en1993-tee-split-from-i-capacity-compression': ['gamma_m1'],
  'en1993-tee-split-from-i-tension': ['gamma_m2'],
  'en1993-tension-resistance': ['gamma_m2'],
  'en1993-torsional-flexural-buckling': ['gamma_m1'],
  'en1993-unequal-leg-angle-capacity-compression': ['gamma_m1'],
  'en1993-unequal-leg-angle-compression-one-leg': ['gamma_m1'],
  'en1993-unequal-leg-angle-tension': ['gamma_m2'],
  'en1993-web-transverse-force': ['gamma_m1'],
  'en1993-welded-i-beam-check': ['gamma_m1', 'eta'],
  'en1993-welded-i-beam-column-check': ['gamma_m1', 'eta'],
  'en1993-welded-i-bending-ltb': ['gamma_m1'],
  'en1993-welded-i-compression': ['gamma_m1'],
  'en1993-welded-i-interaction': ['gamma_m1'],
  'en1993-welded-i-shear-web': ['gamma_m1', 'eta'],
  'en1993-welded-i-tension': ['gamma_m2'],
};

/**
 * Resolve Class 1 scalar NDPs for a specific EN 1993 report under the active basis.
 * UK NA to BS EN 1993-1-8 Table NA.1 retains γ_M2,conn = 1.25 for bolts and welds,
 * distinct from BS EN 1993-1-1 NA.2.15 cross-section tension γ_M2 = 1.1.
 */
export function resolveScalarNdpsForReport(
  reportId: string,
  basis: DesignBasisId,
): Readonly<Record<string, number>> {
  const base = DESIGN_BASES[basis].scalarNdps;
  if (basis === 'uk' && EN1993_CONNECTION_REPORT_IDS.has(reportId)) {
    return { ...base, gamma_m2: 1.25 };
  }
  return base;
}

/**
 * Return only the Class 1 scalar NDPs that are declared by `reportId` AND differ
 * numerically from CEN recommended values under `basis`.
 * Returns `{}` for `cen`, non-CEN reports (`uk-*`, `de-*`), geometry reports, and
 * unaffected CEN reports (e.g. properties, connections, fire, tolerances).
 */
export function resolveDifferingScalarNdpsForReport(
  reportId: string,
  basis: DesignBasisId,
): Readonly<Record<string, number>> {
  if (basis === 'cen') return {};
  const declaredKeys = CEN_REPORT_SCALAR_NDP_KEYS[reportId];
  if (!declaredKeys || declaredKeys.length === 0) return {};
  const cenNdps = resolveScalarNdpsForReport(reportId, 'cen');
  const targetNdps = resolveScalarNdpsForReport(reportId, basis);
  const diff: Record<string, number> = {};
  for (const key of declaredKeys) {
    const targetVal = targetNdps[key];
    const cenVal = cenNdps[key];
    if (
      targetVal !== undefined &&
      cenVal !== undefined &&
      Math.abs(targetVal - cenVal) > 1e-9
    ) {
      diff[key] = targetVal;
    }
  }
  return diff;
}

export function hasDifferingScalarNdpsForReport(
  reportId: string,
  basis: DesignBasisId,
): boolean {
  return (
    Object.keys(resolveDifferingScalarNdpsForReport(reportId, basis)).length > 0
  );
}

/**
 * True when a CEN report has either a Class 3 regional overlay or at least one
 * differing Class 1 scalar NDP under any non-CEN basis (`uk` or `de`).
 */
export function isCenReportAffectedByAnyBasis(reportId: string): boolean {
  if (UK_CLASS3_OVERLAY_BY_CEN_ID.has(reportId)) return true;
  return DESIGN_BASIS_ORDER.some(
    (basis) =>
      basis !== 'cen' && hasDifferingScalarNdpsForReport(reportId, basis),
  );
}

export type ReportRegionalStatus =
  | 'class3-overlay'
  | 'region-clause'
  | 'scalar-ndp'
  | 'none';

export function classifyReportRegionalStatus(
  reportId: string,
  basis: DesignBasisId,
): ReportRegionalStatus {
  if (basis === 'cen') return 'none';
  if (basis === 'uk' && UK_CLASS3_OVERLAY_BY_UK_ID.has(reportId)) {
    return 'class3-overlay';
  }
  if (REGION_ONLY_CLAUSE_JURISDICTION[reportId] === basis) {
    return 'region-clause';
  }
  if (hasDifferingScalarNdpsForReport(reportId, basis)) {
    return 'scalar-ndp';
  }
  return 'none';
}

export interface ActiveBasisNdpChip {
  readonly key: ScalarNdpKey;
  readonly label: string;
  readonly value: string;
  readonly custom: boolean;
}

export function formatBasisNdpChips(
  reportId: string,
  basis: DesignBasisId,
  explicitInputs?: Readonly<Record<string, string>>,
): readonly ActiveBasisNdpChip[] {
  const differing = resolveDifferingScalarNdpsForReport(reportId, basis);
  const out: ActiveBasisNdpChip[] = [];
  for (const key of SCALAR_NDP_TRACKED_KEYS) {
    const basisVal = differing[key];
    if (basisVal === undefined) continue;
    const rawOverride = explicitInputs?.[key]?.trim();
    const parsedOverride =
      rawOverride !== undefined && rawOverride !== ''
        ? Number(rawOverride)
        : undefined;
    const hasCustomOverride =
      parsedOverride !== undefined &&
      Number.isFinite(parsedOverride) &&
      Math.abs(parsedOverride - basisVal) > 1e-9;
    const resolvedNum = hasCustomOverride ? parsedOverride : basisVal;
    const formattedValue = Number.isInteger(resolvedNum)
      ? resolvedNum.toFixed(1)
      : String(resolvedNum);
    out.push({
      key,
      label: PARAMETER_FRIENDLY_LABELS[key] ?? key,
      value: formattedValue,
      custom: hasCustomOverride,
    });
  }
  return out;
}

export type TableModeId =
  | 'properties'
  | 'compression'
  | 'bending-ltb'
  | 'shear-web'
  | 'tension'
  | 'beam-check'
  | 'beam-column-check';

export interface TableModeMeta {
  readonly id: TableModeId;
  readonly label: string;
  readonly shortLabel: string;
  readonly description: string;
  readonly isSizing?: boolean;
  readonly utilizationKey?: string;
  readonly utilizationKeys?: readonly string[];
  readonly requiredAuxOutputs?: readonly string[];
}

export const TABLE_MODES: Readonly<Record<TableModeId, TableModeMeta>> = {
  properties: {
    id: 'properties',
    label: 'Gross Properties',
    shortLabel: 'Properties',
    description:
      'Nominal area, mass per metre, second moments of area, radii of gyration, section moduli, and torsional constants.',
  },
  compression: {
    id: 'compression',
    label: 'Compression & Buckling',
    shortLabel: 'Compression',
    description:
      'EN 1993-1-1 section classification, effective area, and flexural/torsional buckling resistance N_b,Rd.',
  },
  'bending-ltb': {
    id: 'bending-ltb',
    label: 'Bending & LTB',
    shortLabel: 'Bending & LTB',
    description:
      'Cross-section bending resistance M_c,Rd and lateral-torsional buckling resistance M_b,Rd.',
  },
  'shear-web': {
    id: 'shear-web',
    label: 'Shear & Web Transverse Force',
    shortLabel: 'Shear & Web',
    description:
      'Plastic shear resistance V_pl,Rd, shear utilization, high-shear factor, and web transverse force resistance F_Rd.',
  },
  tension: {
    id: 'tension',
    label: 'Axial Tension',
    shortLabel: 'Tension',
    description:
      'Gross plastic yielding N_pl,Rd and net-section ultimate fracture N_u,Rd tension resistance.',
  },
  'beam-check': {
    id: 'beam-check',
    label: 'ULS Beam Check',
    shortLabel: 'Beam',
    description:
      'Size every section in the series against applied moment, shear, and transverse force with automatic lightest-section selection.',
    isSizing: true,
    utilizationKey: 'governing_utilization',
    utilizationKeys: ['governing_utilization'],
    requiredAuxOutputs: [
      'web_slenderness_ratio',
      'shear_buckling_slenderness_limit',
      'section_class',
    ],
  },
  'beam-column-check': {
    id: 'beam-column-check',
    label: 'ULS Beam-Column Check',
    shortLabel: 'Beam-Column',
    description:
      'Size every section in the series under combined axial compression, biaxial bending, and shear per EN 1993-1-1 Cl. 6.3.3.',
    isSizing: true,
    utilizationKey: 'governing_utilization',
    utilizationKeys: ['governing_utilization'],
    requiredAuxOutputs: [
      'shear_utilization',
      'web_slenderness_ratio',
      'shear_buckling_slenderness_limit',
      'section_class',
    ],
  },
};

export function resolveTableModeMeta(
  mode: TableModeId,
  shape?: SectionShape,
): TableModeMeta {
  const base = TABLE_MODES[mode];
  if (mode === 'bending-ltb') {
    if (shape === 'chs' || shape === 'shs') {
      return {
        ...base,
        label: 'Bending Resistance',
        shortLabel: 'Bending',
        description:
          'Cross-section bending resistance M_c,Rd (closed circular and square hollow sections are not susceptible to LTB per Cl. 6.3.2.1(2)).',
      };
    }
    if (shape === 'ehs') {
      return {
        ...base,
        label: 'Bending Resistance',
        shortLabel: 'Bending',
        description:
          'Cross-section bending resistance M_c,Rd (excludes lateral-torsional buckling).',
      };
    }
  }
  if (
    mode === 'shear-web' &&
    (shape === 'chs' || shape === 'shs' || shape === 'rhs')
  ) {
    return {
      ...base,
      label: 'Shear Resistance',
      shortLabel: 'Shear',
      description:
        'Plastic shear resistance V_pl,Rd, shear utilization, and high-shear reduction factor ρ_V.',
    };
  }
  return base;
}

export const TABLE_MODE_ORDER: readonly TableModeId[] = [
  'properties',
  'compression',
  'bending-ltb',
  'shear-web',
  'tension',
  'beam-check',
  'beam-column-check',
];

export function isTableModeId(value: string): value is TableModeId {
  return (TABLE_MODE_ORDER as readonly string[]).includes(value);
}

export const SHAPE_MODE_REPORTS: Readonly<
  Record<SectionShape, Readonly<Partial<Record<TableModeId, string>>>>
> = {
  hot_rolled_i: {
    properties: 'en1993-hot-formed-i-section',
    compression: 'en1993-hot-formed-i-capacity-compression',
    'bending-ltb': 'en1993-hot-formed-i-bending-ltb',
    'shear-web': 'en1993-hot-formed-i-shear-web',
    tension: 'en1993-hot-formed-i-tension',
    'beam-check': 'en1993-hot-formed-i-beam-check',
    'beam-column-check': 'en1993-hot-formed-i-beam-column-check',
  },
  pfc: {
    properties: 'en1993-pfc',
    compression: 'en1993-pfc-capacity-compression',
    'bending-ltb': 'en1993-pfc-bending-ltb',
    'shear-web': 'en1993-pfc-shear-web',
    tension: 'en1993-pfc-tension',
    'beam-check': 'en1993-pfc-beam-check',
    'beam-column-check': 'en1993-pfc-beam-column-check',
  },
  chs: {
    properties: 'en1993-chs',
    compression: 'en1993-chs-capacity-compression',
    'bending-ltb': 'en1993-chs-bending-ltb',
    'shear-web': 'en1993-chs-shear',
    tension: 'en1993-chs-tension',
    'beam-check': 'en1993-chs-beam-check',
    'beam-column-check': 'en1993-chs-beam-column-check',
  },
  shs: {
    properties: 'en1993-shs',
    compression: 'en1993-shs-capacity-compression',
    'bending-ltb': 'en1993-shs-bending-ltb',
    'shear-web': 'en1993-shs-shear',
    tension: 'en1993-shs-tension',
    'beam-check': 'en1993-shs-beam-check',
    'beam-column-check': 'en1993-shs-beam-column-check',
  },
  rhs: {
    properties: 'en1993-rhs',
    compression: 'en1993-rhs-capacity-compression',
    'bending-ltb': 'en1993-rhs-bending-ltb',
    'shear-web': 'en1993-rhs-shear',
    tension: 'en1993-rhs-tension',
    'beam-check': 'en1993-rhs-beam-check',
    'beam-column-check': 'en1993-rhs-beam-column-check',
  },
  ehs: {
    properties: 'en1993-ehs',
    compression: 'en1993-ehs-capacity-compression',
    'bending-ltb': 'en1993-ehs-bending',
    tension: 'en1993-ehs-tension',
  },
  tee_split_from_i: {
    properties: 'en1993-tee-split-from-i',
    compression: 'en1993-tee-split-from-i-capacity-compression',
    tension: 'en1993-tee-split-from-i-tension',
  },
  equal_leg_angle: {
    properties: 'en1993-equal-leg-angle',
    compression: 'en1993-equal-leg-angle-capacity-compression',
    tension: 'en1993-equal-leg-angle-tension',
  },
  unequal_angle: {
    properties: 'en1993-unequal-leg-angle',
    compression: 'en1993-unequal-leg-angle-capacity-compression',
    tension: 'en1993-unequal-leg-angle-tension',
  },
};

export type UkOverlayProfileKey = 'hot-rolled-i' | 'welded-i' | 'pfc' | 'rhs';
export type UkOverlayCalcSlug =
  'bending-ltb' | 'interaction' | 'beam-check' | 'beam-column-check';

export interface Class3UkOverlayPair {
  readonly profileKey: UkOverlayProfileKey;
  readonly calcSlug: UkOverlayCalcSlug;
  readonly cenReportId: string;
  readonly ukReportId: string;
}

/** Complete 16-entry Class 3 UK National Annex overlay map covering all 4 LTB-affected profiles × 4 checks. */
export const UK_CLASS3_OVERLAY_PAIRS: readonly Class3UkOverlayPair[] = [
  {
    profileKey: 'hot-rolled-i',
    calcSlug: 'bending-ltb',
    cenReportId: 'en1993-hot-formed-i-bending-ltb',
    ukReportId: 'uk-en1993-hot-rolled-i-bending-ltb',
  },
  {
    profileKey: 'hot-rolled-i',
    calcSlug: 'interaction',
    cenReportId: 'en1993-hot-formed-i-interaction',
    ukReportId: 'uk-en1993-hot-rolled-i-interaction',
  },
  {
    profileKey: 'hot-rolled-i',
    calcSlug: 'beam-check',
    cenReportId: 'en1993-hot-formed-i-beam-check',
    ukReportId: 'uk-en1993-hot-rolled-i-beam-check',
  },
  {
    profileKey: 'hot-rolled-i',
    calcSlug: 'beam-column-check',
    cenReportId: 'en1993-hot-formed-i-beam-column-check',
    ukReportId: 'uk-en1993-hot-rolled-i-beam-column-check',
  },
  {
    profileKey: 'welded-i',
    calcSlug: 'bending-ltb',
    cenReportId: 'en1993-welded-i-bending-ltb',
    ukReportId: 'uk-en1993-welded-i-bending-ltb',
  },
  {
    profileKey: 'welded-i',
    calcSlug: 'interaction',
    cenReportId: 'en1993-welded-i-interaction',
    ukReportId: 'uk-en1993-welded-i-interaction',
  },
  {
    profileKey: 'welded-i',
    calcSlug: 'beam-check',
    cenReportId: 'en1993-welded-i-beam-check',
    ukReportId: 'uk-en1993-welded-i-beam-check',
  },
  {
    profileKey: 'welded-i',
    calcSlug: 'beam-column-check',
    cenReportId: 'en1993-welded-i-beam-column-check',
    ukReportId: 'uk-en1993-welded-i-beam-column-check',
  },
  {
    profileKey: 'pfc',
    calcSlug: 'bending-ltb',
    cenReportId: 'en1993-pfc-bending-ltb',
    ukReportId: 'uk-en1993-pfc-bending-ltb',
  },
  {
    profileKey: 'pfc',
    calcSlug: 'interaction',
    cenReportId: 'en1993-pfc-interaction',
    ukReportId: 'uk-en1993-pfc-interaction',
  },
  {
    profileKey: 'pfc',
    calcSlug: 'beam-check',
    cenReportId: 'en1993-pfc-beam-check',
    ukReportId: 'uk-en1993-pfc-beam-check',
  },
  {
    profileKey: 'pfc',
    calcSlug: 'beam-column-check',
    cenReportId: 'en1993-pfc-beam-column-check',
    ukReportId: 'uk-en1993-pfc-beam-column-check',
  },
  {
    profileKey: 'rhs',
    calcSlug: 'bending-ltb',
    cenReportId: 'en1993-rhs-bending-ltb',
    ukReportId: 'uk-en1993-rhs-bending-ltb',
  },
  {
    profileKey: 'rhs',
    calcSlug: 'interaction',
    cenReportId: 'en1993-rhs-interaction',
    ukReportId: 'uk-en1993-rhs-interaction',
  },
  {
    profileKey: 'rhs',
    calcSlug: 'beam-check',
    cenReportId: 'en1993-rhs-beam-check',
    ukReportId: 'uk-en1993-rhs-beam-check',
  },
  {
    profileKey: 'rhs',
    calcSlug: 'beam-column-check',
    cenReportId: 'en1993-rhs-beam-column-check',
    ukReportId: 'uk-en1993-rhs-beam-column-check',
  },
];

export const UK_CLASS3_OVERLAY_BY_PROFILE_SLUG: ReadonlyMap<
  string,
  Class3UkOverlayPair
> = new Map(
  UK_CLASS3_OVERLAY_PAIRS.map((pair) => [
    `${pair.profileKey}:${pair.calcSlug}`,
    pair,
  ]),
);

export const UK_CLASS3_OVERLAY_BY_CEN_ID: ReadonlyMap<
  string,
  Class3UkOverlayPair
> = new Map(UK_CLASS3_OVERLAY_PAIRS.map((pair) => [pair.cenReportId, pair]));

export const UK_CLASS3_OVERLAY_BY_UK_ID: ReadonlyMap<
  string,
  Class3UkOverlayPair
> = new Map(UK_CLASS3_OVERLAY_PAIRS.map((pair) => [pair.ukReportId, pair]));

export const REGION_ONLY_CLAUSE_JURISDICTION: Readonly<
  Record<string, DesignBasisId>
> = {
  'uk-en1993-national-annex': 'uk',
  'uk-en1993-ltb-curves': 'uk',
  'de-en1993-national-annex': 'de',
};

export function getUkOverlayByProfileSlug(
  profileKey: string,
  calcSlug: string,
): Class3UkOverlayPair | undefined {
  return UK_CLASS3_OVERLAY_BY_PROFILE_SLUG.get(`${profileKey}:${calcSlug}`);
}

export function getUkOverlayForCenReport(
  cenReportId: string,
): string | undefined {
  return UK_CLASS3_OVERLAY_BY_CEN_ID.get(cenReportId)?.ukReportId;
}

export function getCenPeerForUkReport(ukReportId: string): string | undefined {
  return UK_CLASS3_OVERLAY_BY_UK_ID.get(ukReportId)?.cenReportId;
}

export function resolveReportIdForRegion(
  reportId: string,
  region: DesignBasisId,
): string {
  if (region === 'uk') {
    return UK_CLASS3_OVERLAY_BY_CEN_ID.get(reportId)?.ukReportId ?? reportId;
  }
  return UK_CLASS3_OVERLAY_BY_UK_ID.get(reportId)?.cenReportId ?? reportId;
}

const SHAPE_TO_UK_PROFILE_KEY: Readonly<
  Partial<Record<SectionShape, UkOverlayProfileKey>>
> = {
  hot_rolled_i: 'hot-rolled-i',
  pfc: 'pfc',
  rhs: 'rhs',
};

export const UK_OVERLAY_SHAPE_MODE_REPORTS: Readonly<
  Partial<Record<SectionShape, Readonly<Partial<Record<TableModeId, string>>>>>
> = Object.fromEntries(
  (
    Object.entries(SHAPE_TO_UK_PROFILE_KEY) as [
      SectionShape,
      UkOverlayProfileKey,
    ][]
  ).map(([shape, profileKey]) => [
    shape,
    Object.fromEntries(
      (['bending-ltb', 'beam-check', 'beam-column-check'] as const)
        .map((mode) => [
          mode,
          UK_CLASS3_OVERLAY_BY_PROFILE_SLUG.get(`${profileKey}:${mode}`)
            ?.ukReportId,
        ])
        .filter((entry): entry is [TableModeId, string] => Boolean(entry[1])),
    ),
  ]),
);

export interface SeriesGroupMeta {
  readonly label: string;
  readonly ids: readonly SectionSeriesId[];
}

export const SERIES_GROUPS: readonly SeriesGroupMeta[] = [
  {
    label: 'European I & H',
    ids: ['ipe', 'hea', 'heb', 'hem', 'upe'],
  },
  {
    label: 'UK Open Sections',
    ids: ['ub', 'uc', 'ubp', 'pfc'],
  },
  {
    label: 'Hollow Sections',
    ids: ['shs-hf', 'shs-cf', 'rhs-hf', 'rhs-cf', 'chs-hf', 'chs-cf', 'ehs-hf'],
  },
  {
    label: 'Angles & Tees',
    ids: ['equal-angle', 'unequal-angle', 'tee-ub', 'tee-uc'],
  },
];

const SERIES_GROUP_ORDER_BY_BASIS: Readonly<
  Record<DesignBasisId, readonly string[]>
> = {
  cen: [
    'European I & H',
    'UK Open Sections',
    'Hollow Sections',
    'Angles & Tees',
  ],
  uk: [
    'UK Open Sections',
    'Hollow Sections',
    'Angles & Tees',
    'European I & H',
  ],
  de: [
    'European I & H',
    'Hollow Sections',
    'Angles & Tees',
    'UK Open Sections',
  ],
};

export function orderSeriesGroupsForBasis(
  basis: DesignBasisId,
): readonly SeriesGroupMeta[] {
  const order = SERIES_GROUP_ORDER_BY_BASIS[basis];
  const byLabel = new Map(SERIES_GROUPS.map((group) => [group.label, group]));
  const ordered: SeriesGroupMeta[] = [];
  for (const label of order) {
    const group = byLabel.get(label);
    if (group) ordered.push(group);
  }
  for (const group of SERIES_GROUPS) {
    if (!ordered.includes(group)) ordered.push(group);
  }
  return ordered;
}

/**
 * Whether a standard steel section series belongs to the primary regional catalog
 * for `basis`:
 * - `cen`: all 20 EN series
 * - `uk`: 15 UK-available series (`regions` includes `'uk'`, excluding continental-only IPE/HEA/HEB/HEM/UPE)
 * - `de`: 14 continental EU/DIN-primary series (`regions[0] === 'eu'`, excluding UK-primary UB/UC/UBP/PFC/UB-UC Tees)
 */
export function isSeriesPrimaryForBasis(
  series: { readonly regions: readonly SectionRegion[] },
  basis: DesignBasisId,
): boolean {
  if (basis === 'uk') return series.regions.includes('uk');
  if (basis === 'de') return series.regions[0] === 'eu';
  return true;
}

/**
 * Map a section series ID to its equivalent series in `basis` when switching
 * Region in Series Tables (e.g. IPE/HEA/HEB/HEM <-> UB, UPE <-> PFC).
 */
export function resolveSeriesForBasis(
  seriesId: SectionSeriesId,
  basis: DesignBasisId,
): SectionSeriesId {
  if (basis === 'cen') return seriesId;
  if (basis === 'uk') {
    if (
      seriesId === 'ipe' ||
      seriesId === 'hea' ||
      seriesId === 'heb' ||
      seriesId === 'hem'
    ) {
      return 'ub';
    }
    if (seriesId === 'upe') {
      return 'pfc';
    }
    return seriesId;
  }
  // DE · DIN EN 1993 NA
  if (
    seriesId === 'ub' ||
    seriesId === 'uc' ||
    seriesId === 'ubp' ||
    seriesId === 'tee-ub' ||
    seriesId === 'tee-uc'
  ) {
    return 'ipe';
  }
  if (seriesId === 'pfc') {
    return 'upe';
  }
  return seriesId;
}

/**
 * Order compatible section series so the active design basis's primary profiles
 * appear first (e.g. UB/UC/UBP before IPE/HEA/HEB/HEM and PFC before UPE under UK NA).
 */
export function orderCompatibleSeriesForBasis<
  T extends { readonly regions: readonly SectionRegion[] },
>(series: readonly T[], basis: DesignBasisId): readonly T[] {
  if (basis !== 'uk') return series;
  const ukPrimary: T[] = [];
  const rest: T[] = [];
  for (const item of series) {
    if (item.regions[0] === 'uk') {
      ukPrimary.push(item);
    } else {
      rest.push(item);
    }
  }
  return [...ukPrimary, ...rest];
}

/**
 * Filter compatible section series to the active design basis's regional catalog,
 * falling back to all compatible series if the catalog has no primary series for
 * that shape in the selected region (e.g. split tees under DE).
 */
export function filterCompatibleSeriesForBasis<
  T extends { readonly regions: readonly SectionRegion[] },
>(series: readonly T[], basis: DesignBasisId): readonly T[] {
  const ordered = orderCompatibleSeriesForBasis(series, basis);
  if (basis === 'cen') return ordered;
  const regional = ordered.filter((item) =>
    isSeriesPrimaryForBasis(item, basis),
  );
  return regional.length > 0 ? regional : ordered;
}

export const QUICK_SERIES_IDS: readonly SectionSeriesId[] = [
  'ipe',
  'hea',
  'heb',
  'hem',
  'upe',
  'ub',
  'uc',
  'pfc',
  'chs-hf',
  'shs-hf',
  'rhs-hf',
];

export interface TableColumnSpec {
  readonly key: string;
  readonly label: string;
  readonly unit: string;
  readonly scale?: number;
  readonly decimals?: number;
  readonly kind?: 'number' | 'class' | 'utilization';
}

const MODE_CANDIDATE_COLUMNS: Readonly<
  Record<TableModeId, readonly TableColumnSpec[]>
> = {
  properties: [
    { key: 'area', label: 'A', unit: 'cm²', scale: 1e-2, decimals: 1 },
    {
      key: 'second_moment_y',
      label: 'I_y',
      unit: 'cm⁴',
      scale: 1e-4,
      decimals: 0,
    },
    {
      key: 'second_moment_z',
      label: 'I_z',
      unit: 'cm⁴',
      scale: 1e-4,
      decimals: 0,
    },
    {
      key: 'second_moment_u',
      label: 'I_u',
      unit: 'cm⁴',
      scale: 1e-4,
      decimals: 1,
    },
    {
      key: 'second_moment_v',
      label: 'I_v',
      unit: 'cm⁴',
      scale: 1e-4,
      decimals: 1,
    },
    { key: 'radius_of_gyration_y', label: 'i_y', unit: 'mm', decimals: 1 },
    { key: 'radius_of_gyration_z', label: 'i_z', unit: 'mm', decimals: 1 },
    { key: 'radius_of_gyration_u', label: 'i_u', unit: 'mm', decimals: 1 },
    { key: 'radius_of_gyration_v', label: 'i_v', unit: 'mm', decimals: 1 },
    {
      key: 'elastic_modulus_y',
      label: 'W_el,y',
      unit: 'cm³',
      scale: 1e-3,
      decimals: 1,
    },
    {
      key: 'plastic_modulus_y',
      label: 'W_pl,y',
      unit: 'cm³',
      scale: 1e-3,
      decimals: 1,
    },
    {
      key: 'elastic_modulus_u',
      label: 'W_el,u',
      unit: 'cm³',
      scale: 1e-3,
      decimals: 1,
    },
    {
      key: 'elastic_modulus_v',
      label: 'W_el,v',
      unit: 'cm³',
      scale: 1e-3,
      decimals: 1,
    },
    {
      key: 'torsional_constant',
      label: 'I_T',
      unit: 'cm⁴',
      scale: 1e-4,
      decimals: 1,
    },
    {
      key: 'shear_area_z',
      label: 'A_v,z',
      unit: 'cm²',
      scale: 1e-2,
      decimals: 1,
    },
  ],
  compression: [
    {
      key: 'section_class',
      label: 'Class',
      unit: '-',
      decimals: 0,
      kind: 'class',
    },
    {
      key: 'governing_yield_strength',
      label: 'f_y',
      unit: 'N/mm²',
      decimals: 0,
    },
    { key: 'yield_strength', label: 'f_y', unit: 'N/mm²', decimals: 0 },
    {
      key: 'effective_area',
      label: 'A_eff',
      unit: 'cm²',
      scale: 1e-2,
      decimals: 1,
    },
    { key: 'compression_resistance', label: 'N_c,Rd', unit: 'kN', decimals: 1 },
    {
      key: 'buckling_resistance_y',
      label: 'N_b,y,Rd',
      unit: 'kN',
      decimals: 1,
    },
    {
      key: 'buckling_resistance_z',
      label: 'N_b,z,Rd',
      unit: 'kN',
      decimals: 1,
    },
    {
      key: 'buckling_resistance_v',
      label: 'N_b,v,Rd',
      unit: 'kN',
      decimals: 1,
    },
    {
      key: 'flexural_buckling_resistance',
      label: 'N_b,flex,Rd',
      unit: 'kN',
      decimals: 1,
    },
    {
      key: 'governing_buckling_resistance',
      label: 'N_b,Rd',
      unit: 'kN',
      decimals: 1,
    },
    {
      key: 'governing_compression_resistance',
      label: 'N_b,Rd',
      unit: 'kN',
      decimals: 1,
    },
  ],
  'bending-ltb': [
    {
      key: 'section_class',
      label: 'Class',
      unit: '-',
      decimals: 0,
      kind: 'class',
    },
    {
      key: 'governing_yield_strength',
      label: 'f_y',
      unit: 'N/mm²',
      decimals: 0,
    },
    { key: 'yield_strength', label: 'f_y', unit: 'N/mm²', decimals: 0 },
    {
      key: 'governing_section_modulus',
      label: 'W_gov',
      unit: 'cm³',
      scale: 1e-3,
      decimals: 1,
    },
    { key: 'bending_resistance', label: 'M_c,Rd', unit: 'kNm', decimals: 1 },
    { key: 'elastic_critical_moment', label: 'M_cr', unit: 'kNm', decimals: 1 },
    { key: 'ltb_reduction_factor', label: 'χ_LT', unit: '-', decimals: 3 },
    {
      key: 'modified_ltb_reduction_factor',
      label: 'χ_LT,mod',
      unit: '-',
      decimals: 3,
    },
    {
      key: 'buckling_moment_resistance',
      label: 'M_b,Rd',
      unit: 'kNm',
      decimals: 1,
    },
    {
      key: 'governing_bending_resistance',
      label: 'M_gov,Rd',
      unit: 'kNm',
      decimals: 1,
    },
  ],
  'shear-web': [
    {
      key: 'shear_area_z',
      label: 'A_v,z',
      unit: 'cm²',
      scale: 1e-2,
      decimals: 1,
    },
    {
      key: 'plastic_shear_resistance',
      label: 'V_pl,Rd',
      unit: 'kN',
      decimals: 1,
    },
    {
      key: 'shear_utilization',
      label: 'η_V',
      unit: '-',
      decimals: 2,
      kind: 'utilization',
    },
    {
      key: 'high_shear_reduction_factor',
      label: 'ρ_V',
      unit: '-',
      decimals: 3,
    },
    {
      key: 'transverse_force_resistance',
      label: 'F_Rd',
      unit: 'kN',
      decimals: 1,
    },
  ],
  tension: [
    { key: 'area', label: 'A', unit: 'cm²', scale: 1e-2, decimals: 1 },
    { key: 'net_area', label: 'A_net', unit: 'cm²', scale: 1e-2, decimals: 1 },
    {
      key: 'governing_yield_strength',
      label: 'f_y',
      unit: 'N/mm²',
      decimals: 0,
    },
    { key: 'yield_strength', label: 'f_y', unit: 'N/mm²', decimals: 0 },
    {
      key: 'plastic_tension_resistance',
      label: 'N_pl,Rd',
      unit: 'kN',
      decimals: 1,
    },
    {
      key: 'ultimate_tension_resistance',
      label: 'N_u,Rd',
      unit: 'kN',
      decimals: 1,
    },
    {
      key: 'single_leg_ultimate_resistance',
      label: 'N_u,1leg,Rd',
      unit: 'kN',
      decimals: 1,
    },
    { key: 'tension_resistance', label: 'N_t,Rd', unit: 'kN', decimals: 1 },
  ],
  'beam-check': [
    {
      key: 'section_class',
      label: 'Class',
      unit: '-',
      decimals: 0,
      kind: 'class',
    },
    {
      key: 'plastic_shear_resistance',
      label: 'V_pl,Rd',
      unit: 'kN',
      decimals: 1,
    },
    {
      key: 'governing_bending_resistance',
      label: 'M_b,Rd',
      unit: 'kNm',
      decimals: 1,
    },
    {
      key: 'transverse_force_resistance',
      label: 'F_Rd',
      unit: 'kN',
      decimals: 1,
    },
    {
      key: 'shear_utilization',
      label: 'η_V',
      unit: '-',
      decimals: 2,
      kind: 'utilization',
    },
    {
      key: 'bending_utilization',
      label: 'η_M',
      unit: '-',
      decimals: 2,
      kind: 'utilization',
    },
    {
      key: 'ltb_utilization',
      label: 'η_LT',
      unit: '-',
      decimals: 2,
      kind: 'utilization',
    },
    {
      key: 'web_transverse_force_utilization',
      label: 'η_F',
      unit: '-',
      decimals: 2,
      kind: 'utilization',
    },
    {
      key: 'governing_utilization',
      label: 'η_max',
      unit: '-',
      decimals: 2,
      kind: 'utilization',
    },
  ],
  'beam-column-check': [
    {
      key: 'section_class',
      label: 'Class',
      unit: '-',
      decimals: 0,
      kind: 'class',
    },
    {
      key: 'governing_buckling_resistance',
      label: 'N_b,Rd',
      unit: 'kN',
      decimals: 1,
    },
    {
      key: 'active_bending_resistance',
      label: 'M_b,Rd',
      unit: 'kNm',
      decimals: 1,
    },
    {
      key: 'compression_utilization',
      label: 'η_N',
      unit: '-',
      decimals: 2,
      kind: 'utilization',
    },
    {
      key: 'shear_utilization',
      label: 'η_V',
      unit: '-',
      decimals: 2,
      kind: 'utilization',
    },
    {
      key: 'bending_utilization',
      label: 'η_M',
      unit: '-',
      decimals: 2,
      kind: 'utilization',
    },
    {
      key: 'member_interaction_utilization_6_61',
      label: 'η_6.61',
      unit: '-',
      decimals: 2,
      kind: 'utilization',
    },
    {
      key: 'member_interaction_utilization_6_62',
      label: 'η_6.62',
      unit: '-',
      decimals: 2,
      kind: 'utilization',
    },
    {
      key: 'governing_utilization',
      label: 'η_max',
      unit: '-',
      decimals: 2,
      kind: 'utilization',
    },
  ],
};

const MODE_PARAMETER_KEYS: Readonly<Record<TableModeId, readonly string[]>> = {
  properties: [],
  compression: [
    'steel_grade',
    'buckling_length_y',
    'buckling_length_z',
    'buckling_length',
    'buckling_length_u',
    'buckling_length_v',
    'buckling_length_t',
  ],
  'bending-ltb': [
    'steel_grade',
    'buckling_length_lt',
    'moment_factor_c1',
    'ltb_method',
    'moment_modification_kc',
    'bending_axis',
  ],
  'shear-web': ['steel_grade', 'applied_shear', 'stiff_bearing_length'],
  tension: [
    'steel_grade',
    'net_area_ratio',
    'connected_leg',
    'bolt_count',
    'hole_diameter',
    'edge_distance_e2',
    'bolt_pitch_p1',
  ],
  'beam-check': [
    'applied_moment_y',
    'applied_shear',
    'applied_transverse_force',
    'buckling_length_lt',
    'moment_factor_c1',
    'ltb_method',
    'moment_modification_kc',
    'steel_grade',
  ],
  'beam-column-check': [
    'applied_axial_force',
    'applied_moment_y',
    'applied_moment_z',
    'applied_shear',
    'buckling_length_y',
    'buckling_length_z',
    'buckling_length_lt',
    'moment_factor_c1',
    'ltb_method',
    'moment_modification_kc',
    'steel_grade',
  ],
};

export const PARAMETER_FRIENDLY_LABELS: Readonly<Record<string, string>> = {
  steel_grade: 'Steel Grade',
  buckling_length_y: 'L_cr,y',
  buckling_length_z: 'L_cr,z',
  buckling_length: 'L_cr',
  buckling_length_u: 'L_cr,u',
  buckling_length_v: 'L_cr,v',
  buckling_length_t: 'L_cr,T',
  buckling_length_lt: 'L_LT',
  moment_factor_c1: 'C_1',
  ltb_method: 'LTB Method',
  moment_modification_kc: 'k_c',
  bending_axis: 'Bending Axis',
  applied_moment_y: 'M_y,Ed',
  applied_moment_z: 'M_z,Ed',
  applied_shear: 'V_Ed',
  applied_axial_force: 'N_Ed',
  applied_transverse_force: 'F_Ed',
  stiff_bearing_length: 's_s',
  net_area_ratio: 'A_net / A',
  connected_leg: 'Connected Leg',
  bolt_count: 'Bolts',
  hole_diameter: 'd_0',
  edge_distance_e2: 'e_2',
  bolt_pitch_p1: 'p_1',
  gamma_m0: 'γ_M0',
  gamma_m1: 'γ_M1',
  gamma_m2: 'γ_M2',
  eta: 'η',
};

const MODE_DEFAULT_OVERRIDES: Readonly<
  Partial<Record<TableModeId, Readonly<Record<string, number>>>>
> = {
  compression: {
    steel_grade: 355,
    buckling_length_y: 4000,
    buckling_length_z: 4000,
    buckling_length: 4000,
    buckling_length_t: 4000,
    buckling_length_u: 2000,
    buckling_length_v: 2000,
  },
  'bending-ltb': {
    steel_grade: 355,
    buckling_length_lt: 4000,
    moment_factor_c1: 1.0,
  },
  'beam-check': {
    steel_grade: 355,
    buckling_length_lt: 4000,
    moment_factor_c1: 1.0,
  },
  'beam-column-check': {
    steel_grade: 355,
    buckling_length_y: 4000,
    buckling_length_z: 4000,
    buckling_length_lt: 4000,
  },
};

const SHAPE_MODE_DEFAULT_OVERRIDES: Readonly<
  Partial<
    Record<
      SectionShape,
      Readonly<Partial<Record<TableModeId, Readonly<Record<string, number>>>>>
    >
  >
> = {
  equal_leg_angle: {
    compression: {
      buckling_length_y: 2000,
      buckling_length_u: 2000,
      buckling_length_v: 2000,
      buckling_length_t: 2000,
    },
    tension: {
      hole_diameter: 14,
      edge_distance_e2: 15,
      bolt_pitch_p1: 50,
    },
  },
  unequal_angle: {
    compression: {
      buckling_length_y: 2000,
      buckling_length_z: 2000,
      buckling_length_u: 2000,
      buckling_length_v: 2000,
      buckling_length_t: 2000,
    },
  },
};

export function getSupportedModesForShape(
  shape: SectionShape,
): readonly TableModeMeta[] {
  const mapping = SHAPE_MODE_REPORTS[shape];
  return TABLE_MODE_ORDER.filter((mode) => Boolean(mapping[mode])).map((mode) =>
    resolveTableModeMeta(mode, shape),
  );
}

export function getReportIdForShapeMode(
  shape: SectionShape,
  mode: TableModeId,
  basis: DesignBasisId = 'cen',
): string | undefined {
  if (basis === 'uk') {
    const ukOverlay = UK_OVERLAY_SHAPE_MODE_REPORTS[shape]?.[mode];
    if (ukOverlay) return ukOverlay;
  }
  return SHAPE_MODE_REPORTS[shape][mode];
}

export function getPropertiesReportIdForShape(
  shape: SectionShape,
): string | undefined {
  return SHAPE_MODE_REPORTS[shape].properties;
}

export function resolveModeForReportId(
  shape: SectionShape,
  reportId: string | undefined,
): TableModeId {
  if (reportId) {
    const cenMapping = SHAPE_MODE_REPORTS[shape];
    const ukMapping = UK_OVERLAY_SHAPE_MODE_REPORTS[shape];
    for (const mode of TABLE_MODE_ORDER) {
      if (cenMapping[mode] === reportId || ukMapping?.[mode] === reportId) {
        return mode;
      }
    }
  }
  const supported = getSupportedModesForShape(shape);
  return supported[0]?.id ?? 'properties';
}

export function deriveUkMomentModificationKc(momentFactorC1: number): number {
  return Number((1 / Math.sqrt(momentFactorC1)).toFixed(6));
}

export function resolveEffectiveFixedInputs(options: {
  readonly basis: DesignBasisId;
  readonly definition: Pick<CalculationDefinition, 'inputs'>;
  readonly params: Readonly<Record<string, number>>;
  readonly userOverriddenKeys?: ReadonlySet<string>;
}): Record<string, number> {
  const { basis, definition, params, userOverriddenKeys } = options;
  const declared = new Set(definition.inputs.map((item) => item.name));
  const defaultsByName = new Map(
    definition.inputs.map((item) => [item.name, item.default]),
  );

  const effective: Record<string, number> = {};

  for (const [key, value] of Object.entries(DESIGN_BASES[basis].scalarNdps)) {
    if (declared.has(key) && Number.isFinite(value)) {
      effective[key] = value;
    }
  }

  for (const [key, value] of Object.entries(params)) {
    if (declared.has(key) && Number.isFinite(value)) {
      effective[key] = value;
    }
  }

  if (
    declared.has('moment_modification_kc') &&
    !userOverriddenKeys?.has('moment_modification_kc')
  ) {
    const ltbMethod = effective.ltb_method ?? defaultsByName.get('ltb_method');
    const c1 =
      effective.moment_factor_c1 ?? defaultsByName.get('moment_factor_c1');
    if (
      basis === 'uk' &&
      ltbMethod === 1 &&
      typeof c1 === 'number' &&
      Number.isFinite(c1) &&
      c1 > 1
    ) {
      effective.moment_modification_kc = deriveUkMomentModificationKc(c1);
    } else {
      const defaultKc = defaultsByName.get('moment_modification_kc');
      if (typeof defaultKc === 'number' && Number.isFinite(defaultKc)) {
        effective.moment_modification_kc = defaultKc;
      }
    }
  }

  return effective;
}

export function formatActiveNdpSummary(
  basis: DesignBasisId,
  effectiveInputs: Readonly<Record<string, number>>,
): readonly {
  readonly key: string;
  readonly label: string;
  readonly value: string;
}[] {
  const keys = Object.keys(DESIGN_BASES[basis].scalarNdps);
  const out: {
    readonly key: string;
    readonly label: string;
    readonly value: string;
  }[] = [];
  for (const key of keys) {
    const val = effectiveInputs[key];
    if (val === undefined || !Number.isFinite(val)) continue;
    out.push({
      key,
      label: PARAMETER_FRIENDLY_LABELS[key] ?? key,
      value: String(val),
    });
  }
  return out;
}

export function resolveTableColumns(
  mode: TableModeId,
  definition: CalculationDefinition,
): readonly TableColumnSpec[] {
  const outputNames = new Set(definition.outputs.map((item) => item.name));
  const candidates = MODE_CANDIDATE_COLUMNS[mode];
  const matched = candidates.filter((col) => outputNames.has(col.key));
  if (matched.length > 0) return matched;
  return definition.outputs.slice(0, 8).map((out) => ({
    key: out.name,
    label: out.glyph || out.name,
    unit: out.unit || '-',
    decimals: 2,
  }));
}

export function resolveBatchOutputKeys(
  mode: TableModeId,
  definition: CalculationDefinition,
  columns?: readonly TableColumnSpec[],
): readonly string[] {
  const outputNames = new Set(definition.outputs.map((item) => item.name));
  const resolvedColumns = columns ?? resolveTableColumns(mode, definition);
  const keys: string[] = [];
  const seen = new Set<string>();
  const addIfDeclared = (key: string) => {
    if (outputNames.has(key) && !seen.has(key)) {
      seen.add(key);
      keys.push(key);
    }
  };

  for (const col of resolvedColumns) {
    addIfDeclared(col.key);
  }
  if (mode === 'properties') {
    addIfDeclared('mass_per_metre');
  }
  const meta = TABLE_MODES[mode];
  if (meta.utilizationKey) {
    addIfDeclared(meta.utilizationKey);
  }
  for (const key of meta.utilizationKeys ?? []) {
    addIfDeclared(key);
  }
  for (const key of meta.requiredAuxOutputs ?? []) {
    addIfDeclared(key);
  }
  return keys;
}

export interface TableParameterControl {
  readonly name: string;
  readonly label: string;
  readonly unit: string;
  readonly numericType: 'int' | 'float';
  readonly defaultValue: number;
  readonly choices?: readonly {
    readonly value: number;
    readonly label?: string;
  }[];
  readonly min?: number;
  readonly max?: number;
}

export function resolveParameterControls(
  mode: TableModeId,
  definition: CalculationDefinition,
  shape?: SectionShape,
): readonly TableParameterControl[] {
  const desired = MODE_PARAMETER_KEYS[mode];
  const byName = new Map(definition.inputs.map((input) => [input.name, input]));
  const overrides: Readonly<Record<string, number>> = {
    ...(MODE_DEFAULT_OVERRIDES[mode] ?? {}),
    ...(shape ? (SHAPE_MODE_DEFAULT_OVERRIDES[shape]?.[mode] ?? {}) : {}),
  };
  const controls: TableParameterControl[] = [];

  for (const name of desired) {
    const input = byName.get(name);
    if (!input) continue;
    let defaultValue = input.default ?? 0;
    const override = overrides[name];
    if (override !== undefined) {
      const choiceOk =
        !input.choices ||
        input.choices.length === 0 ||
        input.choices.some((c) => c.value === override);
      const minOk =
        (input.bounds?.gt === undefined || override > input.bounds.gt) &&
        (input.bounds?.ge === undefined || override >= input.bounds.ge);
      const maxOk =
        (input.bounds?.lt === undefined || override < input.bounds.lt) &&
        (input.bounds?.le === undefined || override <= input.bounds.le);
      if (choiceOk && minOk && maxOk) {
        defaultValue = override;
      }
    }
    controls.push({
      name: input.name,
      label: PARAMETER_FRIENDLY_LABELS[input.name] ?? input.description,
      unit: input.unit,
      numericType: input.numericType,
      defaultValue,
      choices: input.choices,
      min: input.bounds?.ge ?? input.bounds?.gt,
      max: input.bounds?.le ?? input.bounds?.lt,
    });
  }
  return controls;
}

export function formatScaledValue(
  raw: number | undefined,
  column: Pick<TableColumnSpec, 'scale' | 'decimals' | 'kind'>,
): string {
  if (raw === undefined || !Number.isFinite(raw)) return '—';
  const scaled = column.scale ? raw * column.scale : raw;
  if (column.kind === 'class') {
    return String(Math.round(scaled));
  }
  const decimals = column.decimals ?? 2;
  return scaled.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function scaleColumnNumber(
  raw: number | undefined,
  column: Pick<TableColumnSpec, 'scale'>,
): number | undefined {
  if (raw === undefined || !Number.isFinite(raw)) return undefined;
  return column.scale ? raw * column.scale : raw;
}
