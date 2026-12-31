import type { CalculationDefinition } from '@cs-object/core';
import {
  type Dispatch,
  type FormEvent,
  type RefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  fetchSectionSeriesList,
  fetchSeriesSections,
  projectPresetInputsForCalculation,
  SERIES_SHORT_LABELS,
  type SectionCatalogEntryDto,
  type SectionSeriesId,
  type SectionSeriesSummaryDto,
} from '../catalog/api.ts';
import { LIBRARY_REPORT_META_BY_ID } from '../lib/browser-route-index.ts';
import { buildCanonicalTableHref, getSeriesShape } from '../lib/routes.ts';
import {
  type BatchProgress,
  buildBatchCacheKey,
  buildDrilldownHref,
  buildSeriesTableRows,
  evaluateSizingRow,
  executeChunkedBatch,
  fetchReportDefinition,
  fetchSeriesTable,
  filterAndSortTableRows,
  getCachedBatchResult,
  getCachedSeriesMass,
  type MergedBatchResult,
  prepareBatchInputRows,
  type SeriesTableRow,
  type SizingEvaluationContext,
  type SizingSummary,
  selectLightestPassingSection,
  setCachedBatchResult,
  setCachedSeriesMass,
  type TableFilterState,
  type TableSortState,
} from './batch-engine.ts';
import {
  buildCsvExport,
  buildExportFilename,
  buildXlsxExport,
  triggerFileDownload,
} from './export.ts';
import {
  DESIGN_BASES,
  DESIGN_BASIS_STORAGE_KEY,
  type DesignBasisId,
  deriveUkMomentModificationKc,
  formatActiveNdpSummary,
  formatScaledValue,
  getPropertiesReportIdForShape,
  getReportIdForShapeMode,
  getSupportedModesForShape,
  isDesignBasisId,
  isSeriesPrimaryForBasis,
  orderSeriesGroupsForBasis,
  resolveBatchOutputKeys,
  resolveEffectiveFixedInputs,
  resolveModeForReportId,
  resolveParameterControls,
  resolveTableColumns,
  resolveTableModeMeta,
  SERIES_GROUPS,
  type TableColumnSpec,
  type TableModeId,
  type TableModeMeta,
  type TableParameterControl,
} from './table-config.ts';

export const TOTAL_SECTION_SERIES_COUNT = SERIES_GROUPS.reduce(
  (sum, group) => sum + group.ids.length,
  0,
);

export interface SeriesTableQuery {
  readonly series?: string;
  readonly mode?: string;
  readonly report?: string;
  readonly basis?: DesignBasisId;
}

export interface SeriesTableDrilldownPayload {
  readonly reportId: string;
  readonly designation: string;
  readonly sectionInputs: Readonly<Record<string, number>>;
  readonly inputs: Readonly<Record<string, number>>;
  readonly href: string;
  readonly seriesId: SectionSeriesId;
  readonly seriesShortLabel: string;
  readonly mode: TableModeId;
  readonly basis: DesignBasisId;
  readonly tableHref: string;
}

export interface SeriesTableRouteTarget {
  readonly seriesId: SectionSeriesId;
  readonly mode: TableModeId;
  readonly basis?: DesignBasisId;
}

export interface UseSeriesTablesStateOptions {
  readonly active: boolean;
  readonly initialQuery?: SeriesTableQuery;
  readonly routeTarget?: SeriesTableRouteTarget;
  /** Optional controlled design basis owned by the host app (synced with the shared Region dropdown). */
  readonly designBasis?: DesignBasisId;
  /** Optional callback invoked when the table state updates design basis. */
  readonly onDesignBasisChange?: (basis: DesignBasisId) => void;
  readonly onRouteChange?: (
    target: {
      readonly seriesId: SectionSeriesId;
      readonly mode: TableModeId;
      readonly basis: DesignBasisId;
    },
    options?: { readonly replace?: boolean },
  ) => void;
  readonly onDrilldown: (payload: SeriesTableDrilldownPayload) => void;
}

export interface SeriesTablesState {
  readonly seriesList: readonly SectionSeriesSummaryDto[];
  readonly seriesById: ReadonlyMap<SectionSeriesId, SectionSeriesSummaryDto>;
  readonly selectedSeriesId: SectionSeriesId;
  readonly setSelectedSeriesId: (seriesId: SectionSeriesId) => void;
  readonly selectedMode: TableModeId;
  readonly setSelectedMode: (mode: TableModeId) => void;
  readonly selectSeriesAndMode: (
    seriesId: SectionSeriesId,
    mode: TableModeId,
  ) => void;
  readonly designBasis: DesignBasisId;
  readonly setDesignBasis: (basis: DesignBasisId) => void;
  readonly activeSeries: SectionSeriesSummaryDto | undefined;
  readonly supportedModes: readonly TableModeMeta[];
  readonly activeModeMeta: TableModeMeta;
  readonly activeReportId: string | undefined;
  readonly activeReportTitle: string | undefined;
  readonly activeNdpSummary: readonly {
    readonly key: string;
    readonly label: string;
    readonly value: string;
  }[];
  readonly parameterControls: readonly TableParameterControl[];
  readonly columns: readonly TableColumnSpec[];
  readonly committedParams: Readonly<Record<string, number>>;
  readonly effectiveFixedInputs: Readonly<Record<string, number>>;
  readonly draftParams: Readonly<Record<string, string>>;
  readonly handleDraftParamChange: (name: string, value: string) => void;
  readonly hasPendingParamEdits: boolean;
  readonly batchResult: MergedBatchResult | undefined;
  readonly allRows: readonly SeriesTableRow[];
  readonly displayedRows: readonly SeriesTableRow[];
  readonly sizingContext: SizingEvaluationContext | undefined;
  readonly sizingSummary: SizingSummary | undefined;
  readonly lightestId: string | undefined;
  readonly progress: BatchProgress | undefined;
  readonly loadingCatalog: boolean;
  readonly loadingContext: boolean;
  readonly computing: boolean;
  readonly isLoading: boolean;
  readonly error: string | undefined;
  readonly filter: TableFilterState;
  readonly setFilter: Dispatch<SetStateAction<TableFilterState>>;
  readonly maxDepthInput: string;
  readonly setMaxDepthInput: (value: string) => void;
  readonly maxMassInput: string;
  readonly setMaxMassInput: (value: string) => void;
  readonly sort: TableSortState;
  readonly handleSort: (columnKey: string) => void;
  readonly sidebarQuery: string;
  readonly setSidebarQuery: (value: string) => void;
  readonly commitDraftParameters: (event?: FormEvent) => void;
  readonly handleSelectParamChange: (name: string, rawValue: string) => void;
  readonly handleRowDrilldown: (entry: SectionCatalogEntryDto) => void;
  readonly buildRowDrilldownHref: (entry: SectionCatalogEntryDto) => string;
  readonly handleExportCsv: () => void;
  readonly handleExportXlsx: () => void;
  readonly applyTableQuery: (query: SeriesTableQuery) => void;
  readonly currentTableHref: string;
}

export interface SeriesTablesPageProps {
  readonly onNavigate: (href: string) => void;
}

export function readStoredDesignBasis(): DesignBasisId {
  if (typeof window === 'undefined') return 'cen';
  try {
    const raw = window.localStorage.getItem(DESIGN_BASIS_STORAGE_KEY);
    if (raw && isDesignBasisId(raw)) return raw;
  } catch {
    // Ignore storage access errors in restricted environments.
  }
  return 'cen';
}

export function writeStoredDesignBasis(basis: DesignBasisId): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DESIGN_BASIS_STORAGE_KEY, basis);
  } catch {
    // Ignore storage write errors in restricted environments.
  }
}

export function resolveInitialDesignBasis(
  query?: SeriesTableQuery,
): DesignBasisId {
  if (query?.basis) return query.basis;
  if (query?.report?.startsWith('uk-')) return 'uk';
  if (query?.report?.startsWith('de-')) return 'de';
  return readStoredDesignBasis();
}

export function parseTableQueryFromSearch(search: string): SeriesTableQuery {
  const params = new URLSearchParams(search.replace(/^\?/, ''));
  const rawBasis = params.get('basis')?.trim().toLowerCase();
  const basis = rawBasis && isDesignBasisId(rawBasis) ? rawBasis : undefined;
  return {
    series: params.get('series')?.trim().toLowerCase() || undefined,
    mode: params.get('mode')?.trim().toLowerCase() || undefined,
    report: params.get('report')?.trim() || undefined,
    basis,
  };
}

function buildTableHref(
  seriesId: SectionSeriesId,
  mode: TableModeId,
  basis: DesignBasisId,
): string {
  return buildCanonicalTableHref(seriesId, mode, basis);
}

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

function resolveRequestedSeries(
  list: readonly SectionSeriesSummaryDto[],
  requested?: string,
): SectionSeriesSummaryDto | undefined {
  if (!requested) return undefined;
  const normalized = requested.trim().toLowerCase();
  if (!normalized) return undefined;
  return (
    list.find((item) => item.id === normalized) ??
    list.find((item) => item.id === `${normalized}-hf`) ??
    list.find((item) => item.shape === normalized)
  );
}

function formatParameterValueForDisplay(
  control: TableParameterControl,
  value: number,
): string {
  const choice = control.choices?.find((item) => item.value === value);
  if (choice?.label) return choice.label;
  return control.unit ? `${value} ${control.unit}` : String(value);
}

function buildDefaultParamState(
  controls: readonly TableParameterControl[],
  preserved?: Readonly<Record<string, number>>,
): {
  readonly committed: Record<string, number>;
  readonly draft: Record<string, string>;
} {
  const committed: Record<string, number> = {};
  const draft: Record<string, string> = {};
  for (const control of controls) {
    const prev = preserved?.[control.name];
    let value = control.defaultValue;
    if (prev !== undefined && Number.isFinite(prev)) {
      const choiceOk =
        !control.choices ||
        control.choices.length === 0 ||
        control.choices.some((choice) => choice.value === prev);
      const minOk = control.min === undefined || prev >= control.min;
      const maxOk = control.max === undefined || prev <= control.max;
      const intOk = control.numericType !== 'int' || Number.isInteger(prev);
      if (choiceOk && minOk && maxOk && intOk) {
        value = prev;
      }
    }
    committed[control.name] = value;
    draft[control.name] = String(value);
  }
  return { committed, draft };
}

export function useSeriesTablesState({
  active,
  initialQuery,
  routeTarget,
  designBasis: controlledBasis,
  onDesignBasisChange,
  onRouteChange,
  onDrilldown,
}: UseSeriesTablesStateOptions): SeriesTablesState {
  const [activated, setActivated] = useState(active);
  const [seriesList, setSeriesList] = useState<
    readonly SectionSeriesSummaryDto[]
  >([]);
  const [selectedSeriesId, setSelectedSeriesIdState] =
    useState<SectionSeriesId>(() => routeTarget?.seriesId ?? 'ipe');
  const [selectedMode, setSelectedModeState] = useState<TableModeId>(
    () => routeTarget?.mode ?? 'properties',
  );
  const [uncontrolledBasis, setUncontrolledBasisState] =
    useState<DesignBasisId>(
      () =>
        controlledBasis ??
        routeTarget?.basis ??
        resolveInitialDesignBasis(initialQuery),
    );
  const designBasis = controlledBasis ?? uncontrolledBasis;
  const [loadedContext, setLoadedContext] = useState<{
    readonly seriesId: SectionSeriesId;
    readonly reportId: string;
    readonly sections: readonly SectionCatalogEntryDto[];
    readonly definition: CalculationDefinition;
  }>();
  const [committedParams, setCommittedParams] = useState<
    Record<string, number>
  >({});
  const [draftParams, setDraftParams] = useState<Record<string, string>>({});
  const [userOverriddenParams, setUserOverriddenParams] = useState<
    ReadonlySet<string>
  >(() => new Set());
  const [batchResult, setBatchResult] = useState<MergedBatchResult>();
  const [massBySectionId, setMassBySectionId] = useState<
    ReadonlyMap<string, number>
  >(() => new Map());
  const [progress, setProgress] = useState<BatchProgress>();
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [loadingContext, setLoadingContext] = useState(false);
  const [computing, setComputing] = useState(false);
  const [error, setError] = useState<string>();
  const [runRevision, setRunRevision] = useState(0);
  const [filter, setFilter] = useState<TableFilterState>({
    query: '',
    maxDepthMm: undefined,
    maxMassKgM: undefined,
    passingOnly: false,
  });
  const [maxDepthInput, setMaxDepthInput] = useState('');
  const [maxMassInput, setMaxMassInput] = useState('');
  const [sort, setSort] = useState<TableSortState>({
    column: 'designation',
    direction: 'asc',
  });
  const [sidebarQuery, setSidebarQuery] = useState('');

  const pendingQueryRef = useRef<SeriesTableQuery | undefined>(initialQuery);
  const initializedFromCatalogRef = useRef(false);
  const seriesListRef = useRef(seriesList);
  seriesListRef.current = seriesList;
  const selectedSeriesIdRef = useRef(selectedSeriesId);
  selectedSeriesIdRef.current = selectedSeriesId;
  const selectedModeRef = useRef(selectedMode);
  selectedModeRef.current = selectedMode;
  const designBasisRef = useRef(designBasis);
  designBasisRef.current = designBasis;
  const committedParamsRef = useRef(committedParams);
  committedParamsRef.current = committedParams;
  const lastSeriesModeKeyRef = useRef<string>('');
  const onDrilldownRef = useRef(onDrilldown);
  onDrilldownRef.current = onDrilldown;
  const onRouteChangeRef = useRef(onRouteChange);
  onRouteChangeRef.current = onRouteChange;
  const routeTargetRef = useRef(routeTarget);
  routeTargetRef.current = routeTarget;

  const selectSeriesAndMode = useCallback(
    (nextSeries: SectionSeriesId, requestedMode: TableModeId) => {
      const shape = getSeriesShape(nextSeries);
      const supported = getSupportedModesForShape(shape);
      const nextMode = supported.some((m) => m.id === requestedMode)
        ? requestedMode
        : (supported[0]?.id ?? 'properties');
      selectedSeriesIdRef.current = nextSeries;
      selectedModeRef.current = nextMode;
      setSelectedSeriesIdState(nextSeries);
      setSelectedModeState(nextMode);
      onRouteChangeRef.current?.(
        {
          seriesId: nextSeries,
          mode: nextMode,
          basis: designBasisRef.current,
        },
        { replace: false },
      );
    },
    [],
  );

  const setSelectedSeriesId = useCallback(
    (nextSeries: SectionSeriesId) => {
      selectSeriesAndMode(nextSeries, selectedModeRef.current);
    },
    [selectSeriesAndMode],
  );

  const setSelectedMode = useCallback(
    (nextMode: TableModeId) => {
      selectSeriesAndMode(selectedSeriesIdRef.current, nextMode);
    },
    [selectSeriesAndMode],
  );

  const onDesignBasisChangeRef = useRef(onDesignBasisChange);
  onDesignBasisChangeRef.current = onDesignBasisChange;

  const setDesignBasis = useCallback((nextBasis: DesignBasisId) => {
    if (onDesignBasisChangeRef.current) {
      onDesignBasisChangeRef.current(nextBasis);
      return;
    }
    writeStoredDesignBasis(nextBasis);
    setUncontrolledBasisState(nextBasis);
    onRouteChangeRef.current?.(
      {
        seriesId: selectedSeriesIdRef.current,
        mode: selectedModeRef.current,
        basis: nextBasis,
      },
      { replace: true },
    );
  }, []);

  useEffect(() => {
    if (active) setActivated(true);
  }, [active]);

  useEffect(() => {
    if (!active || !routeTarget) return;
    const shape = getSeriesShape(routeTarget.seriesId);
    const supported = getSupportedModesForShape(shape);
    const validMode = supported.some((m) => m.id === routeTarget.mode)
      ? routeTarget.mode
      : (supported[0]?.id ?? 'properties');
    setSelectedSeriesIdState(routeTarget.seriesId);
    setSelectedModeState(validMode);
    if (controlledBasis === undefined) {
      if (routeTarget.basis) {
        setUncontrolledBasisState(routeTarget.basis);
      } else {
        setUncontrolledBasisState(readStoredDesignBasis());
      }
    }
    initializedFromCatalogRef.current = true;
  }, [
    active,
    controlledBasis,
    routeTarget?.basis,
    routeTarget?.mode,
    routeTarget?.seriesId,
  ]);

  const applyQueryAgainstList = useCallback(
    (list: readonly SectionSeriesSummaryDto[], query?: SeriesTableQuery) => {
      if (list.length === 0) return;
      if (routeTargetRef.current && !query) {
        initializedFromCatalogRef.current = true;
        return;
      }
      if (controlledBasis === undefined) {
        if (query?.basis) {
          setUncontrolledBasisState(query.basis);
        } else if (query?.report?.startsWith('uk-')) {
          setUncontrolledBasisState('uk');
        } else if (query?.report?.startsWith('de-')) {
          setUncontrolledBasisState('de');
        }
      }

      const requestedSeries = resolveRequestedSeries(list, query?.series);
      const currentSeries = list.find(
        (item) => item.id === selectedSeriesIdRef.current,
      );
      const chosenSeries = requestedSeries ?? currentSeries ?? list[0];
      setSelectedSeriesIdState(chosenSeries.id);

      const supported = getSupportedModesForShape(chosenSeries.shape);
      const requestedMode = supported.find(
        (item) => item.id === query?.mode,
      )?.id;
      if (requestedMode) {
        setSelectedModeState(requestedMode);
      } else if (query?.report) {
        setSelectedModeState(
          resolveModeForReportId(chosenSeries.shape, query.report),
        );
      } else if (
        initializedFromCatalogRef.current &&
        supported.some((item) => item.id === selectedModeRef.current)
      ) {
        setSelectedModeState(selectedModeRef.current);
      } else {
        setSelectedModeState(supported[0]?.id ?? 'properties');
      }
      initializedFromCatalogRef.current = true;
    },
    [controlledBasis],
  );

  const applyTableQuery = useCallback(
    (query: SeriesTableQuery) => {
      const hasQuery = Boolean(
        query.series || query.mode || query.report || query.basis,
      );
      if (!hasQuery) return;
      setActivated(true);
      if (seriesListRef.current.length > 0) {
        pendingQueryRef.current = undefined;
        applyQueryAgainstList(seriesListRef.current, query);
      } else {
        if (controlledBasis === undefined) {
          if (query.basis) {
            setUncontrolledBasisState(query.basis);
          } else if (query.report?.startsWith('uk-')) {
            setUncontrolledBasisState('uk');
          } else if (query.report?.startsWith('de-')) {
            setUncontrolledBasisState('de');
          }
        }
        pendingQueryRef.current = query;
      }
    },
    [applyQueryAgainstList, controlledBasis],
  );

  useEffect(() => {
    if (!activated || seriesListRef.current.length > 0) return;
    let live = true;
    setLoadingCatalog(true);
    void fetchSectionSeriesList()
      .then((list) => {
        if (!live) return;
        setSeriesList(list);
        const queued = pendingQueryRef.current;
        pendingQueryRef.current = undefined;
        applyQueryAgainstList(list, queued);
      })
      .catch((err: unknown) => {
        if (live) {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to load standard section catalog',
          );
        }
      })
      .finally(() => {
        if (live) setLoadingCatalog(false);
      });
    return () => {
      live = false;
    };
  }, [activated, applyQueryAgainstList]);

  const seriesById = useMemo(
    () => new Map(seriesList.map((item) => [item.id, item])),
    [seriesList],
  );

  const activeSeries = seriesById.get(selectedSeriesId);
  const supportedModes = useMemo(
    () => (activeSeries ? getSupportedModesForShape(activeSeries.shape) : []),
    [activeSeries],
  );
  const activeModeMeta = useMemo(
    () =>
      resolveTableModeMeta(
        selectedMode,
        activeSeries?.shape ?? getSeriesShape(selectedSeriesId),
      ),
    [activeSeries?.shape, selectedMode, selectedSeriesId],
  );
  const activeReportId = activeSeries
    ? getReportIdForShapeMode(activeSeries.shape, selectedMode, designBasis)
    : undefined;
  const activeReportTitle = activeReportId
    ? LIBRARY_REPORT_META_BY_ID.get(activeReportId)?.title
    : undefined;

  useEffect(() => {
    if (!activeSeries) return;
    if (!supportedModes.some((mode) => mode.id === selectedMode)) {
      setSelectedModeState(supportedModes[0]?.id ?? 'properties');
    }
  }, [activeSeries, selectedMode, supportedModes]);

  const currentTableHref = useMemo(
    () => buildTableHref(selectedSeriesId, selectedMode, designBasis),
    [designBasis, selectedMode, selectedSeriesId],
  );

  useEffect(() => {
    if (!activated || !activeSeries || !activeReportId) {
      setLoadingContext(false);
      return;
    }
    let live = true;
    const seriesModeKey = `${selectedSeriesId}::${selectedMode}`;
    const isSameSeriesAndMode = lastSeriesModeKeyRef.current === seriesModeKey;
    lastSeriesModeKeyRef.current = seriesModeKey;

    setLoadingContext(true);
    setError(undefined);
    setBatchResult(undefined);
    setProgress(undefined);
    setLoadedContext(undefined);
    if (!isSameSeriesAndMode) {
      setFilter((prev) => ({ ...prev, passingOnly: false }));
      setUserOverriddenParams(new Set());
    }

    void Promise.all([
      fetchSeriesSections(selectedSeriesId),
      fetchReportDefinition(activeReportId),
    ])
      .then(([loadedSections, loadedDef]) => {
        if (!live) return;
        const controls = resolveParameterControls(
          selectedMode,
          loadedDef,
          activeSeries.shape,
        );
        const { committed, draft } = buildDefaultParamState(
          controls,
          isSameSeriesAndMode ? committedParamsRef.current : undefined,
        );
        setCommittedParams(committed);
        setDraftParams(draft);
        if (!isSameSeriesAndMode) {
          setSort(
            resolveTableModeMeta(selectedMode, activeSeries.shape).isSizing
              ? { column: 'mass', direction: 'asc' }
              : { column: 'designation', direction: 'asc' },
          );
        }
        setLoadedContext({
          seriesId: selectedSeriesId,
          reportId: activeReportId,
          sections: loadedSections,
          definition: loadedDef,
        });
      })
      .catch((err: unknown) => {
        if (live) {
          setError(
            err instanceof Error
              ? err.message
              : 'Failed to load series or calculation definition',
          );
        }
      })
      .finally(() => {
        if (live) setLoadingContext(false);
      });

    return () => {
      live = false;
    };
  }, [activated, activeSeries, activeReportId, selectedSeriesId, selectedMode]);

  const isContextMatching =
    loadedContext !== undefined &&
    loadedContext.seriesId === selectedSeriesId &&
    loadedContext.reportId === activeReportId;
  const sections = isContextMatching ? loadedContext.sections : [];
  const definition = isContextMatching ? loadedContext.definition : undefined;

  const parameterControls = useMemo(
    () =>
      definition
        ? resolveParameterControls(
            selectedMode,
            definition,
            activeSeries?.shape,
          )
        : [],
    [activeSeries?.shape, definition, selectedMode],
  );

  const columns = useMemo<readonly TableColumnSpec[]>(
    () => (definition ? resolveTableColumns(selectedMode, definition) : []),
    [definition, selectedMode],
  );

  const declaredInputNames = useMemo(
    () => new Set(definition?.inputs.map((item) => item.name) ?? []),
    [definition],
  );

  const effectiveFixedInputs = useMemo<Readonly<Record<string, number>>>(() => {
    if (!definition) return {};
    return resolveEffectiveFixedInputs({
      basis: designBasis,
      definition,
      params: committedParams,
      userOverriddenKeys: userOverriddenParams,
    });
  }, [committedParams, definition, designBasis, userOverriddenParams]);

  const activeNdpSummary = useMemo(
    () => formatActiveNdpSummary(designBasis, effectiveFixedInputs),
    [designBasis, effectiveFixedInputs],
  );

  useEffect(() => {
    if (
      !definition ||
      !declaredInputNames.has('moment_modification_kc') ||
      userOverriddenParams.has('moment_modification_kc')
    ) {
      return;
    }
    const derivedKc = effectiveFixedInputs.moment_modification_kc;
    if (derivedKc === undefined || !Number.isFinite(derivedKc)) return;
    const defaultLtbMethod =
      definition.inputs.find((item) => item.name === 'ltb_method')?.default ??
      1;
    const defaultKc =
      definition.inputs.find((item) => item.name === 'moment_modification_kc')
        ?.default ?? 1;
    const activeLtbMethod = committedParams.ltb_method ?? defaultLtbMethod;
    const derivedText = String(derivedKc);
    setDraftParams((prev) => {
      let nextKcText = derivedText;
      if (designBasis === 'uk' && activeLtbMethod === 1) {
        const draftC1 = Number(prev.moment_factor_c1);
        const committedC1 = committedParams.moment_factor_c1;
        if (
          prev.moment_factor_c1 !== undefined &&
          Number.isFinite(draftC1) &&
          draftC1 !== committedC1
        ) {
          if (draftC1 > 1) {
            nextKcText = String(deriveUkMomentModificationKc(draftC1));
          } else if (draftC1 > 0 && Number.isFinite(defaultKc)) {
            nextKcText = String(defaultKc);
          }
        }
      }
      return prev.moment_modification_kc === nextKcText
        ? prev
        : { ...prev, moment_modification_kc: nextKcText };
    });
  }, [
    committedParams.ltb_method,
    committedParams.moment_factor_c1,
    declaredInputNames,
    definition,
    designBasis,
    effectiveFixedInputs.moment_modification_kc,
    userOverriddenParams,
  ]);

  const hasPendingParamEdits = useMemo(
    () =>
      parameterControls.some((control) => {
        const raw = draftParams[control.name];
        if (raw === undefined) return false;
        const parsed = Number(raw);
        const committedVal =
          control.name === 'moment_modification_kc' &&
          !userOverriddenParams.has('moment_modification_kc')
            ? (effectiveFixedInputs.moment_modification_kc ??
              committedParams[control.name])
            : committedParams[control.name];
        return !Number.isFinite(parsed) || parsed !== committedVal;
      }),
    [
      committedParams,
      draftParams,
      effectiveFixedInputs.moment_modification_kc,
      parameterControls,
      userOverriddenParams,
    ],
  );

  useEffect(() => {
    if (
      !activated ||
      !activeSeries ||
      !activeReportId ||
      !definition ||
      sections.length === 0
    ) {
      setComputing(false);
      setProgress(undefined);
      return;
    }

    const controller = new AbortController();
    const outputKeys = resolveBatchOutputKeys(
      selectedMode,
      definition,
      columns,
    );

    const modeCacheKey = buildBatchCacheKey(
      selectedSeriesId,
      activeReportId,
      effectiveFixedInputs,
      outputKeys,
      designBasis,
      activeSeries.catalog,
    );
    const propsReportId = getPropertiesReportIdForShape(activeSeries.shape);
    const needSeparateMass =
      propsReportId !== undefined &&
      propsReportId !== activeReportId &&
      !outputKeys.includes('mass_per_metre');
    const cachedMassMap = needSeparateMass
      ? getCachedSeriesMass(selectedSeriesId, activeSeries.catalog)
      : undefined;

    const cachedMode = getCachedBatchResult(modeCacheKey);

    if (cachedMode && (!needSeparateMass || cachedMassMap)) {
      setBatchResult(cachedMode);
      setMassBySectionId(cachedMassMap ?? new Map());
      setComputing(false);
      setProgress(undefined);
      setError(undefined);
      return;
    }

    let live = true;
    setBatchResult(undefined);
    setProgress(undefined);
    setComputing(true);
    setError(undefined);

    const run = async () => {
      if (!cachedMode) {
        const fetchedTable = await fetchSeriesTable({
          catalogId: activeSeries.catalog,
          seriesId: selectedSeriesId,
          mode: selectedMode,
          basis: designBasis,
          shape: activeSeries.shape,
          fixedParams: effectiveFixedInputs,
          controls: parameterControls,
          userOverriddenKeys: userOverriddenParams,
          definition,
          signal: controller.signal,
        });
        if (!live) return;
        if (fetchedTable !== undefined) {
          setCachedBatchResult(modeCacheKey, fetchedTable.batchResult);
          if (fetchedTable.massBySectionId.size > 0) {
            setCachedSeriesMass(
              selectedSeriesId,
              fetchedTable.massBySectionId,
              activeSeries.catalog,
            );
          }
          setMassBySectionId(
            fetchedTable.massBySectionId.size > 0
              ? fetchedTable.massBySectionId
              : (cachedMassMap ?? new Map()),
          );
          setBatchResult(fetchedTable.batchResult);
          return;
        }
      }

      const modeInputRows = prepareBatchInputRows(sections, declaredInputNames);

      const modeRes = cachedMode
        ? cachedMode
        : await executeChunkedBatch({
            reportId: activeReportId,
            rows: modeInputRows,
            fixed: effectiveFixedInputs,
            outputs: outputKeys,
            definition,
            signal: controller.signal,
            onProgress: (nextProgress) => {
              if (live) setProgress(nextProgress);
            },
          });

      if (!live) return;

      if (!cachedMode) {
        setCachedBatchResult(modeCacheKey, modeRes);
      }

      if (outputKeys.includes('mass_per_metre')) {
        const massMap = new Map<string, number>();
        sections.forEach((entry, idx) => {
          const mass = modeRes.outputsByRow[idx]?.mass_per_metre;
          if (mass !== undefined) massMap.set(entry.id, mass);
        });
        if (massMap.size > 0) {
          setCachedSeriesMass(selectedSeriesId, massMap, activeSeries.catalog);
        }
        setMassBySectionId(massMap);
        setBatchResult(modeRes);
        return;
      }

      let resolvedMassMap = cachedMassMap;
      if (needSeparateMass && propsReportId && !resolvedMassMap) {
        const propsDef = await fetchReportDefinition(propsReportId);
        const propsDeclared = new Set(propsDef.inputs.map((item) => item.name));
        const propsRows = prepareBatchInputRows(sections, propsDeclared);
        const massRes = await executeChunkedBatch({
          reportId: propsReportId,
          rows: propsRows,
          outputs: ['mass_per_metre'],
          definition: propsDef,
          signal: controller.signal,
        });
        if (!live) return;
        const nextMass = new Map<string, number>();
        sections.forEach((entry, idx) => {
          const mass = massRes.outputsByRow[idx]?.mass_per_metre;
          if (mass !== undefined) nextMass.set(entry.id, mass);
        });
        setCachedSeriesMass(selectedSeriesId, nextMass, activeSeries.catalog);
        resolvedMassMap = nextMass;
      }

      setMassBySectionId(resolvedMassMap ?? new Map());
      setBatchResult(modeRes);
    };

    void run()
      .catch((err: unknown) => {
        if (!live) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setBatchResult(undefined);
        setError(
          err instanceof Error
            ? err.message
            : 'Series batch calculation failed',
        );
      })
      .finally(() => {
        if (live) {
          setComputing(false);
          setProgress(undefined);
        }
      });

    return () => {
      live = false;
      controller.abort();
      setComputing(false);
      setProgress(undefined);
    };
  }, [
    activated,
    activeReportId,
    activeSeries,
    columns,
    declaredInputNames,
    definition,
    designBasis,
    effectiveFixedInputs,
    parameterControls,
    runRevision,
    sections,
    selectedMode,
    selectedSeriesId,
    userOverriddenParams,
  ]);

  const allRows = useMemo<readonly SeriesTableRow[]>(() => {
    if (!batchResult || error || sections.length === 0) return [];
    return buildSeriesTableRows(sections, batchResult, massBySectionId);
  }, [sections, batchResult, error, massBySectionId]);

  const sizingContext = useMemo<SizingEvaluationContext | undefined>(
    () =>
      activeModeMeta.isSizing
        ? { mode: selectedMode, reportId: activeReportId }
        : undefined,
    [activeModeMeta.isSizing, selectedMode, activeReportId],
  );

  const sizingSummary = useMemo(() => {
    if (!sizingContext || allRows.length === 0) return undefined;
    return selectLightestPassingSection(allRows, sizingContext);
  }, [sizingContext, allRows]);

  const displayedRows = useMemo(
    () => filterAndSortTableRows(allRows, filter, sort, sizingContext),
    [allRows, filter, sort, sizingContext],
  );

  const isLoading =
    loadingCatalog ||
    loadingContext ||
    computing ||
    (activated &&
      !error &&
      (!activeSeries ||
        !isContextMatching ||
        (sections.length > 0 && !batchResult)));

  const handleSort = useCallback((columnKey: string) => {
    setSort((current) => {
      if (current.column === columnKey) {
        return {
          column: columnKey,
          direction: current.direction === 'asc' ? 'desc' : 'asc',
        };
      }
      return {
        column: columnKey,
        direction:
          columnKey === 'designation' ||
          columnKey === 'mass' ||
          columnKey === 'depth'
            ? 'asc'
            : 'desc',
      };
    });
  }, []);

  const handleDraftParamChange = useCallback(
    (name: string, value: string) => {
      if (name === 'moment_modification_kc') {
        setUserOverriddenParams((prev) => {
          if (prev.has('moment_modification_kc')) return prev;
          const next = new Set(prev);
          next.add('moment_modification_kc');
          return next;
        });
      }
      setDraftParams((prev) => {
        const next = { ...prev, [name]: value };
        if (
          name === 'moment_factor_c1' &&
          designBasis === 'uk' &&
          declaredInputNames.has('moment_modification_kc') &&
          !userOverriddenParams.has('moment_modification_kc')
        ) {
          const parsedC1 = Number(value);
          const ltbMethod = Number(
            prev.ltb_method ?? committedParamsRef.current.ltb_method ?? 1,
          );
          if (ltbMethod === 1 && Number.isFinite(parsedC1) && parsedC1 > 1) {
            next.moment_modification_kc = String(
              deriveUkMomentModificationKc(parsedC1),
            );
          } else if (Number.isFinite(parsedC1) && parsedC1 > 0) {
            next.moment_modification_kc = '1';
          }
        }
        return next;
      });
    },
    [declaredInputNames, designBasis, userOverriddenParams],
  );

  const commitDraftParameters = useCallback(
    (event?: FormEvent) => {
      event?.preventDefault();
      const next: Record<string, number> = { ...committedParams };
      for (const control of parameterControls) {
        const raw = draftParams[control.name];
        if (raw === undefined || raw.trim() === '') continue;
        const parsed = Number(raw);
        if (!Number.isFinite(parsed)) continue;
        if (control.numericType === 'int' && !Number.isInteger(parsed)) {
          continue;
        }
        next[control.name] = parsed;
      }
      setCommittedParams(next);
      setRunRevision((rev) => rev + 1);
    },
    [committedParams, draftParams, parameterControls],
  );

  const handleSelectParamChange = useCallback(
    (name: string, rawValue: string) => {
      const parsed = Number(rawValue);
      const shouldSyncKc =
        name === 'ltb_method' &&
        declaredInputNames.has('moment_modification_kc') &&
        !userOverriddenParams.has('moment_modification_kc');
      const defaultKc =
        definition?.inputs.find(
          (item) => item.name === 'moment_modification_kc',
        )?.default ?? 1;
      setDraftParams((prev) => {
        const next = { ...prev, [name]: rawValue };
        if (shouldSyncKc) {
          const parsedC1 = Number(
            prev.moment_factor_c1 ??
              committedParamsRef.current.moment_factor_c1 ??
              1,
          );
          if (
            designBasis === 'uk' &&
            parsed === 1 &&
            Number.isFinite(parsedC1) &&
            parsedC1 > 1
          ) {
            next.moment_modification_kc = String(
              deriveUkMomentModificationKc(parsedC1),
            );
          } else if (Number.isFinite(defaultKc)) {
            next.moment_modification_kc = String(defaultKc);
          }
        }
        return next;
      });
      if (Number.isFinite(parsed)) {
        setCommittedParams((prev) => {
          const next = { ...prev, [name]: parsed };
          if (shouldSyncKc && parsed !== 1 && Number.isFinite(defaultKc)) {
            next.moment_modification_kc = defaultKc;
          }
          return next;
        });
      }
    },
    [declaredInputNames, definition, designBasis, userOverriddenParams],
  );

  const buildRowDrilldownHref = useCallback(
    (entry: SectionCatalogEntryDto): string => {
      if (!activeReportId) return '/';
      return buildDrilldownHref(
        activeReportId,
        entry,
        effectiveFixedInputs,
        declaredInputNames,
        {
          basis: designBasis,
          definitionInputs: definition?.inputs,
        },
      );
    },
    [
      activeReportId,
      declaredInputNames,
      definition?.inputs,
      designBasis,
      effectiveFixedInputs,
    ],
  );

  const handleRowDrilldown = useCallback(
    (entry: SectionCatalogEntryDto) => {
      if (!activeReportId) return;
      const projected = projectPresetInputsForCalculation(
        entry,
        declaredInputNames,
      );
      const inputs: Record<string, number> = { ...projected };
      for (const [key, value] of Object.entries(effectiveFixedInputs)) {
        if (
          typeof value === 'number' &&
          Number.isFinite(value) &&
          declaredInputNames.has(key)
        ) {
          inputs[key] = value;
        }
      }
      const href = buildDrilldownHref(
        activeReportId,
        entry,
        effectiveFixedInputs,
        declaredInputNames,
        {
          basis: designBasis,
          definitionInputs: definition?.inputs,
        },
      );
      onDrilldownRef.current({
        reportId: activeReportId,
        designation: entry.designation,
        sectionInputs: entry.inputs,
        inputs,
        href,
        seriesId: selectedSeriesId,
        seriesShortLabel: SERIES_SHORT_LABELS[selectedSeriesId],
        mode: selectedMode,
        basis: designBasis,
        tableHref: buildTableHref(selectedSeriesId, selectedMode, designBasis),
      });
    },
    [
      activeReportId,
      declaredInputNames,
      definition?.inputs,
      designBasis,
      effectiveFixedInputs,
      selectedMode,
      selectedSeriesId,
    ],
  );

  const buildExportData = useCallback(() => {
    if (
      !activeSeries ||
      !activeReportId ||
      !batchResult ||
      error ||
      displayedRows.length === 0
    ) {
      return undefined;
    }
    const controlParamNames = new Set(
      parameterControls.map((control) => control.name),
    );
    const controlParams = parameterControls.map((control) => ({
      label: control.label,
      value: formatParameterValueForDisplay(
        control,
        effectiveFixedInputs[control.name] ??
          committedParams[control.name] ??
          control.defaultValue,
      ),
    }));
    const ndpParams = activeNdpSummary
      .filter((item) => !controlParamNames.has(item.key))
      .map((item) => ({
        label: item.label,
        value: item.value,
      }));
    return {
      metadata: {
        seriesName: activeSeries.name,
        seriesId: activeSeries.id,
        standard: activeSeries.standard,
        modeLabel: activeModeMeta.label,
        modeId: selectedMode,
        designBasis,
        designBasisLabel: DESIGN_BASES[designBasis].label,
        reportId: activeReportId,
        ...(activeReportTitle ? { reportTitle: activeReportTitle } : {}),
        parameters: [...controlParams, ...ndpParams],
        includeStatus: Boolean(activeModeMeta.isSizing),
        utilizationKey: activeModeMeta.utilizationKey,
      },
      columns,
      rows: displayedRows,
    };
  }, [
    activeModeMeta.isSizing,
    activeModeMeta.label,
    activeModeMeta.utilizationKey,
    activeNdpSummary,
    activeReportId,
    activeReportTitle,
    activeSeries,
    batchResult,
    columns,
    committedParams,
    designBasis,
    displayedRows,
    effectiveFixedInputs,
    error,
    parameterControls,
    selectedMode,
  ]);

  const handleExportCsv = useCallback(() => {
    const data = buildExportData();
    if (!data) return;
    const csv = buildCsvExport(data);
    triggerFileDownload(
      buildExportFilename(selectedSeriesId, selectedMode, 'csv'),
      csv,
      'text/csv;charset=utf-8',
    );
  }, [buildExportData, selectedMode, selectedSeriesId]);

  const handleExportXlsx = useCallback(() => {
    const data = buildExportData();
    if (!data) return;
    const bytes = buildXlsxExport(data);
    triggerFileDownload(
      buildExportFilename(selectedSeriesId, selectedMode, 'xlsx'),
      bytes,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
  }, [buildExportData, selectedMode, selectedSeriesId]);

  const lightestId = sizingSummary?.lightest?.entry.id;

  return useMemo<SeriesTablesState>(
    () => ({
      seriesList,
      seriesById,
      selectedSeriesId,
      setSelectedSeriesId,
      selectedMode,
      setSelectedMode,
      selectSeriesAndMode,
      designBasis,
      setDesignBasis,
      activeSeries,
      supportedModes,
      activeModeMeta,
      activeReportId,
      activeReportTitle,
      activeNdpSummary,
      parameterControls,
      columns,
      committedParams,
      effectiveFixedInputs,
      draftParams,
      handleDraftParamChange,
      hasPendingParamEdits,
      batchResult,
      allRows,
      displayedRows,
      sizingContext,
      sizingSummary,
      lightestId,
      progress,
      loadingCatalog,
      loadingContext,
      computing,
      isLoading,
      error,
      filter,
      setFilter,
      maxDepthInput,
      setMaxDepthInput,
      maxMassInput,
      setMaxMassInput,
      sort,
      handleSort,
      sidebarQuery,
      setSidebarQuery,
      commitDraftParameters,
      handleSelectParamChange,
      handleRowDrilldown,
      buildRowDrilldownHref,
      handleExportCsv,
      handleExportXlsx,
      applyTableQuery,
      currentTableHref,
    }),
    [
      activeModeMeta,
      activeNdpSummary,
      activeReportId,
      activeReportTitle,
      activeSeries,
      allRows,
      applyTableQuery,
      batchResult,
      buildRowDrilldownHref,
      columns,
      commitDraftParameters,
      committedParams,
      computing,
      currentTableHref,
      designBasis,
      displayedRows,
      draftParams,
      effectiveFixedInputs,
      error,
      filter,
      handleDraftParamChange,
      handleExportCsv,
      handleExportXlsx,
      handleRowDrilldown,
      handleSelectParamChange,
      handleSort,
      hasPendingParamEdits,
      isLoading,
      lightestId,
      loadingCatalog,
      loadingContext,
      maxDepthInput,
      maxMassInput,
      parameterControls,
      progress,
      selectedMode,
      selectedSeriesId,
      seriesById,
      seriesList,
      setDesignBasis,
      selectSeriesAndMode,
      setSelectedMode,
      setSelectedSeriesId,
      sidebarQuery,
      sizingContext,
      sizingSummary,
      sort,
      supportedModes,
    ],
  );
}

export function SeriesTablesHeaderActions({
  state,
}: {
  readonly state: SeriesTablesState;
}) {
  const disabled =
    state.displayedRows.length === 0 || state.isLoading || Boolean(state.error);
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        id="export-csv"
        disabled={disabled}
        onClick={state.handleExportCsv}
        className="h-8 cursor-pointer border border-border bg-background px-2.5 text-xs font-medium whitespace-nowrap text-foreground transition-colors hover:bg-muted disabled:pointer-events-none disabled:opacity-50"
      >
        Export CSV
      </button>
      <button
        type="button"
        id="export-xlsx"
        disabled={disabled}
        onClick={state.handleExportXlsx}
        className="h-8 cursor-pointer border border-primary bg-primary px-2.5 text-xs font-medium whitespace-nowrap text-primary-foreground transition-colors hover:bg-primary/85 disabled:pointer-events-none disabled:opacity-50"
      >
        Export Excel (.xlsx)
      </button>
    </div>
  );
}

export function SeriesTablesSidebar({
  state,
  searchInputRef,
  onAfterSelect,
  standalone = false,
  regionFilter = 'all',
}: {
  readonly state: SeriesTablesState;
  readonly searchInputRef?: RefObject<HTMLInputElement | null>;
  readonly onAfterSelect?: () => void;
  /** When true (standalone SeriesTablesPage), renders its own header and filter input. */
  readonly standalone?: boolean;
  /** Optional regional scope filter (`'regional'` shows primary series for the active non-CEN basis). */
  readonly regionFilter?: 'all' | 'regional';
}) {
  const searchId = useId();
  const {
    seriesList,
    seriesById,
    selectedSeriesId,
    setSelectedSeriesId,
    selectedMode,
    selectSeriesAndMode,
    designBasis,
    loadingCatalog,
    sidebarQuery,
    setSidebarQuery,
  } = state;

  const effectiveRegionFilter: 'all' | 'regional' =
    designBasis === 'cen' ? 'all' : regionFilter;

  const queryTokens = useMemo(
    () =>
      standalone
        ? sidebarQuery
            .trim()
            .toLowerCase()
            .split(/\s+/)
            .filter((token) => token.length > 0)
        : [],
    [sidebarQuery, standalone],
  );
  const isSearching = queryTokens.length > 0;

  const filteredGroups = useMemo(() => {
    const groups: {
      readonly label: string;
      readonly items: readonly SectionSeriesSummaryDto[];
    }[] = [];
    for (const group of orderSeriesGroupsForBasis(designBasis)) {
      const items: SectionSeriesSummaryDto[] = [];
      for (const id of group.ids) {
        const summary = seriesById.get(id);
        if (!summary) continue;
        if (
          effectiveRegionFilter === 'regional' &&
          !isSearching &&
          !isSeriesPrimaryForBasis(summary, designBasis)
        ) {
          continue;
        }
        if (queryTokens.length > 0) {
          const haystack = [
            SERIES_SHORT_LABELS[id],
            summary.name,
            summary.id,
            summary.standard,
            group.label,
          ]
            .join(' ')
            .toLowerCase();
          if (!queryTokens.every((token) => haystack.includes(token))) {
            continue;
          }
        }
        items.push(summary);
      }
      if (items.length > 0) {
        groups.push({ label: group.label, items });
      }
    }
    return groups;
  }, [designBasis, effectiveRegionFilter, isSearching, queryTokens, seriesById]);

  const totalMatches = useMemo(
    () => filteredGroups.reduce((sum, group) => sum + group.items.length, 0),
    [filteredGroups],
  );

  function handleSelect(seriesId: SectionSeriesId) {
    setSelectedSeriesId(seriesId);
    onAfterSelect?.();
  }

  function handleBeamSizerShortcut() {
    const currentShape = getSeriesShape(selectedSeriesId);
    const supportsBeamCheck = getSupportedModesForShape(currentShape).some(
      (mode) => mode.id === 'beam-check',
    );
    const targetSeries: SectionSeriesId = supportsBeamCheck
      ? selectedSeriesId
      : designBasis === 'uk'
        ? 'ub'
        : 'ipe';
    selectSeriesAndMode(targetSeries, 'beam-check');
    onAfterSelect?.();
  }

  const isBeamSizerActive = selectedMode === 'beam-check';

  const listContent = (
    <div className="min-w-0 px-2 py-2">
      {!isSearching && (
        <button
          type="button"
          data-slot="beam-sizer-shortcut"
          aria-pressed={isBeamSizerActive}
          onClick={handleBeamSizerShortcut}
          className={`mb-2 flex w-full min-w-0 cursor-pointer items-center justify-between gap-2 rounded-md border px-2 py-1.5 text-left text-[11px] font-semibold transition-colors outline-none focus-visible:ring-1 focus-visible:ring-sidebar-ring/60 ${
            isBeamSizerActive
              ? 'border-sidebar-primary bg-sidebar-primary/15 text-sidebar-primary'
              : 'border-sidebar-primary/45 bg-sidebar-primary/8 text-sidebar-primary hover:bg-sidebar-primary/15'
          }`}
        >
          <span className="min-w-0 truncate">Beam Sizer</span>
          <span className="shrink-0 font-mono text-[10px] font-medium opacity-85">
            ULS
          </span>
        </button>
      )}

      {loadingCatalog && seriesList.length === 0 ? (
        <p className="px-2 py-8 text-center text-xs text-muted-foreground">
          Loading {TOTAL_SECTION_SERIES_COUNT} standard series…
        </p>
      ) : filteredGroups.length === 0 ? (
        <div className="flex flex-col items-center gap-2 px-3 py-10 text-center">
          <p className="text-xs text-muted-foreground">
            No matching section series.
          </p>
          {isSearching && (
            <button
              type="button"
              onClick={() => setSidebarQuery('')}
              className="cursor-pointer rounded border border-sidebar-border bg-background px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-sidebar-accent"
            >
              Clear filter
            </button>
          )}
        </div>
      ) : (
        <div className="min-w-0 space-y-2 pb-2">
          {filteredGroups.map((group) => (
            <section
              key={group.label}
              aria-label={group.label}
              className="min-w-0"
            >
              <div className="flex min-w-0 items-center justify-between gap-2 px-1 pt-1 pb-1">
                <span className="min-w-0 truncate font-mono text-[9.5px] font-semibold tracking-wider text-muted-foreground/80 uppercase">
                  {group.label}
                </span>
                <span className="shrink-0 font-mono text-[10px] text-muted-foreground/70 tabular-nums">
                  {group.items.length}
                </span>
              </div>
              <ul className="min-w-0 space-y-0.5">
                {group.items.map((summary) => {
                  const isActive = selectedSeriesId === summary.id;
                  const shortLabel = SERIES_SHORT_LABELS[summary.id];
                  const supported = getSupportedModesForShape(summary.shape);
                  const targetMode = supported.some(
                    (m) => m.id === state.selectedMode,
                  )
                    ? state.selectedMode
                    : (supported[0]?.id ?? 'properties');
                  const seriesHref = buildTableHref(
                    summary.id,
                    targetMode,
                    state.designBasis,
                  );
                  return (
                    <li key={summary.id} className="min-w-0">
                      <a
                        href={seriesHref}
                        draggable={false}
                        data-slot="series-sidebar-item"
                        data-series-id={summary.id}
                        aria-current={isActive ? 'true' : undefined}
                        title={`${summary.name} — ${summary.standard} (${summary.count})`}
                        onClick={(event) => {
                          if (isPlainLeftClick(event)) {
                            event.preventDefault();
                            handleSelect(summary.id);
                          }
                        }}
                        className={`flex w-full min-w-0 cursor-pointer select-none flex-col rounded-r-md border-l-2 py-1 pl-2 pr-1.5 text-left transition-colors outline-none focus-visible:ring-1 focus-visible:ring-sidebar-ring/60 focus-visible:ring-inset ${
                          isActive
                            ? 'border-sidebar-primary bg-sidebar-primary/10 text-sidebar-foreground'
                            : 'border-transparent text-muted-foreground hover:border-sidebar-border hover:bg-sidebar-accent/70 hover:text-sidebar-foreground'
                        }`}
                      >
                        <span className="flex w-full min-w-0 items-start justify-between gap-1.5">
                          <span
                            className={`min-w-0 flex-1 whitespace-normal break-words [overflow-wrap:anywhere] line-clamp-2 text-xs leading-snug ${
                              isActive
                                ? 'font-semibold text-sidebar-foreground'
                                : 'font-medium text-sidebar-foreground/90'
                            }`}
                          >
                            {shortLabel}
                          </span>
                          <span
                            className={`mt-0.5 shrink-0 font-mono text-[10px] leading-none tabular-nums ${
                              isActive
                                ? 'font-medium text-sidebar-primary'
                                : 'text-muted-foreground/75'
                            }`}
                          >
                            {summary.count}
                          </span>
                        </span>
                        <span className="mt-0.5 block w-full min-w-0 max-w-full truncate text-[10px] leading-tight text-muted-foreground/85">
                          {summary.name}
                        </span>
                      </a>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );

  if (!standalone) {
    return (
      <div data-slot="series-tables-sidebar" className="min-w-0 font-sans">
        {listContent}
      </div>
    );
  }

  return (
    <div
      data-slot="series-tables-sidebar"
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden font-sans"
    >
      <div className="min-w-0 shrink-0 border-b border-sidebar-border">
        <div className="flex min-w-0 items-baseline justify-between gap-2 px-3 pt-2.5 pb-1.5">
          <div className="flex min-w-0 items-baseline gap-1.5">
            <span className="min-w-0 truncate text-[13px] font-semibold tracking-tight text-sidebar-foreground">
              Series Tables
            </span>
            <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground">
              EN 1993
            </span>
          </div>
          <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground/80 tabular-nums">
            {seriesList.length || TOTAL_SECTION_SERIES_COUNT}
          </span>
        </div>

        <div className="min-w-0 px-2.5 pb-2">
          <div className="relative min-w-0">
            <svg
              aria-hidden="true"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground/80"
            >
              <circle cx="7" cy="7" r="4.75" />
              <path d="m10.5 10.5 3.25 3.25" strokeLinecap="round" />
            </svg>
            <input
              ref={searchInputRef}
              id={searchId}
              type="search"
              value={sidebarQuery}
              onChange={(event) => setSidebarQuery(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && sidebarQuery) {
                  event.preventDefault();
                  setSidebarQuery('');
                } else if (event.key === 'Enter' && isSearching) {
                  const first = filteredGroups[0]?.items[0];
                  if (first) {
                    event.preventDefault();
                    handleSelect(first.id);
                  }
                }
              }}
              placeholder="Filter series…"
              aria-label="Filter series"
              className="h-7 w-full min-w-0 rounded-md border border-sidebar-border/90 bg-background pl-7 pr-7 font-sans text-xs outline-none placeholder:text-muted-foreground/75 focus-visible:border-sidebar-primary/70 focus-visible:ring-1 focus-visible:ring-sidebar-primary/30 [&::-webkit-search-cancel-button]:hidden"
            />
            {sidebarQuery ? (
              <button
                type="button"
                aria-label="Clear series filter"
                onClick={() => setSidebarQuery('')}
                className="absolute top-1/2 right-1.5 inline-flex size-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded text-muted-foreground transition-colors hover:text-foreground"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  className="size-3"
                >
                  <path d="M4 4l8 8M12 4l-8 8" strokeLinecap="round" />
                </svg>
              </button>
            ) : (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded border border-sidebar-border/80 px-1 font-mono text-[9.5px] text-muted-foreground/70"
              >
                /
              </span>
            )}
          </div>
        </div>

        {isSearching && (
          <div className="flex min-w-0 items-center justify-between gap-2 border-t border-sidebar-border/60 bg-sidebar-accent/35 px-3 py-1 font-mono text-[10.5px] text-muted-foreground tabular-nums">
            <span className="min-w-0 truncate">
              {totalMatches} of {seriesList.length} series
            </span>
            <button
              type="button"
              onClick={() => setSidebarQuery('')}
              className="shrink-0 cursor-pointer font-sans text-[11px] font-medium text-sidebar-primary hover:underline"
            >
              Clear
            </button>
          </div>
        )}
      </div>

      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain [scrollbar-gutter:stable]">
        {listContent}
      </div>
    </div>
  );
}

export function SeriesTablesWorkspaceView({
  state,
}: {
  readonly state: SeriesTablesState;
}) {
  const {
    selectedSeriesId,
    selectedMode,
    setSelectedMode,
    designBasis,
    activeSeries,
    supportedModes,
    activeModeMeta,
    activeReportId,
    activeReportTitle,
    activeNdpSummary,
    parameterControls,
    columns,
    draftParams,
    handleDraftParamChange,
    hasPendingParamEdits,
    batchResult,
    allRows,
    displayedRows,
    sizingContext,
    sizingSummary,
    lightestId,
    progress,
    computing,
    isLoading,
    error,
    filter,
    setFilter,
    maxDepthInput,
    setMaxDepthInput,
    maxMassInput,
    setMaxMassInput,
    sort,
    handleSort,
    commitDraftParameters,
    handleSelectParamChange,
    handleRowDrilldown,
    buildRowDrilldownHref,
  } = state;

  const basisMeta = DESIGN_BASES[designBasis];

  return (
    <div
      data-slot="series-tables-workspace"
      className="mx-auto flex w-full max-w-[1440px] flex-col gap-4 font-mono text-foreground"
    >
      <section className="space-y-3 border border-border bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h1 className="font-heading text-base font-semibold tracking-tight text-foreground sm:text-lg">
              {activeSeries
                ? activeSeries.name
                : 'Eurocode 3 Series Resistance & Member Sizing Tables'}
            </h1>
            <p className="text-xs text-muted-foreground">
              {activeSeries
                ? `${activeSeries.standard} · ${activeSeries.count} nominal designations · ${basisMeta.label}${activeReportTitle ? ` · ${activeReportTitle}` : activeReportId ? ` · ${activeReportId}` : ''}`
                : 'Loading standard steel section catalog…'}
            </p>
          </div>
        </div>

        <div className="border-t border-border pt-3">
          <div
            role="tablist"
            aria-label="Design table mode"
            className="flex flex-wrap gap-1.5"
          >
            {supportedModes.map((mode) => {
              const active = selectedMode === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSelectedMode(mode.id)}
                  className={`inline-flex cursor-pointer items-center gap-1.5 border px-2.5 py-1.5 text-xs transition-colors ${
                    active
                      ? 'border-primary bg-primary/10 font-medium text-primary'
                      : 'border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground'
                  }`}
                >
                  <span>{mode.shortLabel}</span>
                  {mode.isSizing && (
                    <span className="border border-primary/40 bg-primary/10 px-1 py-px text-[9px] font-semibold tracking-wider text-primary uppercase">
                      Sizer
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
            <p>{activeModeMeta.description}</p>
            {activeNdpSummary.length > 0 && (
              <p
                data-slot="active-ndp-summary"
                className="shrink-0 tabular-nums"
              >
                {activeNdpSummary
                  .map((item) => `${item.label} = ${item.value}`)
                  .join(' · ')}
              </p>
            )}
          </div>
        </div>

        {parameterControls.length > 0 && (
          <form
            onSubmit={commitDraftParameters}
            className="flex flex-wrap items-end gap-3 border-t border-border pt-3"
          >
            {parameterControls.map((control) => (
              <div key={control.name} className="flex flex-col gap-1">
                <label
                  htmlFor={`param-${control.name}`}
                  className="text-[11px] text-muted-foreground"
                >
                  {control.label}
                  {control.unit ? ` (${control.unit})` : ''}
                </label>
                {control.choices && control.choices.length > 0 ? (
                  <select
                    id={`param-${control.name}`}
                    value={
                      draftParams[control.name] ?? String(control.defaultValue)
                    }
                    onChange={(event) =>
                      handleSelectParamChange(
                        control.name,
                        event.currentTarget.value,
                      )
                    }
                    className="h-8 min-w-28 border border-input bg-background px-2 text-xs outline-none focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring/50"
                  >
                    {control.choices.map((choice) => (
                      <option key={choice.value} value={String(choice.value)}>
                        {choice.label ?? String(choice.value)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id={`param-${control.name}`}
                    type="number"
                    step={control.numericType === 'int' ? '1' : 'any'}
                    min={control.min}
                    max={control.max}
                    value={
                      draftParams[control.name] ?? String(control.defaultValue)
                    }
                    onChange={(event) => {
                      handleDraftParamChange(
                        control.name,
                        event.currentTarget.value,
                      );
                    }}
                    className="h-8 w-28 border border-input bg-background px-2 text-xs tabular-nums outline-none focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring/50"
                  />
                )}
              </div>
            ))}

            <button
              type="submit"
              id="compute-table"
              disabled={computing}
              className={`h-8 cursor-pointer border px-3 text-xs font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 ${
                hasPendingParamEdits
                  ? 'border-primary bg-primary text-primary-foreground hover:bg-primary/85'
                  : 'border-border bg-secondary text-secondary-foreground hover:bg-muted'
              }`}
            >
              {computing ? 'Computing…' : 'Compute table'}
            </button>
          </form>
        )}
      </section>

      {error && (
        <div
          role="alert"
          className="border border-destructive/40 bg-destructive/5 px-4 py-3 text-xs text-destructive"
        >
          {error}
        </div>
      )}

      {activeModeMeta.isSizing && sizingSummary && !isLoading && !error && (
        <section
          aria-label="Member sizing recommendation"
          data-slot="lightest-passing-banner"
          className={
            sizingSummary.lightest
              ? 'flex flex-wrap items-center justify-between gap-3 border border-primary/40 bg-primary/5 px-4 py-3'
              : 'flex flex-wrap items-center justify-between gap-3 border border-destructive/40 bg-destructive/5 px-4 py-3'
          }
        >
          {sizingSummary.lightest ? (
            <>
              <div className="space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="bg-primary px-1.5 py-0.5 text-[10px] font-semibold tracking-wider text-primary-foreground uppercase">
                    Lightest passing section
                  </span>
                  <span className="font-heading text-sm font-semibold text-foreground">
                    {sizingSummary.lightest.designation}
                  </span>
                  {sizingSummary.lightest.massPerMetre !== undefined && (
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {sizingSummary.lightest.massPerMetre.toFixed(1)} kg/m
                    </span>
                  )}
                  <span className="text-xs font-medium text-primary tabular-nums">
                    η = {(sizingSummary.lightestUtilization ?? 0).toFixed(2)}
                  </span>
                </div>
                <p className="text-[11px] text-muted-foreground tabular-nums">
                  {sizingSummary.passingCount} passing ·{' '}
                  {sizingSummary.failingCount} failing
                  {sizingSummary.errorCount > 0
                    ? ` · ${sizingSummary.errorCount} outside scope`
                    : ''}{' '}
                  of {sizingSummary.totalCount} designations in{' '}
                  {SERIES_SHORT_LABELS[selectedSeriesId]}.
                </p>
              </div>
              <a
                href={buildRowDrilldownHref(sizingSummary.lightest.entry)}
                onClick={(event) => {
                  if (isPlainLeftClick(event)) {
                    event.preventDefault();
                    if (sizingSummary.lightest) {
                      handleRowDrilldown(sizingSummary.lightest.entry);
                    }
                  }
                }}
                className="inline-flex h-8 cursor-pointer items-center border border-primary bg-primary px-3 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/85"
              >
                Open FormulaSheet →
              </a>
            </>
          ) : (
            <div className="space-y-0.5">
              <p className="text-xs font-medium text-destructive">
                No passing section in {activeSeries?.name ?? selectedSeriesId}{' '}
                for the current design actions (η ≤ 1.00).
              </p>
              <p className="text-[11px] text-muted-foreground tabular-nums">
                {sizingSummary.lowestUtilization && (
                  <>
                    Closest candidate:{' '}
                    {sizingSummary.lowestUtilization.designation} (η ={' '}
                    {(sizingSummary.lowestUtilizationValue ?? 0).toFixed(2)}).{' '}
                  </>
                )}
                {sizingSummary.errorCount > 0
                  ? `${sizingSummary.errorCount} outside scope of ${sizingSummary.totalCount} designations. `
                  : ''}
                Try a heavier series, higher steel grade, or revised design
                parameters.
              </p>
            </div>
          )}
        </section>
      )}

      <section className="flex flex-wrap items-center justify-between gap-3 border border-border bg-muted/25 px-3 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={filter.query}
            onChange={(event) => {
              const nextQuery = event.currentTarget.value;
              setFilter((prev) => ({
                ...prev,
                query: nextQuery,
              }));
            }}
            placeholder="Filter designation (e.g. IPE 300, 457x191)…"
            aria-label="Filter sections by designation"
            className="h-7 w-56 border border-input bg-background px-2 text-xs outline-none focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring/50"
          />
          <input
            type="number"
            min={0}
            step="any"
            value={maxDepthInput}
            onChange={(event) => {
              const raw = event.currentTarget.value;
              setMaxDepthInput(raw);
              const parsed = raw.trim() === '' ? undefined : Number(raw);
              setFilter((prev) => ({
                ...prev,
                maxDepthMm:
                  parsed !== undefined && Number.isFinite(parsed)
                    ? parsed
                    : undefined,
              }));
            }}
            placeholder="Max depth (mm)"
            aria-label="Maximum depth in millimetres"
            className="h-7 w-32 border border-input bg-background px-2 text-xs tabular-nums outline-none focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring/50"
          />
          <input
            type="number"
            min={0}
            step="any"
            value={maxMassInput}
            onChange={(event) => {
              const raw = event.currentTarget.value;
              setMaxMassInput(raw);
              const parsed = raw.trim() === '' ? undefined : Number(raw);
              setFilter((prev) => ({
                ...prev,
                maxMassKgM:
                  parsed !== undefined && Number.isFinite(parsed)
                    ? parsed
                    : undefined,
              }));
            }}
            placeholder="Max mass (kg/m)"
            aria-label="Maximum mass per metre"
            className="h-7 w-36 border border-input bg-background px-2 text-xs tabular-nums outline-none focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring/50"
          />
          {activeModeMeta.isSizing && (
            <label className="inline-flex cursor-pointer items-center gap-1.5 pl-1 text-xs select-none">
              <input
                type="checkbox"
                checked={filter.passingOnly}
                onChange={(event) => {
                  const checked = event.currentTarget.checked;
                  setFilter((prev) => ({
                    ...prev,
                    passingOnly: checked,
                  }));
                }}
                className="size-3.5 accent-primary"
              />
              <span>Passing only</span>
            </label>
          )}
        </div>

        <div className="flex items-center gap-3 text-[11px] text-muted-foreground tabular-nums">
          {isLoading ? (
            <span role="status" aria-live="polite" className="text-primary">
              {computing
                ? progress
                  ? `Computing ${progress.completedRows}/${progress.totalRows} sections (batch ${Math.min(progress.chunkIndex + 1, progress.totalChunks)}/${progress.totalChunks})…`
                  : 'Computing verified series…'
                : 'Loading section catalog…'}
            </span>
          ) : (
            <>
              <span>
                {displayedRows.length} of {allRows.length} rows
              </span>
              {batchResult && !error && (
                <span className="border border-primary/30 bg-primary/5 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                  {batchResult.verificationStatus === 'passed'
                    ? 'Verified'
                    : batchResult.verificationStatus}
                </span>
              )}
            </>
          )}
        </div>
      </section>

      <div className="relative overflow-x-auto border border-border bg-background">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="sticky top-0 z-10 border-b border-border bg-muted/95 text-[11px] text-muted-foreground">
            <tr>
              <SortableHeader
                label="Designation"
                unit="Click row for FormulaSheet"
                align="left"
                sort={sort}
                columnKey="designation"
                onSort={handleSort}
              />
              <SortableHeader
                label="Mass"
                unit="kg/m"
                align="right"
                sort={sort}
                columnKey="mass"
                onSort={handleSort}
              />
              <SortableHeader
                label="h / D"
                unit="mm"
                align="right"
                sort={sort}
                columnKey="depth"
                onSort={handleSort}
              />
              {columns.map((column) => (
                <SortableHeader
                  key={column.key}
                  label={column.label}
                  unit={column.unit}
                  align="right"
                  sort={sort}
                  columnKey={column.key}
                  onSort={handleSort}
                />
              ))}
              {activeModeMeta.isSizing && (
                <th className="px-3 py-2 text-right font-medium whitespace-nowrap">
                  <div>Status</div>
                  <div className="text-[10px] font-normal text-muted-foreground/80">
                    η ≤ 1.00
                  </div>
                </th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {isLoading && displayedRows.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length + 4}
                  className="px-4 py-12 text-center text-xs text-muted-foreground"
                >
                  {computing
                    ? 'Running verified Eurocode 3 batch evaluation…'
                    : 'Loading standard section catalog and calculation definition…'}
                </td>
              </tr>
            ) : displayedRows.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length + 4}
                  className="px-4 py-12 text-center text-xs text-muted-foreground"
                >
                  {error
                    ? 'Unable to display sections until the error above is resolved.'
                    : 'No sections match the active filters.'}
                </td>
              </tr>
            ) : (
              displayedRows.map((row) => {
                const evaluation = sizingContext
                  ? evaluateSizingRow(row, sizingContext)
                  : undefined;
                const isPass = evaluation?.status === 'pass';
                const isFail = evaluation?.status === 'fail';
                const isNotApplicable = evaluation?.status === 'not-applicable';
                const isLightest = row.entry.id === lightestId;
                const drilldownHref = buildRowDrilldownHref(row.entry);

                return (
                  <tr
                    key={`${row.entry.series}:${row.entry.id}`}
                    onClick={() => handleRowDrilldown(row.entry)}
                    className={`cursor-pointer transition-colors hover:bg-muted/60 ${
                      isLightest
                        ? 'bg-primary/10'
                        : isFail
                          ? 'bg-destructive/5'
                          : isNotApplicable
                            ? 'bg-muted/30'
                            : ''
                    }`}
                  >
                    <td className="px-3 py-2 font-medium whitespace-nowrap">
                      <a
                        href={drilldownHref}
                        draggable={false}
                        onClick={(event) => {
                          event.stopPropagation();
                          if (isPlainLeftClick(event)) {
                            event.preventDefault();
                            handleRowDrilldown(row.entry);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 text-foreground hover:text-primary hover:underline"
                      >
                        <span>{row.designation}</span>
                        {isLightest && (
                          <span className="bg-primary px-1 py-px text-[9px] font-semibold tracking-wider text-primary-foreground uppercase">
                            Lightest
                          </span>
                        )}
                        {!activeModeMeta.isSizing && row.error && (
                          <span
                            title={row.error}
                            className="inline-block border border-border bg-muted px-1 py-px text-[9px] font-medium text-muted-foreground"
                          >
                            N/A
                          </span>
                        )}
                      </a>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap text-muted-foreground">
                      {row.massPerMetre !== undefined
                        ? row.massPerMetre.toFixed(1)
                        : '—'}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap text-muted-foreground">
                      {row.depthMm !== undefined ? row.depthMm.toFixed(1) : '—'}
                    </td>
                    {columns.map((column) => {
                      const rawVal = row.outputs[column.key];
                      const isOverUtil =
                        column.kind === 'utilization' &&
                        rawVal !== undefined &&
                        rawVal > 1.0;
                      const isSafeUtil =
                        column.kind === 'utilization' &&
                        !isNotApplicable &&
                        rawVal !== undefined &&
                        rawVal <= 1.0;
                      return (
                        <td
                          key={column.key}
                          className={`px-3 py-2 text-right tabular-nums whitespace-nowrap ${
                            isOverUtil
                              ? 'font-medium text-destructive'
                              : isSafeUtil
                                ? 'font-medium text-primary'
                                : isNotApplicable
                                  ? 'text-muted-foreground'
                                  : ''
                          }`}
                        >
                          {row.error ? '—' : formatScaledValue(rawVal, column)}
                        </td>
                      );
                    })}
                    {activeModeMeta.isSizing && (
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        {isNotApplicable ? (
                          <span
                            title={evaluation.reason}
                            className="inline-block border border-border bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground"
                          >
                            N/A
                          </span>
                        ) : isPass ? (
                          <span className="inline-block border border-primary/40 bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                            PASS
                          </span>
                        ) : isFail ? (
                          <span className="inline-block border border-destructive/40 bg-destructive/10 px-1.5 py-0.5 text-[10px] font-semibold text-destructive">
                            FAIL
                          </span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-2 pb-4 text-[11px] text-muted-foreground">
        <p>
          Click any section row to open the full verified EN 1993 FormulaSheet
          pre-populated with its exact dimensions, Design Basis, and active
          parameters.
        </p>
        <p>
          Apache-2.0 ("AS IS"). Qualified structural engineer review and
          sign-off remain required before design use.
        </p>
      </footer>
    </div>
  );
}

export function SeriesTablesPage({ onNavigate }: SeriesTablesPageProps) {
  const initialQuery = useMemo(
    () =>
      typeof window !== 'undefined'
        ? parseTableQueryFromSearch(window.location.search)
        : undefined,
    [],
  );
  const state = useSeriesTablesState({
    active: true,
    initialQuery,
    onDrilldown: (payload) => onNavigate(payload.href),
  });

  return (
    <div className="flex min-h-dvh flex-col bg-background font-mono text-foreground">
      <header className="sticky top-0 z-40 flex min-h-16 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border bg-background px-4 py-2 sm:flex-nowrap sm:px-6 sm:py-0">
        <a
          href="/"
          onClick={(event) => {
            if (isPlainLeftClick(event)) {
              event.preventDefault();
              onNavigate('/');
            }
          }}
          className="shrink-0 font-heading text-base font-semibold tracking-tight text-foreground hover:text-primary"
        >
          CSO Library
        </a>
        <SeriesTablesHeaderActions state={state} />
      </header>
      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-64 shrink-0 border-r border-sidebar-border bg-sidebar lg:flex lg:flex-col">
          <SeriesTablesSidebar state={state} standalone />
        </aside>
        <main className="min-w-0 flex-1 overflow-x-auto px-4 py-5 sm:px-6">
          <SeriesTablesWorkspaceView state={state} />
        </main>
      </div>
    </div>
  );
}

interface SortableHeaderProps {
  readonly label: string;
  readonly unit: string;
  readonly align: 'left' | 'right';
  readonly sort: TableSortState;
  readonly columnKey: string;
  readonly onSort: (columnKey: string) => void;
}

function SortableHeader({
  label,
  unit,
  align,
  sort,
  columnKey,
  onSort,
}: SortableHeaderProps) {
  const active = sort.column === columnKey;
  const arrow = active ? (sort.direction === 'asc' ? ' ↑' : ' ↓') : '';
  return (
    <th
      aria-sort={
        active
          ? sort.direction === 'asc'
            ? 'ascending'
            : 'descending'
          : 'none'
      }
      className={`px-3 py-2 font-medium whitespace-nowrap ${
        align === 'right' ? 'text-right' : 'text-left'
      }`}
    >
      <button
        type="button"
        onClick={() => onSort(columnKey)}
        className={`inline-flex cursor-pointer flex-col ${
          align === 'right' ? 'items-end' : 'items-start'
        } text-inherit transition-colors hover:text-foreground`}
      >
        <span className={active ? 'font-semibold text-foreground' : ''}>
          {label}
          {arrow}
        </span>
        <span className="text-[10px] font-normal text-muted-foreground/80">
          {unit}
        </span>
      </button>
    </th>
  );
}
