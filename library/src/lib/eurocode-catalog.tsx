import type {
  CalculationDefinition,
  CatalogReportSummary,
} from '@cs-object/core';
import type {
  WorkspaceNavGroup,
  WorkspaceNavItem,
  WorkspaceNavSearchGroup,
  WorkspaceNavSearchResult,
  WorkspaceNavSection,
  WorkspaceNavTreeSection,
  WorkspaceSurfaceNavSection,
} from '@cs-object/react/workspace';
import { type ReactNode, useId } from 'react';
import {
  SERIES_SHORT_LABELS,
  type SectionSeriesId,
  type SectionSeriesSummaryDto,
} from '../catalog/api.ts';
import {
  DESIGN_BASES,
  DESIGN_BASIS_ORDER,
  type DesignBasisId,
  getSupportedModesForShape,
  getUkOverlayForCenReport,
  isDesignBasisId,
  REGION_ONLY_CLAUSE_JURISDICTION,
  SERIES_GROUPS,
  type TableModeId,
  UK_CLASS3_OVERLAY_BY_CEN_ID,
  UK_CLASS3_OVERLAY_BY_UK_ID,
} from '../tables/table-config.ts';
import { LIBRARY_ROUTE_INDEX } from './browser-route-index.ts';
import {
  buildCanonicalTableHref,
  detectJurisdictionFromReportId,
  getSeriesShape,
} from './routes.ts';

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
  readonly label: string;
  readonly fullLabel: string;
  readonly order: number;
  readonly geometryInputKeys: readonly string[];
  readonly hasManufacturingProcess?: boolean;
}

export const STEEL_PROFILES: readonly SteelProfileSpec[] = [
  {
    key: 'hot-rolled-i',
    label: 'Hot-rolled I',
    fullLabel: 'Hot-rolled I-section',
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
    label: 'Welded I',
    fullLabel: 'Welded I-section',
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
    label: 'Channel (PFC)',
    fullLabel: 'Parallel flange channel (PFC)',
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
    label: 'SHS (square)',
    fullLabel: 'Square hollow (SHS)',
    order: 40,
    geometryInputKeys: ['section_depth', 'wall_thickness'],
    hasManufacturingProcess: true,
  },
  {
    key: 'rhs',
    label: 'RHS (rect.)',
    fullLabel: 'Rectangular hollow (RHS)',
    order: 50,
    geometryInputKeys: ['section_depth', 'section_width', 'wall_thickness'],
    hasManufacturingProcess: true,
  },
  {
    key: 'chs',
    label: 'CHS (circular)',
    fullLabel: 'Circular hollow (CHS)',
    order: 60,
    geometryInputKeys: ['outside_diameter', 'wall_thickness'],
    hasManufacturingProcess: true,
  },
  {
    key: 'ehs',
    label: 'EHS (elliptical)',
    fullLabel: 'Elliptical hollow (EHS)',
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
    label: 'Equal angle',
    fullLabel: 'Equal leg angle',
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
    label: 'Unequal angle',
    fullLabel: 'Unequal leg angle',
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
    label: 'Tee (from I)',
    fullLabel: 'Tee split from I-section',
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

const CONNECTION_CLAUSE_IDS = new Set([
  'en1993-weld-correlation',
  'en1993-bolt-nonpreloaded',
  'en1993-bolt-preloaded',
  'en1993-fillet-weld',
]);

const CEN_ONLY_OVERLAY_KEYS = new Set([
  'gamma_m0',
  'gamma_m1',
  'gamma_m2',
  'eta',
  'beta_lt',
  'lambda_lt_0',
]);

const UK_ONLY_PFC_RHS_KEYS = new Set(['ltb_method', 'moment_modification_kc']);

const NO_GRADE_PROPERTIES_IDS = new Set([
  'en1993-hot-formed-i-section',
  'en1993-welded-i-properties',
  'en1993-pfc',
  'en1993-shs',
  'en1993-rhs',
  'en1993-chs',
  'en1993-ehs',
  'en1993-equal-leg-angle',
  'en1993-unequal-leg-angle',
  'en1993-back-to-back-equal-angles',
  'en1993-back-to-back-unequal-angles',
  'en1993-tee-split-from-i',
]);

function capitalizeFirst(value: string): string {
  return value ? value.charAt(0).toUpperCase() + value.slice(1) : value;
}

function isGeometryReport(
  report: Pick<CatalogReportSummary, 'id' | 'source' | 'group' | 'tags'>,
): boolean {
  const source = (report.source ?? '').toLowerCase();
  const group = (report.group ?? '').toLowerCase();
  const path = LIBRARY_ROUTE_INDEX.pathById.get(report.id) ?? '';
  if (path.startsWith('/geometry/')) return true;
  if (source.includes('/core/geometry/') || group.includes('geometry')) {
    return true;
  }
  return Boolean(report.tags?.some((tag) => tag.toLowerCase() === 'geometry'));
}

export function isSteelMemberReport(
  report: Pick<CatalogReportSummary, 'id' | 'source' | 'kind'>,
): boolean {
  if (UK_CLASS3_OVERLAY_BY_UK_ID.has(report.id)) return true;
  const path = LIBRARY_ROUTE_INDEX.pathById.get(report.id);
  if (path) {
    return path.startsWith('/standards/en1993/') && !path.includes('/clauses/');
  }
  const source = (report.source ?? '').toLowerCase();
  if (source.includes('/en1993/') && source.includes('/assemblies/')) {
    return true;
  }
  return report.kind !== 'shared' && !isGeometryReport(report);
}

export function detectSteelProfileKey(
  report: Pick<CatalogReportSummary, 'id' | 'title' | 'tags' | 'source'>,
): SteelProfileKey | undefined {
  const ukPair = UK_CLASS3_OVERLAY_BY_UK_ID.get(report.id);
  if (ukPair) return ukPair.profileKey;
  const cenPair = UK_CLASS3_OVERLAY_BY_CEN_ID.get(report.id);
  if (cenPair) return cenPair.profileKey;

  const path = LIBRARY_ROUTE_INDEX.pathById.get(report.id) ?? '';
  const pathMatch = /^\/standards\/en1993\/[^/]+\/[^/]+\/([^/]+)\//u.exec(path);
  if (pathMatch?.[1] && pathMatch[1] !== 'clauses') {
    const slug = pathMatch[1];
    if (slug === 'hot-rolled-i') return 'hot-rolled-i';
    if (slug === 'welded-i') return 'welded-i';
    if (slug === 'pfc') return 'pfc';
    if (slug === 'shs') return 'shs';
    if (slug === 'rhs') return 'rhs';
    if (slug === 'chs') return 'chs';
    if (slug === 'ehs') return 'ehs';
    if (slug === 'equal-leg-angle') return 'equal-angle';
    if (slug === 'unequal-angle') return 'unequal-angle';
    if (slug === 'back-to-back-equal-angles') return 'b2b-equal-angle';
    if (slug === 'back-to-back-unequal-angles') return 'b2b-unequal-angle';
    if (slug === 'tee-split-from-i') return 'tee-from-i';
  }

  const tags = new Set((report.tags ?? []).map((t) => t.toLowerCase()));
  const id = report.id.toLowerCase();
  const title = (report.title ?? '').toLowerCase();

  if (
    tags.has('welded-i') ||
    id.includes('welded-i') ||
    title.includes('welded i-section')
  ) {
    return 'welded-i';
  }
  if (
    tags.has('i-section') ||
    id.includes('hot-formed-i') ||
    id.includes('hot-rolled-i') ||
    title.includes('hot-rolled i-section')
  ) {
    return 'hot-rolled-i';
  }
  if (
    tags.has('pfc') ||
    id.includes('-pfc') ||
    title.includes('parallel flange channel')
  ) {
    return 'pfc';
  }
  if (
    tags.has('shs') ||
    id.includes('-shs') ||
    title.includes('square hollow')
  ) {
    return 'shs';
  }
  if (
    tags.has('rhs') ||
    id.includes('-rhs') ||
    title.includes('rectangular hollow')
  ) {
    return 'rhs';
  }
  if (
    tags.has('chs') ||
    id.includes('-chs') ||
    title.includes('circular hollow')
  ) {
    return 'chs';
  }
  if (
    tags.has('ehs') ||
    id.includes('-ehs') ||
    title.includes('elliptical hollow')
  ) {
    return 'ehs';
  }
  if (
    tags.has('double-angle') ||
    id.includes('back-to-back') ||
    title.includes('back-to-back')
  ) {
    return tags.has('unequal-angle') ||
      id.includes('unequal') ||
      title.includes('unequal')
      ? 'b2b-unequal-angle'
      : 'b2b-equal-angle';
  }
  if (
    tags.has('unequal-angle') ||
    id.includes('unequal-leg-angle') ||
    title.includes('unequal leg angle')
  ) {
    return 'unequal-angle';
  }
  if (
    tags.has('angle') ||
    id.includes('equal-leg-angle') ||
    title.includes('equal leg angle')
  ) {
    return 'equal-angle';
  }
  if (tags.has('tee') || id.includes('-tee-') || title.includes('tee split')) {
    return 'tee-from-i';
  }
  return undefined;
}

export function getSteelProfileKeyByReportId(
  reportId: string | undefined,
): SteelProfileKey | undefined {
  if (!reportId) return undefined;
  return detectSteelProfileKey({ id: reportId, title: '' });
}

export function isReportSteelGradeSupported(reportId: string): boolean {
  if (NO_GRADE_PROPERTIES_IDS.has(reportId)) return false;
  if (reportId.endsWith('-detailing-fire')) return false;
  return getSteelProfileKeyByReportId(reportId) !== undefined;
}

export function isReportManufacturingProcessSupported(
  reportId: string,
): boolean {
  const profileKey = getSteelProfileKeyByReportId(reportId);
  if (!profileKey) return false;
  if (profileKey === 'shs' || profileKey === 'rhs') return true;
  if (profileKey === 'chs' || profileKey === 'ehs') {
    return (
      !NO_GRADE_PROPERTIES_IDS.has(reportId) &&
      !reportId.endsWith('-detailing-fire')
    );
  }
  return false;
}

export function extractStickyInputsForProfile(
  profileKey: SteelProfileKey,
  inputs: Readonly<Record<string, string | number>> | undefined,
): Record<string, number> {
  if (!inputs) return {};
  const spec = STEEL_PROFILE_BY_KEY.get(profileKey);
  if (!spec) return {};
  const allowed = new Set<string>([
    ...spec.geometryInputKeys,
    'steel_grade',
    ...(spec.hasManufacturingProcess ? ['manufacturing_process'] : []),
  ]);
  const extracted: Record<string, number> = {};
  for (const [key, raw] of Object.entries(inputs)) {
    if (!allowed.has(key)) continue;
    const numeric = typeof raw === 'number' ? raw : Number(raw.trim());
    if (Number.isFinite(numeric)) {
      extracted[key] = numeric;
    }
  }
  return extracted;
}

export function projectStickyInputsForReport(
  targetReportId: string,
  stickyInputs: Readonly<Record<string, number>>,
  targetDefinition?: Pick<CalculationDefinition, 'inputs'>,
): Record<string, string> {
  const profileKey = getSteelProfileKeyByReportId(targetReportId);
  if (!profileKey) return {};
  const spec = STEEL_PROFILE_BY_KEY.get(profileKey);
  if (!spec) return {};

  const declared = targetDefinition
    ? new Set(targetDefinition.inputs.map((input) => input.name))
    : undefined;
  const numericTypes = targetDefinition
    ? new Map(
        targetDefinition.inputs.map((input) => [input.name, input.numericType]),
      )
    : undefined;

  const allowed = new Set<string>(spec.geometryInputKeys);
  if (isReportSteelGradeSupported(targetReportId)) {
    allowed.add('steel_grade');
  }
  if (isReportManufacturingProcessSupported(targetReportId)) {
    allowed.add('manufacturing_process');
  }

  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(stickyInputs)) {
    if (!Number.isFinite(value)) continue;
    if (declared ? !declared.has(key) : !allowed.has(key)) continue;
    const numType = numericTypes?.get(key);
    if (
      numType === 'int' ||
      key === 'steel_grade' ||
      key === 'manufacturing_process' ||
      key === 'angle_orientation'
    ) {
      out[key] = String(Math.round(value));
    } else {
      out[key] = String(value);
    }
  }
  return out;
}

export function filterPreservedInputsForRegionSwitch(options: {
  readonly fromReportId: string;
  readonly toReportId: string;
  readonly fromRegion: DesignBasisId;
  readonly toRegion: DesignBasisId;
  readonly currentInputs: Readonly<Record<string, string>> | undefined;
  readonly targetDefinition?: Pick<CalculationDefinition, 'inputs'>;
}): Record<string, string> {
  const {
    fromReportId,
    toReportId,
    fromRegion,
    toRegion,
    currentInputs,
    targetDefinition,
  } = options;
  const next: Record<string, string> = {};
  const prevNdps = DESIGN_BASES[fromRegion].scalarNdps;
  const targetDeclared = targetDefinition
    ? new Set(targetDefinition.inputs.map((input) => input.name))
    : undefined;
  const isSwappingToUkOverlay = UK_CLASS3_OVERLAY_BY_UK_ID.has(toReportId);
  const fromUkPair = UK_CLASS3_OVERLAY_BY_UK_ID.get(fromReportId);
  const isSwappingFromPfcOrRhsUkToCen =
    Boolean(fromUkPair) &&
    !isSwappingToUkOverlay &&
    (fromUkPair?.profileKey === 'pfc' || fromUkPair?.profileKey === 'rhs');

  if (currentInputs) {
    for (const [key, value] of Object.entries(currentInputs)) {
      if (key === 'basis') continue;
      if (targetDeclared && !targetDeclared.has(key)) continue;

      if (isSwappingToUkOverlay && CEN_ONLY_OVERLAY_KEYS.has(key)) {
        continue;
      }
      if (isSwappingFromPfcOrRhsUkToCen && UK_ONLY_PFC_RHS_KEYS.has(key)) {
        continue;
      }
      if (Object.hasOwn(prevNdps, key)) {
        const numeric = Number(value.trim());
        if (
          Number.isFinite(numeric) &&
          Math.abs(numeric - prevNdps[key]) <= 1e-9
        ) {
          continue;
        }
      }
      next[key] = value;
    }
  }

  const targetJurisdiction = detectJurisdictionFromReportId(toReportId);
  if (targetJurisdiction === 'cen' && toRegion !== 'cen') {
    next.basis = toRegion;
  }

  return next;
}

function detectSteelStep(report: CatalogReportSummary): {
  readonly order: number;
  readonly label: string;
} {
  const group = report.group ?? '';
  const id = report.id.toLowerCase();
  const title = report.title;
  const tags = new Set((report.tags ?? []).map((t) => t.toLowerCase()));

  if (group.includes('Sections') || tags.has('section-properties')) {
    return { order: 10, label: 'Section properties' };
  }
  if (group.includes('Summaries') || tags.has('summary')) {
    return { order: 15, label: 'Yield strength summary' };
  }
  if (
    group.includes('Effective Compression') ||
    id.includes('effective-compression')
  ) {
    return { order: 20, label: 'Effective compression' };
  }
  if (group.includes('Compression Capacity') || id.includes('compression')) {
    if (id.includes('web-connected') || /web-connected/i.test(title)) {
      return { order: 32, label: 'Compression (web-connected)' };
    }
    if (
      id.includes('one-leg') ||
      tags.has('annex-bb') ||
      /one-leg|bb\.1\.2/i.test(title)
    ) {
      return { order: 32, label: 'Compression (1-leg, BB.1.2)' };
    }
    return { order: 30, label: 'Compression capacity' };
  }
  if (group.includes('Effective Bending') || id.includes('effective-bending')) {
    return { order: 40, label: 'Effective bending' };
  }
  if (group.includes('Bending & LTB') || id.includes('bending')) {
    return tags.has('ltb') || /\bltb\b/i.test(title)
      ? { order: 50, label: 'Bending & LTB' }
      : { order: 50, label: 'Bending resistance' };
  }
  if (group.includes('Shear & Web Force') || tags.has('shear')) {
    return tags.has('web-bearing') ||
      tags.has('transverse-force') ||
      /web transverse/i.test(title)
      ? { order: 60, label: 'Shear & web force' }
      : { order: 60, label: 'Shear resistance' };
  }
  if (group.includes('Tension Capacity') || tags.has('tension')) {
    return /single-leg/i.test(title)
      ? { order: 70, label: 'Single-leg tension' }
      : { order: 70, label: 'Tension resistance' };
  }
  if (group.includes('Combined Interaction') || tags.has('interaction')) {
    return { order: 80, label: 'Combined interaction' };
  }
  if (group.includes('Member Design Checks') || tags.has('uls')) {
    if (tags.has('beam-column-check') || /beam-column/i.test(title)) {
      return { order: 92, label: 'ULS beam-column check' };
    }
    if (tags.has('beam-check') || /\bbeam\b/i.test(title)) {
      return { order: 90, label: 'ULS beam check' };
    }
  }
  if (group.includes('Detailing & Fire') || id.includes('detailing-fire')) {
    return { order: 95, label: 'Detailing & fire' };
  }
  return {
    order: 99,
    label: title.replace(/^EN\s*1993:\s*/i, '').trim() || report.id,
  };
}

function classifyClauseCategory(report: CatalogReportSummary): {
  readonly key: string;
  readonly label: string;
  readonly order: number;
  readonly shortLabel: string;
  readonly isConnection: boolean;
} {
  const id = report.id.toLowerCase();
  const title = report.title;
  const standards = report.standards ?? [];
  const stripEc3 = (text: string) =>
    capitalizeFirst(text.replace(/^EN\s*1993(?:-\d-\d)?\s+/i, '').trim());

  if (id === 'uk-en1993-national-annex') {
    return {
      key: 'na-uk',
      label: 'UK National Annex',
      order: 5,
      shortLabel: 'UK NDPs (NA.2.15 / NA.2.17)',
      isConnection: false,
    };
  }
  if (id === 'uk-en1993-ltb-curves') {
    return {
      key: 'na-uk',
      label: 'UK National Annex',
      order: 5,
      shortLabel: 'UK LTB curves (NA.2.17)',
      isConnection: false,
    };
  }
  if (id === 'de-en1993-national-annex') {
    return {
      key: 'na-de',
      label: 'DE National Annex',
      order: 5,
      shortLabel: 'German NDPs (DIN /NA)',
      isConnection: false,
    };
  }

  if (
    CONNECTION_CLAUSE_IDS.has(id) ||
    standards.some((s) => s.includes('1993-1-8'))
  ) {
    return {
      key: 'ec3-1-8',
      label: 'Connections · 1-8',
      order: 10,
      shortLabel: stripEc3(title),
      isConnection: true,
    };
  }

  if (
    id.includes('elastic-constants') ||
    id.includes('yield-strength') ||
    id.includes('hollow-section-strength')
  ) {
    const shortLabel = id.includes('yield-strength')
      ? 'EN 10025 / Table 3.1 yield & ultimate'
      : id.includes('hollow-section-strength')
        ? 'EN 10210 / 10219 hollow strength'
        : stripEc3(title);
    return {
      key: 'ec3-materials',
      label: 'Materials',
      order: 10,
      shortLabel,
      isConnection: false,
    };
  }

  if (id.includes('tolerance')) {
    const cleaned = stripEc3(title)
      .replace(/\s+(?:rolling\s+)?tolerances$/i, '')
      .trim();
    return {
      key: 'ec3-tolerances',
      label: 'Rolling Tolerances',
      order: 15,
      shortLabel: cleaned || stripEc3(title),
      isConnection: false,
    };
  }

  if (standards.some((s) => s.includes('1993-1-2')) || id.includes('fire')) {
    return {
      key: 'ec3-1-2',
      label: 'EN 1993-1-2 · Fire',
      order: 40,
      shortLabel: stripEc3(title),
      isConnection: false,
    };
  }

  if (
    id.includes('plate') ||
    id.includes('outstand') ||
    id.includes('internal-compression') ||
    id.includes('web-transverse') ||
    (standards.length === 1 && standards[0]?.includes('1993-1-5'))
  ) {
    return {
      key: 'ec3-1-5',
      label: 'EN 1993-1-5 · Plates & Webs',
      order: 30,
      shortLabel: stripEc3(title),
      isConnection: false,
    };
  }

  return {
    key: 'ec3-1-1',
    label: 'EN 1993-1-1 · Members',
    order: 20,
    shortLabel: stripEc3(title),
    isConnection: false,
  };
}

function classifyGeometryCategory(report: CatalogReportSummary): {
  readonly key: string;
  readonly label: string;
  readonly icon: string;
  readonly order: number;
  readonly shortLabel: string;
} {
  const id = report.id.toLowerCase();
  const cleanTitle = (value: string) =>
    value.replace(/\s+section properties$/i, '').trim() || value;

  if (id.includes('fillet') || id.includes('toe-strip')) {
    return {
      key: 'geo-helpers',
      label: 'Geometry Helpers',
      icon: 'clause',
      order: 40,
      shortLabel: report.title,
    };
  }
  if (id.includes('hollow')) {
    const icon = id.includes('circle')
      ? 'chs'
      : id.includes('ellipse')
        ? 'ehs'
        : id.includes('square')
          ? 'shs'
          : 'rhs';
    return {
      key: 'geo-hollow',
      label: 'Hollow Sections',
      icon,
      order: 20,
      shortLabel: cleanTitle(report.title),
    };
  }
  if (
    id === 'square-section-properties' ||
    id === 'rectangle-section-properties' ||
    id === 'circle-section-properties' ||
    id === 'ellipse-section-properties'
  ) {
    return {
      key: 'geo-solid',
      label: 'Solid Shapes',
      icon: 'solid',
      order: 10,
      shortLabel: cleanTitle(report.title),
    };
  }
  return {
    key: 'geo-open',
    label: 'Open Profiles',
    icon: 'hot-rolled-i',
    order: 30,
    shortLabel: cleanTitle(report.title),
  };
}

export function renderEurocodeSectionIcon(iconKey: string): ReactNode {
  const common = {
    className: 'size-3.5 shrink-0',
    viewBox: '0 0 14 14',
    fill: 'none',
    stroke: 'currentColor',
  };

  switch (iconKey) {
    case 'hot-rolled-i':
      return (
        <svg aria-hidden="true" {...common}>
          <path
            d="M2.5 2.25h9M2.5 11.75h9M7 2.25v9.5"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <path
            d="M5.6 2.8q1.4 0 1.4 1.4m1.4-1.4q-1.4 0-1.4 1.4m-1.4 7q1.4 0 1.4-1.4m1.4 1.4q-1.4 0-1.4-1.4"
            strokeWidth="0.9"
          />
        </svg>
      );
    case 'welded-i':
      return (
        <svg aria-hidden="true" {...common}>
          <path
            d="M2.25 2.25h9.5M2.25 11.75h9.5M7 2.25v9.5"
            strokeWidth="1.5"
            strokeLinecap="square"
          />
        </svg>
      );
    case 'pfc':
      return (
        <svg aria-hidden="true" {...common}>
          <path
            d="M10.25 2.25h-6v9.5h6"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'shs':
      return (
        <svg aria-hidden="true" {...common}>
          <rect
            x="2.75"
            y="2.75"
            width="8.5"
            height="8.5"
            rx="1.4"
            strokeWidth="1.45"
          />
        </svg>
      );
    case 'rhs':
      return (
        <svg aria-hidden="true" {...common}>
          <rect
            x="3.75"
            y="1.85"
            width="6.5"
            height="10.3"
            rx="1.3"
            strokeWidth="1.45"
          />
        </svg>
      );
    case 'chs':
      return (
        <svg aria-hidden="true" {...common}>
          <circle cx="7" cy="7" r="4.5" strokeWidth="1.45" />
        </svg>
      );
    case 'ehs':
      return (
        <svg aria-hidden="true" {...common}>
          <ellipse cx="7" cy="7" rx="3.3" ry="4.9" strokeWidth="1.45" />
        </svg>
      );
    case 'equal-angle':
      return (
        <svg aria-hidden="true" {...common}>
          <path
            d="M3.25 2.5v8.75h8.25"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'unequal-angle':
      return (
        <svg aria-hidden="true" {...common}>
          <path
            d="M4.25 1.85v9.9h5.75"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'b2b-equal-angle':
      return (
        <svg aria-hidden="true" {...common}>
          <path
            d="M5.75 3.25v7.5H1.75M8.25 3.25v7.5h4"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'b2b-unequal-angle':
      return (
        <svg aria-hidden="true" {...common}>
          <path
            d="M5.75 2v9.5H2.5M8.25 2v9.5h3.25"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'tee-from-i':
      return (
        <svg aria-hidden="true" {...common}>
          <path
            d="M2.25 2.75h9.5M7 2.75v8.75"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'solid':
      return (
        <svg aria-hidden="true" {...common}>
          <rect
            x="2.75"
            y="2.75"
            width="8.5"
            height="8.5"
            rx="1"
            fill="currentColor"
            fillOpacity="0.16"
            strokeWidth="1.35"
          />
        </svg>
      );
    case 'clause':
      return (
        <svg aria-hidden="true" {...common}>
          <path
            d="M3 3.5h8M3 7h8M3 10.5h5"
            strokeWidth="1.35"
            strokeLinecap="round"
          />
        </svg>
      );
    default:
      return (
        <svg aria-hidden="true" {...common}>
          <rect
            x="3"
            y="3"
            width="8"
            height="8"
            strokeWidth="1.3"
            strokeDasharray="2 1.5"
          />
        </svg>
      );
  }
}

export function RegionSelector({
  region,
  onChange,
}: {
  readonly region: DesignBasisId;
  readonly onChange: (nextRegion: DesignBasisId) => void;
}) {
  const selectId = useId();
  return (
    <div
      className="flex min-w-0 items-center gap-1.5"
      data-slot="region-picker"
    >
      <label
        htmlFor={selectId}
        className="shrink-0 font-mono text-[9.5px] font-bold tracking-wider text-muted-foreground uppercase"
      >
        Region
      </label>
      <div className="relative flex min-w-0 flex-1 items-center">
        <select
          id={selectId}
          data-slot="region-select"
          aria-label="Design region and National Annex"
          value={region}
          onChange={(event) => {
            const value = event.currentTarget.value;
            if (isDesignBasisId(value)) {
              onChange(value);
            }
          }}
          className="h-7 w-full min-w-0 cursor-pointer appearance-none truncate rounded-md border border-sidebar-border/90 bg-secondary/70 py-1 pr-6 pl-2 font-sans text-[11.5px] font-semibold text-sidebar-foreground transition-colors outline-none focus-visible:border-sidebar-primary/70 focus-visible:ring-1 focus-visible:ring-sidebar-primary/30"
        >
          {DESIGN_BASIS_ORDER.map((basisId) => (
            <option key={basisId} value={basisId}>
              {DESIGN_BASES[basisId].selectLabel}
            </option>
          ))}
        </select>
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-2 text-[10px] text-muted-foreground"
        >
          ▾
        </span>
      </div>
    </div>
  );
}

export interface BuildLibraryNavSectionsOptions {
  readonly reports: readonly CatalogReportSummary[];
  readonly region: DesignBasisId;
  readonly onRegionChange: (nextRegion: DesignBasisId) => void;
  readonly activeReportId?: string;
  readonly explicitRouteReportId?: string;
  readonly isTablesActive: boolean;
  readonly activeSeriesId: SectionSeriesId;
  readonly activeTableMode?: TableModeId;
  readonly seriesList: readonly SectionSeriesSummaryDto[];
  readonly buildReportHref: (
    report: CatalogReportSummary,
    options?: { readonly syncRegion?: DesignBasisId },
  ) => string;
  readonly onSelectReport: (
    report: CatalogReportSummary,
    options?: { readonly syncRegion?: DesignBasisId },
  ) => void;
  readonly onSelectSeries: (seriesId: SectionSeriesId) => void;
  readonly tablesSurface: Omit<
    WorkspaceSurfaceNavSection,
    'kind' | 'id' | 'parentId' | 'headerSlot' | 'search' | 'searchPlaceholder'
  >;
}

export function buildLibraryNavSections(
  options: BuildLibraryNavSectionsOptions,
): readonly WorkspaceNavSection<CatalogReportSummary>[] {
  const {
    reports,
    region,
    onRegionChange,
    activeReportId,
    explicitRouteReportId,
    isTablesActive,
    activeSeriesId,
    activeTableMode = 'properties',
    seriesList,
    buildReportHref,
    onSelectReport,
    onSelectSeries,
    tablesSurface,
  } = options;

  const reportsById = new Map(reports.map((report) => [report.id, report]));
  const seriesById = new Map(seriesList.map((series) => [series.id, series]));

  // Partition reports cleanly into geometry, CEN steel assemblies, connections, and clauses
  const geometryReports: CatalogReportSummary[] = [];
  const cenAssembliesByProfile = new Map<
    SteelProfileKey,
    { report: CatalogReportSummary; stepOrder: number; stepLabel: string }[]
  >();
  const connectionReports: {
    report: CatalogReportSummary;
    label: string;
  }[] = [];
  const clauseBuckets = new Map<
    string,
    {
      label: string;
      order: number;
      items: { report: CatalogReportSummary; label: string }[];
    }
  >();

  for (const report of reports) {
    if (isGeometryReport(report)) {
      geometryReports.push(report);
      continue;
    }

    // UK Class 3 assembly overlays swap in place inside Members under UK
    if (UK_CLASS3_OVERLAY_BY_UK_ID.has(report.id)) {
      continue;
    }

    const regionOnlyJur = REGION_ONLY_CLAUSE_JURISDICTION[report.id];
    if (regionOnlyJur) {
      if (regionOnlyJur === region) {
        const cat = classifyClauseCategory(report);
        let bucket = clauseBuckets.get(cat.key);
        if (!bucket) {
          bucket = { label: cat.label, order: cat.order, items: [] };
          clauseBuckets.set(cat.key, bucket);
        }
        bucket.items.push({ report, label: cat.shortLabel });
      }
      continue;
    }

    if (isSteelMemberReport(report)) {
      const profileKey = detectSteelProfileKey(report);
      if (profileKey) {
        const step = detectSteelStep(report);
        let bucket = cenAssembliesByProfile.get(profileKey);
        if (!bucket) {
          bucket = [];
          cenAssembliesByProfile.set(profileKey, bucket);
        }
        bucket.push({
          report,
          stepOrder: step.order,
          stepLabel: step.label,
        });
        continue;
      }
    }

    const cat = classifyClauseCategory(report);
    if (cat.isConnection) {
      connectionReports.push({ report, label: cat.shortLabel });
    } else {
      let bucket = clauseBuckets.get(cat.key);
      if (!bucket) {
        bucket = { label: cat.label, order: cat.order, items: [] };
        clauseBuckets.set(cat.key, bucket);
      }
      bucket.items.push({ report, label: cat.shortLabel });
    }
  }

  // Build 12 Member profile accordions (swapping UK Class 3 overlays in place when region === 'uk')
  const memberGroups: WorkspaceNavGroup<CatalogReportSummary>[] = [];
  for (const profile of STEEL_PROFILES) {
    const entries = cenAssembliesByProfile.get(profile.key);
    if (!entries || entries.length === 0) continue;
    entries.sort((a, b) => a.stepOrder - b.stepOrder);
    let hasUkOverlay = false;
    const items: WorkspaceNavItem<CatalogReportSummary>[] = entries.map(
      (entry) => {
        if (region === 'uk') {
          const ukId = getUkOverlayForCenReport(entry.report.id);
          const ukReport = ukId ? reportsById.get(ukId) : undefined;
          if (ukReport) {
            hasUkOverlay = true;
            return {
              report: ukReport,
              label: entry.stepLabel,
              badge: 'UK',
              badgeTone: 'accent',
              href: buildReportHref(ukReport),
              onSelect: () => onSelectReport(ukReport),
            };
          }
        }
        return {
          report: entry.report,
          label: entry.stepLabel,
          href: buildReportHref(entry.report),
          onSelect: () => onSelectReport(entry.report),
        };
      },
    );
    memberGroups.push({
      id: `member:${profile.key}`,
      label: profile.label,
      icon: renderEurocodeSectionIcon(profile.key),
      ...(hasUkOverlay ? { badge: 'UK', badgeTone: 'accent' as const } : {}),
      items,
    });
  }

  const connectionItems: WorkspaceNavItem<CatalogReportSummary>[] =
    connectionReports.map(({ report, label }) => ({
      report,
      label,
      href: buildReportHref(report),
      onSelect: () => onSelectReport(report),
    }));

  const clauseGroups: WorkspaceNavGroup<CatalogReportSummary>[] = [
    ...clauseBuckets.entries(),
  ]
    .sort((a, b) => a[1].order - b[1].order)
    .map(([key, bucket]) => ({
      id: `clause:${key}`,
      label: bucket.label,
      items: bucket.items.map(({ report, label }) => ({
        report,
        label,
        href: buildReportHref(report),
        onSelect: () => onSelectReport(report),
      })),
    }));

  const explicitInConnections = Boolean(
    explicitRouteReportId &&
      connectionItems.some((item) => item.report.id === explicitRouteReportId),
  );
  const explicitInClauses = Boolean(
    explicitRouteReportId &&
      clauseGroups.some((group) =>
        group.items.some((item) => item.report.id === explicitRouteReportId),
      ),
  );

  const ec3TreeSections: readonly WorkspaceNavTreeSection<CatalogReportSummary>[] =
    [
      {
        id: 'ec3-members',
        label: 'Members',
        defaultOpen: true,
        groups: memberGroups,
      },
      {
        id: 'ec3-connections',
        label: 'Connections · 1-8',
        defaultOpen: explicitInConnections,
        items: connectionItems,
      },
      {
        id: 'ec3-clauses',
        label: 'Clauses & Data',
        defaultOpen: explicitInClauses,
        groups: clauseGroups,
      },
    ];

  // Build Geometry groups (Solid, Hollow, Open, Helpers)
  const geoBuckets = new Map<
    string,
    {
      label: string;
      icon: string;
      order: number;
      items: WorkspaceNavItem<CatalogReportSummary>[];
    }
  >();
  for (const report of geometryReports) {
    const cat = classifyGeometryCategory(report);
    let bucket = geoBuckets.get(cat.key);
    if (!bucket) {
      bucket = {
        label: cat.label,
        icon: cat.icon,
        order: cat.order,
        items: [],
      };
      geoBuckets.set(cat.key, bucket);
    }
    bucket.items.push({
      report,
      label: cat.shortLabel,
      href: buildReportHref(report),
      onSelect: () => onSelectReport(report),
    });
  }
  const geometryGroups: WorkspaceNavGroup<CatalogReportSummary>[] = [
    ...geoBuckets.entries(),
  ]
    .sort((a, b) => a[1].order - b[1].order)
    .map(([key, bucket]) => ({
      id: `geo:${key}`,
      label: bucket.label,
      icon: renderEurocodeSectionIcon(bucket.icon),
      items: bucket.items,
    }));

  // Unified search spanning ALL 174 reports + ALL 20 EN series with cross-region discovery
  const unifiedSearch = (
    rawQuery: string,
  ): readonly WorkspaceNavSearchGroup[] => {
    const tokens = rawQuery
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter((token) => token.length > 0);
    if (tokens.length === 0) return [];

    const fallbackSeriesStandard = (seriesId: SectionSeriesId): string => {
      if (seriesId.endsWith('-hf')) return 'EN 10210-2';
      if (seriesId.endsWith('-cf')) return 'EN 10219-2';
      if (seriesId === 'equal-angle' || seriesId === 'unequal-angle') {
        return 'EN 10056-1';
      }
      return 'EN 10365';
    };

    const matchedSeries: WorkspaceNavSearchResult[] = [];
    for (const group of SERIES_GROUPS) {
      for (const seriesId of group.ids) {
        const summary = seriesById.get(seriesId);
        const shortLabel = SERIES_SHORT_LABELS[seriesId];
        const name = summary?.name ?? shortLabel;
        const standard = summary?.standard ?? fallbackSeriesStandard(seriesId);
        const haystack = [shortLabel, name, seriesId, standard, group.label]
          .join(' ')
          .toLowerCase();
        if (!tokens.every((token) => haystack.includes(token))) continue;
        const supported = getSupportedModesForShape(getSeriesShape(seriesId));
        const targetMode = supported.some((m) => m.id === activeTableMode)
          ? activeTableMode
          : (supported[0]?.id ?? 'properties');
        matchedSeries.push({
          id: `series:${seriesId}`,
          label: `${shortLabel} · ${group.label}`,
          href: buildCanonicalTableHref(seriesId, targetMode, region),
          badge: summary ? String(summary.count) : undefined,
          badgeTone: 'muted',
          subtext: `${name} · ${standard}`,
          active: isTablesActive && activeSeriesId === seriesId,
          title: `${name} — ${standard}`,
          onSelect: () => onSelectSeries(seriesId),
        });
      }
    }

    const primarySheets: WorkspaceNavSearchResult[] = [];
    const otherRegionSheets: WorkspaceNavSearchResult[] = [];

    for (const report of reports) {
      const isGeo = isGeometryReport(report);
      const reportJur = isGeo
        ? 'core'
        : detectJurisdictionFromReportId(report.id);
      const profileKey = !isGeo ? detectSteelProfileKey(report) : undefined;
      const profileSpec = profileKey
        ? STEEL_PROFILE_BY_KEY.get(profileKey)
        : undefined;
      const clauseCat =
        !isGeo && !isSteelMemberReport(report)
          ? classifyClauseCategory(report)
          : undefined;
      const geoCat = isGeo ? classifyGeometryCategory(report) : undefined;

      const haystack = [
        report.title,
        report.id,
        report.group,
        report.description,
        ...(report.standards ?? []),
        ...(report.tags ?? []),
        profileSpec?.label,
        profileSpec?.fullLabel,
        clauseCat?.label,
        clauseCat?.shortLabel,
        geoCat?.label,
        geoCat?.shortLabel,
        reportJur !== 'core' ? reportJur : 'geometry 2d',
        reportJur === 'uk' ? 'bs na.2.17 na.2.18' : '',
        reportJur === 'de' ? 'din germany' : '',
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      if (!tokens.every((token) => haystack.includes(token))) continue;

      const subtext = isGeo
        ? `Geometry · ${geoCat?.label ?? '2D'}`
        : profileSpec
          ? `${profileSpec.label} · ${reportJur.toUpperCase()} · ${report.id}`
          : `${clauseCat?.label ?? 'EN 1993'} · ${report.id}`;

      const isOverlaidCenUnderUk =
        region === 'uk' &&
        reportJur === 'cen' &&
        UK_CLASS3_OVERLAY_BY_CEN_ID.has(report.id);
      const isNonActiveRegional =
        !isGeo && reportJur !== 'cen' && reportJur !== region;

      if (isNonActiveRegional || isOverlaidCenUnderUk) {
        const targetRegion: DesignBasisId =
          reportJur === 'uk' || reportJur === 'de' ? reportJur : 'cen';
        otherRegionSheets.push({
          id: `other:${report.id}`,
          label: report.title,
          href: buildReportHref(report, { syncRegion: targetRegion }),
          badge: targetRegion.toUpperCase(),
          badgeTone: 'accent',
          subtext,
          active: !isTablesActive && activeReportId === report.id,
          title: report.title,
          onSelect: () => onSelectReport(report, { syncRegion: targetRegion }),
        });
      } else {
        primarySheets.push({
          id: `sheet:${report.id}`,
          label: report.title,
          href: buildReportHref(report),
          badge:
            reportJur === 'uk' ? 'UK' : reportJur === 'de' ? 'DE' : undefined,
          badgeTone:
            reportJur === 'uk' || reportJur === 'de' ? 'accent' : 'muted',
          subtext,
          active: !isTablesActive && activeReportId === report.id,
          title: report.title,
          onSelect: () => onSelectReport(report),
        });
      }
    }

    const resultGroups: WorkspaceNavSearchGroup[] = [];
    if (matchedSeries.length > 0) {
      resultGroups.push({
        id: 'search-series',
        label: 'Series Tables',
        items: matchedSeries,
      });
    }
    if (primarySheets.length > 0) {
      resultGroups.push({
        id: 'search-sheets',
        label: 'Matching Sheets',
        items: primarySheets,
      });
    }
    if (otherRegionSheets.length > 0) {
      resultGroups.push({
        id: 'search-other-regions',
        label: 'Other Regions (switches region)',
        items: otherRegionSheets,
      });
    }
    return resultGroups;
  };

  const regionHeader = (
    <RegionSelector region={region} onChange={onRegionChange} />
  );

  const ec3Section: WorkspaceNavSection<CatalogReportSummary> = {
    kind: 'reports',
    id: 'steel',
    label: 'Steel',
    shortLabel: 'Sheets',
    railCode: 'EC3',
    code: 'EN 1993',
    headerSlot: regionHeader,
    searchPlaceholder: 'Search sheets, clauses, series…',
    search: unifiedSearch,
    treeSections: ec3TreeSections,
    ownsReport: (report) => !isGeometryReport(report),
    getReportBreadcrumb: (report) => {
      const profileKey = detectSteelProfileKey(report);
      if (profileKey) {
        const spec = STEEL_PROFILE_BY_KEY.get(profileKey);
        if (spec) return `Steel / ${spec.label}`;
      }
      const cat = classifyClauseCategory(report);
      return `Steel / ${cat.label}`;
    },
  };

  const tablesSection: WorkspaceNavSection<CatalogReportSummary> = {
    kind: 'surface',
    id: 'tables',
    parentId: 'steel',
    ...tablesSurface,
    headerSlot: regionHeader,
    searchPlaceholder: 'Filter 20 series or all sheets…',
    search: unifiedSearch,
  };

  const geometrySection: WorkspaceNavSection<CatalogReportSummary> = {
    kind: 'reports',
    id: 'geometry',
    label: 'Geometry',
    shortLabel: 'Geom',
    railCode: '2D',
    code: 'Shared 2D',
    pinnedBottom: true,
    headerSlot: (
      <div className="flex min-w-0 items-baseline justify-between gap-2 py-0.5">
        <span className="min-w-0 truncate text-xs font-semibold text-sidebar-foreground">
          Geometry · 2D
        </span>
        <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground tabular-nums">
          {geometryReports.length}
        </span>
      </div>
    ),
    searchPlaceholder: 'Search geometry or all sheets…',
    search: unifiedSearch,
    groups: geometryGroups,
    ownsReport: (report) => isGeometryReport(report),
    getReportBreadcrumb: (report) => {
      const cat = classifyGeometryCategory(report);
      return `Geometry / ${cat.label}`;
    },
  };

  return [ec3Section, tablesSection, geometrySection];
}
