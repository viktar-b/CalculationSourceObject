import type { CatalogReportSummary } from '@cs-object/core';
import {
  CalculationApp,
  type CalculationAppCommittedInputsContext,
  type CalculationAppDefaultInputContext,
  diffInputValuesFromDefaults,
  type PathWorkspaceRouterCodec,
  usePathWorkspaceRouter,
  type WorkspaceLocation,
  type WorkspaceReportLocation,
  type WorkspaceUrlParts,
} from '@cs-object/react/workspace';
import { Analytics } from '@vercel/analytics/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  fetchSectionSeriesList,
  type SectionCatalogEntryDto,
  type SectionSeriesId,
  type SectionSeriesSummaryDto,
} from './catalog/api.ts';
import { SectionPresetPicker } from './catalog/SectionPresetPicker.tsx';
import { CalcChangesPage } from './history/CalcChangesPage.tsx';
import { ChangesIndexPage } from './history/ChangesIndexPage.tsx';
import {
  LIBRARY_REPORT_META_BY_ID,
  LIBRARY_REPORT_META_BY_MODULE_ID,
  LIBRARY_ROUTE_INDEX,
} from './lib/browser-route-index.ts';
import {
  buildLibraryNavSections,
  extractStickyInputsForProfile,
  filterPreservedInputsForRegionSwitch,
  getSteelProfileKeyByReportId,
  isReportManufacturingProcessSupported,
  isReportSteelGradeSupported,
  projectStickyInputsForReport,
  type RegionScopeFilter,
  STEEL_PROFILE_BY_KEY,
  type SteelProfileKey,
} from './lib/eurocode-catalog.tsx';
import {
  buildCanonicalTablePath,
  DEFAULT_TABLE_MODE,
  DEFAULT_TABLE_SERIES,
  detectJurisdictionFromPath,
  detectJurisdictionFromReportId,
  getSeriesShape,
  type LibraryRouteIndex,
  parseTablePathname,
  resolveLegacyTablesTarget,
  resolveLibraryRoute,
  upgradeLegacyClientUrl,
} from './lib/routes.ts';
import {
  readStoredDesignBasis,
  type SeriesTableDrilldownPayload,
  type SeriesTableRouteTarget,
  SeriesTablesHeaderActions,
  SeriesTablesSidebar,
  SeriesTablesWorkspaceView,
  TOTAL_SECTION_SERIES_COUNT,
  useSeriesTablesState,
  writeStoredDesignBasis,
} from './tables/SeriesTablesPage.tsx';
import {
  DESIGN_BASES,
  type DesignBasisId,
  formatBasisNdpChips,
  getSupportedModesForShape,
  hasDifferingScalarNdpsForReport,
  isCenReportAffectedByAnyBasis,
  isDesignBasisId,
  REGION_ONLY_CLAUSE_JURISDICTION,
  resolveDifferingScalarNdpsForReport,
  resolveReportIdForRegion,
  resolveTableModeMeta,
  type TableModeId,
} from './tables/table-config.ts';

interface TableReturnContext {
  readonly reportId: string;
  readonly profileKey?: SteelProfileKey;
  readonly seriesId: SectionSeriesId;
  readonly seriesShortLabel: string;
  readonly mode: TableModeId;
  readonly href: string;
  readonly drilldownHadNonReservedInputs: boolean;
  readonly drilldownBasis?: string;
}

interface StickyProfileSection {
  readonly profileKey: SteelProfileKey;
  readonly label?: string;
  readonly inputs: Readonly<Record<string, number>>;
}

const RESERVED_REPORT_QUERY_PARAMS = ['basis'] as const;
const RESERVED_REPORT_QUERY_SET = new Set<string>(RESERVED_REPORT_QUERY_PARAMS);
const UNSAFE_QUERY_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const DEFAULT_ROOT_REPORT_ID =
  LIBRARY_ROUTE_INDEX.entries[0]?.id ?? 'en1993-elastic-constants';

function decodeHashAnchor(hash: string): string | undefined {
  if (!hash || hash.length <= 1) return undefined;
  const raw = hash.slice(1);
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function readQueryRecord(search: string): Record<string, string> {
  const result: Record<string, string> = {};
  const trimmed = search.replace(/^\?/u, '').trim();
  if (!trimmed) return result;
  for (const [key, value] of new URLSearchParams(trimmed).entries()) {
    if (UNSAFE_QUERY_KEYS.has(key) || key === '__path') continue;
    result[key] = value;
  }
  return result;
}

function formatQueryRecord(
  params: Readonly<Record<string, string>> | undefined,
): string {
  if (!params) return '';
  const searchParams = new URLSearchParams();
  for (const key of Object.keys(params).sort()) {
    if (UNSAFE_QUERY_KEYS.has(key) || key === '__path') continue;
    const value = params[key];
    if (typeof value === 'string') {
      searchParams.set(key, value);
    }
  }
  return searchParams.toString();
}

function parseHrefToUrlParts(href: string): WorkspaceUrlParts {
  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
  const parsed = new URL(href, origin);
  return {
    pathname: parsed.pathname,
    search: parsed.search,
    hash: parsed.hash,
  };
}

function parseLibraryLocation(
  url: WorkspaceUrlParts,
  index: LibraryRouteIndex,
): WorkspaceLocation {
  const searchParams = new URLSearchParams(url.search.replace(/^\?/u, ''));
  const resolved = resolveLibraryRoute(url.pathname, searchParams, index);
  const query = readQueryRecord(url.search);
  const hasQuery = Object.keys(query).length > 0;
  const anchor = decodeHashAnchor(url.hash);

  switch (resolved.kind) {
    case 'home':
      return {
        kind: 'report',
        ...(hasQuery ? { inputs: query } : {}),
        ...(anchor ? { anchor } : {}),
      };
    case 'calc':
      return {
        kind: 'report',
        reportId: resolved.reportId,
        ...(hasQuery ? { inputs: query } : {}),
        ...(anchor ? { anchor } : {}),
      };
    case 'tables':
      return {
        kind: 'surface',
        surfaceId: 'tables',
        path: buildCanonicalTablePath(resolved.series, resolved.mode),
        ...(hasQuery ? { query } : {}),
      };
    case 'tables-index': {
      const legacy = resolveLegacyTablesTarget(url.search);
      const nextQuery: Record<string, string> = { ...legacy.extraQuery };
      if (legacy.basis) nextQuery.basis = legacy.basis;
      return {
        kind: 'surface',
        surfaceId: 'tables',
        path: buildCanonicalTablePath(legacy.series, legacy.mode),
        ...(Object.keys(nextQuery).length > 0 ? { query: nextQuery } : {}),
      };
    }
    case 'changes-index':
      return {
        kind: 'surface',
        surfaceId: 'changes-index',
        path: '/changes',
      };
    case 'calc-changes':
      return {
        kind: 'surface',
        surfaceId: 'calc-changes',
        path: resolved.changesPath,
      };
    case 'redirect':
      return parseLibraryLocation(
        parseHrefToUrlParts(resolved.location),
        index,
      );
    case 'not-found':
      return {
        kind: 'report',
        ...(hasQuery ? { inputs: query } : {}),
        ...(anchor ? { anchor } : {}),
      };
  }
}

function formatLibraryLocation(
  location: WorkspaceLocation,
  index: LibraryRouteIndex,
): string {
  if (location.kind === 'report') {
    const basePath = location.reportId
      ? (index.pathById.get(location.reportId) ?? '/')
      : '/';
    const qs = formatQueryRecord(location.inputs);
    const hash = location.anchor
      ? `#${encodeURIComponent(location.anchor)}`
      : '';
    return `${basePath}${qs ? `?${qs}` : ''}${hash}`;
  }

  if (location.surfaceId === 'tables') {
    const basePath =
      location.path ??
      buildCanonicalTablePath(DEFAULT_TABLE_SERIES, DEFAULT_TABLE_MODE);
    const qs = formatQueryRecord(location.query);
    return qs ? `${basePath}?${qs}` : basePath;
  }

  if (location.surfaceId === 'changes-index') {
    return '/changes';
  }

  if (location.surfaceId === 'calc-changes') {
    return location.path ?? '/changes';
  }

  const basePath = location.path ?? '/';
  const qs = formatQueryRecord(location.query);
  const hash = location.anchor ? `#${encodeURIComponent(location.anchor)}` : '';
  return `${basePath}${qs ? `?${qs}` : ''}${hash}`;
}

export function createLibraryRouterCodec(
  index: LibraryRouteIndex = LIBRARY_ROUTE_INDEX,
): PathWorkspaceRouterCodec {
  return {
    parse: (url) => parseLibraryLocation(url, index),
    format: (location) => formatLibraryLocation(location, index),
    upgradeLegacy: (url) => upgradeLegacyClientUrl(url, index),
  };
}

const libraryRouterCodec = createLibraryRouterCodec(LIBRARY_ROUTE_INDEX);

function isPlainLeftClick(event: {
  readonly defaultPrevented: boolean;
  readonly button: number;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
}): boolean {
  return (
    !event.defaultPrevented &&
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  );
}

/**
 * Derive an explicit steel jurisdiction from the current URL when present.
 * Returns `undefined` for jurisdiction-agnostic URLs (`/`, `/geometry/...`,
 * `/tables/...` without `?basis=`, `/changes`) so callers can fall back to
 * persisted `localStorage` or the current active region.
 */
function resolveUrlExplicitRegion(
  location: WorkspaceLocation,
  index: LibraryRouteIndex = LIBRARY_ROUTE_INDEX,
): DesignBasisId | undefined {
  if (location.kind === 'surface') {
    if (location.surfaceId !== 'tables') return undefined;
    const rawBasis = location.query?.basis?.trim().toLowerCase();
    return rawBasis && isDesignBasisId(rawBasis) ? rawBasis : undefined;
  }

  const rawBasis = location.inputs?.basis?.trim().toLowerCase();
  const explicitQueryBasis =
    rawBasis && isDesignBasisId(rawBasis) ? rawBasis : undefined;

  if (!location.reportId) {
    return explicitQueryBasis;
  }

  const canonicalPath = index.pathById.get(location.reportId);
  if (canonicalPath?.startsWith('/geometry/')) {
    return undefined;
  }

  const pathJur = canonicalPath
    ? detectJurisdictionFromPath(canonicalPath)
    : detectJurisdictionFromReportId(location.reportId);
  if (pathJur !== 'cen') {
    return pathJur;
  }
  if (explicitQueryBasis) {
    return explicitQueryBasis;
  }
  return isCenReportAffectedByAnyBasis(location.reportId) ? 'cen' : undefined;
}

function locationSyncKey(location: WorkspaceLocation): string {
  if (location.kind === 'surface') {
    return `surface:${location.surfaceId}:${location.path ?? ''}:${location.query?.basis ?? ''}`;
  }
  return `report:${location.reportId ?? ''}:${location.inputs?.basis ?? ''}`;
}

function locationFullKey(location: WorkspaceLocation): string {
  if (location.kind === 'surface') {
    return `surface:${location.surfaceId}:${location.path ?? ''}:${formatQueryRecord(location.query)}`;
  }
  return `report:${location.reportId ?? ''}:${formatQueryRecord(location.inputs)}`;
}

function stickyRecordsMatch(
  a: Readonly<Record<string, number>>,
  b: Readonly<Record<string, number>>,
): boolean {
  const keysA = Object.keys(a);
  if (keysA.length !== Object.keys(b).length) return false;
  return keysA.every((key) => b[key] === a[key]);
}

function formatStickySectionSummary(sticky: StickyProfileSection): string {
  const grade = sticky.inputs.steel_grade;
  const gradeText =
    typeof grade === 'number' && Number.isFinite(grade)
      ? `S${Math.round(grade)}`
      : undefined;
  if (sticky.label) {
    return gradeText ? `${sticky.label} · ${gradeText}` : sticky.label;
  }
  const spec = STEEL_PROFILE_BY_KEY.get(sticky.profileKey);
  const firstDim = spec?.geometryInputKeys
    .map((key) => sticky.inputs[key])
    .filter((value): value is number => typeof value === 'number')
    .slice(0, 2)
    .join('×');
  const base = firstDim
    ? `${spec?.label ?? sticky.profileKey} ${firstDim}`
    : (spec?.label ?? sticky.profileKey);
  return gradeText ? `${base} · ${gradeText}` : base;
}

export default function App() {
  const router = usePathWorkspaceRouter(libraryRouterCodec);
  const location = router.location;

  const [activeRegion, setActiveRegion] = useState<DesignBasisId>(
    () => resolveUrlExplicitRegion(location) ?? readStoredDesignBasis(),
  );
  const [sheetsRegionFilter, setSheetsRegionFilter] =
    useState<RegionScopeFilter>('all');
  const [seriesRegionFilter, setSeriesRegionFilter] =
    useState<RegionScopeFilter>('all');
  const [lastTableReturn, setLastTableReturn] = useState<TableReturnContext>();
  const [stickySection, setStickySection] = useState<StickyProfileSection>();
  const [cachedSeriesList, setCachedSeriesList] = useState<
    readonly SectionSeriesSummaryDto[]
  >([]);

  const lastReportLocationRef = useRef<WorkspaceReportLocation | undefined>(
    location.kind === 'report' ? location : undefined,
  );
  if (location.kind === 'report') {
    lastReportLocationRef.current = location;
  }
  const activeRegionRef = useRef(activeRegion);
  activeRegionRef.current = activeRegion;
  const stickySectionRef = useRef(stickySection);
  stickySectionRef.current = stickySection;
  const lastTableReturnRef = useRef(lastTableReturn);
  lastTableReturnRef.current = lastTableReturn;
  const lastSyncedLocKeyRef = useRef<string>(locationSyncKey(location));
  const lastStickySyncLocKeyRef = useRef<string>('');
  const preserveStickyOnNextLocationRef = useRef<
    | {
        readonly reportId: string;
        readonly profileKey: SteelProfileKey;
        readonly sticky: StickyProfileSection;
      }
    | undefined
  >(undefined);
  const pendingPresetMetaRef = useRef<
    | {
        readonly reportId: string;
        readonly profileKey: SteelProfileKey;
        readonly designation: string;
        readonly inputs: Readonly<Record<string, number>>;
      }
    | undefined
  >(undefined);

  // Best-effort preload of the 20-series catalog so unified search works on frame 1 in Sheets view.
  useEffect(() => {
    let live = true;
    void fetchSectionSeriesList()
      .then((list) => {
        if (live) setCachedSeriesList(list);
      })
      .catch(() => {
        // Static SERIES_GROUPS fallback remains available if offline.
      });
    return () => {
      live = false;
    };
  }, []);

  // Reset regional scope filters whenever returning to the CEN base standard.
  useEffect(() => {
    if (activeRegion === 'cen') {
      setSheetsRegionFilter('all');
      setSeriesRegionFilter('all');
    }
  }, [activeRegion]);

  // Sync activeRegion when the URL changes (initial load, Back/Forward, direct links).
  // Does NOT overwrite a user's manual Region switch while viewing a region-only clause.
  useEffect(() => {
    const nextKey = locationSyncKey(location);
    if (nextKey === lastSyncedLocKeyRef.current) return;
    lastSyncedLocKeyRef.current = nextKey;
    const explicit = resolveUrlExplicitRegion(location);
    if (explicit && explicit !== activeRegionRef.current) {
      setActiveRegion(explicit);
    }
  }, [location]);

  const isTablesActive =
    location.kind === 'surface' && location.surfaceId === 'tables';
  const isChangesIndex =
    location.kind === 'surface' && location.surfaceId === 'changes-index';
  const calcChangesReportId =
    location.kind === 'surface' &&
    location.surfaceId === 'calc-changes' &&
    location.path
      ? LIBRARY_ROUTE_INDEX.idByChangesPath.get(location.path)
      : undefined;

  const activeTableRouteTarget = useMemo<
    SeriesTableRouteTarget | undefined
  >(() => {
    if (!isTablesActive || location.kind !== 'surface') return undefined;
    const parsed = location.path
      ? parseTablePathname(location.path)
      : undefined;
    const rawBasis = location.query?.basis?.trim().toLowerCase();
    const basis = rawBasis && isDesignBasisId(rawBasis) ? rawBasis : undefined;
    return {
      seriesId: parsed?.series ?? DEFAULT_TABLE_SERIES,
      mode: parsed?.mode ?? DEFAULT_TABLE_MODE,
      basis,
    };
  }, [isTablesActive, location]);

  const navigateHref = useCallback(
    (targetHref: string, options?: { readonly replace?: boolean }) => {
      const parts = parseHrefToUrlParts(targetHref);
      const upgraded = libraryRouterCodec.upgradeLegacy?.(parts);
      const nextLocation = libraryRouterCodec.parse(
        upgraded ? parseHrefToUrlParts(upgraded) : parts,
      );
      const explicit = resolveUrlExplicitRegion(nextLocation);
      if (explicit) {
        setActiveRegion(explicit);
      }
      if (nextLocation.kind === 'report') {
        const hasNonReservedInputs = Boolean(
          nextLocation.inputs &&
            Object.keys(nextLocation.inputs).some(
              (key) => !RESERVED_REPORT_QUERY_SET.has(key),
            ),
        );
        if (!hasNonReservedInputs) {
          setLastTableReturn(undefined);
          setStickySection(undefined);
        }
      }
      router.navigate(nextLocation, options);
      if (
        typeof window !== 'undefined' &&
        nextLocation.kind === 'surface' &&
        (nextLocation.surfaceId === 'changes-index' ||
          nextLocation.surfaceId === 'calc-changes')
      ) {
        window.scrollTo({ top: 0 });
      }
    },
    [router],
  );

  const handleTableDrilldown = useCallback(
    (payload: SeriesTableDrilldownPayload) => {
      const nextLocation = libraryRouterCodec.parse(
        parseHrefToUrlParts(payload.href),
      );
      const profileKey = getSteelProfileKeyByReportId(payload.reportId);
      const drilldownHadNonReservedInputs = Boolean(
        nextLocation.kind === 'report' &&
          nextLocation.inputs &&
          Object.keys(nextLocation.inputs).some(
            (key) => !RESERVED_REPORT_QUERY_SET.has(key),
          ),
      );
      const drilldownBasis =
        nextLocation.kind === 'report' ? nextLocation.inputs?.basis : undefined;

      setLastTableReturn({
        reportId: payload.reportId,
        profileKey,
        seriesId: payload.seriesId,
        seriesShortLabel: payload.seriesShortLabel,
        mode: payload.mode,
        href: payload.tableHref,
        drilldownHadNonReservedInputs,
        drilldownBasis,
      });

      if (profileKey) {
        const stickyInputs = extractStickyInputsForProfile(profileKey, {
          ...payload.sectionInputs,
          ...(typeof payload.inputs.steel_grade === 'number'
            ? { steel_grade: payload.inputs.steel_grade }
            : {}),
        });
        if (Object.keys(stickyInputs).length > 0) {
          const nextSticky: StickyProfileSection = {
            profileKey,
            label: payload.designation,
            inputs: stickyInputs,
          };
          preserveStickyOnNextLocationRef.current = {
            reportId: payload.reportId,
            profileKey,
            sticky: nextSticky,
          };
          pendingPresetMetaRef.current = undefined;
          setStickySection(nextSticky);
        }
      }

      router.navigate(nextLocation, { replace: false });
    },
    [router],
  );

  const handleTableRouteChange = useCallback(
    (
      next: {
        readonly seriesId: SectionSeriesId;
        readonly mode: TableModeId;
        readonly basis: DesignBasisId;
      },
      options?: { readonly replace?: boolean },
    ) => {
      router.navigate(
        {
          kind: 'surface',
          surfaceId: 'tables',
          path: buildCanonicalTablePath(next.seriesId, next.mode),
          query: { basis: next.basis },
        },
        options,
      );
    },
    [router],
  );

  const handleRegionChange = useCallback(
    (nextRegion: DesignBasisId) => {
      const prevRegion = activeRegionRef.current;
      writeStoredDesignBasis(nextRegion);
      setActiveRegion(nextRegion);

      if (isTablesActive && location.kind === 'surface') {
        const parsed = location.path
          ? parseTablePathname(location.path)
          : undefined;
        router.navigate(
          {
            kind: 'surface',
            surfaceId: 'tables',
            path: buildCanonicalTablePath(
              parsed?.series ?? DEFAULT_TABLE_SERIES,
              parsed?.mode ?? DEFAULT_TABLE_MODE,
            ),
            query: {
              ...(location.query ?? {}),
              basis: nextRegion,
            },
          },
          { replace: true },
        );
        return;
      }

      if (location.kind !== 'report') return;

      const currentReportId = location.reportId ?? DEFAULT_ROOT_REPORT_ID;
      const currentPath = LIBRARY_ROUTE_INDEX.pathById.get(currentReportId);
      if (currentPath?.startsWith('/geometry/')) return;

      // Region-only clauses stay open with a non-destructive mismatch banner instead of redirecting.
      if (Object.hasOwn(REGION_ONLY_CLAUSE_JURISDICTION, currentReportId)) {
        return;
      }

      const targetReportId = resolveReportIdForRegion(
        currentReportId,
        nextRegion,
      );
      pendingPresetMetaRef.current = undefined;
      const nextInputs = filterPreservedInputsForRegionSwitch({
        fromReportId: currentReportId,
        toReportId: targetReportId,
        fromRegion: prevRegion,
        toRegion: nextRegion,
        currentInputs: location.inputs,
      });

      const nextLocation: WorkspaceReportLocation = {
        kind: 'report',
        ...(location.reportId !== undefined ||
        targetReportId !== currentReportId
          ? { reportId: targetReportId }
          : {}),
        ...(Object.keys(nextInputs).length > 0 ? { inputs: nextInputs } : {}),
        ...(location.anchor ? { anchor: location.anchor } : {}),
      };
      const targetProfile = getSteelProfileKeyByReportId(targetReportId);
      const currentSticky = stickySectionRef.current;
      if (
        currentSticky &&
        targetProfile &&
        currentSticky.profileKey === targetProfile &&
        locationFullKey(nextLocation) !== locationFullKey(location)
      ) {
        preserveStickyOnNextLocationRef.current = {
          reportId: targetReportId,
          profileKey: targetProfile,
          sticky: currentSticky,
        };
      } else {
        preserveStickyOnNextLocationRef.current = undefined;
      }
      lastSyncedLocKeyRef.current = locationSyncKey(nextLocation);
      if (locationFullKey(nextLocation) !== locationFullKey(location)) {
        router.navigate(nextLocation, { replace: false });
      }
    },
    [isTablesActive, location, router],
  );

  const tablesState = useSeriesTablesState({
    active: isTablesActive,
    routeTarget: activeTableRouteTarget,
    designBasis: activeRegion,
    onDesignBasisChange: handleRegionChange,
    onRouteChange: handleTableRouteChange,
    onDrilldown: handleTableDrilldown,
  });

  // Sync sticky section and table-return state on non-form URL transitions (direct loads, Back/Forward, drilldowns, region swaps, sibling hops).
  useEffect(() => {
    const fullKey = locationFullKey(location);
    if (fullKey === lastStickySyncLocKeyRef.current) return;
    lastStickySyncLocKeyRef.current = fullKey;
    pendingPresetMetaRef.current = undefined;

    if (location.kind !== 'report') {
      preserveStickyOnNextLocationRef.current = undefined;
      return;
    }

    const currentReportId = location.reportId;
    const currentProfile = getSteelProfileKeyByReportId(currentReportId);
    const hasNonReservedInputs = Boolean(
      location.inputs &&
        Object.keys(location.inputs).some(
          (key) => !RESERVED_REPORT_QUERY_SET.has(key),
        ),
    );

    const prevReturn = lastTableReturnRef.current;
    if (prevReturn) {
      const sameProfile =
        Boolean(prevReturn.profileKey) &&
        currentProfile === prevReturn.profileKey;
      const sameReport = currentReportId === prevReturn.reportId;
      if (!sameProfile && !sameReport) {
        setLastTableReturn(undefined);
      } else if (
        prevReturn.drilldownHadNonReservedInputs &&
        !hasNonReservedInputs
      ) {
        setLastTableReturn(undefined);
      } else if (
        !prevReturn.drilldownHadNonReservedInputs &&
        sameReport &&
        location.inputs?.basis !== prevReturn.drilldownBasis &&
        !sameProfile
      ) {
        setLastTableReturn(undefined);
      }
    }

    if (!currentProfile || !currentReportId) {
      preserveStickyOnNextLocationRef.current = undefined;
      if (stickySectionRef.current) setStickySection(undefined);
      return;
    }

    // Preserve authoritative sticky section across table drilldowns, mid-sheet Region switches, and same-profile sibling hops.
    const preserved = preserveStickyOnNextLocationRef.current;
    if (preserved) {
      preserveStickyOnNextLocationRef.current = undefined;
      if (
        preserved.profileKey === currentProfile &&
        preserved.reportId === currentReportId
      ) {
        setStickySection(preserved.sticky);
        return;
      }
    }

    const extracted = extractStickyInputsForProfile(
      currentProfile,
      location.inputs,
    );
    if (Object.keys(extracted).length === 0) {
      if (stickySectionRef.current) setStickySection(undefined);
      return;
    }

    const prev = stickySectionRef.current;
    if (
      prev &&
      prev.profileKey === currentProfile &&
      !prev.label &&
      stickyRecordsMatch(extracted, prev.inputs)
    ) {
      return;
    }
    setStickySection({
      profileKey: currentProfile,
      inputs: extracted,
    });
  }, [location]);

  const handleInputsCommitted = useCallback(
    ({ report, definition, values }: CalculationAppCommittedInputsContext) => {
      const profileKey = getSteelProfileKeyByReportId(report.id);
      if (!profileKey) return;
      const spec = STEEL_PROFILE_BY_KEY.get(profileKey);
      if (!spec) return;

      // Mark the just-written URL so the URL-transition effect does not overwrite ground-truth committed inputs.
      if (typeof window !== 'undefined') {
        lastStickySyncLocKeyRef.current = locationFullKey(
          libraryRouterCodec.parse({
            pathname: window.location.pathname,
            search: window.location.search,
            hash: window.location.hash,
          }),
        );
      }

      const committedSticky = extractStickyInputsForProfile(profileKey, values);
      const schemaDiff = diffInputValuesFromDefaults(definition.inputs, values);
      const nonDefaultSticky = extractStickyInputsForProfile(
        profileKey,
        schemaDiff,
      );
      const prevSticky = stickySectionRef.current;

      const pendingPreset = pendingPresetMetaRef.current;
      pendingPresetMetaRef.current = undefined;

      const undeclaredCarried: Record<string, number> = {};
      if (prevSticky && prevSticky.profileKey === profileKey) {
        if (
          !isReportSteelGradeSupported(report.id) &&
          prevSticky.inputs.steel_grade !== undefined
        ) {
          undeclaredCarried.steel_grade = prevSticky.inputs.steel_grade;
        }
        if (
          !isReportManufacturingProcessSupported(report.id) &&
          prevSticky.inputs.manufacturing_process !== undefined
        ) {
          undeclaredCarried.manufacturing_process =
            prevSticky.inputs.manufacturing_process;
        }
      }

      // 1. Preset selected and committed: adopt its full geometry + designation label (even when dims match defaults).
      if (
        pendingPreset &&
        pendingPreset.profileKey === profileKey &&
        pendingPreset.reportId === report.id &&
        spec.geometryInputKeys.every(
          (key) =>
            committedSticky[key] !== undefined &&
            pendingPreset.inputs[key] !== undefined &&
            Math.abs(committedSticky[key] - pendingPreset.inputs[key]) <= 1e-9,
        )
      ) {
        setStickySection({
          profileKey,
          label: pendingPreset.designation,
          inputs: { ...undeclaredCarried, ...committedSticky },
        });
        return;
      }

      // 2. Named catalog section active on this profile: preserve full geometry + label across load/grade edits.
      if (
        prevSticky &&
        prevSticky.profileKey === profileKey &&
        prevSticky.label
      ) {
        const geometryChanged = spec.geometryInputKeys.some(
          (key) =>
            committedSticky[key] !== undefined &&
            prevSticky.inputs[key] !== undefined &&
            Math.abs(committedSticky[key] - prevSticky.inputs[key]) > 1e-9,
        );
        if (!geometryChanged) {
          const nextInputs = {
            ...prevSticky.inputs,
            ...committedSticky,
          };
          if (stickyRecordsMatch(nextInputs, prevSticky.inputs)) return;
          setStickySection({
            profileKey,
            label: prevSticky.label,
            inputs: nextInputs,
          });
          return;
        }
        if (Object.keys(nonDefaultSticky).length === 0) {
          setStickySection(undefined);
          return;
        }
        setStickySection({
          profileKey,
          inputs: { ...undeclaredCarried, ...committedSticky },
        });
        return;
      }

      // 3. Manual / partial overrides without a named catalog section: track only non-default sticky keys.
      if (Object.keys(nonDefaultSticky).length === 0) {
        if (prevSticky) setStickySection(undefined);
        return;
      }
      const nextInputs = { ...undeclaredCarried, ...nonDefaultSticky };
      if (
        prevSticky &&
        prevSticky.profileKey === profileKey &&
        !prevSticky.label &&
        stickyRecordsMatch(nextInputs, prevSticky.inputs)
      ) {
        return;
      }
      setStickySection({
        profileKey,
        inputs: nextInputs,
      });
    },
    [],
  );

  const handleSelectSurface = useCallback(
    (surfaceId: string | undefined) => {
      if (surfaceId === 'tables') {
        const nextLocation = libraryRouterCodec.parse(
          parseHrefToUrlParts(tablesState.currentTableHref),
        );
        router.navigate(nextLocation, { replace: false });
        return;
      }
      const prev = lastReportLocationRef.current ?? { kind: 'report' as const };
      const region = activeRegionRef.current;
      const prevReportId = prev.reportId ?? DEFAULT_ROOT_REPORT_ID;
      const prevPath = LIBRARY_ROUTE_INDEX.pathById.get(prevReportId);

      if (prevPath?.startsWith('/geometry/')) {
        router.navigate(prev, { replace: false });
        return;
      }

      if (Object.hasOwn(REGION_ONLY_CLAUSE_JURISDICTION, prevReportId)) {
        lastSyncedLocKeyRef.current = locationSyncKey(prev);
        router.navigate(prev, { replace: false });
        return;
      }

      const prevJur = detectJurisdictionFromReportId(prevReportId);
      const rawPrevBasis = prev.inputs?.basis?.trim().toLowerCase();
      const prevRegion: DesignBasisId =
        prevJur !== 'cen'
          ? prevJur
          : rawPrevBasis && isDesignBasisId(rawPrevBasis)
            ? rawPrevBasis
            : 'cen';
      const targetReportId = resolveReportIdForRegion(prevReportId, region);
      pendingPresetMetaRef.current = undefined;
      const targetProfile = getSteelProfileKeyByReportId(targetReportId);
      const currentSticky = stickySectionRef.current;
      if (
        currentSticky &&
        targetProfile &&
        currentSticky.profileKey === targetProfile
      ) {
        preserveStickyOnNextLocationRef.current = {
          reportId: targetReportId,
          profileKey: targetProfile,
          sticky: currentSticky,
        };
      }

      if (targetReportId !== prevReportId || prevRegion !== region) {
        const nextInputs = filterPreservedInputsForRegionSwitch({
          fromReportId: prevReportId,
          toReportId: targetReportId,
          fromRegion: prevRegion,
          toRegion: region,
          currentInputs: prev.inputs,
        });
        const nextLocation: WorkspaceReportLocation = {
          kind: 'report',
          ...(prev.reportId !== undefined || targetReportId !== prevReportId
            ? { reportId: targetReportId }
            : {}),
          ...(Object.keys(nextInputs).length > 0 ? { inputs: nextInputs } : {}),
          ...(prev.anchor ? { anchor: prev.anchor } : {}),
        };
        lastSyncedLocKeyRef.current = locationSyncKey(nextLocation);
        router.navigate(nextLocation, { replace: false });
        return;
      }

      router.navigate(prev, { replace: false });
    },
    [router, tablesState.currentTableHref],
  );

  const buildSidebarReportLocation = useCallback(
    (
      report: CatalogReportSummary,
      options?: { readonly syncRegion?: DesignBasisId },
    ): WorkspaceReportLocation => {
      const targetRegion = options?.syncRegion ?? activeRegion;
      const canonicalPath = LIBRARY_ROUTE_INDEX.pathById.get(report.id);
      const isGeo = Boolean(canonicalPath?.startsWith('/geometry/'));
      const reportJur = isGeo
        ? 'core'
        : detectJurisdictionFromReportId(report.id);
      const inputs: Record<string, string> = {};

      if (
        !isGeo &&
        reportJur === 'cen' &&
        targetRegion !== 'cen' &&
        hasDifferingScalarNdpsForReport(report.id, targetRegion)
      ) {
        inputs.basis = targetRegion;
      }

      // Carry sticky section geometry and steel grade across sibling checks on the same profile.
      const targetProfile = getSteelProfileKeyByReportId(report.id);
      if (
        !options?.syncRegion &&
        stickySection &&
        targetProfile &&
        stickySection.profileKey === targetProfile
      ) {
        const carried = projectStickyInputsForReport(
          report.id,
          stickySection.inputs,
        );
        for (const [key, value] of Object.entries(carried)) {
          inputs[key] = value;
        }
      }

      return {
        kind: 'report',
        reportId: report.id,
        ...(Object.keys(inputs).length > 0 ? { inputs } : {}),
      };
    },
    [activeRegion, stickySection],
  );

  const buildSidebarReportHref = useCallback(
    (
      report: CatalogReportSummary,
      options?: { readonly syncRegion?: DesignBasisId },
    ) => router.buildHref(buildSidebarReportLocation(report, options)),
    [buildSidebarReportLocation, router],
  );

  const handleSidebarReportSelect = useCallback(
    (
      report: CatalogReportSummary,
      options?: { readonly syncRegion?: DesignBasisId },
    ) => {
      if (options?.syncRegion) {
        writeStoredDesignBasis(options.syncRegion);
        setActiveRegion(options.syncRegion);
      }
      pendingPresetMetaRef.current = undefined;
      const targetProfile = getSteelProfileKeyByReportId(report.id);
      if (
        lastTableReturn &&
        (options?.syncRegion ||
          !targetProfile ||
          targetProfile !== lastTableReturn.profileKey)
      ) {
        setLastTableReturn(undefined);
      }
      const nextLocation = buildSidebarReportLocation(report, options);
      if (
        stickySection &&
        (options?.syncRegion ||
          !targetProfile ||
          targetProfile !== stickySection.profileKey)
      ) {
        preserveStickyOnNextLocationRef.current = undefined;
        setStickySection(undefined);
      } else if (
        !options?.syncRegion &&
        stickySection &&
        targetProfile &&
        stickySection.profileKey === targetProfile &&
        locationFullKey(nextLocation) !== locationFullKey(location)
      ) {
        preserveStickyOnNextLocationRef.current = {
          reportId: report.id,
          profileKey: targetProfile,
          sticky: stickySection,
        };
      } else {
        preserveStickyOnNextLocationRef.current = undefined;
      }
      lastSyncedLocKeyRef.current = locationSyncKey(nextLocation);
      router.navigate(nextLocation, { replace: false });
    },
    [
      buildSidebarReportLocation,
      lastTableReturn,
      location,
      router,
      stickySection,
    ],
  );

  const handleSidebarSeriesSelect = useCallback(
    (seriesId: SectionSeriesId) => {
      const supported = getSupportedModesForShape(getSeriesShape(seriesId));
      const targetMode = supported.some(
        (mode) => mode.id === tablesState.selectedMode,
      )
        ? tablesState.selectedMode
        : (supported[0]?.id ?? 'properties');
      const nextPath = buildCanonicalTablePath(seriesId, targetMode);
      router.navigate(
        {
          kind: 'surface',
          surfaceId: 'tables',
          path: nextPath,
          query: { basis: activeRegion },
        },
        { replace: false },
      );
    },
    [activeRegion, router, tablesState.selectedMode],
  );

  const handlePresetApplied = useCallback(
    (entry: SectionCatalogEntryDto) => {
      const currentReportId =
        location.kind === 'report'
          ? (location.reportId ?? DEFAULT_ROOT_REPORT_ID)
          : undefined;
      const profileKey = getSteelProfileKeyByReportId(currentReportId);
      if (!profileKey || !currentReportId) return;
      const nextInputs = extractStickyInputsForProfile(
        profileKey,
        entry.inputs,
      );
      pendingPresetMetaRef.current = {
        reportId: currentReportId,
        profileKey,
        designation: entry.designation,
        inputs: nextInputs,
      };
    },
    [location],
  );

  const handleResetStickySection = useCallback(() => {
    const profileKey = stickySection?.profileKey;
    preserveStickyOnNextLocationRef.current = undefined;
    pendingPresetMetaRef.current = undefined;
    setStickySection(undefined);
    setLastTableReturn(undefined);
    if (location.kind !== 'report') return;
    const currentReportId = location.reportId ?? DEFAULT_ROOT_REPORT_ID;
    const reportJur = detectJurisdictionFromReportId(currentReportId);
    const spec = profileKey ? STEEL_PROFILE_BY_KEY.get(profileKey) : undefined;
    const stickyKeys = new Set<string>([
      ...(spec?.geometryInputKeys ?? []),
      'steel_grade',
      'manufacturing_process',
    ]);
    const nextInputs: Record<string, string> = {};
    if (location.inputs) {
      for (const [key, value] of Object.entries(location.inputs)) {
        if (!stickyKeys.has(key)) {
          nextInputs[key] = value;
        }
      }
    }
    if (
      reportJur === 'cen' &&
      activeRegion !== 'cen' &&
      hasDifferingScalarNdpsForReport(currentReportId, activeRegion)
    ) {
      nextInputs.basis = activeRegion;
    }
    router.navigate(
      {
        kind: 'report',
        ...(location.reportId ? { reportId: location.reportId } : {}),
        ...(Object.keys(nextInputs).length > 0 ? { inputs: nextInputs } : {}),
        ...(location.anchor ? { anchor: location.anchor } : {}),
      },
      { replace: false },
    );
  }, [activeRegion, location, router, stickySection?.profileKey]);

  // Apply Class 1 scalar NDPs for `?basis={region}` on CEN sheets BELOW explicit URL input overrides.
  const isRootReportRoute =
    location.kind === 'report' && location.reportId === undefined;
  const resolveDefaultInputOverrides = useCallback(
    ({
      report,
      locationInputs,
    }: CalculationAppDefaultInputContext):
      | Readonly<Record<string, number>>
      | undefined => {
      const canonicalPath = LIBRARY_ROUTE_INDEX.pathById.get(report.id);
      if (canonicalPath?.startsWith('/geometry/')) return undefined;
      const pathJur = canonicalPath
        ? detectJurisdictionFromPath(canonicalPath)
        : detectJurisdictionFromReportId(report.id);
      if (pathJur !== 'cen') return undefined;

      const rawBasis = locationInputs?.basis?.trim().toLowerCase();
      const basis: DesignBasisId =
        rawBasis && isDesignBasisId(rawBasis)
          ? rawBasis
          : isRootReportRoute
            ? activeRegion
            : 'cen';
      if (basis === 'cen') return undefined;
      const differing = resolveDifferingScalarNdpsForReport(report.id, basis);
      return Object.keys(differing).length > 0 ? differing : undefined;
    },
    [activeRegion, isRootReportRoute],
  );

  const effectiveSeriesList =
    tablesState.seriesList.length > 0
      ? tablesState.seriesList
      : cachedSeriesList;

  const activeReportId =
    location.kind === 'report'
      ? (location.reportId ?? DEFAULT_ROOT_REPORT_ID)
      : undefined;

  // Keep browser document.title synced across SPA navigations (sheets, tables, and changes).
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (isChangesIndex) {
      document.title = 'Calculation Changes — CSO Calculation Library';
      return;
    }
    if (calcChangesReportId) {
      const meta = LIBRARY_REPORT_META_BY_ID.get(calcChangesReportId);
      document.title = meta
        ? `${meta.title} — Changes | CSO Calculation Library`
        : 'Calculation Changes — CSO Calculation Library';
      return;
    }
    if (isTablesActive) {
      const seriesName =
        tablesState.activeSeries?.name ??
        tablesState.selectedSeriesId.toUpperCase();
      document.title = `${seriesName} — ${tablesState.activeModeMeta.label} | CSO Calculation Library`;
      return;
    }
    if (location.kind === 'report') {
      if (!location.reportId) {
        document.title =
          'CSO Calculation Library — Verifiable Eurocode 3 & Section Properties API';
        return;
      }
      const meta = LIBRARY_REPORT_META_BY_ID.get(location.reportId);
      document.title = meta
        ? `${meta.title} — CSO Calculation Library`
        : 'CSO Calculation Library';
    }
  }, [
    calcChangesReportId,
    isChangesIndex,
    isTablesActive,
    location,
    tablesState.activeModeMeta.label,
    tablesState.activeSeries?.name,
    tablesState.selectedSeriesId,
  ]);

  const buildNavSections = useCallback(
    (reports: readonly CatalogReportSummary[]) =>
      buildLibraryNavSections({
        reports,
        region: activeRegion,
        onRegionChange: handleRegionChange,
        sheetsRegionFilter,
        onSheetsRegionFilterChange: setSheetsRegionFilter,
        seriesRegionFilter,
        onSeriesRegionFilterChange: setSeriesRegionFilter,
        activeReportId,
        explicitRouteReportId:
          location.kind === 'report' ? location.reportId : undefined,
        isTablesActive,
        activeSeriesId: tablesState.selectedSeriesId,
        activeTableMode: tablesState.selectedMode,
        seriesList: effectiveSeriesList,
        buildReportHref: buildSidebarReportHref,
        onSelectReport: handleSidebarReportSelect,
        onSelectSeries: handleSidebarSeriesSelect,
        tablesSurface: {
          label: 'Series Tables',
          shortLabel: 'Tables',
          railCode: '⊞',
          code: 'EN 1993',
          href: tablesState.currentTableHref,
          count: tablesState.seriesList.length || TOTAL_SECTION_SERIES_COUNT,
          breadcrumb: 'Steel / Series Tables',
          title: tablesState.activeSeries
            ? `${tablesState.activeSeries.name} · ${tablesState.activeModeMeta.isSizing ? `${tablesState.activeModeMeta.shortLabel} Sizer` : tablesState.activeModeMeta.shortLabel}`
            : 'Series Tables',
          headerActions: <SeriesTablesHeaderActions state={tablesState} />,
          renderSidebar: (ctx) => (
            <SeriesTablesSidebar
              state={tablesState}
              searchInputRef={ctx.searchInputRef}
              onAfterSelect={ctx.closeMobileNav}
              regionFilter={seriesRegionFilter}
            />
          ),
          renderMain: () => <SeriesTablesWorkspaceView state={tablesState} />,
        },
      }),
    [
      activeRegion,
      activeReportId,
      buildSidebarReportHref,
      effectiveSeriesList,
      handleRegionChange,
      handleSidebarReportSelect,
      handleSidebarSeriesSelect,
      isTablesActive,
      location,
      seriesRegionFilter,
      sheetsRegionFilter,
      tablesState,
    ],
  );

  const resolveInvocationLink = useCallback(
    (invocation: { readonly moduleId: string }) => {
      const meta = LIBRARY_REPORT_META_BY_MODULE_ID.get(invocation.moduleId);
      if (!meta) return undefined;
      return {
        reportId: meta.id,
        title: meta.title,
        shortTitle: meta.shortTitle,
        href: LIBRARY_ROUTE_INDEX.pathById.get(meta.id),
      };
    },
    [],
  );

  const activeReportBasis = useMemo<DesignBasisId | undefined>(() => {
    if (location.kind !== 'report') return undefined;
    const raw = location.inputs?.basis?.trim().toLowerCase();
    if (raw && isDesignBasisId(raw)) return raw;
    if (location.reportId) {
      const jur = detectJurisdictionFromReportId(location.reportId);
      if (jur !== 'cen') return jur;
      return isCenReportAffectedByAnyBasis(location.reportId)
        ? 'cen'
        : activeRegion;
    }
    return activeRegion;
  }, [activeRegion, location]);

  return (
    <>
      {isChangesIndex ? (
        <ChangesIndexPage onNavigate={navigateHref} />
      ) : calcChangesReportId ? (
        <CalcChangesPage
          reportId={calcChangesReportId}
          onNavigate={navigateHref}
        />
      ) : (
        <CalculationApp
          brand="CSO Library"
          router={router}
          reservedQueryParams={RESERVED_REPORT_QUERY_PARAMS}
          resolveDefaultInputOverrides={resolveDefaultInputOverrides}
          resolveInvocationLink={resolveInvocationLink}
          onInputsCommitted={handleInputsCommitted}
          buildNavSections={buildNavSections}
          activeSurfaceId={isTablesActive ? 'tables' : undefined}
          onSelectSurface={handleSelectSurface}
          liveReload={false}
          preferDefaultRun={Boolean(
            (import.meta as { readonly env?: { readonly PROD?: boolean } }).env
              ?.PROD,
          )}
          preferCacheableGet={true}
          banner={(report) => {
            if (!report) return null;
            const clauseRegion = REGION_ONLY_CLAUSE_JURISDICTION[report.id];
            if (!clauseRegion || clauseRegion === activeRegion) return null;
            const clauseCode = clauseRegion.toUpperCase();
            const activeCode = activeRegion.toUpperCase();
            return (
              <div
                role="status"
                aria-live="polite"
                data-slot="region-mismatch-banner"
                className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/35 bg-amber-500/10 px-4 py-2 text-xs text-amber-950 dark:text-amber-100 sm:px-6"
              >
                <p className="min-w-0 flex-1">
                  Viewing a <strong>{clauseCode}-only</strong> National Annex
                  clause while sidebar region is <strong>{activeCode}</strong>.
                  This sheet stays open without redirecting.
                </p>
                <button
                  type="button"
                  onClick={() => handleRegionChange(clauseRegion)}
                  className="shrink-0 cursor-pointer border border-amber-600/40 bg-background px-2.5 py-1 text-[11px] font-medium text-foreground transition-colors hover:bg-muted"
                >
                  Switch region to {clauseCode}
                </button>
              </div>
            );
          }}
          checksActions={(report) => {
            const reportProfile = getSteelProfileKeyByReportId(report?.id);
            const showSticky = Boolean(
              stickySection &&
                reportProfile &&
                stickySection.profileKey === reportProfile,
            );
            if (!report && !lastTableReturn && !showSticky) return null;
            const changesHref = report
              ? (LIBRARY_ROUTE_INDEX.changesPathById.get(report.id) ??
                `/calc/${encodeURIComponent(report.id)}/changes`)
              : undefined;
            const activeBasisChip = (() => {
              if (!report) return null;
              const canonicalPath = LIBRARY_ROUTE_INDEX.pathById.get(report.id);
              if (canonicalPath?.startsWith('/geometry/')) return null;

              const effectiveBasis: DesignBasisId =
                activeReportBasis ?? activeRegion;
              const reportJur = detectJurisdictionFromReportId(report.id);

              if (reportJur === 'uk') {
                return (
                  <span
                    data-slot="active-basis-chip"
                    data-basis="uk"
                    data-basis-mode="dedicated"
                    title={DESIGN_BASES.uk.description}
                    className="inline-flex h-7 items-center rounded-none border border-primary/40 bg-primary/10 px-2 font-mono text-[11px] font-medium text-primary"
                  >
                    UK NA · BS EN 1993
                  </span>
                );
              }
              if (reportJur === 'de') {
                return (
                  <span
                    data-slot="active-basis-chip"
                    data-basis="de"
                    data-basis-mode="dedicated"
                    title={DESIGN_BASES.de.description}
                    className="inline-flex h-7 items-center rounded-none border border-primary/40 bg-primary/10 px-2 font-mono text-[11px] font-medium text-primary"
                  >
                    DE · DIN EN 1993 NA
                  </span>
                );
              }

              const ndpChips = formatBasisNdpChips(
                report.id,
                effectiveBasis,
                location.kind === 'report' ? location.inputs : undefined,
              );
              if (effectiveBasis !== 'cen' && ndpChips.length > 0) {
                const ndpText = ndpChips
                  .map((chip) =>
                    chip.custom
                      ? `${chip.label} = ${chip.value} (custom)`
                      : `${chip.label} = ${chip.value}`,
                  )
                  .join(' · ');
                return (
                  <span
                    data-slot="active-basis-chip"
                    data-basis={effectiveBasis}
                    data-basis-mode="scalar-ndp"
                    title={DESIGN_BASES[effectiveBasis].description}
                    className="inline-flex h-7 items-center rounded-none border border-primary/40 bg-primary/10 px-2 font-mono text-[11px] font-medium text-primary tabular-nums"
                  >
                    {DESIGN_BASES[effectiveBasis].shortLabel} · {ndpText}
                  </span>
                );
              }

              if (effectiveBasis !== 'cen') {
                return (
                  <span
                    data-slot="active-basis-chip"
                    data-basis={effectiveBasis}
                    data-basis-mode="cen-identical"
                    title={`No ${DESIGN_BASES[effectiveBasis].shortLabel} scalar NDP differs for this calculation; uses CEN recommended parameters.`}
                    className="inline-flex h-7 items-center rounded-none border border-border bg-muted/50 px-2 font-mono text-[11px] text-muted-foreground"
                  >
                    {effectiveBasis.toUpperCase()} · CEN identical
                  </span>
                );
              }

              return (
                <span
                  data-slot="active-basis-chip"
                  data-basis="cen"
                  data-basis-mode="cen"
                  title={DESIGN_BASES.cen.description}
                  className="inline-flex h-7 items-center rounded-none border border-border bg-muted/50 px-2 font-mono text-[11px] text-muted-foreground"
                >
                  CEN
                </span>
              );
            })();
            return (
              <div className="flex flex-wrap items-center gap-2">
                {activeBasisChip}
                {lastTableReturn && (() => {
                  const returnModeMeta = resolveTableModeMeta(
                    lastTableReturn.mode,
                    getSeriesShape(lastTableReturn.seriesId),
                  );
                  const returnModeLabel = returnModeMeta.isSizing
                    ? `${returnModeMeta.shortLabel} Sizer`
                    : returnModeMeta.shortLabel;
                  return (
                    <a
                      href={lastTableReturn.href}
                      data-slot="back-to-table-link"
                      onClick={(event) => {
                        if (isPlainLeftClick(event)) {
                          event.preventDefault();
                          const targetHref = lastTableReturn.href;
                          setLastTableReturn(undefined);
                          navigateHref(targetHref);
                        }
                      }}
                      className="inline-flex h-7 items-center rounded-none border border-primary/40 bg-primary/10 px-2.5 text-xs font-medium text-primary transition-colors hover:bg-primary/15"
                    >
                      ← Back to {lastTableReturn.seriesShortLabel}{' '}
                      {returnModeLabel} Table
                    </a>
                  );
                })()}
                {showSticky && stickySection && (
                  <span
                    data-slot="sticky-section-chip"
                    className="inline-flex h-7 items-center gap-1.5 rounded-none border border-border bg-muted/50 px-2 font-mono text-[11px] text-foreground"
                  >
                    <span className="truncate max-w-44">
                      {formatStickySectionSummary(stickySection)}
                    </span>
                    <button
                      type="button"
                      data-slot="reset-sticky-section"
                      onClick={handleResetStickySection}
                      className="cursor-pointer border-l border-border pl-1.5 font-sans text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground"
                    >
                      Reset
                    </button>
                  </span>
                )}
                {changesHref && (
                  <a
                    href={changesHref}
                    onClick={(event) => {
                      if (isPlainLeftClick(event)) {
                        event.preventDefault();
                        navigateHref(changesHref);
                      }
                    }}
                    className="inline-flex h-7 items-center rounded-none border border-border bg-background px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                  >
                    See Changes
                  </a>
                )}
              </div>
            );
          }}
          renderInputToolbar={(context) => (
            <SectionPresetPicker
              context={context}
              activeBasis={activeReportBasis}
              onOpenTables={navigateHref}
              onPresetApplied={handlePresetApplied}
            />
          )}
        />
      )}
      <Analytics />
    </>
  );
}
