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
  hasDifferingScalarNdpsForReport,
  isDesignBasisId,
  isSeriesPrimaryForBasis,
  orderSeriesGroupsForBasis,
  REGION_ONLY_CLAUSE_JURISDICTION,
  resolveScalarNdpsForReport,
  type TableModeId,
  UK_CLASS3_OVERLAY_BY_CEN_ID,
  UK_CLASS3_OVERLAY_BY_UK_ID,
} from '../tables/table-config.ts';
import { LIBRARY_ROUTE_INDEX } from './browser-route-index.ts';
import { buildCanonicalTableHref, getSeriesShape } from './routes.ts';
import {
  formatReportScopePath,
  type ParsedLibrarySource,
  parseLibrarySource,
  resolveAssemblyStageDisplay,
  resolveClauseBucket,
  resolveGeometryCategory,
  STEEL_PROFILE_BY_DIR,
  STEEL_PROFILE_BY_KEY,
  STEEL_PROFILES,
  type SteelProfileKey,
  type SteelProfileSpec,
} from './taxonomy.ts';

export {
  STEEL_PROFILE_BY_KEY,
  STEEL_PROFILES,
  type SteelProfileKey,
  type SteelProfileSpec,
};

const CEN_ONLY_OVERLAY_KEYS = new Set([
  'gamma_m0',
  'gamma_m1',
  'gamma_m2',
  'eta',
  'beta_lt',
  'lambda_lt_0',
]);

const UK_ONLY_PFC_RHS_KEYS = new Set(['ltb_method', 'moment_modification_kc']);

function parseReportSource(
  report: Pick<CatalogReportSummary, 'id' | 'source'>,
): ParsedLibrarySource {
  const source = report.source || LIBRARY_ROUTE_INDEX.sourceById.get(report.id);
  return source
    ? parseLibrarySource(source)
    : { kind: 'invalid', normalized: '' };
}

function resolveReportJurisdiction(
  report: Pick<CatalogReportSummary, 'id' | 'source'>,
): 'core' | DesignBasisId {
  const parsed = parseReportSource(report);
  if (parsed.kind === 'core') return 'core';
  if (parsed.kind === 'standards') {
    const jur = parsed.jurisdiction.toLowerCase();
    return isDesignBasisId(jur) ? jur : 'cen';
  }
  const lower = report.id.toLowerCase();
  if (lower.startsWith('uk-')) return 'uk';
  if (lower.startsWith('de-')) return 'de';
  return 'cen';
}

function isGeometryReport(
  report: Pick<CatalogReportSummary, 'id' | 'source'>,
): boolean {
  const parsed = parseReportSource(report);
  return parsed.kind === 'core' && parsed.domain === 'geometry';
}

export function isSteelMemberReport(
  report: Pick<CatalogReportSummary, 'id' | 'source'>,
): boolean {
  const parsed = parseReportSource(report);
  return parsed.kind === 'standards' && parsed.layer === 'assemblies';
}

export function detectSteelProfileKey(
  report: Pick<CatalogReportSummary, 'id' | 'source'>,
): SteelProfileKey | undefined {
  const parsed = parseReportSource(report);
  if (parsed.kind === 'standards' && parsed.layer === 'assemblies') {
    return STEEL_PROFILE_BY_DIR.get(parsed.profileDir)?.key;
  }
  return undefined;
}

export function getSteelProfileKeyByReportId(
  reportId: string | undefined,
): SteelProfileKey | undefined {
  if (!reportId) return undefined;
  return detectSteelProfileKey({ id: reportId });
}

export function isReportSteelGradeSupported(reportId: string): boolean {
  const parsed = parseReportSource({ id: reportId });
  if (parsed.kind !== 'standards' || parsed.layer !== 'assemblies') {
    return false;
  }
  if (parsed.stem === 'properties' || parsed.stem === 'detailing_fire') {
    return false;
  }
  return STEEL_PROFILE_BY_DIR.has(parsed.profileDir);
}

export function isReportManufacturingProcessSupported(
  reportId: string,
): boolean {
  const parsed = parseReportSource({ id: reportId });
  if (parsed.kind !== 'standards' || parsed.layer !== 'assemblies') {
    return false;
  }
  const profileKey = STEEL_PROFILE_BY_DIR.get(parsed.profileDir)?.key;
  if (!profileKey) return false;
  if (profileKey === 'shs' || profileKey === 'rhs') return true;
  if (profileKey === 'chs' || profileKey === 'ehs') {
    return parsed.stem !== 'properties' && parsed.stem !== 'detailing_fire';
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
  const prevNdps = resolveScalarNdpsForReport(fromReportId, fromRegion);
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

  const targetJurisdiction = resolveReportJurisdiction({ id: toReportId });
  if (
    targetJurisdiction === 'cen' &&
    toRegion !== 'cen' &&
    hasDifferingScalarNdpsForReport(toReportId, toRegion)
  ) {
    next.basis = toRegion;
  }

  return next;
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
  readonly onSelectSeries: (
    seriesId: SectionSeriesId,
    options?: { readonly syncRegion?: DesignBasisId },
  ) => void;
  readonly tablesSurface: Omit<
    WorkspaceSurfaceNavSection,
    'kind' | 'id' | 'parentId' | 'headerSlot' | 'search' | 'searchPlaceholder'
  >;
}

function defaultSeriesPrimaryForBasis(
  seriesId: SectionSeriesId,
  basis: DesignBasisId,
): boolean {
  if (basis === 'cen') return true;
  if (basis === 'uk') {
    return (
      seriesId !== 'ipe' &&
      seriesId !== 'hea' &&
      seriesId !== 'heb' &&
      seriesId !== 'hem' &&
      seriesId !== 'upe'
    );
  }
  return (
    seriesId !== 'ub' &&
    seriesId !== 'uc' &&
    seriesId !== 'ubp' &&
    seriesId !== 'pfc' &&
    seriesId !== 'tee-ub' &&
    seriesId !== 'tee-uc'
  );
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

  const geometryReports: {
    readonly report: CatalogReportSummary;
    readonly parsed: Extract<ParsedLibrarySource, { readonly kind: 'core' }>;
  }[] = [];
  const cenAssembliesByProfile = new Map<
    SteelProfileKey,
    {
      readonly report: CatalogReportSummary;
      readonly stageDisplay: ReturnType<typeof resolveAssemblyStageDisplay>;
    }[]
  >();
  const connectionReports: CatalogReportSummary[] = [];
  const clauseBuckets = new Map<
    string,
    {
      readonly label: string;
      readonly order: number;
      readonly items: CatalogReportSummary[];
    }
  >();

  for (const report of reports) {
    const parsed = parseReportSource(report);
    if (parsed.kind === 'invalid') {
      throw new Error(
        `Report "${report.id}" has invalid or missing Layout A source "${report.source ?? ''}"`,
      );
    }

    if (parsed.kind === 'core') {
      geometryReports.push({ report, parsed });
      continue;
    }

    // UK Class 3 assembly overlays swap in place inside Members under UK.
    if (UK_CLASS3_OVERLAY_BY_UK_ID.has(report.id)) {
      continue;
    }

    if (parsed.layer === 'assemblies') {
      const profileSpec = STEEL_PROFILE_BY_DIR.get(parsed.profileDir);
      if (!profileSpec) {
        throw new Error(
          `Unregistered steel profile directory "${parsed.profileDir}" for report "${report.id}"`,
        );
      }
      const stageDisplay = resolveAssemblyStageDisplay(
        parsed.standard,
        parsed.stem,
      );
      let bucket = cenAssembliesByProfile.get(profileSpec.key);
      if (!bucket) {
        bucket = [];
        cenAssembliesByProfile.set(profileSpec.key, bucket);
      }
      bucket.push({ report, stageDisplay });
      continue;
    }

    // Standards clause layer: show only active-region National Annex clauses + shared CEN clauses.
    const regionOnlyJur = REGION_ONLY_CLAUSE_JURISDICTION[report.id];
    if (regionOnlyJur && regionOnlyJur !== region) {
      continue;
    }

    const bucketSpec = resolveClauseBucket(parsed, report.standards);
    if (bucketSpec.isConnection) {
      connectionReports.push(report);
    } else {
      let bucket = clauseBuckets.get(bucketSpec.key);
      if (!bucket) {
        bucket = {
          label: bucketSpec.label,
          order: bucketSpec.order,
          items: [],
        };
        clauseBuckets.set(bucketSpec.key, bucket);
      }
      bucket.items.push(report);
    }
  }

  // Build 12 Member profile accordions cleanly for the selected region (UK swaps Class 3 in place; zero per-row region badge clutter).
  const memberGroups: WorkspaceNavGroup<CatalogReportSummary>[] = [];
  for (const profile of STEEL_PROFILES) {
    const entries = cenAssembliesByProfile.get(profile.key);
    if (!entries || entries.length === 0) continue;
    entries.sort((a, b) => a.stageDisplay.order - b.stageDisplay.order);
    const items: WorkspaceNavItem<CatalogReportSummary>[] = entries.map(
      (entry) => {
        const ukId =
          region === 'uk'
            ? getUkOverlayForCenReport(entry.report.id)
            : undefined;
        const ukReport = ukId ? reportsById.get(ukId) : undefined;
        const activeReport = ukReport ?? entry.report;
        return {
          report: activeReport,
          label: activeReport.shortTitle ?? activeReport.title,
          ...(entry.stageDisplay.subGroup
            ? { subGroup: entry.stageDisplay.subGroup }
            : {}),
          ...(entry.stageDisplay.separatorBefore
            ? { separatorBefore: true }
            : {}),
          href: buildReportHref(activeReport),
          onSelect: () => onSelectReport(activeReport),
        };
      },
    );

    memberGroups.push({
      id: `member:${profile.key}`,
      label: profile.label,
      icon: renderEurocodeSectionIcon(profile.key),
      items,
    });
  }

  const connectionItems: WorkspaceNavItem<CatalogReportSummary>[] =
    connectionReports.map((report) => ({
      report,
      label: report.shortTitle ?? report.title,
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
      items: bucket.items.map((report) => ({
        report,
        label: report.shortTitle ?? report.title,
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

  // Build Geometry groups (Solid Shapes, Hollow Sections, Open Profiles, Geometry Helpers)
  const geoBuckets = new Map<
    string,
    {
      readonly label: string;
      readonly icon: string;
      readonly order: number;
      readonly items: WorkspaceNavItem<CatalogReportSummary>[];
    }
  >();
  for (const { report, parsed } of geometryReports) {
    const cat = resolveGeometryCategory(parsed);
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
      label: report.shortTitle ?? report.title,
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
    const otherRegionSeries: WorkspaceNavSearchResult[] = [];
    for (const group of orderSeriesGroupsForBasis(region)) {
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
        const inActiveRegion = summary
          ? isSeriesPrimaryForBasis(summary, region)
          : defaultSeriesPrimaryForBasis(seriesId, region);
        if (inActiveRegion) {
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
        } else {
          const targetRegion: DesignBasisId =
            region === 'uk' ? 'cen' : 'uk';
          otherRegionSeries.push({
            id: `other-series:${seriesId}`,
            label: `${shortLabel} · ${group.label}`,
            href: buildCanonicalTableHref(seriesId, targetMode, targetRegion),
            badge: targetRegion.toUpperCase(),
            badgeTone: 'accent',
            subtext: `${name} · ${standard}`,
            active: isTablesActive && activeSeriesId === seriesId,
            title: `${name} — ${standard}`,
            onSelect: () =>
              onSelectSeries(seriesId, { syncRegion: targetRegion }),
          });
        }
      }
    }

    const primarySheets: WorkspaceNavSearchResult[] = [];
    const otherRegionSheets: WorkspaceNavSearchResult[] = [
      ...otherRegionSeries,
    ];

    for (const report of reports) {
      const parsed = parseReportSource(report);
      const isGeo = parsed.kind === 'core';
      const reportJur = resolveReportJurisdiction(report);
      const profileSpec =
        parsed.kind === 'standards' && parsed.layer === 'assemblies'
          ? STEEL_PROFILE_BY_DIR.get(parsed.profileDir)
          : undefined;
      const clauseBucket =
        parsed.kind === 'standards' && parsed.layer === 'clauses'
          ? resolveClauseBucket(parsed, report.standards)
          : undefined;
      const geoCat =
        parsed.kind === 'core' ? resolveGeometryCategory(parsed) : undefined;

      const resolvedSource =
        report.source ?? LIBRARY_ROUTE_INDEX.sourceById.get(report.id);
      const scopeSubtext = formatReportScopePath({
        source: resolvedSource,
        standards: report.standards,
        group: report.group,
      });

      const haystack = [
        report.shortTitle,
        report.title,
        report.id,
        report.group,
        report.description,
        scopeSubtext,
        ...(report.standards ?? []),
        ...(report.tags ?? []),
        profileSpec?.label,
        profileSpec?.fullLabel,
        clauseBucket?.label,
        geoCat?.label,
        reportJur !== 'core' ? reportJur : 'geometry 2d',
        reportJur === 'uk' ? 'bs na.2.15 na.2.17' : '',
        reportJur === 'de' ? 'din germany' : '',
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      if (!tokens.every((token) => haystack.includes(token))) continue;

      const rowLabel = report.shortTitle ?? report.title;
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
          label: rowLabel,
          href: buildReportHref(report, { syncRegion: targetRegion }),
          badge: targetRegion.toUpperCase(),
          badgeTone: 'accent',
          subtext: scopeSubtext,
          active: !isTablesActive && activeReportId === report.id,
          title: report.title,
          onSelect: () => onSelectReport(report, { syncRegion: targetRegion }),
        });
      } else {
        primarySheets.push({
          id: `sheet:${report.id}`,
          label: rowLabel,
          href: buildReportHref(report),
          subtext: scopeSubtext,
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

  const regionalSeriesCount =
    seriesList.length > 0
      ? seriesList.filter((item) => isSeriesPrimaryForBasis(item, region))
          .length
      : region === 'uk'
        ? 15
        : region === 'de'
          ? 14
          : (tablesSurface.count ?? 20);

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
      const parsed = parseReportSource(report);
      if (parsed.kind === 'standards' && parsed.layer === 'assemblies') {
        const spec = STEEL_PROFILE_BY_DIR.get(parsed.profileDir);
        if (spec) return `Steel / ${spec.label}`;
      }
      if (parsed.kind === 'standards' && parsed.layer === 'clauses') {
        const bucket = resolveClauseBucket(parsed, report.standards);
        return `Steel / ${bucket.label}`;
      }
      return 'Steel';
    },
  };

  const tablesSection: WorkspaceNavSection<CatalogReportSummary> = {
    kind: 'surface',
    id: 'tables',
    parentId: 'steel',
    ...tablesSurface,
    count: regionalSeriesCount,
    headerSlot: regionHeader,
    searchPlaceholder: 'Filter series or all sheets…',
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
      const parsed = parseReportSource(report);
      if (parsed.kind === 'core') {
        const cat = resolveGeometryCategory(parsed);
        return `Geometry / ${cat.label}`;
      }
      return 'Geometry';
    },
  };

  return [ec3Section, tablesSection, geometrySection];
}
